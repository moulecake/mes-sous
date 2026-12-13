// Mes Sous — démarrage, écrans, formulaires.
import * as db from './db.js';
import {
  todayISO, addDaysISO, projection, upcoming, dueOperations, balanceOn, formatEuro, formatSigned,
  parseEuro, centsToInput, monthsSummary, nextOccurrenceISO, occurrences, isISODate, occId,
  formatDayShort, formatDayLong, formatDate, MONTHS_SHORT, MONTHS_LONG, pad, parseISO, addMonths, signed,
} from './calc.js';
import { CATEGORIES, categoryOf, suggest, learn, normalize } from './suggest.js';
import { makePinRecord, checkPin, checkAnswer, isValidPin, QUESTIONS } from './pin.js';
import {
  buildBackup, parseBackupText, backupFileName, needsBackupReminder, snoozeUntilFrom,
} from './backup.js';
import {
  esc, el, $, $$, openDialog, closeDialog, closeAllDialogs, sheet, bindClose, ask, confirmBox, info, toast,
} from './ui.js';
import { dailySeries, monthSummary, lastPeriods, categoryBreakdown, OTHER_CATEGORY } from './charts-data.js';
import { lineChart, barChart, donutChart, sliceColor } from './charts.js';

export const APP_VERSION = '1.0.0';
const LOCK_AFTER_MS = 5 * 60 * 1000;

const S = {
  settings: {},
  start: null,
  recs: [],
  ops: [],
  learned: {},
  tab: 'home',
  histMonth: null,
  chartType: 'line',
  chartMonth: null,
  chartKind: 'out',
  today: todayISO(),
  locked: false,
  hiddenAt: null,
  installPrompt: null,
};

const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

// =========================================================
// Thème
// =========================================================
function getTheme() {
  try {
    const t = JSON.parse(localStorage.getItem(db.THEME_KEY));
    if (t && t.style && t.mode) return t;
  } catch { /* défaut */ }
  return { style: 'rose', mode: 'auto' };
}

const darkQuery = window.matchMedia('(prefers-color-scheme: dark)');

function applyTheme(t = getTheme()) {
  const dark = t.mode === 'dark' || (t.mode === 'auto' && darkQuery.matches);
  document.documentElement.dataset.theme = `${t.style === 'classic' ? 'classic' : 'rose'}-${dark ? 'dark' : 'light'}`;
  const bg = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim();
  if (bg) $('meta[name="theme-color"]').setAttribute('content', bg);
}

function setTheme(patch) {
  const t = { ...getTheme(), ...patch };
  localStorage.setItem(db.THEME_KEY, JSON.stringify(t));
  applyTheme(t);
}

darkQuery.addEventListener('change', () => applyTheme());

// =========================================================
// Données
// =========================================================
async function load() {
  S.settings = await db.getSettings();
  S.start = S.settings.start || null;
  S.learned = S.settings.learned || {};
  S.recs = await db.getAll('recurrences');
  S.ops = await db.getAll('operations');
}

/** Crée les opérations des échéances arrivées à date (déduction automatique). */
async function materialize() {
  S.today = todayISO();
  if (!S.start) return;
  const due = dueOperations(S.recs, new Set(S.ops.map((o) => o.id)), S.today, S.start.date);
  if (due.length) {
    await db.putMany('operations', due);
    S.ops.push(...due);
  }
}

async function setSetting(key, value) {
  S.settings[key] = value;
  await db.setSetting(key, value);
}

async function remember(item) {
  S.learned = learn(S.learned, item);
  await setSetting('learned', S.learned);
}

async function saveOp(op) {
  await db.put('operations', op);
  const i = S.ops.findIndex((o) => o.id === op.id);
  if (i >= 0) S.ops[i] = op;
  else S.ops.push(op);
}

async function saveRec(rec) {
  await db.put('recurrences', rec);
  const i = S.recs.findIndex((r) => r.id === rec.id);
  if (i >= 0) S.recs[i] = rec;
  else S.recs.push(rec);
}

const hasData = () => S.recs.length > 0 || S.ops.length > 0;

// =========================================================
// Morceaux d'affichage
// =========================================================
const money = (cents, kind) =>
  `<span class="money ${kind === 'in' ? 'in' : 'out'}">${esc(formatSigned(cents, kind))}</span>`;

function itemRow({ action, attrs = '', icon, name, meta, amountHtml }) {
  return `<li><button type="button" class="item" data-action="${action}" ${attrs}>
      <span class="item__icon" aria-hidden="true">${icon}</span>
      <span class="item__main"><span class="item__name">${esc(name)}</span><br><span class="item__meta">${meta}</span></span>
      <span class="item__amount">${amountHtml}</span>
    </button></li>`;
}

function opRow(op, { showDate = true } = {}) {
  const tags = [];
  if (op.planned) tags.push('<span class="tag">prévu</span>');
  else if (op.date > S.today) tags.push('<span class="tag">à venir</span>');
  if (op.recId) tags.push('<span class="tag">🔁 chaque mois</span>');
  if (op.skipped) tags.push(`<span class="tag">annulé</span>`);
  const meta = [showDate ? esc(cap(formatDayShort(op.date))) : '', ...tags].filter(Boolean).join(' ');
  const attrs = op.planned
    ? `data-rec="${esc(op.recId)}" data-period="${esc(op.period)}"`
    : `data-id="${esc(op.id)}"`;
  return itemRow({
    action: op.planned ? 'planned' : 'edit-op',
    attrs,
    icon: categoryOf(op.category).icon,
    name: op.name,
    meta,
    amountHtml: op.skipped ? `<s class="money muted">${esc(formatEuro(op.amount))}</s>` : money(op.amount, op.kind),
  });
}

function setHeader(title, sub) {
  $('#page-title').textContent = title;
  $('#page-sub').textContent = sub || '';
}

// =========================================================
// Écrans
// =========================================================
function render() {
  const welcome = !S.start;
  $('.tabbar').hidden = welcome;
  $('#fab').hidden = welcome || S.tab === 'settings' || S.tab === 'charts';
  $$('.view').forEach((v) => (v.hidden = v.id !== `view-${welcome ? 'home' : S.tab}`));
  $$('.tabbar button').forEach((b) => {
    if (b.dataset.tab === S.tab) b.setAttribute('aria-current', 'page');
    else b.removeAttribute('aria-current');
  });
  if (welcome) return renderWelcome();
  ({ home: renderHome, recs: renderRecs, charts: renderCharts, history: renderHistory, settings: renderSettings })[S.tab]();
}

function go(tab) {
  S.tab = tab;
  render();
  window.scrollTo(0, 0);
}

// ---------- Premier lancement ----------
function renderWelcome() {
  setHeader('Bienvenue', '');
  const t = getTheme();
  $('#view-home').innerHTML = `
    <form class="welcome card" id="welcome-form" novalidate>
      <img class="welcome__logo" src="icons/icon.svg" alt="">
      <h2>Bienvenue dans Mes Sous</h2>
      <p>Notez ce que vous payez et ce que vous recevez. L'appli calcule ce qu'il vous reste.</p>
      <p class="muted">Tout reste sur ce téléphone. Rien n'est envoyé sur Internet.</p>
      <div class="field">
        <label for="w-amount">Combien avez-vous sur votre compte aujourd'hui ?</label>
        <div class="money-wrap"><input id="w-amount" class="input input--money" inputmode="decimal" autocomplete="off" placeholder="0" aria-describedby="w-err"></div>
        <label class="check"><input type="checkbox" id="w-neg"> Je suis à découvert (montant négatif)</label>
        <p class="error" id="w-err" hidden></p>
      </div>
      <fieldset>
        <legend>Choisissez votre style</legend>
        <div class="style-choice">
          <label><input type="radio" name="w-style" value="rose" ${t.style !== 'classic' ? 'checked' : ''}>
            <span class="swatch" aria-hidden="true"><i style="background:#FFF5F8"></i><i style="background:#F8BBD0"></i><i style="background:#AD1457"></i></span>
            <span class="style-name">Rose fleurs</span></label>
          <label><input type="radio" name="w-style" value="classic" ${t.style === 'classic' ? 'checked' : ''}>
            <span class="swatch" aria-hidden="true"><i style="background:#F3F5F8"></i><i style="background:#B8CBE6"></i><i style="background:#1D57A3"></i></span>
            <span class="style-name">Classique</span></label>
        </div>
      </fieldset>
      <button class="btn btn--primary btn--block" type="submit">Commencer</button>
    </form>`;
  const f = $('#welcome-form');
  $$('input[name="w-style"]', f).forEach((r) => r.addEventListener('change', () => setTheme({ style: r.value })));
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    const cents = parseEuro($('#w-amount').value);
    const err = $('#w-err');
    if (cents === null) {
      err.textContent = 'Écrivez un montant, par exemple 1250 ou 1250,50.';
      err.hidden = false;
      $('#w-amount').setAttribute('aria-invalid', 'true');
      $('#w-amount').focus();
      return;
    }
    S.start = { date: todayISO(), amount: $('#w-neg').checked ? -cents : cents };
    await setSetting('start', S.start);
    await setSetting('firstUseAt', Date.now());
    db.askPersistence();
    go('home');
    toast('C’est parti ! Ajoutez votre première dépense avec « + Ajouter ».');
  });
}

