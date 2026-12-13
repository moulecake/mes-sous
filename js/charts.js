// Dessin des graphiques en SVG (courbe, histogramme, anneau).
// Les couleurs viennent du thème (variables CSS). Chaque partie touchable porte
// data-hit="clé" : l'appli ouvre la fenêtre de détails correspondante.

import { formatEuro, MONTHS_SHORT, MONTHS_LONG, parseISO, formatDayShort } from './calc.js';
import { niceTicks } from './charts-data.js';
import { esc } from './ui.js';

let uidCounter = 0;
const uid = () => `c${++uidCounter}`;
const r1 = (n) => Math.round(n * 10) / 10;

const nf0 = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 });
/** Libellé d'axe : 1 200 € / 12 k€ */
export function axisEuro(cents) {
  const e = cents / 100;
  const s = Math.abs(e) >= 10000 ? `${nf0.format(e / 1000)} k€` : `${nf0.format(e)} €`;
  return s.replace(/[  ]/g, ' ');
}

const capFirst = (s) => s.charAt(0).toUpperCase() + s.slice(1);

function size(el, fallbackH) {
  return { W: Math.max(el.clientWidth || 320, 160), H: Math.max(el.clientHeight || fallbackH, 80) };
}

/** Rectangle à coins arrondis en haut seulement (posé sur la ligne de base). */
function roundTop(x, y, w, h, r = 4) {
  if (h <= 0) return '';
  r = Math.min(r, h, w / 2);
  return `M${r1(x)} ${r1(y + h)}V${r1(y + r)}Q${r1(x)} ${r1(y)} ${r1(x + r)} ${r1(y)}H${r1(x + w - r)}Q${r1(x + w)} ${r1(y)} ${r1(x + w)} ${r1(y + r)}V${r1(y + h)}Z`;
}

// =========================================================
// Courbe du solde
// =========================================================
/**
 * @param series dailySeries(...) : [{date, balance, forecast, items}]
 * @param opts.mini version simplifiée (accueil) ; opts.today date du jour
 * @returns liste des clés de détails {key, date}
 */
export function lineChart(el, series, { mini = false, today } = {}) {
  const pts = series.map((p, i) => ({ ...p, i })).filter((p) => p.balance !== null);
  if (!pts.length) {
    el.innerHTML = '<p class="empty">Pas encore de données pour cette période.</p>';
    return;
  }
  const { W, H } = size(el, mini ? 110 : 240);
  const padL = mini ? 6 : 62;
  const padR = mini ? 8 : 16;
  const padT = mini ? 10 : 20;
  const padB = mini ? 8 : 30;
  const vals = pts.map((p) => p.balance);
  let lo = Math.min(...vals);
  let hi = Math.max(...vals);
  let ticks = [];
  if (mini) {
    const span = hi - lo || Math.max(Math.abs(hi) * 0.1, 10000);
    lo -= span * 0.12;
    hi += span * 0.12;
    if (lo > 0 && Math.min(...vals) < span) lo = Math.min(lo, 0);
  } else {
    ticks = niceTicks(lo, hi, 4);
    lo = ticks[0];
    hi = ticks[ticks.length - 1];
  }
  const n = series.length;
  const step = (W - padL - padR) / Math.max(n - 1, 1);
  const x = (i) => padL + i * step;
  const y = (v) => padT + ((hi - v) / (hi - lo)) * (H - padT - padB);
  const id = uid();

  let g = '';
  // grille + graduations
  if (!mini) {
    for (const t of ticks) {
      g += `<line x1="${padL}" x2="${W - padR}" y1="${r1(y(t))}" y2="${r1(y(t))}" class="grid"/>`;
      g += `<text x="${padL - 8}" y="${r1(y(t) + 4)}" text-anchor="end" class="tick">${esc(axisEuro(t))}</text>`;
    }
  }
  // ligne du zéro (découvert)
  if (lo < 0 && hi > 0) {
    g += `<line x1="${padL}" x2="${W - padR}" y1="${r1(y(0))}" y2="${r1(y(0))}" class="ref"/>`;
    if (!mini) g += `<text x="${W - padR}" y="${r1(y(0) - 5)}" text-anchor="end" class="ref-label">0 € (découvert en dessous)</text>`;
  }

  const real = pts.filter((p) => !p.forecast);
  const fut = pts.filter((p) => p.forecast);
  const pathOf = (arr) => arr.map((p, k) => `${k ? 'L' : 'M'}${r1(x(p.i))} ${r1(y(p.balance))}`).join('');
  const base = r1(H - padB);
  if (real.length) {
    const d = pathOf(real);
    g += `<path d="${d}L${r1(x(real[real.length - 1].i))} ${base}L${r1(x(real[0].i))} ${base}Z" class="area"/>`;
    g += `<path d="${d}" class="line"/>`;
  }
  if (fut.length) {
    const from = real.length ? [real[real.length - 1], ...fut] : fut;
    g += `<path d="${pathOf(from)}" class="line line--forecast"/>`;
  }

  // repère « aujourd'hui »
  const ti = series.findIndex((p) => p.date === today);
  if (ti >= 0 && fut.length) {
    g += `<line x1="${r1(x(ti))}" x2="${r1(x(ti))}" y1="${padT - 6}" y2="${base}" class="ref"/>`;
    if (!mini) {
      const anchor = ti > n * 0.8 ? 'end' : ti < n * 0.2 ? 'start' : 'middle';
      g += `<text x="${r1(x(ti))}" y="${padT - 8}" text-anchor="${anchor}" class="ref-label">Aujourd'hui</text>`;
    }
  }

  // points : jours avec des opérations
  for (const p of pts) {
    if (!p.items.length && !(mini && p.date === today)) continue;
    if (mini && p.date !== today) continue;
    g += `<circle cx="${r1(x(p.i))}" cy="${r1(y(p.balance))}" r="4" class="dot ${p.forecast ? 'dot--forecast' : ''}"/>`;
  }

  // dates en bas
  if (!mini) {
    // On ne garde une étiquette que si elle ne touche pas la précédente.
    let lastRight = -999;
    series.forEach((p, i) => {
      const { d, m } = parseISO(p.date);
      const show = d === 1 || d === 10 || d === 20 || i === n - 1;
      if (!show) return;
      const label = d === 1 ? `1 ${MONTHS_SHORT[m - 1]}` : String(d);
      const w = label.length * 7;
      const anchor = i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle';
      const left = anchor === 'start' ? x(i) : anchor === 'end' ? x(i) - w : x(i) - w / 2;
      if (left < lastRight + 8) return;
      lastRight = left + w;
      g += `<text x="${r1(x(i))}" y="${H - 8}" text-anchor="${anchor}" class="tick">${label}</text>`;
    });
  }

  // zones touchables : un jour = une bande verticale
  let hits = '';
  for (const p of pts) {
    const left = Math.max(padL - step / 2, x(p.i) - step / 2);
    const label = `${capFirst(formatDayShort(p.date))} : ${formatEuro(p.balance)}${p.forecast ? ' (prévu)' : ''}${p.items.length ? `, ${p.items.length} opération${p.items.length > 1 ? 's' : ''}` : ''}`;
    hits += `<rect x="${r1(left)}" y="0" width="${r1(Math.max(step, 6))}" height="${H}" class="hit" data-hit="day:${p.date}" ${mini ? 'aria-hidden="true"' : `role="button" tabindex="0" aria-label="${esc(label)}"`}/>`;
  }

  const first = pts[0];
  const last = pts[pts.length - 1];
  const summary = `Courbe du solde, de ${formatEuro(first.balance)} le ${formatDayShort(first.date)} à ${formatEuro(last.balance)} le ${formatDayShort(last.date)}${fut.length ? ' (prévision en pointillés)' : ''}.`;
  el.innerHTML = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" ${mini ? 'role="img"' : 'role="group"'} aria-label="${esc(summary)}" id="${id}">${g}${hits}</svg>`;
}

