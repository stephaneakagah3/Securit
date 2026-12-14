# SECURIT

> Collection d'outils HTML destinés à la préparation de projets de vitrage : vitrines, parois de douche, vitrages fixes, garde-corps et gestion commerciale.

[![HTML](https://img.shields.io/badge/HTML-100%25-e34c26)](https://github.com/stephaneakagah3/Securit)
[![GitHub Pages](https://img.shields.io/badge/GitHub%20Pages-public-0e7c86)](https://stephaneakagah3.github.io/Securit/)

## Aperçu

SECURIT est une interface web statique composée de plusieurs applications indépendantes. Elle permet de préparer des configurations, visualiser des vitrages, établir des listes de fournitures, gérer des dossiers de devis et produire des documents techniques ou commerciaux.

Le dépôt peut être utilisé directement dans un navigateur ou publié avec GitHub Pages.

**Site publié :** https://stephaneakagah3.github.io/Securit/

## Fonctionnalités

### Page d'accueil

- Navigation entre les applications du dépôt.
- Barre de recherche pour trouver rapidement un outil.
- Raccourcis vers les catégories **Devis**, **Parois** et **Vitrines**.
- Présentation des dispositions et du guide de préparation des garde-corps.

### Gestion des devis

Le fichier `gestion-devis.html` permet de préparer les informations commerciales liées à un projet :

- Documents clients.
- Vitrages et matériels.
- Devis et factures.
- Informations utiles à la gestion d'un dossier.

### Paramétrage des parois de douche

Le fichier `parametrage-parois-douche.html` contient un configurateur destiné aux parois fixes de douche.

Fonctions principales :

- Saisie du projet et des repères techniques.
- Saisie des largeurs, hauteurs et relevés multiples.
- Sélection du mur de fixation.
- Choix entre pose sur pinces ou profilé en U.
- Sélection du verre, des finitions et des accessoires.
- Visualisation en vue d'élévation, en plan et en perspective 3D.
- Génération d'une nomenclature.
- Gestion locale de plusieurs parois et projets.
- Préparation de devis et export de documents PDF dans les navigateurs compatibles.

### Guide des portes de douche

Le fichier `portes-douche.html` présente les principales familles de portes et parois de douche :

- Pare-éclaboussures.
- Porte simple.
- Porte avec panneau en ligne.
- Coin à 90°.
- Néo-angle.
- Porte coulissante.

Ce guide fournit :

- Une fiche de relevé interactive.
- Une sélection de disposition, dimensions, verre et quincaillerie.
- Un résumé automatique du relevé.
- Une sauvegarde locale dans le navigateur.
- Un fichier JSON téléchargeable.
- Une impression ou export PDF via le navigateur.
- Des repères de prix, délais et conditions à confirmer avant commande.

> Cette page est une aide à la préparation. Elle ne remplace pas un plan de fabrication validé.

### Paroi à 90°

Le fichier `paroi-90.html` permet de préparer une paroi à 90° composée de fixes et de coulissants. Il sert notamment à vérifier les configurations, les dimensions et les plans associés.

### Shopfront vitrage

Le fichier `shopfront-vitrage.html` est un outil avancé de configuration de vitrines et façades vitrées.

Fonctions principales :

- Modèles de vitrines, portes doubles, fixes, impostes et configurations intermédiaires.
- Saisie des largeurs, hauteurs et jeux.
- Choix de l'épaisseur du verre.
- Paramétrage des pivots, serrures, poignées, supports et pinces.
- Calcul des dimensions des vitrages et de la surface totale.
- Liste des accessoires et du catalogue utilisé.
- Plans d'installation.
- Plans de perçage et détails des découpes.
- Vue 3D interactive avec possibilité d'animer les vantaux.
- Fiches d'impression en format A4 paysage.
- Sauvegarde locale des configurations.

### Suivi de projets

Le fichier `suivi-projets.html` est un outil local pour centraliser les dossiers de verre.

Fonctions principales :

- Création et modification de projets.
- Coordonnées du client.
- Statut et date de relance.
- Type de projet et référence interne.
- Mesure de plusieurs vitrages.
- Calcul de surface.
- Estimation du verre, de la quincaillerie et des coûts complémentaires.
- Ajustement de la marge, de la remise, du délai indicatif et des conditions.
- Journal des notes et mesures.
- Filtres par statut, relances du jour, relances en retard et relances à venir.
- Import direct des vitrages, de la quincaillerie et des découpes envoyés par les configurateurs.
- Fiche récapitulative client simplifiée avec schéma, dimensions principales et zone de signature à imprimer.
- Sauvegarde locale.
- Import/export JSON.
- Impression ou export PDF via le navigateur.

## Structure du dépôt

```text
Securit/
├── index.html                         # Page d'accueil
├── gestion-devis.html                 # Gestion commerciale et devis
├── parametrage-parois-douche.html
├── portes-douche.html                 # Guide et fiche de préparation des douches
├── paroi-90.html                      # Configurateur de paroi à 90°
├── shopfront-vitrage.html             # Configurateur de vitrines
├── suivi-projets.html                 # Suivi local des projets et estimations
├── securit-shared.js                  # Schéma commun, passerelle et sauvegarde globale
├── securit-project.schema.json        # Schéma JSON partagé des dossiers
├── INOX SIMPLE-Model 1.pdf
├── INOX SIMPLE-Model 2.pdf
└── README.md
```

## Utilisation en ligne

Ouvrez :

https://stephaneakagah3.github.io/Securit/

Depuis la page d'accueil :

1. Utilisez la barre de recherche pour trouver un outil.
2. Sélectionnez une catégorie : Devis, Parois ou Vitrines.
3. Ouvrez l'application souhaitée.
4. Renseignez les dimensions et options disponibles.
5. Vérifiez les plans, listes, surfaces et devis affichés.
6. Exportez, imprimez ou sauvegardez le résultat selon l'outil utilisé.

## Utilisation locale

### Prérequis

- Un navigateur récent : Chrome, Edge, Firefox ou Safari.
- Facultatif : Python 3 pour lancer un serveur local.

### Option 1 — ouvrir directement les fichiers

1. Télécharger ou cloner le dépôt.
2. Ouvrir `index.html` dans le navigateur.
3. Utiliser les liens vers les autres applications.

### Option 2 — servir le projet en local

Avec Python :

```bash
git clone https://github.com/stephaneakagah3/Securit.git
cd Securit
python3 -m http.server 8000
```

Puis ouvrir :

```text
http://localhost:8000/
```

Sur Windows, il est également possible d'utiliser :

```bash
py -m http.server 8000
```

## Publication avec GitHub Pages

Le projet est configuré pour GitHub Pages avec :

- Branche : `main`
- Dossier : `/` à la racine du dépôt

Après un changement de branche ou de source dans GitHub Pages, l'adresse publiée peut prendre quelques minutes avant d'être actualisée :

https://stephaneakagah3.github.io/Securit/

## Sauvegarde des données

Les outils utilisent le stockage local du navigateur (`localStorage`) pour conserver les configurations et projets. Le panneau **SECURIT · Données** permet d’exporter toutes les clés de stockage de l’origine dans un JSON complet puis de les réimporter. L’import ajoute ou remplace les clés contenues dans le fichier, conserve les autres données présentes et demande un rechargement pour actualiser l’écran.

Les configurateurs de paroi fixe, de paroi à 90° et de shopfront peuvent envoyer une configuration au suivi. Le schéma versionné `securit-project-v1` est décrit dans `securit-project.schema.json` et comprend le projet, le client, le repère, les dimensions en mm, le vitrage, la finition, la quincaillerie, les découpes, la surface et le statut de validation. Le suivi convertit ce dossier en projet et en lignes de vitrage éditables; les tarifs restent à compléter au bureau.

Conséquences :

- Les données restent liées au navigateur utilisé.
- Elles ne sont pas automatiquement synchronisées entre plusieurs appareils.
- Elles peuvent être effacées si les données du navigateur sont supprimées.
- Il est recommandé d'utiliser les fonctions d'export JSON lorsqu'elles sont disponibles.

Ne sauvegardez pas de données sensibles ou personnelles sur un appareil partagé.

## Compatibilité

- HTML5.
- JavaScript natif.
- SVG pour les plans et visualisations.
- Canvas pour certaines vues 3D.
- Stockage local via `localStorage`.
- Impression et export PDF selon les fonctions présentes dans chaque outil.
- Certaines ressources externes peuvent être nécessaires à certaines fonctions PDF.

Pour un rendu optimal :

- Utilisez un navigateur récent.
- Autorisez JavaScript.
- Utilisez une largeur d'écran suffisante pour les plans techniques.
- Vérifiez les autorisations de téléchargement si vous exportez des fichiers PDF ou JSON.

## Limites importantes

Les applications de ce dépôt sont des outils d'aide à la préparation.

Avant toute fabrication ou commande :

- Vérifier les mesures directement sur le chantier.
- Faire confirmer les jeux, cotes, découpes et positions des fixations.
- Vérifier la compatibilité du verre, de la quincaillerie et des supports.
- Respecter les normes locales et les exigences de sécurité.
- Faire valider les plans par un professionnel compétent.
- Confirmer les prix, taxes, transport et délais auprès du fournisseur.

Les affichages de prix inclus dans certaines pages sont des repères indicatifs. Ils ne constituent ni une offre contractuelle ni une soumission SECURIT.

## Technologies

- HTML
- CSS
- JavaScript
- SVG
- Canvas
- `localStorage`
- GitHub Pages

## Maintenance

Lors de modifications des fichiers :

1. Vérifier les liens depuis `index.html`.
2. Tester les noms contenant des espaces ou caractères accentués.
3. Tester les impressions et les vues techniques.
4. Tester les fonctionnalités après avoir vidé le stockage local si nécessaire.
5. Vérifier l'affichage mobile.
6. Vérifier les erreurs JavaScript dans la console du navigateur.

## Auteur

Projet maintenu par :

**stephaneakagah3**

Dépôt : https://github.com/stephaneakagah3/Securit

## Licence

Aucune licence n'est actuellement définie dans le dépôt. Aucun droit d'utilisation, de modification ou de redistribution n'est accordé explicitement en dehors des règles générales de GitHub jusqu'à l'ajout d'un fichier `LICENSE`.
