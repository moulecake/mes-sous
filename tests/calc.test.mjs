import test from 'node:test';
import assert from 'node:assert/strict';
import {
  occurrences, dueOperations, balanceOn, projection, upcoming, parseEuro, formatEuro,
  centsToInput, monthsSummary, nextOccurrenceISO, daysInMonth, addDaysISO, isISODate, occId,
} from '../js/calc.js';

const ALL = Array(12).fill(true);
const monthsOf = (...nums) => Array.from({ length: 12 }, (_, i) => nums.includes(i + 1));
const GRANULES = monthsOf(10, 11, 12, 1, 2, 3, 4, 5);

const rec = (over = {}) => ({
  id: 'x', name: 'Test', category: 'autre', kind: 'out', amount: 1000, day: 5,
  months: ALL, start: '2026-01-01', end: null, paused: false, overrides: {}, ...over,
});

test('jour 31 devient le dernier jour des mois courts', () => {
  const r = rec({ day: 31 });
  const occ = occurrences(r, '2026-01-01', '2026-04-30').map((o) => o.date);
  assert.deepEqual(occ, ['2026-01-31', '2026-02-28', '2026-03-31', '2026-04-30']);
  assert.equal(occurrences(rec({ day: 30 }), '2028-02-01', '2028-02-29')[0].date, '2028-02-29');
});

test('granulés : seulement d’octobre à mai', () => {
  const r = rec({ months: GRANULES, start: '2026-01-01' });
  const periods = occurrences(r, '2026-01-01', '2026-12-31').map((o) => o.period);
  assert.deepEqual(periods, ['2026-01', '2026-02', '2026-03', '2026-04', '2026-05', '2026-10', '2026-11', '2026-12']);
});

test('date de début, date de fin et reprise après pause', () => {
  const r = rec({ start: '2026-03-05', end: '2026-06-04', activeFrom: '2026-04-10' });
  assert.deepEqual(occurrences(r, '2026-01-01', '2026-12-31').map((o) => o.date), ['2026-05-05']);
});

test('montant modifié pour un seul mois', () => {
  const r = rec({ overrides: { '2026-02': 4321 } });
  const occ = occurrences(r, '2026-01-01', '2026-03-31');
  assert.deepEqual(occ.map((o) => o.amount), [1000, 4321, 1000]);
});

test('déduction automatique sans doublon, rien pendant la pause', () => {
  const r = rec({ start: '2026-01-05' });
  const first = dueOperations([r], new Set(), '2026-03-04');
  assert.deepEqual(first.map((o) => o.id), [occId('x', '2026-01'), occId('x', '2026-02')]);
  const again = dueOperations([r], new Set(first.map((o) => o.id)), '2026-03-05');
  assert.deepEqual(again.map((o) => o.period), ['2026-03']);
  assert.equal(dueOperations([{ ...r, paused: true }], new Set(), '2026-12-31').length, 0);
  // rien avant la date du solde de départ (déjà compris dedans)
  assert.deepEqual(dueOperations([r], new Set(), '2026-03-05', '2026-02-10').map((o) => o.period), ['2026-03']);
});

test('solde : départ + rentrées − dépenses, ignore le futur, l’avant-départ et les sautées', () => {
  const start = { date: '2026-12-01', amount: 100000 };
  const ops = [
    { id: 'a', date: '2026-11-30', kind: 'out', amount: 999 },
    { id: 'b', date: '2026-12-01', kind: 'out', amount: 50000 },
    { id: 'c', date: '2026-12-05', kind: 'in', amount: 20000 },
    { id: 'd', date: '2026-12-06', kind: 'out', amount: 7000, skipped: true },
    { id: 'e', date: '2026-12-20', kind: 'out', amount: 3000 },
  ];
  assert.equal(balanceOn(start, ops, '2026-12-13'), 70000);
  assert.equal(balanceOn(null, ops, '2026-12-13'), 0);
});

test('fin de mois : inclut échéances à venir et opérations futures, une seule fois', () => {
  const start = { date: '2026-12-01', amount: 100000 };
  const loyer = rec({ id: 'loyer', day: 28, amount: 60000, start: '2026-12-01' });
  const caf = rec({ id: 'caf', day: 20, amount: 15000, kind: 'in', start: '2026-12-01' });
  const ops = [{ id: 'f', name: 'Cadeau', date: '2026-12-24', kind: 'out', amount: 5000 }];
  const p = projection(start, [loyer, caf], ops, '2026-12-13');
  assert.equal(p.now, 100000);
  assert.equal(p.toPay, 65000);
  assert.equal(p.toReceive, 15000);
  assert.equal(p.endOfMonth, 50000);
  assert.equal(p.endISO, '2026-12-31');
  // une échéance sautée (« pas ce mois-ci ») n'est plus prévue
  const skipped = [...ops, { id: occId('loyer', '2026-12'), date: '2026-12-28', kind: 'out', amount: 60000, skipped: true, name: 'Loyer' }];
  assert.equal(projection(start, [loyer, caf], skipped, '2026-12-13').toPay, 5000);
});

test('à venir triés par date', () => {
  const a = rec({ id: 'a', name: 'B', day: 20, start: '2026-12-01' });
  const b = rec({ id: 'b', name: 'A', day: 15, start: '2026-12-01' });
  const list = upcoming([a, b], [], '2026-12-13', '2027-01-31');
  assert.deepEqual(list.map((o) => o.date), ['2026-12-15', '2026-12-20', '2027-01-15', '2027-01-20']);
});

test('prochaine échéance pour pré-remplir le premier prélèvement', () => {
  assert.equal(nextOccurrenceISO(rec({ day: 25 }), '2026-12-13'), '2026-12-25');
  assert.equal(nextOccurrenceISO(rec({ day: 5 }), '2026-12-13'), '2027-01-05');
  assert.equal(nextOccurrenceISO(rec({ day: 5, months: monthsOf(6) }), '2026-12-13'), '2027-06-05');
  assert.equal(nextOccurrenceISO(rec({ months: monthsOf() }), '2026-12-13'), null);
});

test('saisie des montants', () => {
  assert.equal(parseEuro('12,50'), 1250);
  assert.equal(parseEuro('12.5'), 1250);
  assert.equal(parseEuro(' 1 200 € '), 120000);
  assert.equal(parseEuro('0,29'), 29);
  assert.equal(parseEuro('abc'), null);
  assert.equal(parseEuro('-5'), null);
  assert.equal(parseEuro('1,234'), null);
  assert.equal(centsToInput(1250), '12,50');
  assert.equal(centsToInput(1200), '12');
  assert.equal(formatEuro(123456), '1 234,56 €');
});

test('résumé des mois', () => {
  assert.equal(monthsSummary(ALL), "Toute l'année");
  assert.equal(monthsSummary(GRANULES), "d'oct. à mai (8 mois)");
  assert.equal(monthsSummary(monthsOf(1, 2, 3, 4, 5, 6, 9, 10, 11, 12)), 'de sept. à juin (10 mois)');
  assert.equal(monthsSummary(monthsOf(3)), 'en mars');
  assert.equal(monthsSummary(monthsOf(1, 4, 7)), 'janv., avr., juil.');
});

test('dates utilitaires', () => {
  assert.equal(daysInMonth(2028, 2), 29);
  assert.equal(addDaysISO('2026-12-31', 1), '2027-01-01');
  assert.ok(isISODate('2026-02-28'));
  assert.ok(!isISODate('2026-02-30'));
  assert.ok(!isISODate('hier'));
});