// =========================================================
// Histogramme rentrées / dépenses par mois
// =========================================================
/**
 * @param months [{period, in, out, inPlanned, outPlanned}]
 */
export function barChart(el, months, { mini = false, current } = {}) {
  const { W, H } = size(el, mini ? 110 : 240);
  const padL = mini ? 4 : 56;
  const padR = mini ? 4 : 8;
  const padT = mini ? 6 : 14;
  const padB = mini ? 22 : 30;
  const max = Math.max(1, ...months.map((m) => Math.max(m.in + m.inPlanned, m.out + m.outPlanned)));
  const ticks = niceTicks(0, max, mini ? 2 : 4);
  const hi = ticks[ticks.length - 1];
  const n = months.length;
  const groupW = (W - padL - padR) / n;
  const barW = Math.max(6, Math.min(24, (groupW - 14) / 2));
  const y = (v) => padT + ((hi - v) / hi) * (H - padT - padB);
  const base = y(0);
  const id = uid();

  let g = `<defs>
    <pattern id="${id}-in" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
      <rect width="6" height="6" class="hatch-bg--in"/><line x1="0" y1="0" x2="0" y2="6" class="hatch--in"/></pattern>
    <pattern id="${id}-out" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
      <rect width="6" height="6" class="hatch-bg--out"/><line x1="0" y1="0" x2="0" y2="6" class="hatch--out"/></pattern>
  </defs>`;
  if (!mini) {
    for (const t of ticks) {
      g += `<line x1="${padL}" x2="${W - padR}" y1="${r1(y(t))}" y2="${r1(y(t))}" class="grid"/>`;
      g += `<text x="${padL - 8}" y="${r1(y(t) + 4)}" text-anchor="end" class="tick">${esc(axisEuro(t))}</text>`;
    }
  }
  g += `<line x1="${padL}" x2="${W - padR}" y1="${r1(base)}" y2="${r1(base)}" class="axis"/>`;

  let hits = '';
  months.forEach((m, i) => {
    const cx = padL + groupW * i + groupW / 2;
    const bars = [
      { kind: 'in', real: m.in, plan: m.inPlanned, x: cx - barW - 1 },
      { kind: 'out', real: m.out, plan: m.outPlanned, x: cx + 1 },
    ];
    for (const b of bars) {
      const hReal = base - y(b.real);
      const hPlan = base - y(b.plan);
      const gapReal = b.plan > 0 && hReal > 0 ? 2 : 0;
      if (hReal > 0) {
        g += hPlan > 0
          ? `<rect x="${r1(b.x)}" y="${r1(base - hReal)}" width="${r1(barW)}" height="${r1(hReal)}" class="bar--${b.kind}"/>`
          : `<path d="${roundTop(b.x, base - hReal, barW, hReal)}" class="bar--${b.kind}"/>`;
      }
      if (hPlan > 0) {
        const top = base - hReal - gapReal - hPlan;
        g += `<path d="${roundTop(b.x, top, barW, hPlan)}" fill="url(#${id}-${b.kind})" class="bar-plan--${b.kind}"/>`;
      }
    }
    const [yy, mm] = m.period.split('-').map(Number);
    const isCur = m.period === current;
    g += `<text x="${r1(cx)}" y="${H - (mini ? 5 : 9)}" text-anchor="middle" class="tick ${isCur ? 'tick--strong' : ''}">${capFirst(MONTHS_SHORT[mm - 1])}</text>`;
    const label = `${capFirst(MONTHS_LONG[mm - 1])} ${yy} : rentrées ${formatEuro(m.in + m.inPlanned)}, dépenses ${formatEuro(m.out + m.outPlanned)}${m.inPlanned || m.outPlanned ? ', prévu compris' : ''}`;
    hits += `<rect x="${r1(padL + groupW * i)}" y="0" width="${r1(groupW)}" height="${H}" class="hit" data-hit="month:${m.period}" ${mini ? 'aria-hidden="true"' : `role="button" tabindex="0" aria-label="${esc(label)}"`}/>`;
  });

  el.innerHTML = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" ${mini ? 'role="img"' : 'role="group"'} aria-label="Histogramme des rentrées et dépenses par mois">${g}${hits}</svg>`;
}

