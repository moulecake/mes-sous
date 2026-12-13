import test from 'node:test';
import assert from 'node:assert/strict';
import { dailySeries, monthSummary, lastPeriods, categoryBreakdown, niceTicks } from '../js/charts-data.js';

const ALL = Array(12).fill(true);
const rec = (o) => ({ id: 'r', name: 'R', category: 'logement', kind: 'out', amount: 1000, day: 5, months: ALL, start: '2026-01-01', paused: false, overrides: {}, ...o });
const start = { date: '2026-12-03', amount: 100000 };
const ops = [
  { id: 'a', name: 'Avant', kind: 'out', amount: 500, date: '2026-12-01', category: 'courses' },
  { id: 'b', name: 'Courses', kind: 'out', amount: 2000, date: '2026-12-05', category: 'courses' },
  { id: 'c', name: 'Salaire', kind: 'in', amount: 150000, date: '2026-12-10', category: 'revenus' },
  { id: 'd', name: 'Annulé', kind: 'out', amount: 9999, date: '2026-12-11', category: 'autre', skipped: true },
  { id: 'e', name: 'Cadeau', kind: 'out', amount: 3000, date: '2026-12-24', category: 'loisirs' },
];
const loyer = rec({ id: 'loyer', name: 'Loyer', day: 28, amount: 60000, start: '2026-12-01' });

test('courbe : réel jusqu’à aujourd’hui puis prévision', () => {
  const s = dailySeries(start, [loyer], ops, '2026-12-01', '2027-01-31', '2026-12-13');
  const at = (d) => s.find((p) => p.date === d);
  assert.equal(at('2026-12-01').balance, null, 'avant le solde de départ : pas de point');
  assert.equal(at('2026-12-03').balance, 100000);
  assert.equal(at('2026-12-05').balance, 98000);
  assert.equal(at('2026-12-13').balance, 248000);
  assert.equal(at('2026-12-13').forecast, false);
  assert.equal(at('2026-12-14').forecast, true);
  assert.equal(at('2026-12-24').balance, 245000);
  assert.equal(at('2026-12-28').balance, 185000);
  assert.equal(at('2027-01-28').balance, 125000);
  assert.equal(at('2027-01-28').items[0].name, 'Loyer');
  assert.equal(s.length, 62);
});

test('résumé du mois : réalisé + prévu, sans les annulés ni l’avant-départ', () => {
  const m = monthSummary(start, [loyer], ops, '2026-12', '2026-12-13');
  assert.deepEqual([m.in, m.out, m.inPlanned, m.outPlanned], [150000, 2000, 0, 63000]);
  assert.equal(m.items.length, 4);
  const past = monthSummary(start, [loyer], ops, '2026-11', '2026-12-13');
  assert.deepEqual([past.in, past.out, past.items.length], [0, 0, 0]);
  const next = monthSummary(start, [loyer], ops, '2027-01', '2026-12-13');
  assert.deepEqual([next.out, next.outPlanned], [0, 60000]);
});

test('six derniers mois', () => {
  assert.deepEqual(lastPeriods('2027-02', 4), ['2026-11', '2026-12', '2027-01', '2027-02']);
});

test('anneau : parts par catégorie, regroupement au-delà de 5', () => {
  const items = ['logement', 'energie', 'eau', 'courses', 'transport', 'sante', 'loisirs'].map((c, i) => ({ kind: 'out', category: c, amount: (7 - i) * 100 }));
  items.push({ kind: 'in', category: 'revenus', amount: 99999 });
  const b = categoryBreakdown(items);
  assert.equal(b.total, 2800);
  assert.equal(b.slices.length, 6);
  assert.equal(b.slices[0].category, 'logement');
  assert.equal(b.slices[5].category, '__other');
  assert.equal(b.slices[5].amount, 300);
  assert.deepEqual(b.slices[5].groups, ['sante', 'loisirs']);
  assert.ok(Math.abs(b.slices.reduce((s, x) => s + x.share, 0) - 1) < 1e-9);
  assert.equal(categoryBreakdown([], 'out').slices.length, 0);
});

test('graduations rondes', () => {
  assert.deepEqual(niceTicks(0, 95000, 4), [0, 25000, 50000, 75000, 100000]);
  assert.deepEqual(niceTicks(-12000, 30000, 4), [-20000, 0, 20000, 40000]);
  assert.ok(niceTicks(50000, 50000).length >= 2);
});
