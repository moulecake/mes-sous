// Logique pure du compte : aucune dépendance au navigateur (testée avec node --test).
// Montants en centimes (entiers). Dates en texte local 'AAAA-MM-JJ'.

export const pad = (n) => String(n).padStart(2, '0');

export function toISO(d) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function todayISO(now = new Date()) {
  return toISO(now);
}

export function parseISO(s) {
  const [y, m, d] = s.split('-').map(Number);
  return { y, m, d };
}

export function isISODate(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const { y, m, d } = parseISO(s);
  return m >= 1 && m <= 12 && d >= 1 && d <= daysInMonth(y, m);
}

/** m de 1 à 12 */
export function daysInMonth(y, m) {
  return new Date(y, m, 0).getDate();
}

export function addDaysISO(iso, n) {
  const { y, m, d } = parseISO(iso);
  return toISO(new Date(y, m - 1, d + n));
}

export function addMonths({ y, m }, n) {
  const t = y * 12 + (m - 1) + n;
  return { y: Math.floor(t / 12), m: (t % 12) + 1 };
}

const maxISO = (...a) => a.filter(Boolean).reduce((x, y) => (y > x ? y : x));
const minISO = (...a) => a.filter(Boolean).reduce((x, y) => (y < x ? y : x));

export const periodOf = (iso) => iso.slice(0, 7);

export function endOfMonthISO(iso) {
  const { y, m } = parseISO(iso);
  return `${y}-${pad(m)}-${pad(daysInMonth(y, m))}`;
}

/** Date d'échéance d'un mois donné : le 31 devient le dernier jour des mois courts. */
export function occurrenceISO(rec, y, m) {
  const d = Math.min(rec.day, daysInMonth(y, m));
  return `${y}-${pad(m)}-${pad(d)}`;
}

export function amountFor(rec, period) {
  const o = rec.overrides && rec.overrides[period];
  return Number.isInteger(o) ? o : rec.amount;
}

export const occId = (recId, period) => `r:${recId}:${period}`;

/**
 * Échéances d'une récurrence entre deux dates incluses.
 * Respecte : mois cochés, date de début, reprise après pause (activeFrom), date de fin.
 * Ne regarde pas `paused` : c'est à l'appelant de décider.
 */
export function occurrences(rec, fromISO, toISO_) {
  const out = [];
  const lower = maxISO(fromISO, rec.start, rec.activeFrom);
  const upper = rec.end ? minISO(toISO_, rec.end) : toISO_;
  if (!lower || !upper || lower > upper) return out;
  const a = parseISO(lower);
  const b = parseISO(upper);
  let ym = { y: a.y, m: a.m };
  while (ym.y * 12 + ym.m <= b.y * 12 + b.m) {
    if (rec.months[ym.m - 1]) {
      const iso = occurrenceISO(rec, ym.y, ym.m);
      if (iso >= lower && iso <= upper) {
        const period = `${ym.y}-${pad(ym.m)}`;
        out.push({ date: iso, period, amount: amountFor(rec, period) });
      }
    }
    ym = addMonths(ym, 1);
  }
  return out;
}

/** Prochaine échéance strictement après `afterISO` (sans tenir compte de start). */
export function nextOccurrenceISO(rec, afterISO) {
  if (!rec.months.some(Boolean)) return null;
  const a = parseISO(afterISO);
  let ym = { y: a.y, m: a.m };
  for (let i = 0; i < 25; i++) {
    if (rec.months[ym.m - 1]) {
      const iso = occurrenceISO(rec, ym.y, ym.m);
      if (iso > afterISO) return iso;
    }
    ym = addMonths(ym, 1);
  }
  return null;
}

function opFromOccurrence(r, o) {
  return {
    id: occId(r.id, o.period),
    recId: r.id,
    period: o.period,
    date: o.date,
    name: r.name,
    category: r.category,
    kind: r.kind,
    amount: o.amount,
  };
}

/**
 * Opérations à créer automatiquement (échéances arrivées à date et pas encore créées).
 * `fromISO` : date du solde de départ ; ce qui tombe avant est déjà compris dans ce solde.
 */
export function dueOperations(recs, existingIds, today, fromISO = null) {
  const ops = [];
  for (const r of recs) {
    if (r.paused) continue;
    for (const o of occurrences(r, fromISO || r.start, today)) {
      const op = opFromOccurrence(r, o);
      if (!existingIds.has(op.id)) ops.push(op);
    }
  }
  return ops;
}

