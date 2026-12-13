// Données des graphiques : logique pure, testée avec node --test.
import { addDaysISO, balanceOn, endOfMonthISO, upcoming, signed, addMonths, pad } from './calc.js';

const OTHER = '__other';

/**
 * Solde en fin de journée, jour par jour, entre deux dates.
 * Jusqu'à aujourd'hui : le réel. Après : la prévision (échéances et opérations futures).
 * @returns [{date, balance|null, forecast, items}]
 */
export function dailySeries(start, recs, ops, fromISO, toISO, today) {
  if (!start) return [];
  const counted = ops.filter((o) => !o.skipped && o.date >= start.date);
  const byDay = new Map();
  for (const o of counted) {
    if (o.date > today) continue;
    if (!byDay.has(o.date)) byDay.set(o.date, []);
    byDay.get(o.date).push(o);
  }
  const planned = toISO > today ? upcoming(recs, ops, today, toISO) : [];
  const plannedByDay = new Map();
  for (const p of planned) {
    if (!plannedByDay.has(p.date)) plannedByDay.set(p.date, []);
    plannedByDay.get(p.date).push(p);
  }

  const out = [];
  let running = null;
  let forecast = null;
  for (let d = fromISO; d <= toISO; d = addDaysISO(d, 1)) {
    if (d < start.date) {
      out.push({ date: d, balance: null, forecast: false, items: [] });
      continue;
    }
    if (d <= today) {
      if (running === null) running = balanceOn(start, ops, addDaysISO(d, -1));
      const items = byDay.get(d) || [];
      for (const o of items) running += signed(o);
      out.push({ date: d, balance: running, forecast: false, items });
    } else {
      if (forecast === null) forecast = balanceOn(start, ops, today);
      const items = plannedByDay.get(d) || [];
      for (const o of items) forecast += signed(o);
      out.push({ date: d, balance: forecast, forecast: true, items });
    }
  }
  return out;
}

/**
 * Rentrées et dépenses d'un mois : réalisées (jusqu'à aujourd'hui) et prévues (après).
 * period : 'AAAA-MM'
 */
export function monthSummary(start, recs, ops, period, today) {
  const first = `${period}-01`;
  const last = endOfMonthISO(first);
  const res = { period, in: 0, out: 0, inPlanned: 0, outPlanned: 0, items: [] };
  if (!start || last < start.date) return res;
  for (const o of ops) {
    if (o.skipped || o.date < first || o.date > last || o.date < start.date || o.date > today) continue;
    res.items.push({ ...o, planned: false });
    if (o.kind === 'in') res.in += o.amount;
    else res.out += o.amount;
  }
  if (last > today) {
    for (const p of upcoming(recs, ops, today, last)) {
      if (p.date < first || p.date < start.date) continue;
      res.items.push({ ...p, planned: true });
      if (p.kind === 'in') res.inPlanned += p.amount;
      else res.outPlanned += p.amount;
    }
  }
  res.items.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  return res;
}

/** Les n mois qui finissent par `period` (inclus), du plus ancien au plus récent. */
export function lastPeriods(period, n) {
  const [y, m] = period.split('-').map(Number);
  const out = [];
  for (let i = n - 1; i >= 0; i--) {
    const p = addMonths({ y, m }, -i);
    out.push(`${p.y}-${pad(p.m)}`);
  }
  return out;
}

/**
 * Parts par catégorie (pour l'anneau). Au-delà de `maxSlices` catégories,
 * les plus petites sont regroupées dans « Autres catégories ».
 */
export function categoryBreakdown(items, kind = 'out', maxSlices = 5) {
  const map = new Map();
  for (const it of items) {
    if (it.kind !== kind) continue;
    const k = it.category || 'autre';
    if (!map.has(k)) map.set(k, { category: k, amount: 0, items: [] });
    const s = map.get(k);
    s.amount += it.amount;
    s.items.push(it);
  }
  let slices = [...map.values()].filter((s) => s.amount > 0).sort((a, b) => b.amount - a.amount || a.category.localeCompare(b.category));
  if (slices.length > maxSlices) {
    const rest = slices.slice(maxSlices);
    slices = slices.slice(0, maxSlices);
    slices.push({
      category: OTHER,
      amount: rest.reduce((s, x) => s + x.amount, 0),
      items: rest.flatMap((x) => x.items),
      groups: rest.map((x) => x.category),
    });
  }
  const total = slices.reduce((s, x) => s + x.amount, 0);
  return { total, slices: slices.map((s) => ({ ...s, share: total ? s.amount / total : 0 })) };
}

export const OTHER_CATEGORY = OTHER;

/** Graduations « rondes » pour un axe. */
export function niceTicks(min, max, count = 4) {
  if (min === max) {
    const pad_ = Math.max(Math.abs(min) * 0.1, 10000);
    min -= pad_;
    max += pad_;
  }
  const raw = (max - min) / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((f) => f * mag).find((s) => s >= raw);
  const lo = Math.floor(min / step) * step;
  const hi = Math.ceil(max / step) * step;
  const ticks = [];
  for (let v = lo; v <= hi + step / 2; v += step) ticks.push(Math.round(v));
  return ticks;
}
