// Vérifie les contrastes WCAG AA des 4 palettes définies dans css/app.css.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../css/app.css', import.meta.url), 'utf8');

function palettes() {
  const out = {};
  for (const m of css.matchAll(/:root\[data-theme="([\w-]+)"\]\s*\{([^}]*)\}/g)) {
    const vars = {};
    for (const v of m[2].matchAll(/--([\w-]+):\s*(#[0-9a-fA-F]{6})/g)) vars[v[1]] = v[2];
    out[m[1]] = vars;
  }
  return out;
}

const lin = (c) => {
  c /= 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};
const lum = (hex) => {
  const n = parseInt(hex.slice(1), 16);
  return 0.2126 * lin((n >> 16) & 255) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255);
};
const ratio = (a, b) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};

// [premier plan, fond, minimum]
const TEXT = 4.5;
const UI = 3;
const PAIRS = [
  ['text', 'bg', TEXT], ['text', 'surface', TEXT], ['text', 'surface-2', TEXT],
  ['text-muted', 'bg', TEXT], ['text-muted', 'surface', TEXT], ['text-muted', 'surface-2', TEXT],
  ['primary-text', 'bg', TEXT], ['primary-text', 'surface', TEXT], ['primary-text', 'surface-2', TEXT],
  ['on-primary', 'primary', TEXT], ['on-chip-on', 'chip-on', TEXT],
  ['danger', 'bg', TEXT], ['danger', 'surface', TEXT], ['danger', 'surface-2', TEXT],
  ['success', 'bg', TEXT], ['success', 'surface', TEXT], ['success', 'surface-2', TEXT],
  ['on-warn', 'warn-bg', TEXT],
  ['bg', 'text', TEXT], // message temporaire (toast) : couleurs inversées
  ['border-strong', 'surface', UI], ['border-strong', 'bg', UI],
  ['focus', 'bg', UI], ['focus', 'surface', UI],
  ['primary', 'bg', UI], ['primary', 'surface', UI],
  ['chip-on', 'surface', UI],
];

const P = palettes();

test('les 4 palettes existent', () => {
  assert.deepEqual(Object.keys(P).sort(), ['classic-dark', 'classic-light', 'rose-dark', 'rose-light']);
});

for (const [name, vars] of Object.entries(P)) {
  test(`contrastes WCAG AA : ${name}`, () => {
    const fails = [];
    for (const [fg, bg, min] of PAIRS) {
      assert.ok(vars[fg] && vars[bg], `${name} : variable manquante ${fg} ou ${bg}`);
      const r = ratio(vars[fg], vars[bg]);
      if (r < min) fails.push(`${fg} sur ${bg} = ${r.toFixed(2)} (min ${min})`);
    }
    assert.deepEqual(fails, []);
  });
}