export const signed = (op) => (op.kind === 'in' ? op.amount : -op.amount);

/** Solde à une date : solde de départ + opérations entre la date de départ et `iso` incluses. */
export function balanceOn(start, ops, iso) {
  if (!start) return 0;
  let b = start.amount;
  for (const op of ops) {
    if (op.skipped) continue;
    if (op.date >= start.date && op.date <= iso) b += signed(op);
  }
  return b;
}

const byDateThenName = (a, b) =>
  a.date < b.date ? -1 : a.date > b.date ? 1 : a.name.localeCompare(b.name, 'fr');

/** Ce qui va arriver après aujourd'hui, jusqu'à `untilISO` inclus. */
export function upcoming(recs, ops, today, untilISO) {
  const ids = new Set(ops.map((o) => o.id));
  const list = [];
  for (const op of ops) {
    if (!op.skipped && op.date > today && op.date <= untilISO) list.push({ ...op, planned: false });
  }
  const tomorrow = addDaysISO(today, 1);
  for (const r of recs) {
    if (r.paused) continue;
    for (const o of occurrences(r, tomorrow, untilISO)) {
      const op = opFromOccurrence(r, o);
      if (!ids.has(op.id)) list.push({ ...op, planned: true });
    }
  }
  return list.sort(byDateThenName);
}

/** Les deux grands chiffres de l'accueil. */
export function projection(start, recs, ops, today) {
  const endISO = endOfMonthISO(today);
  const items = upcoming(recs, ops, today, endISO);
  const now = balanceOn(start, ops, today);
  let toPay = 0;
  let toReceive = 0;
  for (const u of items) {
    if (u.kind === 'in') toReceive += u.amount;
    else toPay += u.amount;
  }
  return { now, endOfMonth: now + toReceive - toPay, toPay, toReceive, endISO, items };
}

// ---------- Format des montants ----------

const euro = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' });

export function formatEuro(cents) {
  // Intl met des espaces insécables fines : on garde des espaces insécables simples, plus lisibles.
  return euro.format(cents / 100).replace(/ /g, ' ');
}

export function formatSigned(cents, kind) {
  return (kind === 'in' ? '+ ' : '− ') + formatEuro(cents);
}

/** "12,50" / "12.5" / "1 200" / "1200 €" -> centimes. null si invalide. */
export function parseEuro(s) {
  if (typeof s !== 'string') return null;
  const t = s.replace(/[\s  €]/g, '').replace(',', '.');
  if (!/^\d+(\.\d{0,2})?$/.test(t)) return null;
  return Math.round(parseFloat(t) * 100);
}

/** Pour pré-remplir un champ : 1250 -> "12,50" ; 1200 -> "12" */
export function centsToInput(cents) {
  if (!Number.isInteger(cents)) return '';
  const e = Math.floor(cents / 100);
  const c = cents % 100;
  return c === 0 ? String(e) : `${e},${pad(c)}`;
}

// ---------- Mois ----------

export const MONTHS_SHORT = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
export const MONTHS_LONG = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];

/** Résumé lisible des mois cochés : "Toute l'année", "d'oct. à mai", "janv., avr., juil." */
export function monthsSummary(months) {
  const n = months.filter(Boolean).length;
  if (n === 12) return "Toute l'année";
  if (n === 0) return 'Aucun mois';
  if (n === 1) return `en ${MONTHS_LONG[months.indexOf(true)]}`;
  const starts = [];
  for (let i = 0; i < 12; i++) if (months[i] && !months[(i + 11) % 12]) starts.push(i);
  if (starts.length === 1) {
    const s = starts[0];
    let e = s;
    while (months[(e + 1) % 12]) e = (e + 1) % 12;
    const de = /^[aeiou]/.test(MONTHS_SHORT[s]) ? "d'" : 'de ';
    return `${de}${MONTHS_SHORT[s]} à ${MONTHS_SHORT[e]} (${n} mois)`;
  }
  return months.map((v, i) => (v ? MONTHS_SHORT[i] : null)).filter(Boolean).join(', ');
}

const dayFmt = new Intl.DateTimeFormat('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' });
const longFmt = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const dmyFmt = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });

const isoToDate = (iso) => {
  const { y, m, d } = parseISO(iso);
  return new Date(y, m - 1, d);
};
export const formatDayShort = (iso) => dayFmt.format(isoToDate(iso));
export const formatDayLong = (iso) => longFmt.format(isoToDate(iso));
export const formatDate = (iso) => dmyFmt.format(isoToDate(iso));