// ---------- Accueil ----------
function renderHome() {
  setHeader(getTheme().style === 'rose' ? 'Mes Sous 🌸' : 'Mes Sous', cap(formatDayLong(S.today)));
  const p = projection(S.start, S.recs, S.ops, S.today);
  const soon = upcoming(S.recs, S.ops, S.today, addDaysISO(S.today, 30)).slice(0, 8);
  const recent = S.ops
    .filter((o) => !o.skipped && o.date <= S.today)
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0))
    .slice(0, 5);
  const remind = needsBackupReminder({
    lastBackupAt: S.settings.lastBackupAt,
    firstUseAt: S.settings.firstUseAt,
    snoozeUntil: S.settings.snoozeUntil,
    hasData: hasData(),
  });
  const endDay = parseISO(p.endISO).d;

  $('#view-home').innerHTML = `
    ${remind ? `
      <div class="banner" role="region" aria-label="Rappel de sauvegarde">
        <p><strong>💾 Pensez à sauvegarder</strong>Votre dernière sauvegarde date ${S.settings.lastBackupAt ? `du ${esc(formatDate(todayISO(new Date(S.settings.lastBackupAt))))}` : 'de… jamais'}. Ça prend 5 secondes.</p>
        <div class="row">
          <button type="button" class="btn btn--primary" data-action="backup-save">Sauvegarder maintenant</button>
          <button type="button" class="btn btn--ghost" data-action="backup-snooze">Plus tard</button>
        </div>
      </div>` : ''}
    <div class="card balance--main" id="card-now">
      <p class="balance__label">Sur mon compte aujourd'hui</p>
      <p class="balance__value money ${p.now < 0 ? 'negative' : ''}">${esc(formatEuro(p.now))}</p>
      <div class="balance__actions"><button type="button" class="btn btn--secondary btn--small" data-action="correct">${ICON('pencil')} Corriger le solde</button></div>
    </div>
    <div class="card" id="card-end">
      <p class="balance__label">Restera à la fin du mois (le ${endDay} ${esc(MONTHS_LONG[parseISO(p.endISO).m - 1])})</p>
      <p class="balance__value money ${p.endOfMonth < 0 ? 'negative' : ''}">${esc(formatEuro(p.endOfMonth))}</p>
      <p class="balance__note">${p.toPay || p.toReceive
        ? `Encore ${money(p.toPay, 'out')} à payer${p.toReceive ? ` et ${money(p.toReceive, 'in')} à recevoir` : ''} ce mois-ci.`
        : 'Plus rien de prévu ce mois-ci.'}</p>
    </div>
    ${homeChartCard()}
    ${!hasData() ? `
      <div class="card stack">
        <h2>Pour bien commencer</h2>
        <p>Ajoutez ce qui revient chaque mois : loyer, électricité, eau, téléphone… et vos rentrées : salaire, CAF, rente.</p>
        <p class="muted">Touchez le bouton « + Ajouter » en bas de l'écran.</p>
      </div>` : ''}
    <div class="card">
      <h2>Prochainement</h2>
      ${soon.length ? `<ul class="list">${soon.map((o) => opRow(o)).join('')}</ul>` : '<p class="empty">Rien de prévu dans les 30 prochains jours.</p>'}
    </div>
    <div class="card">
      <h2>Dernières opérations</h2>
      ${recent.length ? `<ul class="list">${recent.map((o) => opRow(o)).join('')}</ul>
        <button type="button" class="btn btn--ghost" data-action="tab" data-tab="history">Voir tout l'historique →</button>` : '<p class="empty">Aucune opération pour l’instant.</p>'}
    </div>`;
  drawHomeChart();
}

// =========================================================
// Graphiques
// =========================================================
const ICON = (name, cls = 'icon') => `<svg class="${cls}" aria-hidden="true"><use href="icons/ui.svg#${name}"/></svg>`;

const CHART_TYPES = [
  ['line', 'line', 'Courbe'],
  ['bars', 'bars', 'Histogramme'],
  ['donut', 'donut', 'Anneau'],
];
const homeChartType = () => S.settings.homeChart || 'line';
const thisPeriod = () => S.today.slice(0, 7);
const nextPeriod = (p) => {
  const [y, m] = p.split('-').map(Number);
  const n = addMonths({ y, m }, 1);
  return `${n.y}-${pad(n.m)}`;
};
const periodLabel = (p) => {
  const [y, m] = p.split('-').map(Number);
  return `${MONTHS_LONG[m - 1]} ${y}`;
};
const catLabel = (s) => (s.category === OTHER_CATEGORY ? 'Autres catégories' : categoryOf(s.category).label);

// Données des parties touchables, retrouvées au toucher grâce à data-hit.
const hitData = new Map();

function lineData(period, extend) {
  const from = `${period}-01`;
  const to = endOfMonthOf(extend ? nextPeriod(period) : period);
  const series = dailySeries(S.start, S.recs, S.ops, from, to, S.today);
  series.forEach((p) => hitData.set(`day:${p.date}`, p));
  return series;
}
const endOfMonthOf = (p) => {
  const [y, m] = p.split('-').map(Number);
  return `${p}-${pad(new Date(y, m, 0).getDate())}`;
};

function barsData(period, count) {
  const months = lastPeriods(period, count).map((p) => monthSummary(S.start, S.recs, S.ops, p, S.today));
  months.forEach((m) => hitData.set(`month:${m.period}`, m));
  return months;
}

function donutData(period, kind, keyPrefix) {
  const sum = monthSummary(S.start, S.recs, S.ops, period, S.today);
  const b = categoryBreakdown(sum.items, kind);
  b.slices.forEach((s, i) => hitData.set(`${keyPrefix}:${i}`, { slice: s, period, kind, total: b.total }));
  return b;
}

function legendHtml(b, keyPrefix, max = 99) {
  return `<ul class="legend">${b.slices.slice(0, max).map((s, i) => `
    <li><button type="button" data-hit="${keyPrefix}:${i}">
      <span class="swatch-dot" style="background:${sliceColor(s, i)}" aria-hidden="true"></span>
      <span class="legend__name">${esc(catLabel(s))}</span>
      <span class="money">${esc(formatEuro(s.amount))}</span>
      <span class="legend__pct">${Math.round(s.share * 100)} %</span>
    </button></li>`).join('')}</ul>`;
}

// ---------- Graphique simplifié de l'accueil ----------
function homeChartCard() {
  const t = homeChartType();
  if (t === 'none' || !hasData()) return '';
  const title = { line: 'Mon solde ce mois-ci', bars: 'Rentrées et dépenses', donut: 'Mes dépenses du mois' }[t];
  const keys = t === 'line'
    ? '<p class="keys"><span class="key"><i class="key--line"></i>réel</span><span class="key"><i class="key--dash"></i>prévu</span></p>'
    : t === 'bars'
      ? '<p class="keys"><span class="key"><i style="background:var(--success)"></i>rentrées</span><span class="key"><i style="background:var(--danger)"></i>dépenses</span></p>'
      : '';
  return `
    <div class="card home-chart" id="home-chart">
      <div class="chart-head">
        <h2>${title}</h2>
        <button type="button" class="btn btn--ghost btn--small" data-action="open-chart" data-type="${t}">${ICON('expand')} Agrandir</button>
      </div>
      ${keys}
      <div class="chart" id="chart-mini"></div>
    </div>`;
}

function drawHomeChart() {
  const card = $('#home-chart');
  if (!card) return;
  // Même hauteur que les cartes « Sur mon compte » / « Restera », pas plus.
  const h = Math.max($('#card-now').offsetHeight, $('#card-end').offsetHeight);
  card.style.height = `${h}px`;
  const box = $('#chart-mini');
  const t = homeChartType();
  if (t === 'line') {
    lineChart(box, lineData(thisPeriod(), false), { mini: true, today: S.today });
  } else if (t === 'bars') {
    barChart(box, barsData(thisPeriod(), 4), { mini: true, current: thisPeriod() });
  } else {
    const b = donutData(thisPeriod(), 'out', 'mini');
    if (!b.total) {
      box.innerHTML = '<p class="empty">Pas encore de dépense ce mois-ci.</p>';
      return;
    }
    box.innerHTML = `<div class="mini-donut"><div class="donut-box"></div>${legendHtml(b, 'mini', 3)}</div>`;
    donutChart($('.donut-box', box), b, { mini: true, keyPrefix: 'mini', label: catLabel });
  }
}

// ---------- Onglet Graphiques ----------
function renderCharts() {
  setHeader('Graphiques', 'Mon argent en images');
  const cur = thisPeriod();
  if (!S.chartMonth) S.chartMonth = cur;
  const period = S.chartMonth;
  const type = S.chartType;
  const extend = !!S.settings.forecastNext && period === cur;
  const onHome = homeChartType() === type;

  const titles = {
    line: ['Mon solde jour par jour', 'Touchez un jour pour voir le détail.'],
    bars: ['Rentrées et dépenses sur 6 mois', 'Touchez un mois pour voir le détail.'],
    donut: [S.chartKind === 'out' ? 'Où part mon argent' : 'D’où vient mon argent', 'Prévu compris. Touchez une part pour voir le détail.'],
  }[type];

  let keys = '';
  if (type === 'line') {
    keys = '<p class="keys"><span class="key"><i class="key--line"></i>réel</span><span class="key"><i class="key--dash"></i>prévu</span></p>';
  } else if (type === 'bars') {
    keys = `<p class="keys">
      <span class="key"><i style="background:var(--success)"></i>rentrées</span>
      <span class="key"><i style="background:var(--danger)"></i>dépenses</span>
      <span class="key"><i class="key--plan-in"></i><i class="key--plan-out"></i>hachuré = prévu</span></p>`;
  }

  $('#view-charts').innerHTML = `
    <div class="card stack">
      <fieldset><legend class="visually-hidden">Type de graphique</legend>
        <div class="segmented" style="grid-template-columns:repeat(3,1fr)">
          ${CHART_TYPES.map(([v, icon, label]) => `<label><input type="radio" name="chart-type" value="${v}" ${type === v ? 'checked' : ''}><span class="row" style="gap:6px;justify-content:center;flex-direction:column">${ICON(icon)}${label}</span></label>`).join('')}
        </div>
      </fieldset>
      <div class="month-nav">
        <button type="button" class="icon-btn" data-action="chart-prev" aria-label="${type === 'bars' ? 'Mois précédents' : 'Mois précédent'}">‹</button>
        <h2 aria-live="polite">${esc(periodLabel(period))}</h2>
        <button type="button" class="icon-btn" data-action="chart-next" aria-label="${type === 'bars' ? 'Mois suivants' : 'Mois suivant'}">›</button>
      </div>
    </div>

    <div class="card stack">
      <div class="chart-head"><h2>${titles[0]}</h2></div>
      <p class="chart-sub">${titles[1]}</p>
      ${type === 'donut' ? `
        <div class="segmented">
          <label><input type="radio" name="chart-kind" value="out" ${S.chartKind === 'out' ? 'checked' : ''}><span>Dépenses</span></label>
          <label><input type="radio" name="chart-kind" value="in" ${S.chartKind === 'in' ? 'checked' : ''}><span>Rentrées</span></label>
        </div>` : ''}
      ${keys}
      <div class="chart" id="chart-main"></div>
      ${type === 'donut' ? '<div id="chart-legend"></div>' : ''}
      ${type === 'line' && period === cur ? `
        <label class="check"><input type="checkbox" id="forecast-next" ${extend ? 'checked' : ''}>
          Prolonger la prévision jusqu'à fin ${esc(MONTHS_LONG[Number(nextPeriod(cur).slice(5)) - 1])}</label>` : ''}
      <details id="chart-table"><summary>Voir les chiffres en tableau</summary></details>
    </div>

    <div class="card stack">
      ${onHome
        ? '<p>✓ Ce graphique est affiché sur l’accueil.</p>'
        : `<button type="button" class="btn btn--secondary btn--block" data-action="chart-pin" data-type="${type}">Afficher ce graphique sur l’accueil</button>`}
    </div>`;

  $$('input[name="chart-type"]').forEach((r) => r.addEventListener('change', () => { S.chartType = r.value; render(); }));
  $$('input[name="chart-kind"]').forEach((r) => r.addEventListener('change', () => { S.chartKind = r.value; render(); }));
  $('#forecast-next')?.addEventListener('change', async (e) => { await setSetting('forecastNext', e.target.checked); render(); });

  const box = $('#chart-main');
  const table = $('#chart-table');
  if (type === 'line') {
    const series = lineData(period, extend);
    lineChart(box, series, { today: S.today });
    const rows = series.filter((p) => p.balance !== null && (p.items.length || p.date === S.today || p === series[series.length - 1]));
    table.insertAdjacentHTML('beforeend', `<table class="data"><thead><tr><th>Jour</th><th class="num">Solde le soir</th></tr></thead><tbody>
      ${rows.map((p) => `<tr><td>${esc(cap(formatDayShort(p.date)))}${p.forecast ? ' (prévu)' : ''}</td><td class="num">${esc(formatEuro(p.balance))}</td></tr>`).join('')}</tbody></table>`);
  } else if (type === 'bars') {
    const months = barsData(period, 6);
    barChart(box, months, { current: cur });
    table.insertAdjacentHTML('beforeend', `<table class="data"><thead><tr><th>Mois</th><th class="num">Rentrées</th><th class="num">Dépenses</th></tr></thead><tbody>
      ${months.map((m) => `<tr><td>${esc(cap(periodLabel(m.period)))}</td><td class="num">${esc(formatEuro(m.in + m.inPlanned))}</td><td class="num">${esc(formatEuro(m.out + m.outPlanned))}</td></tr>`).join('')}</tbody></table>`);
  } else {
    const b = donutData(period, S.chartKind, 'main');
    donutChart(box, b, { keyPrefix: 'main', label: catLabel, center: S.chartKind === 'out' ? 'de dépenses' : 'de rentrées' });
    $('#chart-legend').innerHTML = b.total ? legendHtml(b, 'main') : '';
    table.remove(); // la légende sert déjà de tableau (noms, montants, %)
  }
}

// ---------- Fenêtres de détails ----------
function detailRows(items) {
  if (!items.length) return '<p class="empty">Aucune opération.</p>';
  return `<ul class="list">${items.map((o) => `
    <li><div class="item">
      <span class="item__icon" aria-hidden="true">${categoryOf(o.category).icon}</span>
      <span class="item__main"><span class="item__name">${esc(o.name)}</span><br>
        <span class="item__meta">${esc(cap(formatDayShort(o.date)))}${o.planned || o.date > S.today ? ' <span class="tag">prévu</span>' : ''}</span></span>
      <span class="item__amount">${money(o.amount, o.kind)}</span>
    </div></li>`).join('')}</ul>`;
}

function showDetails(title, html) {
  return ask({ title, html: `<div class="stack" style="max-height:60vh;overflow-y:auto">${html}</div>`, buttons: [{ label: 'Fermer', value: true }] });
}

function onChartHit(key) {
  const data = hitData.get(key);
  if (!data) return;
  if (key.startsWith('day:')) {
    const p = data;
    return showDetails(cap(formatDayLong(p.date)), `
      <p>${p.forecast ? 'Solde prévu le soir' : 'Solde le soir'} : <strong class="money">${esc(formatEuro(p.balance))}</strong></p>
      ${detailRows(p.items)}`);
  }
  if (key.startsWith('month:')) {
    const m = data;
    const tin = m.in + m.inPlanned;
    const tout = m.out + m.outPlanned;
    const byCat = categoryBreakdown(m.items, 'out', 99).slices;
    return showDetails(cap(periodLabel(m.period)), `
      <div class="totals">
        <div><span>Rentrées</span>${money(tin, 'in')}${m.inPlanned ? `<span>dont ${esc(formatEuro(m.inPlanned))} prévus</span>` : ''}</div>
        <div><span>Dépenses</span>${money(tout, 'out')}${m.outPlanned ? `<span>dont ${esc(formatEuro(m.outPlanned))} prévues</span>` : ''}</div>
      </div>
      <p>Différence : <strong class="money">${esc(formatSigned(Math.abs(tin - tout), tin >= tout ? 'in' : 'out'))}</strong></p>
      ${byCat.length ? `<h3 style="font-size:1.05rem">Dépenses par catégorie</h3>
        <table class="data"><tbody>${byCat.map((s) => `<tr><td>${categoryOf(s.category).icon} ${esc(categoryOf(s.category).label)}</td><td class="num">${esc(formatEuro(s.amount))}</td></tr>`).join('')}</tbody></table>` : ''}
      <h3 style="font-size:1.05rem">Toutes les opérations</h3>
      ${detailRows(m.items)}`);
  }
  const { slice, period, total } = data;
  const name = catLabel(slice);
  const icon = slice.category === OTHER_CATEGORY ? '' : `${categoryOf(slice.category).icon} `;
  return showDetails(`${icon}${name}`, `
    <p>${esc(cap(periodLabel(period)))} : <strong class="money">${esc(formatEuro(slice.amount))}</strong>, soit ${Math.round(slice.share * 100)} % du total (${esc(formatEuro(total))}).</p>
    ${slice.groups ? `<p class="muted">Regroupe : ${slice.groups.map((g) => esc(categoryOf(g).label)).join(', ')}.</p>` : ''}
    ${detailRows([...slice.items].sort((a, b) => (a.date < b.date ? -1 : 1)))}`);
}

// ---------- Chaque mois ----------
function renderRecs() {
  setHeader('Chaque mois', 'Ce qui revient régulièrement');
  const { y, m } = parseISO(S.today);
  const thisMonth = `${y}-${pad(m)}`;
  const monthTotal = (kind) =>
    S.recs
      .filter((r) => r.kind === kind && !r.paused)
      .flatMap((r) => occurrences(r, `${thisMonth}-01`, `${thisMonth}-31`))
      .reduce((s, o) => s + o.amount, 0);
  const row = (r) => {
    const meta = [
      `le ${r.day === 1 ? '1er' : r.day}`,
      esc(monthsSummary(r.months)),
      r.end ? `jusqu'au ${esc(formatDate(r.end))}` : '',
    ].filter(Boolean).join(' · ') + (r.paused ? ' <span class="tag">⏸ en pause</span>' : '');
    return itemRow({
      action: 'edit-rec',
      attrs: `data-id="${esc(r.id)}"`,
      icon: categoryOf(r.category).icon,
      name: r.name,
      meta,
      amountHtml: money(r.amount, r.kind),
    });
  };
  const sorted = [...S.recs].sort((a, b) => a.day - b.day || a.name.localeCompare(b.name, 'fr'));
  const ins = sorted.filter((r) => r.kind === 'in');
  const outs = sorted.filter((r) => r.kind === 'out');

  $('#view-recs').innerHTML = S.recs.length
    ? `
    <div class="card">
      <h2>En ${esc(MONTHS_LONG[m - 1])}</h2>
      <div class="totals">
        <div><span>Rentrées prévues</span>${money(monthTotal('in'), 'in')}</div>
        <div><span>Dépenses prévues</span>${money(monthTotal('out'), 'out')}</div>
      </div>
    </div>
    <div class="card"><h2>Rentrées</h2>${ins.length ? `<ul class="list">${ins.map(row).join('')}</ul>` : '<p class="empty">Aucune rentrée régulière.</p>'}</div>
    <div class="card"><h2>Dépenses</h2>${outs.length ? `<ul class="list">${outs.map(row).join('')}</ul>` : '<p class="empty">Aucune dépense régulière.</p>'}</div>`
    : `<div class="card stack"><h2>Rien pour l'instant</h2>
       <p>Touchez « + Ajouter », puis choisissez « Tous les mois ».</p>
       <p class="muted">Exemple : granulés, cochez d'octobre à mai. Électricité sur 10 mois : cochez les 10 mois.</p></div>`;
}

