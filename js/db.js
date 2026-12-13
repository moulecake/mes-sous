// Stockage local dans IndexedDB. Tout est préfixé "mes-sous" :
// une autre appli du même site (moulecake.github.io) ne peut pas entrer en collision.

export const DB_NAME = 'mes-sous';
export const THEME_KEY = 'mes-sous-theme'; // seule clé localStorage, lue avant l'affichage
const VERSION = 1;
const STORES = ['settings', 'recurrences', 'operations'];

let dbPromise = null;

function open() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('settings')) db.createObjectStore('settings', { keyPath: 'key' });
      if (!db.objectStoreNames.contains('recurrences')) db.createObjectStore('recurrences', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('operations')) {
        db.createObjectStore('operations', { keyPath: 'id' }).createIndex('date', 'date');
      }
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => db.close();
      resolve(db);
    };
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error('Base de données bloquée'));
  });
  return dbPromise;
}

function done(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error('Transaction annulée'));
  });
}

function request(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function getAll(store) {
  const db = await open();
  return request(db.transaction(store).objectStore(store).getAll());
}

export async function put(store, value) {
  const db = await open();
  const tx = db.transaction(store, 'readwrite');
  tx.objectStore(store).put(value);
  return done(tx);
}

export async function putMany(store, values) {
  if (!values.length) return;
  const db = await open();
  const tx = db.transaction(store, 'readwrite');
  const s = tx.objectStore(store);
  values.forEach((v) => s.put(v));
  return done(tx);
}

export async function remove(store, key) {
  const db = await open();
  const tx = db.transaction(store, 'readwrite');
  tx.objectStore(store).delete(key);
  return done(tx);
}

export async function getSettings() {
  const rows = await getAll('settings');
  return Object.fromEntries(rows.map((r) => [r.key, r.value]));
}

export const setSetting = (key, value) => put('settings', { key, value });
export const removeSetting = (key) => remove('settings', key);

/**
 * Remplace toutes les données en une seule transaction : si quelque chose échoue,
 * rien n'est modifié. Les réglages à conserver (ex. le PIN) sont passés dans `settings`.
 */
export async function replaceAll({ settings, recurrences, operations }) {
  const db = await open();
  const tx = db.transaction(STORES, 'readwrite');
  STORES.forEach((s) => tx.objectStore(s).clear());
  Object.entries(settings).forEach(([key, value]) => tx.objectStore('settings').put({ key, value }));
  recurrences.forEach((r) => tx.objectStore('recurrences').put(r));
  operations.forEach((o) => tx.objectStore('operations').put(o));
  return done(tx);
}

/** Efface uniquement la base de cette appli et sa clé de thème. */
export async function wipeAll() {
  if (dbPromise) {
    (await dbPromise).close();
    dbPromise = null;
  }
  await new Promise((resolve, reject) => {
    const req = indexedDB.deleteDatabase(DB_NAME);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
    req.onblocked = () => resolve();
  });
  localStorage.removeItem(THEME_KEY);
}

export async function askPersistence() {
  try {
    if (navigator.storage && navigator.storage.persist && !(await navigator.storage.persisted())) {
      await navigator.storage.persist();
    }
  } catch {
    /* pas grave */
  }
}
