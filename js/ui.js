// Petits outils d'interface : échappement, fenêtres, messages.
// Les fenêtres s'empilent dans l'historique du navigateur :
// le bouton « retour » d'Android ferme la fenêtre au lieu de quitter l'appli.

export const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export function el(html) {
  const t = document.createElement('template');
  t.innerHTML = html.trim();
  return t.content.firstElementChild;
}

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

const stack = [];

window.addEventListener('popstate', () => {
  const d = stack.pop();
  if (d) finish(d);
});

function finish(d) {
  d.close();
  d.remove();
  const cb = d._onClose;
  d._onClose = null;
  if (cb) cb(d._result);
  const r = d._resolveClosed;
  if (r) r();
}

/** Ouvre une fenêtre <dialog>. onClose(result) est appelé à la fermeture. */
export function openDialog(d, onClose) {
  d._onClose = onClose;
  document.getElementById('dialogs').append(d);
  d.addEventListener('cancel', (e) => {
    e.preventDefault();
    closeDialog(d);
  });
  d.showModal();
  stack.push(d);
  history.pushState({ msDialog: stack.length }, '');
  const first = d.querySelector('[autofocus]');
  if (first) first.focus();
  return d;
}

/** Ferme la fenêtre (et attend qu'elle soit vraiment fermée). */
export function closeDialog(d, result) {
  if (result !== undefined) d._result = result;
  return new Promise((resolve) => {
    if (!d.isConnected) return resolve();
    d._resolveClosed = resolve;
    if (stack[stack.length - 1] === d) {
      history.back();
    } else {
      const i = stack.indexOf(d);
      if (i >= 0) stack.splice(i, 1);
      finish(d);
    }
  });
}

export const dialogOpen = () => stack.length > 0;

export function closeAllDialogs() {
  while (stack.length) finish(stack.pop());
}

/** Fenêtre plein écran avec en-tête « Fermer », contenu et pied (boutons). */
export function sheet({ title, body, foot = '' }) {
  const id = 'dlg-' + Math.random().toString(36).slice(2);
  return el(`
    <dialog class="sheet" aria-labelledby="${id}">
      <div class="sheet__head">
        <button type="button" class="btn btn--ghost" data-close>✕ Fermer</button>
        <h2 id="${id}">${esc(title)}</h2>
      </div>
      <div class="sheet__body">${body}</div>
      ${foot ? `<div class="sheet__foot">${foot}</div>` : ''}
    </dialog>`);
}

export function bindClose(d) {
  d.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', () => closeDialog(d)));
}

/**
 * Petite fenêtre de question. buttons : [{label, value, style}] — le premier est le choix principal.
 * Renvoie la valeur choisie (ou null si fermée).
 */
export function ask({ title, message = '', html = '', buttons }) {
  return new Promise((resolve) => {
    const id = 'dlg-' + Math.random().toString(36).slice(2);
    const d = el(`
      <dialog class="alert" aria-labelledby="${id}">
        <h2 id="${id}">${esc(title)}</h2>
        ${message ? `<p>${esc(message)}</p>` : ''}${html}
        <div class="alert__buttons">
          ${buttons.map((b, i) => `<button type="button" class="btn btn--block btn--${b.style || (i === 0 ? 'primary' : 'secondary')}" data-i="${i}">${esc(b.label)}</button>`).join('')}
        </div>
      </dialog>`);
    d.querySelectorAll('[data-i]').forEach((b) =>
      b.addEventListener('click', () => closeDialog(d, buttons[+b.dataset.i].value)),
    );
    d._result = null;
    openDialog(d, (r) => resolve(r ?? null));
  });
}

export const confirmBox = (title, message, okLabel = 'Oui', danger = false) =>
  ask({
    title,
    message,
    buttons: [
      { label: okLabel, value: true, style: danger ? 'danger' : 'primary' },
      { label: 'Annuler', value: false, style: 'secondary' },
    ],
  }).then((v) => v === true);

export const info = (title, message) => ask({ title, message, buttons: [{ label: "D'accord", value: true }] });

let toastTimer = null;
export function toast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 2600);
}