// ---------- Historique ----------
function renderHistory() {
  setHeader('Historique', 'Toutes les opérations');
  if (!S.histMonth) S.histMonth = S.today.slice(0, 7);
  const [y, m] = S.histMonth.split('-').map(Number);
  const ops = S.ops
    .filter((o) => o.date.startsWith(S.histMonth))
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : a.name.localeCompare(b.name, 'fr')));
  const counted = ops.filter((o) => !o.skipped && o.date >= S.start.date);
  const tin = counted.filter((o) => o.kind === 'in').reduce((s, o) => s + o.amount, 0);
  const tout = counted.filter((o) => o.kind === 'out').reduce((s, o) => s + o.amount, 0);

  let html = '';
  let day = null;
  for (const o of ops) {
    if (o.date !== day) {
      if (day) html += '</ul>';
      day = o.date;
      html += `<h3 class="day-title">${esc(cap(formatDayLong(o.date)))}</h3><ul class="list">`;
    }
    html += opRow(o, { showDate: false });
  }
  if (day) html += '</ul>';
  const startHere = S.start.date.startsWith(S.histMonth)
    ? `<p class="muted">Solde de départ : <span class="money">${esc(formatEuro(S.start.amount))}</span> le ${esc(formatDate(S.start.date))}.</p>`
    : '';

  $('#view-history').innerHTML = `
    <div class="card">
      <div class="month-nav">
        <button type="button" class="icon-btn" data-action="hist-prev" aria-label="Mois précédent">‹</button>
        <h2 aria-live="polite">${esc(MONTHS_LONG[m - 1])} ${y}</h2>
        <button type="button" class="icon-btn" data-action="hist-next" aria-label="Mois suivant">›</button>
      </div>
      <div class="totals">
        <div><span>Rentrées</span>${money(tin, 'in')}</div>
        <div><span>Dépenses</span>${money(tout, 'out')}</div>
      </div>
    </div>
    <div class="card">
      ${startHere}
      ${html || '<p class="empty">Aucune opération ce mois-ci.</p>'}
    </div>`;
}

