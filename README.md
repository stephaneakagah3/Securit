# Securit

SECURIT est une collection d’outils web HTML pour préparer des projets de vitrage : gestion de devis, parois de douche, parois à 90° et vitrines.

## Aperçu

La page d’accueil présente les applications disponibles et fournit un guide pour préparer un projet de garde-corps.

![Capture d’écran de la page d’accueil SECURIT](https://raw.githubusercontent.com/stephaneakagah3/Securit/main/index.html)

## Outils disponibles

- **Gestion des devis** — gestion des clients, du matériel, des devis et des factures.
- **Parois de douche** — paramétrage, vues techniques, nomenclature et export.
- **Paroi 90°** — configuration à deux fixes et deux coulissants avec plan de perçage.
- **Shopfront vitrage** — calcul des vitrages, accessoires, plans, fiches et aperçu.

## Utilisation

1. Ouvrez le site publié : https://stephaneakagah3.github.io/Securit/
2. Sélectionnez l’outil correspondant à votre projet.
3. Renseignez les dimensions, options et informations nécessaires.
4. Consultez les résultats, le plan ou le devis proposé.
5. Vérifiez toutes les mesures et spécifications avant fabrication ou commande.

Certaines applications peuvent enregistrer des données localement dans le navigateur. Elles ne constituent pas une validation professionnelle des plans, normes ou exigences locales.

## Guide garde-corps

La personnalisation d’un garde-corps suit généralement ces étapes :

1. **Choisir l’application** : terrasse, balcon, escalier, piscine ou intérieur.
2. **Choisir la fixation** : spigot, fixation déportée, rail de base ou cadre d’aluminium.
3. **Dessiner les tronçons** : longueurs, angles, coins et éventuel portillon.
4. **Pour un escalier** : relever l’angle ou la hauteur et la profondeur des marches.
5. **Régler les options** : hauteur, quincaillerie, main courante et type de verre.
6. **Valider le devis** : vérifier les mesures, normes locales, prix, fabrication et délai avant commande.

Le verre peut varier selon les besoins du projet et doit respecter les essais de charge et la réglementation applicables. Confirmez les caractéristiques techniques avec un spécialiste.

## Installation locale

### Prérequis

- Un navigateur moderne.
- Optionnellement, Python 3 ou PHP pour servir les fichiers localement.

### Méthode rapide

```bash
git clone https://github.com/stephaneakagah3/Securit.git
cd Securit
python3 -m http.server 8000
```

Puis ouvrez http://localhost:8000/

Vous pouvez également ouvrir directement `index.html` dans votre navigateur.

## Structure

- `index.html` — page d’accueil et navigation.
- `INDEX — Gestion devis.html` — outil de gestion commerciale.
- `Paramétrage des parois de douche.html` — configurateur de parois de douche.
- `paroi_90b (9).html` — configurateur de paroi à 90°.
- `shopfront-vitrage (12).html` — outil pour vitrines et façades vitrées.
- `INOX SIMPLE-Model 1.pdf` — modèle PDF.
- `INOX SIMPLE-Model 2.pdf` — modèle PDF.

## Publication GitHub Pages

Le dépôt utilise GitHub Pages avec la branche `main` et le dossier racine `/`.

Après chaque modification de la page d’accueil, l’adresse publique est :

https://stephaneakagah3.github.io/Securit/

## Données et confidentialité

Les applications peuvent conserver certaines informations dans le stockage local du navigateur. Il est recommandé d’utiliser des données d’essai et de ne pas enregistrer d’informations sensibles sur un ordinateur partagé.
