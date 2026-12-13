// Catégories et propositions pendant la frappe (comme la saisie semi-automatique d'Excel).

export const CATEGORIES = [
  { id: 'logement', label: 'Logement', icon: '🏠' },
  { id: 'energie', label: 'Énergie, chauffage', icon: '💡' },
  { id: 'eau', label: 'Eau', icon: '💧' },
  { id: 'telecom', label: 'Téléphone, Internet', icon: '📱' },
  { id: 'assurance', label: 'Assurances', icon: '🛡️' },
  { id: 'sante', label: 'Santé', icon: '🩺' },
  { id: 'courses', label: 'Courses', icon: '🛒' },
  { id: 'transport', label: 'Voiture, transport', icon: '🚗' },
  { id: 'enfants', label: 'Enfants, école', icon: '🧒' },
  { id: 'loisirs', label: 'Loisirs, cadeaux', icon: '🎁' },
  { id: 'impots', label: 'Impôts, taxes', icon: '🧾' },
  { id: 'credit', label: 'Crédit', icon: '🏦' },
  { id: 'revenus', label: 'Revenus', icon: '💶' },
  { id: 'autre', label: 'Autre', icon: '📦' },
];

export const categoryOf = (id) => CATEGORIES.find((c) => c.id === id) || CATEGORIES[CATEGORIES.length - 1];

const D = (name, category, kind = 'out') => ({ name, category, kind });

export const DICTIONARY = [
  D('Loyer', 'logement'), D('Crédit maison', 'credit'), D('Charges', 'logement'),
  D('Électricité', 'energie'), D('Gaz', 'energie'), D('Granulés', 'energie'), D('Fioul', 'energie'), D('Bois', 'energie'),
  D('Eau', 'eau'),
  D('Téléphone', 'telecom'), D('Internet', 'telecom'), D('Box internet', 'telecom'), D('Forfait portable', 'telecom'),
  D('Assurance habitation', 'assurance'), D('Assurance voiture', 'assurance'), D('Mutuelle', 'sante'),
  D('Pharmacie', 'sante'), D('Médecin', 'sante'),
  D('Courses', 'courses'), D('Boulangerie', 'courses'),
  D('Essence', 'transport'), D('Entretien voiture', 'transport'), D('Crédit voiture', 'credit'),
  D('Cantine', 'enfants'), D('Garderie', 'enfants'), D('Nounou', 'enfants'), D('Fournitures scolaires', 'enfants'),
  D('Cadeau', 'loisirs'), D('Coiffeur', 'loisirs'), D('Abonnement', 'loisirs'), D('Vêtements', 'autre'),
  D('Taxe foncière', 'impots'), D("Taxe d'habitation", 'impots'), D('Impôts', 'impots'), D('Ordures ménagères', 'impots'),
  D('Salaire', 'revenus', 'in'), D('CAF', 'revenus', 'in'), D('Rente', 'revenus', 'in'), D('Pension', 'revenus', 'in'),
  D('Allocations', 'revenus', 'in'), D('Prime', 'revenus', 'in'), D('Remboursement', 'revenus', 'in'),
];

/** minuscules, sans accents, espaces simplifiés */
export function normalize(s) {
  return String(s || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function score(name, q) {
  const n = normalize(name);
  if (n === q) return 4;
  if (n.startsWith(q)) return 3;
  if (n.split(/[\s'-]/).some((w) => w.startsWith(q))) return 2;
  return 0;
}

/**
 * @param query texte tapé
 * @param learned objet { cléNormalisée: {name, category, kind, amount, count} }
 * @param kind 'out' | 'in' : les propositions du bon sens passent en premier
 * @returns jusqu'à `max` propositions {name, category, kind, amount?}
 */
export function suggest(query, learned = {}, kind = 'out', max = 5) {
  const q = normalize(query);
  const mine = Object.values(learned);
  const seen = new Set();
  const out = [];
  const push = (item) => {
    const k = normalize(item.name);
    if (seen.has(k)) return;
    seen.add(k);
    out.push(item);
  };

  if (!q) {
    // Rien de tapé : ses noms les plus utilisés de ce sens.
    mine
      .filter((m) => m.kind === kind)
      .sort((a, b) => b.count - a.count)
      .slice(0, max)
      .forEach(push);
    return out;
  }

  const rank = (list, bonus) =>
    list
      .map((it) => ({ it, s: score(it.name, q) }))
      .filter((x) => x.s > 0)
      .map((x) => ({ ...x, s: x.s * 10 + bonus + (x.it.kind === kind ? 5 : 0) + Math.min(x.it.count || 0, 4) }));

  [...rank(mine, 3), ...rank(DICTIONARY, 0)]
    .sort((a, b) => b.s - a.s || a.it.name.localeCompare(b.it.name, 'fr'))
    .forEach((x) => push(x.it));

  return out.slice(0, max);
}

/** Mémorise un nom saisi pour le proposer la prochaine fois. Renvoie un nouvel objet. */
export function learn(learned, { name, category, kind, amount }) {
  const k = normalize(name);
  if (!k) return learned;
  const prev = learned[k];
  return { ...learned, [k]: { name: name.trim(), category, kind, amount, count: (prev?.count || 0) + 1 } };
}
