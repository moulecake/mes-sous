# Mes Sous

Petite appli (PWA) pour suivre son compte bancaire sur un téléphone Android :
- dépenses et rentrées de chaque mois, avec choix des mois (granulés d'octobre à mai, électricité sur 10 mois…) ;
- dépenses ponctuelles ;
- déduction automatique le jour prévu ;
- solde du jour et solde de fin de mois.

Tout reste sur le téléphone, sans compte ni serveur. L'appli marche sans Internet une fois installée.

Adresse : https://moulecake.github.io/mes-sous/

## Installer sur le téléphone
Ouvrir l'adresse dans Chrome, puis ⋮ → « Ajouter à l'écran d'accueil » (ou « Installer l'appli »).

## Pour le développement
- Lancer les tests : `node --test tests/`
- Voir l'appli en local : `python -m http.server 8765`, puis ouvrir http://localhost:8765
- Régénérer les icônes après une modification de `icons/icon.svg` : `python tools/make-icons.py` (utilise Edge et Pillow)

**À chaque mise en ligne d'une nouvelle version**, augmenter le numéro dans `sw.js`
(`mes-sous-v1` → `mes-sous-v2`…). Sinon les téléphones gardent l'ancienne copie.

## Stockage
Tout ce que l'appli enregistre porte le préfixe `mes-sous`, car une autre appli partage le domaine `moulecake.github.io` :
- base IndexedDB `mes-sous` ;
- clé localStorage `mes-sous-theme` ;
- caches `mes-sous-v*`.

L'appli ne supprime que ses propres caches et n'appelle jamais `localStorage.clear()`.