// =========================================================
// Anneau des proportions
// =========================================================
export const sliceColor = (s, i) => (s.category === '__other' ? 'var(--s-other)' : `var(--s${i + 1})`);

function arcPath(cx, cy, R, r, a0, a1) {
  const p = (rad, a) => `${r1(cx + rad * Math.cos(a))} ${r1(cy + rad * Math.sin(a))}`;
  const large = a1 - a0 > Math.PI ? 1 : 0;
  return `M${p(R, a0)}A${r1(R)} ${r1(R)} 0 ${large} 1 ${p(R, a1)}L${p(r, a1)}A${r1(r)} ${r1(r)} 0 ${large} 0 ${p(r, a0)}Z`;
}

/**
 * @param breakdown categoryBreakdown(...) : {total, slices:[{category, amount, share}]}
 * @param opts.keyPrefix préfixe des clés de détails ; opts.label nom de chaque part ; opts.center texte central
 */
export function donutChart(el, breakdown, { mini = false, keyPrefix = 'slice', label = (s) => s.category, center = '' } = {}) {
  const { W, H } = size(el, mini ? 110 : 240);
  if (!breakdown.total) {
    el.innerHTML = '<p class="empty">Rien à afficher pour ce mois.</p>';
    return;
  }
  const S = Math.min(W, H);
  const R = S / 2 - 2;
  const r = R * (mini ? 0.58 : 0.62);
  const cx = mini ? S / 2 : W / 2;
  const cy = H / 2;
  let a = -Math.PI / 2;
  let g = '';
  let hits = '';
  breakdown.slices.forEach((s, i) => {
    const a1 = a + s.share * Math.PI * 2;
    const d = s.share >= 0.9999
      ? arcPath(cx, cy, R, r, -Math.PI / 2, Math.PI / 2) + arcPath(cx, cy, R, r, Math.PI / 2, (3 * Math.PI) / 2)
      : arcPath(cx, cy, R, r, a, a1);
    const name = label(s);
    const pct = Math.round(s.share * 100);
    g += `<path d="${d}" style="fill:${sliceColor(s, i)}" class="slice" data-hit="${keyPrefix}:${i}" ${mini ? 'aria-hidden="true"' : `role="button" tabindex="0" aria-label="${esc(`${name} : ${formatEuro(s.amount)}, ${pct} %`)}"`}/>`;
    a = a1;
  });
  if (center) {
    g += `<text x="${r1(cx)}" y="${r1(cy - (mini ? 2 : 4))}" text-anchor="middle" class="donut-total ${mini ? 'donut-total--mini' : ''}">${esc(formatEuro(breakdown.total))}</text>`;
    g += `<text x="${r1(cx)}" y="${r1(cy + (mini ? 13 : 18))}" text-anchor="middle" class="tick">${esc(center)}</text>`;
  }
  el.innerHTML = `<svg width="${mini ? S : W}" height="${H}" viewBox="0 0 ${mini ? S : W} ${H}" ${mini ? 'role="img"' : 'role="group"'} aria-label="${esc(`Anneau : ${breakdown.slices.map((s) => `${label(s)} ${Math.round(s.share * 100)} %`).join(', ')}`)}">${g}${hits}</svg>`;
}