// ---------- Réglages ----------
function canShareFiles() {
  try {
    return !!(navigator.canShare && navigator.canShare({ files: [new File(['{}'], 'test.json', { type: 'application/json' })] }));
  } catch {
    return false;
  }
}

const isStandalone = () => window.matchMedia('(display-mode: standalone)').matches;

function renderSettings() {
  setHeader('Réglages', '');
  const t = getTheme();
  const pin = S.settings.pin;
  const seg = (name, options, current) => `
    <div class="segmented" style="grid-template-columns:repeat(${options.length},1fr)">
      ${options.map(([v, l]) => `<label><input type="radio" name="${name}" value="${v}" ${current === v ? 'checked' : ''}><span>${l}</span></label>`).join('')}
    </div>`;
  const last = S.settings.lastBackupAt;

  $('#view-settings').innerHTML = `
    <div class="card stack">
      <h2>Apparence</h2>
      <fieldset><legend>Style</legend>${seg('set-style', [['rose', '🌸 Rose fleurs'], ['classic', 'Classique']], t.style)}</fieldset>
      <fieldset><legend>Jour ou nuit</legend>${seg('set-mode', [['auto', 'Auto'], ['light', '☀️ Jour'], ['dark', '🌙 Nuit']], t.mode)}</fieldset>
      <p class="hint">« Auto » suit le réglage du téléphone.</p>
    </div>

    <div class="card stack">
      <h2>Graphique sur l'accueil</h2>
      <fieldset><legend class="visually-hidden">Graphique sur l'accueil</legend>
        <div class="segmented" style="grid-template-columns:repeat(2,1fr)">
          ${[['line', 'Courbe'], ['bars', 'Histogramme'], ['donut', 'Anneau'], ['none', 'Aucun']].map(([v, l]) => `<label><input type="radio" name="set-home-chart" value="${v}" ${homeChartType() === v ? 'checked' : ''}><span>${l}</span></label>`).join('')}
        </div>
      </fieldset>
      <p class="hint">Il s'affiche sous « Restera à la fin du mois ».</p>
    </div>

    <div class="card stack">
      <div class="row" style="justify-content:space-between"><h2 style="margin:0">💾 Sauvegarde</h2>
        <button type="button" class="icon-btn" data-action="help" data-section="help-save" aria-label="Aide sur la sauvegarde">?</button></div>
      <p>Dernière sauvegarde : <strong>${last ? esc(formatDate(todayISO(new Date(last)))) : 'jamais'}</strong></p>
      <button type="button" class="btn btn--primary btn--block" data-action="backup-save">💾 Sauvegarder sur le téléphone</button>
      ${canShareFiles() ? '<button type="button" class="btn btn--secondary btn--block" data-action="backup-share">📤 Envoyer (Drive, e-mail…)</button>' : ''}
      <button type="button" class="btn btn--secondary btn--block" data-action="backup-load">📂 Charger une sauvegarde</button>
      <input type="file" id="import-file" accept=".json,application/json,text/plain,application/octet-stream" hidden>
    </div>

    <div class="card stack">
      <h2>🔒 Code PIN</h2>
      <p>${pin ? 'Le code est activé. Il est demandé à l’ouverture et après 5 minutes sans utiliser l’appli.' : 'Pas de code pour l’instant. Un code à 4 chiffres évite que les enfants ouvrent l’appli par erreur.'}</p>
      ${pin
        ? `<button type="button" class="btn btn--secondary btn--block" data-action="pin-set">Changer le code</button>
           <button type="button" class="btn btn--secondary btn--block" data-action="pin-off">Retirer le code</button>`
        : '<button type="button" class="btn btn--primary btn--block" data-action="pin-set">Choisir un code</button>'}
    </div>

    <div class="card stack">
      <h2>Mon solde</h2>
      <p>Solde de départ : <span class="money">${esc(formatEuro(S.start.amount))}</span> le ${esc(formatDate(S.start.date))}.</p>
      <button type="button" class="btn btn--secondary btn--block" data-action="correct">${ICON('pencil')} Corriger mon solde</button>
      <p class="hint">Si le montant ne correspond plus à votre banque, corrigez-le ici.</p>
    </div>

    ${S.installPrompt && !isStandalone() ? `
    <div class="card stack">
      <h2>📲 Installer l'appli</h2>
      <p>Ajoute Mes Sous sur l'écran d'accueil, comme une vraie appli.</p>
      <button type="button" class="btn btn--primary btn--block" data-action="install">Installer</button>
    </div>` : ''}

    <div class="card stack">
      <h2>Aide</h2>
      <button type="button" class="btn btn--secondary btn--block" data-action="help">❓ Comment ça marche</button>
    </div>

    <div class="card stack">
      <h2>Tout effacer</h2>
      <p class="hint">Supprime toutes les données de Mes Sous sur ce téléphone. Faites une sauvegarde avant.</p>
      <button type="button" class="btn btn--danger btn--block" data-action="wipe">Tout effacer</button>
    </div>

    <p class="muted" style="text-align:center">Mes Sous ${APP_VERSION} · vos données restent sur ce téléphone.</p>`;

  $$('input[name="set-style"]').forEach((r) => r.addEventListener('change', () => { setTheme({ style: r.value }); }));
  $$('input[name="set-mode"]').forEach((r) => r.addEventListener('change', () => setTheme({ mode: r.value })));
  $('#import-file').addEventListener('change', onImportFile);
  $$('input[name="set-home-chart"]').forEach((r) => r.addEventListener('change', async () => {
    await setSetting('homeChart', r.value);
    toast('Accueil mis à jour ✓');
  }));
}

// =========================================================
// Formulaire Ajouter / Modifier
// =========================================================
function dayOptions(selected) {
  let h = '';
  for (let d = 1; d <= 31; d++) {
    const label = d === 1 ? 'le 1er' : d === 31 ? 'le 31 (dernier jour du mois)' : `le ${d}`;
    h += `<option value="${d}" ${d === selected ? 'selected' : ''}>${label}</option>`;
  }
  return h;
}

const catOptions = (selected) =>
  CATEGORIES.map((c) => `<option value="${c.id}" ${c.id === selected ? 'selected' : ''}>${c.icon} ${esc(c.label)}</option>`).join('');

/**
 * mode : 'new' | 'rec' (modifier une dépense régulière) | 'op' (modifier une opération)
 */
