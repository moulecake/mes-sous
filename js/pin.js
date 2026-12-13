// Code PIN : on ne garde jamais le code ni la réponse en clair, seulement une empreinte (PBKDF2).
// C'est une barrière contre les ouvertures par erreur, pas un chiffrement des données.

import { normalize } from './suggest.js';

const ITERATIONS = 150000;

const toB64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));
const fromB64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

export function newSalt() {
  return toB64(crypto.getRandomValues(new Uint8Array(16)));
}

export async function digest(secret, saltB64) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: fromB64(saltB64), iterations: ITERATIONS },
    key,
    256,
  );
  return toB64(bits);
}

// Ni majuscules, ni accents, ni espaces, ni tirets : « Saint Étienne » = « saint-etienne ».
export const normalizeAnswer = (s) => normalize(s).replace(/[^a-z0-9]/g, '');

export const isValidPin = (p) => /^\d{4}$/.test(p);

/** Construit l'objet stocké. */
export async function makePinRecord(pin, question, answer) {
  const salt = newSalt();
  const answerSalt = newSalt();
  return {
    salt,
    hash: await digest(pin, salt),
    question,
    answerSalt,
    answerHash: await digest(normalizeAnswer(answer), answerSalt),
  };
}

export async function checkPin(record, pin) {
  return !!record && (await digest(pin, record.salt)) === record.hash;
}

export async function checkAnswer(record, answer) {
  return !!record && (await digest(normalizeAnswer(answer), record.answerSalt)) === record.answerHash;
}

export const QUESTIONS = [
  'Le prénom de votre premier animal ?',
  'Votre ville de naissance ?',
  'Le nom de jeune fille de votre mère ?',
  'Votre plat préféré ?',
  'Le prénom de votre meilleure amie d’enfance ?',
];
