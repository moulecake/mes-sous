// Sauvegarde : fichier JSON complet, et vérification avant chargement.

import { isISODate } from './calc.js';

export const APP_ID = 'mes-sous';
export const BACKUP_VERSION = 1;
export const REMIND_AFTER_DAYS = 90; // tous les trimestres
export const FIRST_REMIND_DAYS = 7;
export const SNOOZE_DAYS = 7;

export function backupFileName(todayISO) {
  return `mes-sous-sauvegarde-${todayISO}.json`;
}

/** Le PIN n'est pas mis dans le fichier : sur un nouveau téléphone, on en choisit un nouveau. */
export function buildBackup({ start, recurrences, operations, learned, theme }, nowISODateTime) {
  return {
    app: APP_ID,
    version: BACKUP_VERSION,
    exportedAt: nowISODateTime,
    start,
    recurrences,
    operations,
    learned: learned || {},
    theme: theme || null,
  };
}

const isInt = Number.isInteger;
const isStr = (s) => typeof s === 'string' && s.length > 0;

function checkRec(r) {
  return (
    r && isStr(r.id) && isStr(r.name) && (r.kind === 'in' || r.kind === 'out') &&
    isInt(r.amount) && r.amount >= 0 && isInt(r.day) && r.day >= 1 && r.day <= 31 &&
    Array.isArray(r.months) && r.months.length === 12 && r.months.every((m) => typeof m === 'boolean') &&
    isISODate(r.start) && (r.end == null || isISODate(r.end)) &&
    (r.activeFrom == null || isISODate(r.activeFrom)) &&
    (r.overrides == null || (typeof r.overrides === 'object' && Object.values(r.overrides).every(isInt)))
  );
}

function checkOp(o) {
  return (
    o && isStr(o.id) && isStr(o.name) && (o.kind === 'in' || o.kind === 'out') &&
    isInt(o.amount) && o.amount >= 0 && isISODate(o.date)
  );
}

/**
 * @returns {{ok:true, data, summary} | {ok:false, reason:string}}
 */
export function validateBackup(obj) {
  if (!obj || typeof obj !== 'object') return { ok: false, reason: "Ce fichier n'est pas une sauvegarde." };
  if (obj.app !== APP_ID) return { ok: false, reason: "Ce fichier ne vient pas de l'appli Mes Sous." };
  if (!isInt(obj.version) || obj.version > BACKUP_VERSION)
    return { ok: false, reason: "Cette sauvegarde vient d'une version plus récente de l'appli." };
  if (obj.start != null && !(isISODate(obj.start.date) && isInt(obj.start.amount)))
    return { ok: false, reason: 'Le solde de départ est abîmé dans ce fichier.' };
  if (!Array.isArray(obj.recurrences) || !obj.recurrences.every(checkRec))
    return { ok: false, reason: 'La liste des dépenses régulières est abîmée dans ce fichier.' };
  if (!Array.isArray(obj.operations) || !obj.operations.every(checkOp))
    return { ok: false, reason: 'La liste des opérations est abîmée dans ce fichier.' };
  const ids = new Set();
  for (const x of [...obj.recurrences, ...obj.operations]) {
    if (ids.has(x.id)) return { ok: false, reason: 'Ce fichier contient des doublons.' };
    ids.add(x.id);
  }
  const data = {
    start: obj.start || null,
    recurrences: obj.recurrences,
    operations: obj.operations,
    learned: obj.learned && typeof obj.learned === 'object' ? obj.learned : {},
    theme: obj.theme || null,
  };
  return {
    ok: true,
    data,
    summary: {
      exportedAt: obj.exportedAt || null,
      recurrences: obj.recurrences.length,
      operations: obj.operations.filter((o) => !o.skipped).length,
    },
  };
}

export function parseBackupText(text) {
  try {
    return validateBackup(JSON.parse(text));
  } catch {
    return { ok: false, reason: "Ce fichier n'est pas une sauvegarde lisible." };
  }
}

const DAY = 86400000;

/** Faut-il afficher le rappel de sauvegarde ? */
export function needsBackupReminder({ lastBackupAt, firstUseAt, snoozeUntil, hasData }, now = Date.now()) {
  if (!hasData) return false;
  if (snoozeUntil && now < snoozeUntil) return false;
  if (lastBackupAt) return now - lastBackupAt >= REMIND_AFTER_DAYS * DAY;
  return !!firstUseAt && now - firstUseAt >= FIRST_REMIND_DAYS * DAY;
}

export const snoozeUntilFrom = (now = Date.now()) => now + SNOOZE_DAYS * DAY;