function openForm({ mode = 'new', rec = null, op = null } = {}) {
  const isNew = mode === 'new';
  const v = {
    kind: rec?.kind || op?.kind || 'out',
    name: rec?.name || op?.name || '',
    amount: rec ? centsToInput(rec.amount) : op ? centsToInput(op.amount) : '',
    freq: mode === 'rec' ? 'monthly' : 'once',
    date: op?.date || S.today,
    day: rec?.day || Math.min(parseISO(S.today).d, 31),
    months: rec?.months || Array(12).fill(true),
    start: rec?.start || '',
    end: rec?.end || '',
    category: rec?.category || op?.category || 'autre',
  };
  const title = isNew ? 'Ajouter' : mode === 'rec' ? 'Modifier (chaque mois)' : 'Modifier l’opération';
  const fromRec = op?.recId ? S.recs.find((r) => r.id === op.recId) : null;

  const body = `
    <form id="entry" class="stack" novalidate style="gap:22px">
      ${op?.recId ? `<p class="tip help" style="background:var(--surface-2);padding:12px;border-radius:14px">🔁 Cette opération vient de « ${esc(fromRec?.name || op.name)} » (chaque mois). Vous pouvez changer son montant ou sa date pour ce mois-ci seulement.</p>` : ''}
      <fieldset>
        <legend>C'est…</legend>
        <div class="segmented">
          <label><input type="radio" name="kind" value="out" ${v.kind === 'out' ? 'checked' : ''}><span>− Une dépense</span></label>
          <label><input type="radio" name="kind" value="in" ${v.kind === 'in' ? 'checked' : ''}><span>+ Une rentrée</span></label>
        </div>
      </fieldset>

      <div class="field">
        <label for="f-name">Nom</label>
        <input id="f-name" class="input" value="${esc(v.name)}" autocomplete="off" autocapitalize="sentences" enterkeyhint="next" placeholder="Ex. : Loyer, Granulés, CAF…" aria-describedby="f-sugg-label">
        <p class="hint" id="f-sugg-label">Touchez une proposition pour remplir plus vite.</p>
        <div class="suggest" id="f-sugg" role="group" aria-label="Propositions"></div>
        <p class="error" id="f-name-err" hidden></p>
      </div>

      <div class="field">
        <label for="f-amount">Montant</label>
        <div class="money-wrap"><input id="f-amount" class="input input--money" value="${esc(v.amount)}" inputmode="decimal" autocomplete="off" enterkeyhint="done" placeholder="0"></div>
        <p class="error" id="f-amount-err" hidden></p>
      </div>

      ${isNew ? `
      <fieldset>
        <legend>Combien de fois ?</legend>
        <div class="segmented">
          <label><input type="radio" name="freq" value="once" checked><span>Une seule fois</span></label>
          <label><input type="radio" name="freq" value="monthly"><span>Tous les mois</span></label>
        </div>
      </fieldset>` : ''}

      <div id="f-once" class="field" ${v.freq === 'once' ? '' : 'hidden'}>
        <label for="f-date">Date</label>
        <input type="date" id="f-date" class="input" value="${esc(v.date)}">
        <p class="error" id="f-date-err" hidden></p>
      </div>

      <div id="f-monthly" class="stack" style="gap:22px" ${v.freq === 'monthly' ? '' : 'hidden'}>
        <div class="field">
          <label for="f-day">Quel jour du mois ?</label>
          <select id="f-day" class="input">${dayOptions(v.day)}</select>
        </div>
        <fieldset>
          <legend>Quels mois ?</legend>
          <div class="row">
            <button type="button" class="btn btn--secondary btn--small" data-months="all">Toute l'année</button>
            <button type="button" class="btn btn--secondary btn--small" data-months="none">Aucun</button>
          </div>
          <div class="months">
            ${MONTHS_SHORT.map((mm, i) => `<label><input type="checkbox" name="month" value="${i}" ${v.months[i] ? 'checked' : ''} aria-label="${MONTHS_LONG[i]}"><span aria-hidden="true">${cap(mm)}</span></label>`).join('')}
          </div>
          <p class="hint" id="f-months-sum" aria-live="polite"></p>
          <p class="error" id="f-months-err" hidden></p>
        </fieldset>
        <div class="field">
          <label for="f-start" id="f-start-label">Premier prélèvement le</label>
          <input type="date" id="f-start" class="input" value="${esc(v.start)}">
          <p class="hint">Ce qui tombe avant cette date n'est pas compté.</p>
          <p class="error" id="f-start-err" hidden></p>
        </div>
        <details ${v.end ? 'open' : ''}>
          <summary>Plus d'options</summary>
          <div class="field">
            <label for="f-end">Dernier prélèvement (facultatif)</label>
            <input type="date" id="f-end" class="input" value="${esc(v.end)}">
            <p class="hint">Par exemple, la fin d'un crédit. Laissez vide si ça ne s'arrête pas.</p>
          </div>
        </details>
        ${mode === 'rec' ? `
        <div class="stack">
          <h3 style="font-size:1.1rem">Un mois coûte plus ou moins cher ?</h3>
          <p class="hint">Touchez un mois pour changer son montant seulement.</p>
          <ul class="list" id="f-overrides"></ul>
        </div>` : ''}
      </div>

      <div class="field">
        <label for="f-cat">Catégorie</label>
        <select id="f-cat" class="input">${catOptions(v.category)}</select>
      </div>

      ${mode === 'rec' ? `
      <div class="stack">
        <button type="button" class="btn btn--secondary btn--block" data-act="pause">${rec.paused ? '▶️ Reprendre' : '⏸ Mettre en pause'}</button>
        <button type="button" class="btn btn--danger btn--block" data-act="delete">🗑 Supprimer</button>
      </div>` : ''}
      ${mode === 'op' ? `
        <button type="button" class="btn btn--${op.skipped ? 'secondary' : 'danger'} btn--block" data-act="delete">${op.skipped ? '↩️ Rétablir cette opération' : '🗑 Supprimer'}</button>` : ''}
    </form>`;

  const d = sheet({
    title,
    body,
    foot: '<button type="submit" form="entry" class="btn btn--primary btn--block">✓ Enregistrer</button>',
  });
  bindClose(d);
  const q = (s) => d.querySelector(s);
  const form = q('#entry');
  let startTouched = !!v.start;

  const kind = () => form.querySelector('input[name="kind"]:checked').value;
  const freq = () => (isNew ? form.querySelector('input[name="freq"]:checked').value : v.freq);
  const months = () => $$('input[name="month"]', form).map((c) => c.checked);
  const recDraft = () => ({ day: +q('#f-day').value, months: months() });

  function showErr(id, msg) {
    const e = q(id);
    e.textContent = msg || '';
    e.hidden = !msg;
    const input = e.closest('.field')?.querySelector('.input');
    if (input) input.setAttribute('aria-invalid', msg ? 'true' : 'false');
  }

  function refreshMonthly() {
    q('#f-months-sum').textContent = monthsSummary(months());
    q('#f-start-label').textContent = kind() === 'in' ? 'Première rentrée le' : 'Premier prélèvement le';
    if (!startTouched) q('#f-start').value = nextOccurrenceISO(recDraft(), S.today) || '';
  }

  function refreshFreq() {
    const f = freq();
    q('#f-once').hidden = f !== 'once';
    q('#f-monthly').hidden = f !== 'monthly';
    if (f === 'monthly') refreshMonthly();
  }

  // Propositions pendant la frappe
  function refreshSuggest() {
    const list = suggest(q('#f-name').value, S.learned, kind());
    const box = q('#f-sugg');
    box.innerHTML = list
      .map((s, i) => `<button type="button" data-s="${i}">${categoryOf(s.category).icon} ${esc(s.name)}${Number.isInteger(s.amount) ? ` <span class="muted">${esc(formatEuro(s.amount))}</span>` : ''}</button>`)
      .join('');
    q('#f-sugg-label').hidden = !list.length;
    box.querySelectorAll('[data-s]').forEach((b) =>
      b.addEventListener('click', () => {
        const s = list[+b.dataset.s];
        q('#f-name').value = s.name;
        q('#f-cat').value = s.category;
        if (s.kind && s.kind !== kind()) form.querySelector(`input[name="kind"][value="${s.kind}"]`).checked = true;
        if (Number.isInteger(s.amount) && !q('#f-amount').value) q('#f-amount').value = centsToInput(s.amount);
        box.innerHTML = '';
        q('#f-sugg-label').hidden = true;
        showErr('#f-name-err', '');
        if (!q('#f-amount').value) q('#f-amount').focus();
      }),
    );
  }

  function refreshOverrides() {
    const ul = q('#f-overrides');
    if (!ul) return;
    const from = rec.start > S.today ? rec.start : S.today;
    const startYM = parseISO(from);
    const endYM = addMonths({ y: startYM.y, m: startYM.m }, 11);
    const to = `${endYM.y}-${pad(endYM.m)}-31`;
    const occ = occurrences({ ...rec, overrides: rec.overrides || {} }, from, to).slice(0, 12);
    ul.innerHTML = occ.length
      ? occ.map((o) => {
          const changed = Number.isInteger(rec.overrides?.[o.period]);
          const [yy, mm] = o.period.split('-').map(Number);
          return `<li><button type="button" class="item" data-period="${o.period}">
            <span class="item__main"><span class="item__name">${cap(MONTHS_LONG[mm - 1])} ${yy}</span>${changed ? ' <span class="tag">modifié</span>' : ''}</span>
            <span class="item__amount">${money(o.amount, rec.kind)}</span></button></li>`;
        }).join('')
      : '<li class="empty">Aucun mois à venir.</li>';
    ul.querySelectorAll('[data-period]').forEach((b) =>
      b.addEventListener('click', async () => {
        await editMonthAmount(rec, b.dataset.period);
        refreshOverrides();
      }),
    );
  }

  form.addEventListener('change', (e) => {
    if (e.target.name === 'freq') refreshFreq();
    if (e.target.name === 'month' || e.target.id === 'f-day') refreshMonthly();
    if (e.target.name === 'kind') { refreshSuggest(); if (freq() === 'monthly') refreshMonthly(); }
  });
  q('#f-start').addEventListener('input', () => (startTouched = true));
  q('#f-name').addEventListener('input', refreshSuggest);
  // Nom connu tapé en entier : on choisit la catégorie toute seule (si elle n'a pas été choisie).
  q('#f-name').addEventListener('change', () => {
    const exact = suggest(q('#f-name').value, S.learned, kind(), 1)[0];
    if (exact && normalize(exact.name) === normalize(q('#f-name').value) && q('#f-cat').value === 'autre') {
      q('#f-cat').value = exact.category;
    }
  });
  q('#f-name').addEventListener('focus', refreshSuggest);
  $$('[data-months]', form).forEach((b) =>
    b.addEventListener('click', () => {
      const on = b.dataset.months === 'all';
      $$('input[name="month"]', form).forEach((c) => (c.checked = on));
      refreshMonthly();
    }),
  );

  // Pause / supprimer
  form.querySelector('[data-act="pause"]')?.addEventListener('click', async () => {
    const updated = rec.paused
      ? { ...rec, paused: false, activeFrom: S.today }
      : { ...rec, paused: true };
    await saveRec(updated);
    await materialize();
    await closeDialog(d);
    render();
    toast(updated.paused ? '⏸ Mis en pause : plus rien ne sera retiré.' : '▶️ Repris à partir d’aujourd’hui.');
  });
  form.querySelector('[data-act="delete"]')?.addEventListener('click', async () => {
    if (mode === 'rec') {
      const ok = await confirmBox(`Supprimer « ${rec.name} » ?`, 'Il n’y aura plus de prélèvement. Les opérations déjà passées restent dans l’historique.', 'Supprimer', true);
      if (!ok) return;
      await db.remove('recurrences', rec.id);
      S.recs = S.recs.filter((r) => r.id !== rec.id);
    } else if (op.skipped) {
      await saveOp({ ...op, skipped: false });
    } else {
      const ok = await confirmBox('Supprimer cette opération ?', `« ${op.name} » ne sera plus comptée.`, 'Supprimer', true);
      if (!ok) return;
      if (op.recId) {
        // On garde une trace « annulée » pour qu'elle ne soit pas recréée automatiquement.
        await saveOp({ ...op, skipped: true });
      } else {
        await db.remove('operations', op.id);
        S.ops = S.ops.filter((o) => o.id !== op.id);
      }
    }
    await closeDialog(d);
    render();
    toast('C’est fait ✓');
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = q('#f-name').value.trim().replace(/\s+/g, ' ');
    const cents = parseEuro(q('#f-amount').value);
    let bad = null;
    showErr('#f-name-err', name ? '' : 'Écrivez un nom, par exemple « Loyer ».');
    if (!name) bad = bad || '#f-name';
    showErr('#f-amount-err', cents && cents > 0 ? '' : 'Écrivez un montant, par exemple 45 ou 45,90.');
    if (!(cents > 0)) bad = bad || '#f-amount';
    const category = q('#f-cat').value;
    const k = kind();

    if (freq() === 'monthly') {
      const ms = months();
      showErr('#f-months-err', ms.some(Boolean) ? '' : 'Cochez au moins un mois.');
      if (!ms.some(Boolean)) bad = bad || '#f-day';
      const start = q('#f-start').value;
      showErr('#f-start-err', isISODate(start) ? '' : 'Choisissez une date.');
      if (!isISODate(start)) bad = bad || '#f-start';
      const end = q('#f-end').value || null;
      if (bad) return q(bad).focus();
      const r = {
        ...(rec || { id: uid(), createdAt: Date.now(), paused: false, overrides: {} }),
        name, category, kind: k, amount: cents, day: +q('#f-day').value, months: ms, start,
        end: end && end >= start ? end : null,
      };
      await saveRec(r);
      await remember({ name, category, kind: k, amount: cents });
      await materialize();
    } else {
      const date = q('#f-date').value;
      let dateErr = isISODate(date) ? '' : 'Choisissez une date.';
      if (!dateErr && date < S.start.date) dateErr = `Cette date est avant votre solde de départ (${formatDate(S.start.date)}) : elle ne serait pas comptée.`;
      showErr('#f-date-err', dateErr);
      if (dateErr) bad = bad || '#f-date';
      if (bad) return q(bad).focus();
      const o = { ...(op || { id: uid(), createdAt: Date.now() }), name, category, kind: k, amount: cents, date };
      await saveOp(o);
      await remember({ name, category, kind: k, amount: cents });
    }
    db.askPersistence();
    await closeDialog(d);
    render();
    toast('Enregistré ✓');
  });

  openDialog(d);
  refreshFreq();
  refreshOverrides();
  if (isNew) setTimeout(() => q('#f-name').focus(), 50);
}

