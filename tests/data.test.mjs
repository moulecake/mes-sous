import test from 'node:test';
import assert from 'node:assert/strict';
import { buildBackup, parseBackupText, validateBackup, needsBackupReminder, backupFileName } from '../js/backup.js';
import { suggest, learn, normalize } from '../js/suggest.js';
import { makePinRecord, checkPin, checkAnswer } from '../js/pin.js';

const sample = () => ({
  start: { date: '2026-12-01', amount: -2500 },
  recurrences: [{
    id: 'r1', name: 'Granulés', category: 'energie', kind: 'out', amount: 9000, day: 10,
    months: [true, true, true, true, true, false, false, false, false, true, true, true],
    start: '2026-12-10', end: null, paused: false, overrides: { '2027-01': 12000 },
  }],
  operations: [{ id: 'o1', name: 'Courses', category: 'courses', kind: 'out', amount: 4590, date: '2026-12-02' }],
  learned: { courses: { name: 'Courses', category: 'courses', kind: 'out', amount: 4590, count: 1 } },
  theme: { style: 'rose', mode: 'auto' },
});

test('aller-retour sauvegarde → chargement identique', () => {
  const b = buildBackup(sample(), '2026-12-13T10:00:00.000Z');
  const res = parseBackupText(JSON.stringify(b));
  assert.equal(res.ok, true);
  assert.deepEqual(res.data, sample());
  assert.deepEqual(res.summary, { exportedAt: '2026-12-13T10:00:00.000Z', recurrences: 1, operations: 1 });
  assert.equal(b.pin, undefined, 'le PIN ne doit pas être dans la sauvegarde');
});

test('fichiers refusés avec un message clair', () => {
  assert.equal(parseBackupText('pas du json').ok, false);
  assert.match(validateBackup({ app: 'autre' }).reason, /Mes Sous/);
  const b = buildBackup(sample(), 'x');
  assert.equal(validateBackup({ ...b, version: 99 }).ok, false);
  assert.equal(validateBackup({ ...b, operations: [{ id: 'z', name: 'A', kind: 'out', amount: 1.5, date: '2026-12-01' }] }).ok, false);
  assert.equal(validateBackup({ ...b, recurrences: [{ ...b.recurrences[0], months: [true] }] }).ok, false);
  assert.equal(validateBackup({ ...b, operations: [...b.operations, b.operations[0]] }).ok, false);
});

test('rappel trimestriel', () => {
  const DAY = 86400000;
  const now = Date.UTC(2026, 11, 13);
  assert.equal(needsBackupReminder({ hasData: false, firstUseAt: now - 100 * DAY }, now), false);
  assert.equal(needsBackupReminder({ hasData: true, firstUseAt: now - 3 * DAY }, now), false);
  assert.equal(needsBackupReminder({ hasData: true, firstUseAt: now - 8 * DAY }, now), true);
  assert.equal(needsBackupReminder({ hasData: true, lastBackupAt: now - 89 * DAY }, now), false);
  assert.equal(needsBackupReminder({ hasData: true, lastBackupAt: now - 91 * DAY }, now), true);
  assert.equal(needsBackupReminder({ hasData: true, lastBackupAt: now - 91 * DAY, snoozeUntil: now + DAY }, now), false);
  assert.equal(backupFileName('2026-12-13'), 'mes-sous-sauvegarde-2026-12-13.json');
});

test('propositions pendant la frappe', () => {
  assert.equal(normalize('  ÉlecTRICITÉ '), 'electricite');
  assert.equal(suggest('gr')[0].name, 'Granulés');
  assert.equal(suggest('elec')[0].name, 'Électricité');
  assert.equal(suggest('hab')[0].name, 'Assurance habitation');
  assert.equal(suggest('ca', {}, 'in')[0].name, 'CAF');
  let learned = learn({}, { name: 'Granulés Leclerc', category: 'energie', kind: 'out', amount: 7990 });
  learned = learn(learned, { name: 'Granulés Leclerc', category: 'energie', kind: 'out', amount: 8200 });
  const s = suggest('gra', learned);
  assert.equal(s[0].name, 'Granulés Leclerc');
  assert.equal(s[0].amount, 8200);
  assert.ok(s.some((x) => x.name === 'Granulés'));
  assert.deepEqual(suggest('', learned).map((x) => x.name), ['Granulés Leclerc']);
  assert.equal(suggest('zzz').length, 0);
});

test('PIN et question secrète', async () => {
  const rec = await makePinRecord('1234', 'Ville ?', 'Saint-Étienne');
  assert.ok(!JSON.stringify(rec).includes('1234'));
  assert.equal(await checkPin(rec, '1234'), true);
  assert.equal(await checkPin(rec, '4321'), false);
  assert.equal(await checkAnswer(rec, '  saint etienne '), true);
  assert.equal(await checkAnswer(rec, 'SAINT-ÉTIENNE'), true);
  assert.equal(await checkAnswer(rec, 'Lyon'), false);
});