// ---------- Montant d'un seul mois ----------
async function askAmount(title, message, initial, allowNegative = false) {
  const id = 'amt-' + Math.random().toString(36).slice(2);
  const html = `
    <div class="field">
      <label for="${id}" class="visually-hidden">Montant</label>
      <div class="money-wrap"><input id="${id}" class="input input--money" inputmode="decimal" autocomplete="off" value="${esc(centsToInput(Math.abs(initial)))}"></div>
      ${allowNegative ? `<label class="check"><input type="checkbox" id="${id}-neg" ${initial < 0 ? 'checked' : ''}> Je suis à découvert (montant négatif)</label>` : ''}
      <p class="error" id="${id}-err" hidden></p>
    </div>`;
  while (true) {
    const p = ask({ title, message, html, buttons: [{ label: 'Valider', value: 'ok' }, { label: 'Annuler', value: null, style: 'secondary' }] });
    // on lit le champ avant fermeture
    const dlg = document.querySelector('#dialogs dialog:last-of-type');
    const input = dlg.querySelector(`#${CSS.escape(id)}`);
    let value = null;
    let neg = false;
    dlg.querySelectorAll('[data-i]').forEach((b) => b.addEventListener('click', () => {
      value = input.value;
      neg = !!dlg.querySelector(`#${CSS.escape(id)}-neg`)?.checked;
    }, { capture: true }));
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') dlg.querySelector('[data-i="0"]').click(); });
    setTimeout(() => { input.focus(); input.select(); }, 50);
    const r = await p;
    if (r !== 'ok') return null;
    const cents = parseEuro(value || '');
    if (cents !== null) return neg ? -cents : cents;
    await info('Montant non compris', 'Écrivez un montant, par exemple 45 ou 45,90.');
  }
}

async function editMonthAmount(rec, period) {
  const [y, m] = period.split('-').map(Number);
  const current = rec.overrides?.[period] ?? rec.amount;
  const cents = await askAmount(`${cap(MONTHS_LONG[m - 1])} ${y}`, `Montant de « ${rec.name} » pour ce mois seulement.`, current);
  if (cents === null) return;
  const overrides = { ...(rec.overrides || {}) };
  if (cents === rec.amount) delete overrides[period];
  else overrides[period] = cents;
  rec.overrides = overrides;
  await saveRec({ ...rec });
  toast('Montant du mois modifié ✓');
}

// ---------- Échéance prévue (pas encore passée) ----------
async function onPlanned(recId, period) {
  const rec = S.recs.find((r) => r.id === recId);
  if (!rec) return;
  const occ = occurrences(rec, `${period}-01`, `${period}-31`)[0];
  if (!occ) return;
  const choice = await ask({
    title: rec.name,
    message: `Prévu le ${formatDayLong(occ.date)} : ${formatSigned(occ.amount, rec.kind)}`,
    buttons: [
      { label: '✏️ Changer le montant de ce mois-ci', value: 'amount' },
      { label: rec.kind === 'in' ? '🚫 Pas de rentrée ce mois-ci' : '🚫 Pas à payer ce mois-ci', value: 'skip', style: 'secondary' },
      { label: rec.kind === 'in' ? '🔁 Modifier la rentrée de chaque mois' : '🔁 Modifier la dépense de chaque mois', value: 'edit', style: 'secondary' },
      { label: 'Fermer', value: null, style: 'ghost' },
    ],
  });
  if (choice === 'amount') {
    await editMonthAmount(rec, period);
    render();
  } else if (choice === 'skip') {
    await saveOp({
      id: occId(rec.id, period), recId: rec.id, period, date: occ.date, name: rec.name,
      category: rec.category, kind: rec.kind, amount: occ.amount, skipped: true,
    });
    render();
    toast('Ce mois-ci est annulé. Vous pouvez le rétablir depuis l’Historique.');
  } else if (choice === 'edit') {
    openForm({ mode: 'rec', rec });
  }
}

// ---------- Corriger le solde ----------
async function correctBalance() {
  const now = balanceOn(S.start, S.ops, S.today);
  const cents = await askAmount('Corriger mon solde', 'Combien avez-vous sur votre compte aujourd’hui (comme sur votre banque) ?', now, true);
  if (cents === null) return;
  const diff = cents - now;
  if (diff === 0) return toast('Le solde est déjà juste ✓');
  await saveOp({
    id: uid(), date: S.today, name: 'Correction du solde', category: 'autre',
    kind: diff > 0 ? 'in' : 'out', amount: Math.abs(diff), adjust: true, createdAt: Date.now(),
  });
  render();
  toast('Solde corrigé ✓');
}

// =========================================================
// Sauvegarde
// =========================================================
function backupPayload() {
  const today = todayISO();
  const obj = buildBackup(
    { start: S.start, recurrences: S.recs, operations: S.ops, learned: S.learned, theme: getTheme() },
    new Date().toISOString(),
  );
  return { name: backupFileName(today), text: JSON.stringify(obj, null, 2) };
}

async function markBackedUp() {
  await setSetting('lastBackupAt', Date.now());
  await setSetting('snoozeUntil', null);
}

async function backupSave() {
  const { name, text } = backupPayload();
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
  await markBackedUp();
  render();
  await info('Sauvegarde faite ✓', `Le fichier « ${name} » est dans le dossier Téléchargements du téléphone. Pour plus de sécurité, copiez-le aussi sur Google Drive (voir l’aide « ? »).`);
}

async function backupShare() {
  const { name, text } = backupPayload();
  const file = new File([text], name, { type: 'application/json' });
  try {
    await navigator.share({ files: [file], title: 'Sauvegarde Mes Sous' });
    await markBackedUp();
    render();
    toast('Sauvegarde envoyée ✓');
  } catch (e) {
    if (e && e.name === 'AbortError') return;
    await info('Envoi impossible', 'Utilisez plutôt « Sauvegarder sur le téléphone ».');
  }
}

async function onImportFile(e) {
  const file = e.target.files && e.target.files[0];
  e.target.value = '';
  if (!file) return;
  const res = parseBackupText(await file.text());
  if (!res.ok) return info('Impossible de charger ce fichier', res.reason);
  const s = res.summary;
  const when = s.exportedAt ? formatDate(todayISO(new Date(s.exportedAt))) : 'date inconnue';
  const ok = await confirmBox(
    'Remplacer mes données ?',
    `Sauvegarde du ${when} : ${s.recurrences} dépense(s) ou rentrée(s) de chaque mois et ${s.operations} opération(s). Vos données actuelles seront remplacées par celles du fichier.`,
    'Remplacer mes données',
    true,
  );
  if (!ok) return;
  const keep = {};
  for (const k of ['pin', 'firstUseAt']) if (S.settings[k] != null) keep[k] = S.settings[k];
  await db.replaceAll({
    settings: { ...keep, start: res.data.start, learned: res.data.learned, lastBackupAt: Date.now(), firstUseAt: keep.firstUseAt || Date.now() },
    recurrences: res.data.recurrences,
    operations: res.data.operations,
  });
  if (res.data.theme && res.data.theme.style) setTheme(res.data.theme);
  await load();
  await materialize();
  S.tab = 'home';
  render();
  toast('Sauvegarde chargée ✓');
}

// =========================================================
// Aide
// =========================================================
function openHelp(section) {
  const share = canShareFiles();
  const body = `
    <div class="help stack" style="gap:24px">
      <section class="card" id="help-basics">
        <h3>👋 L'essentiel</h3>
        <ol>
          <li><strong>Sur mon compte aujourd'hui</strong> : ce que vous avez maintenant.</li>
          <li><strong>Restera à la fin du mois</strong> : ce qu'il restera une fois tout payé et tout reçu.</li>
          <li>Touchez <strong>« + Ajouter »</strong> pour une dépense ou une rentrée. Choisissez <strong>« Tous les mois »</strong> pour ce qui revient, puis cochez les mois (exemple : granulés d'octobre à mai).</li>
          <li>Le jour prévu, l'appli <strong>retire toute seule</strong> les dépenses et ajoute les rentrées.</li>
          <li>Le chiffre ne correspond plus à la banque ? Touchez <strong>« Corriger le solde »</strong>.</li>
          <li>L'onglet <strong>Graphiques</strong> montre la courbe du solde, les rentrées et dépenses par mois, et la part de chaque dépense. Touchez un jour, un mois ou une part pour voir le détail.</li>
        </ol>
      </section>

      <section class="card" id="help-save">
        <h3>💾 Sauvegarder</h3>
        <ol>
          <li>Allez dans <strong>Réglages</strong> (en bas à droite).</li>
          <li>Touchez <strong>« Sauvegarder sur le téléphone »</strong>.</li>
          <li>C'est fini ! Un fichier <strong>mes-sous-sauvegarde-</strong>(date)<strong>.json</strong> est rangé dans <strong>Téléchargements</strong>.</li>
        </ol>
        <p class="tip">Chaque sauvegarde crée un <strong>nouveau fichier</strong> avec la date dans son nom. Les anciens ne sont jamais écrasés : si un fichier est abîmé, le précédent est toujours là. L'appli vous rappelle de sauvegarder <strong>tous les 3 mois</strong>.</p>
      </section>

      <section class="card" id="help-where">
        <h3>📁 Où est mon fichier ?</h3>
        <ol>
          <li>Ouvrez l'appli <strong>« Fichiers »</strong> du téléphone.</li>
          <li>Touchez <strong>« Téléchargements »</strong>.</li>
          <li>Vos sauvegardes commencent par <strong>mes-sous-sauvegarde</strong>. Vous pouvez supprimer les plus anciennes en gardant les 2 ou 3 dernières.</li>
        </ol>
      </section>

      <section class="card" id="help-drive">
        <h3>☁️ La mettre à l'abri sur Google Drive</h3>
        <p>Si le téléphone est perdu ou cassé, une copie sur Drive permet de tout retrouver.</p>
        <ol>
          ${share ? `<li>Dans <strong>Réglages</strong>, touchez <strong>« Envoyer (Drive, e-mail…) »</strong>, choisissez <strong>Drive</strong>, puis <strong>« Enregistrer »</strong>.</li><li>Ou bien :` : '<li>'} dans l'appli <strong>Fichiers</strong> → <strong>Téléchargements</strong>, appuyez longtemps sur le fichier, touchez <strong>« Partager »</strong> puis <strong>Drive</strong>.</li>
        </ol>
      </section>

      <section class="card" id="help-load">
        <h3>📂 Récupérer mes données</h3>
        <ol>
          <li>Dans <strong>Réglages</strong>, touchez <strong>« Charger une sauvegarde »</strong>.</li>
          <li>Choisissez le fichier le plus récent. S'il est sur Drive : touchez le menu <strong>☰</strong> en haut à gauche, puis <strong>Drive</strong>.</li>
          <li>Vérifiez la date affichée, puis touchez <strong>« Remplacer mes données »</strong>.</li>
        </ol>
        <p class="tip">Nouveau téléphone : installez l'appli, puis chargez la sauvegarde. Le code PIN n'est pas dans la sauvegarde : choisissez-en un nouveau dans Réglages.</p>
      </section>

      <section class="card" id="help-pin">
        <h3>🔒 Code PIN</h3>
        <p>Un code à 4 chiffres évite que les enfants ouvrent l'appli par erreur. Code oublié ? Touchez « Code oublié » et répondez à votre question secrète.</p>
      </section>

      <section class="card" id="help-install">
        <h3>📲 Installer l'appli</h3>
        <p>Dans Chrome, touchez <strong>⋮</strong> en haut à droite, puis <strong>« Ajouter à l'écran d'accueil »</strong> ou <strong>« Installer l'appli »</strong>. Ensuite, elle marche même sans Internet.</p>
      </section>
    </div>`;
  const d = sheet({ title: 'Aide', body });
  bindClose(d);
  openDialog(d);
  if (section) setTimeout(() => d.querySelector(`#${section}`)?.scrollIntoView({ block: 'start' }), 60);
}

// =========================================================
// Code PIN
// =========================================================
function openPinSetup({ forced = false } = {}) {
  const body = `
    <form id="pin-form" class="stack" novalidate style="gap:22px">
      <p>Choisissez 4 chiffres faciles à retenir pour vous, mais pas pour les enfants.</p>
      <div class="field">
        <label for="p1">Nouveau code (4 chiffres)</label>
        <input id="p1" class="input input--money" type="password" inputmode="numeric" maxlength="4" autocomplete="new-password" pattern="[0-9]*">
      </div>
      <div class="field">
        <label for="p2">Retapez le code</label>
        <input id="p2" class="input input--money" type="password" inputmode="numeric" maxlength="4" autocomplete="new-password" pattern="[0-9]*">
      </div>
      <div class="field">
        <label for="pq">Question secrète (si vous oubliez le code)</label>
        <select id="pq" class="input">
          ${QUESTIONS.map((x) => `<option>${esc(x)}</option>`).join('')}
          <option value="__custom">Écrire ma propre question…</option>
        </select>
        <input id="pq-custom" class="input" placeholder="Votre question" hidden>
      </div>
      <div class="field">
        <label for="pa">Réponse</label>
        <input id="pa" class="input" autocomplete="off">
        <p class="hint">Les majuscules et les accents ne comptent pas.</p>
      </div>
      <p class="error" id="pin-err" role="alert" hidden></p>
    </form>`;
  const d = sheet({
    title: forced ? 'Nouveau code' : 'Code PIN',
    body,
    foot: '<button type="submit" form="pin-form" class="btn btn--primary btn--block">✓ Enregistrer le code</button>',
  });
  bindClose(d);
  const q = (s) => d.querySelector(s);
  q('#pq').addEventListener('change', () => { q('#pq-custom').hidden = q('#pq').value !== '__custom'; });
  q('#pin-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const p1 = q('#p1').value;
    const p2 = q('#p2').value;
    const question = q('#pq').value === '__custom' ? q('#pq-custom').value.trim() : q('#pq').value;
    const answer = q('#pa').value.trim();
    const err = (m) => { q('#pin-err').textContent = m; q('#pin-err').hidden = false; };
    if (!isValidPin(p1)) return err('Le code doit faire exactement 4 chiffres.');
    if (p1 !== p2) return err('Les deux codes ne sont pas pareils.');
    if (!question) return err('Écrivez votre question.');
    if (!answer) return err('Écrivez la réponse à la question.');
    await setSetting('pin', await makePinRecord(p1, question, answer));
    await closeDialog(d);
    render();
    toast('Code enregistré ✓');
  });
  openDialog(d);
  setTimeout(() => q('#p1').focus(), 50);
}

function setInert(on) {
  ['.app-header', 'main', '.tabbar', '#fab', '#dialogs', '.skip'].forEach((s) => {
    const n = $(s);
    if (n) n.inert = on;
  });
}

function lock() {
  if (!S.settings.pin) return;
  S.locked = true;
  closeAllDialogs();
  setInert(true);
  const box = $('#lock');
  box.hidden = false;
  let code = '';
  box.innerHTML = `
    <img class="lock__logo" src="icons/icon.svg" alt="">
    <h2 id="lock-title">Entrez votre code</h2>
    <div class="pin-dots" aria-hidden="true"><span></span><span></span><span></span><span></span></div>
    <p class="error" id="lock-msg" role="alert" aria-live="assertive"></p>
    <div class="keypad" role="group" aria-labelledby="lock-title">
      ${[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => `<button type="button" data-k="${n}">${n}</button>`).join('')}
      <button type="button" class="key--text" data-k="forgot">Code oublié</button>
      <button type="button" data-k="0">0</button>
      <button type="button" class="key--text" data-k="del" aria-label="Effacer le dernier chiffre">⌫ Effacer</button>
    </div>
    <p class="visually-hidden" aria-live="polite" id="lock-count"></p>`;
  const dots = $$('.pin-dots span', box);
  const paint = () => {
    dots.forEach((s, i) => s.classList.toggle('on', i < code.length));
    $('#lock-count').textContent = `${code.length} chiffre${code.length > 1 ? 's' : ''} sur 4`;
  };
  const press = async (k) => {
    if (k === 'forgot') return showForgot();
    if (k === 'del') { code = code.slice(0, -1); return paint(); }
    if (code.length >= 4) return;
    code += k;
    paint();
    if (code.length === 4) {
      if (await checkPin(S.settings.pin, code)) return unlock();
      $('#lock-msg').textContent = 'Code incorrect. Réessayez.';
      const pd = $('.pin-dots', box);
      pd.classList.add('shake');
      setTimeout(() => pd.classList.remove('shake'), 400);
      code = '';
      setTimeout(paint, 300);
    }
  };
  box.onclick = (e) => {
    const b = e.target.closest('[data-k]');
    if (b) press(b.dataset.k);
  };
  box.onkeydown = null;
  window.onkeydown = (e) => {
    if (!S.locked || $('#forgot-form')) return;
    if (/^\d$/.test(e.key)) press(e.key);
    else if (e.key === 'Backspace') press('del');
  };
  paint();
  $('[data-k="1"]', box).focus();
}

function showForgot() {
  const box = $('#lock');
  box.innerHTML = `
    <form id="forgot-form" class="card stack" style="width:min(92vw,440px)" novalidate>
      <h2>Code oublié</h2>
      <div class="field">
        <label for="fa">${esc(S.settings.pin.question)}</label>
        <input id="fa" class="input" autocomplete="off">
      </div>
      <p class="error" id="fa-err" role="alert" hidden></p>
      <button type="submit" class="btn btn--primary btn--block">Valider</button>
      <button type="button" class="btn btn--secondary btn--block" id="fa-back">Retour</button>
    </form>`;
  $('#fa').focus();
  $('#fa-back').onclick = () => lock();
  $('#forgot-form').onsubmit = async (e) => {
    e.preventDefault();
    if (await checkAnswer(S.settings.pin, $('#fa').value)) {
      unlock();
      openPinSetup({ forced: true });
    } else {
      $('#fa-err').textContent = 'Ce n’est pas la bonne réponse.';
      $('#fa-err').hidden = false;
    }
  };
}

function unlock() {
  S.locked = false;
  const box = $('#lock');
  box.hidden = true;
  box.innerHTML = '';
  setInert(false);
  window.onkeydown = null;
}

// =========================================================
// Actions (délégation des clics)
// =========================================================
const actions = {
  add: () => openForm(),
  tab: (b) => go(b.dataset.tab),
  help: (b) => openHelp(b.dataset.section),
  correct: () => correctBalance(),
  'edit-op': (b) => {
    const op = S.ops.find((o) => o.id === b.dataset.id);
    if (op) openForm({ mode: 'op', op });
  },
  'edit-rec': (b) => {
    const rec = S.recs.find((r) => r.id === b.dataset.id);
    if (rec) openForm({ mode: 'rec', rec });
  },
  planned: (b) => onPlanned(b.dataset.rec, b.dataset.period),
  'open-chart': (b) => {
    S.chartType = b.dataset.type;
    S.chartMonth = thisPeriod();
    go('charts');
  },
  'chart-pin': async (b) => {
    await setSetting('homeChart', b.dataset.type);
    render();
    toast('Ce graphique est maintenant sur l’accueil ✓');
  },
  'chart-prev': () => {
    const [y, m] = S.chartMonth.split('-').map(Number);
    const p = addMonths({ y, m }, -1);
    S.chartMonth = `${p.y}-${pad(p.m)}`;
    render();
  },
  'chart-next': () => {
    const [y, m] = S.chartMonth.split('-').map(Number);
    const p = addMonths({ y, m }, 1);
    S.chartMonth = `${p.y}-${pad(p.m)}`;
    render();
  },
  'hist-prev': () => {
    const [y, m] = S.histMonth.split('-').map(Number);
    const p = addMonths({ y, m }, -1);
    S.histMonth = `${p.y}-${pad(p.m)}`;
    render();
  },
  'hist-next': () => {
    const [y, m] = S.histMonth.split('-').map(Number);
    const p = addMonths({ y, m }, 1);
    S.histMonth = `${p.y}-${pad(p.m)}`;
    render();
  },
  'backup-save': () => backupSave(),
  'backup-share': () => backupShare(),
  'backup-load': () => $('#import-file').click(),
  'backup-snooze': async () => {
    await setSetting('snoozeUntil', snoozeUntilFrom());
    render();
    toast('D’accord, je vous le rappellerai dans une semaine.');
  },
  'pin-set': () => openPinSetup(),
  'pin-off': async () => {
    if (!(await confirmBox('Retirer le code ?', 'L’appli s’ouvrira sans code.', 'Retirer le code'))) return;
    delete S.settings.pin;
    await db.removeSetting('pin');
    render();
    toast('Code retiré');
  },
  install: async () => {
    const p = S.installPrompt;
    if (!p) return;
    S.installPrompt = null;
    await p.prompt();
    render();
  },
  wipe: async () => {
    if (!(await confirmBox('Tout effacer ?', 'Toutes vos dépenses, rentrées et votre solde seront supprimés de ce téléphone.', 'Oui, tout effacer', true))) return;
    if (!(await confirmBox('Vraiment sûre ?', 'Cette action ne peut pas être annulée. Sans sauvegarde, les données sont perdues.', 'Effacer définitivement', true))) return;
    await db.wipeAll();
    location.reload();
  },
};

document.addEventListener('click', (e) => {
  const tabBtn = e.target.closest('.tabbar [data-tab]');
  if (tabBtn) return go(tabBtn.dataset.tab);
  const hit = e.target.closest('[data-hit]');
  if (hit) return onChartHit(hit.dataset.hit);
  const b = e.target.closest('[data-action]');
  if (b && actions[b.dataset.action]) actions[b.dataset.action](b);
});

// Parties de graphique au clavier : Entrée ou Espace = toucher.
document.addEventListener('keydown', (e) => {
  if ((e.key === 'Enter' || e.key === ' ') && e.target.matches?.('svg [data-hit]')) {
    e.preventDefault();
    onChartHit(e.target.dataset.hit);
  }
});

// Rotation de l'écran / taille de fenêtre : on redessine les graphiques.
let resizeTimer = null;
let lastWidth = window.innerWidth;
window.addEventListener('resize', () => {
  if (window.innerWidth === lastWidth) return; // le clavier qui s'ouvre ne compte pas
  lastWidth = window.innerWidth;
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => {
    if (S.start && !S.locked && (S.tab === 'home' || S.tab === 'charts')) render();
  }, 200);
});

// =========================================================
// Démarrage
// =========================================================
document.addEventListener('visibilitychange', async () => {
  if (document.hidden) {
    S.hiddenAt = Date.now();
    return;
  }
  if (S.settings.pin && !S.locked && S.hiddenAt && Date.now() - S.hiddenAt > LOCK_AFTER_MS) lock();
  if (todayISO() !== S.today) {
    await materialize();
    render();
  }
});

window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  S.installPrompt = e;
  if (S.tab === 'settings' && S.start) render();
});
window.addEventListener('appinstalled', () => {
  S.installPrompt = null;
  toast('Appli installée ✓');
});

async function boot() {
  applyTheme();
  try {
    await load();
    await materialize();
  } catch (err) {
    console.error(err);
    $('#view-home').innerHTML = '<div class="card"><h2>Oups</h2><p>Impossible d’ouvrir les données sur ce téléphone. Fermez l’appli et rouvrez-la.</p></div>';
    return;
  }
  render();
  if (S.settings.pin) lock();
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js').catch((e) => console.warn('Service worker', e));
  }
}

boot();
