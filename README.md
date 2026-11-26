# 🏙️ UrbanChain — Plateforme décentralisée de gestion des services urbains

Mini-projet **Smart City & Blockchain** : une DApp qui permet aux citoyens de signaler des problèmes urbains et à la municipalité d'en assurer le suivi. Tout se passe sur la blockchain : chaque signalement, chaque affectation et chaque changement de statut est horodaté, rattaché à l'adresse de son auteur et émis sous forme d'événement Solidity, ce qui rend l'historique vérifiable par tous.

| Couche | Technologie |
|---|---|
| Smart contract | Solidity 0.8.24 — `UrbanIssueRegistry` |
| Déploiement / tests | Hardhat 2 + hardhat-toolbox (Mocha/Chai, ethers v6, solidity-coverage) |
| Frontend | React 18 + Vite 6 |
| Interaction blockchain | ethers.js v6 + MetaMask (EIP-1193) |
| Import Excel / CSV | SheetJS (`xlsx` 0.20.3), lecture 100 % côté client |
| Réseau | Hardhat local (chainId 31337) ou Sepolia (11155111) |

---

## Sommaire

1. [Architecture](#1-architecture)
2. [Fonctionnalités et correspondance avec l'énoncé](#2-fonctionnalités-et-correspondance-avec-lénoncé)
3. [Installation](#3-installation)
4. [Lancement en local (Hardhat + MetaMask)](#4-lancement-en-local-hardhat--metamask)
5. [Utilisation, scénario pas à pas](#5-utilisation-scénario-pas-à-pas)
6. [Import Excel / CSV](#6-import-excel--csv)
7. [Le smart contract](#7-le-smart-contract)
8. [Tests](#8-tests)
9. [Déploiement sur Sepolia](#9-déploiement-sur-sepolia)
10. [Adresse du contrat déployé](#10-adresse-du-contrat-déployé)
11. [Captures d'écran](#11-captures-décran)
12. [Démonstration vidéo](#12-démonstration-vidéo)
13. [Sécurité et bonnes pratiques](#13-sécurité-et-bonnes-pratiques)
14. [Dépannage](#14-dépannage)

---

## 1. Architecture

```
evoir 3/
├── blockchain/                        # Projet Hardhat
│   ├── contracts/UrbanIssueRegistry.sol   # Smart contract
│   ├── test/UrbanIssueRegistry.test.js    # 35 tests unitaires
│   ├── scripts/deploy.js                  # Déploiement + export ABI/adresse vers le frontend
│   ├── scripts/seed.js                    # Données fictives de démonstration
│   ├── hardhat.config.js
│   └── .env.example                       # Variables pour Sepolia
├── frontend/                          # DApp React + Vite
│   ├── src/
│   │   ├── App.jsx                        # Onglets, rôles, exécution des transactions
│   │   ├── lib/contract.js                # ABI, providers, normalisation, décodage des erreurs
│   │   ├── lib/useWallet.js               # Connexion MetaMask, changement de réseau
│   │   ├── lib/importer.js                # Lecture SheetJS + validation des lignes
│   │   ├── lib/constants.js               # Statuts, priorités, libellés
│   │   ├── components/                    # IssueList, IssueDetail, ReportForm, ManagePanel,
│   │   │                                  # ImportPanel, EventLog, WalletButton, Toasts
│   │   └── contracts/UrbanIssueRegistry.json  # (généré par deploy.js)
│   ├── public/urban_issues.xlsx           # Fichier modèle téléchargeable depuis l'UI
│   └── scripts/generate-sample.mjs        # Génère les fichiers Excel/CSV de test
├── data/
│   ├── urban_issues.xlsx                  # Fichier Excel de test (15 signalements valides)
│   ├── urban_issues.csv                   # Même jeu de données en CSV
│   ├── urban_issues_with_errors.xlsx      # 10 lignes, dont 8 invalides (démonstration de la validation)
│   └── urban_issues_demo_video.xlsx       # 5 signalements utilisés dans la vidéo
└── docs/
    ├── screenshots/                   # Captures de l'application + demo-metamask/ (démo réelle)
    └── video/demo_urbanchain.mp4      # Démonstration vidéo
```

```
 Citoyen ──┐                                    ┌── Consultation publique (sans wallet)
           │  MetaMask (signature)              │   JsonRpcProvider → getIssue / getHistory
 Agent  ───┼──────────► React DApp ─────────────┤
 municipal │            (ethers v6)             └── Transactions : reportIssue, assignTeam,
           │                │                       updateStatus, addComment, importIssues
 Fichier ──┘  SheetJS ──────┘                                │
 Excel                                                       ▼
                                              UrbanIssueRegistry (Solidity)
                                              ├── stockage : Issue + HistoryEntry[]
                                              └── events : IssueCreated, IssueAssigned,
                                                  IssueStatusChanged, CommentAdded, ...
```

---

## 2. Fonctionnalités et correspondance avec l'énoncé

### Partie 1 : smart contract
| Exigence | Implémentation |
|---|---|
| Création d'un signalement | `reportIssue(...)`, ouvert à tous |
| Identifiant unique | `id` technique auto-incrémenté **et** `issueRef` métier unique (`CITY-2026-001`), vérifié par hash. Si `issueRef` est vide, le contrat génère `ISSUE-<id>` |
| Consultation | `getIssue(id)`, `getIssueByRef(ref)`, `getIssues(offset, limit)`, `issueRefExists(ref)` |
| Mise à jour du statut | `updateStatus(id, newStatus, comment)` avec transitions contrôlées |
| Affectation d'une équipe | `assignTeam(id, team, comment)` (Reported → Assigned, ou réaffectation) |
| Historique | `getHistory(id)` : date, statut, équipe, commentaire, adresse de l'acteur |
| Événements | `IssueCreated`, `IssueAssigned`, `IssueStatusChanged`, `CommentAdded`, `IssuesImported`, `MunicipalityUpdated`, `OwnershipTransferred` |
| Statuts | `Reported → Assigned → InProgress → Resolved → Closed` (+ réouverture `Resolved → InProgress`) |

### Partie 2 : frontend
| Exigence | Où |
|---|---|
| Connexion via wallet | Bouton « Connecter le wallet » (MetaMask), détection du réseau, bouton « Changer de réseau » |
| Formulaire de création | Onglet **Signaler** |
| Consultation des signalements | Onglet **Signalements** : cartes, filtres, recherche on-chain par identifiant, lien partageable `#/issue/<id>` |
| Interface de gestion municipale | Onglet **Gestion municipale** : tableau de bord trié par priorité, administration des agents (owner) |
| Mise à jour des statuts | Panneau de détail : affecter ou réaffecter, faire avancer le statut, commenter |
| Historique des interventions | Panneau de détail (frise chronologique) + onglet **Journal on-chain** (événements) |

### Partie 3 : import de données
Onglet **Import Excel** : lecture côté client (SheetJS), aperçu en tableau, validation champ par champ, cases à cocher pour la sélection, enregistrement des lignes sélectionnées via `importIssues()` par lots de 20.

### Partie 4 : traçabilité
Chaque action ajoute une entrée `HistoryEntry { action, status, assignedTo, comment, actor, timestamp }` et émet un événement. L'interface affiche les deux : l'historique stocké et le journal reconstruit depuis les logs.

### Rôles
| Rôle | Qui | Droits |
|---|---|---|
| **Owner** (administrateur) | Compte qui a déployé le contrat | Gère les agents (`setMunicipality`, `transferOwnership`) + droits agent |
| **Agent municipal** | Comptes autorisés par l'owner | Affecter, changer les statuts, commenter, importer en lot |
| **Citoyen** | N'importe quelle adresse | Signaler et consulter |
| **Public** | Sans wallet | Consultation en lecture seule |

---

## 3. Installation

**Prérequis** : Node.js ≥ 18 (testé avec Node 26), npm, Google Chrome ou Firefox avec l'extension **MetaMask**.

```bash
# 1. Smart contract
cd blockchain
npm install

# 2. Frontend
cd ../frontend
npm install
```

> Si npm signale que certains scripts d'installation ont été bloqués (`npm warn install-scripts`), le projet fonctionne quand même : ces scripts sont optionnels.

---

## 4. Lancement en local (Hardhat + MetaMask)

Ouvrez **trois terminaux**.

**Terminal 1 : blockchain locale**
```bash
cd blockchain
npx hardhat node
```
Le nœud affiche 20 comptes de test et leurs clés privées (publiques et connues de tous, à n'utiliser qu'en local).

**Terminal 2 : compilation, tests, déploiement**
```bash
cd blockchain
npx hardhat test            # 35 tests
npm run deploy:local        # déploie + écrit frontend/src/contracts/UrbanIssueRegistry.json
npm run seed:local          # (optionnel) 3 signalements de démonstration
```
En local, `deploy.js` donne aussi le rôle d'agent municipal au **compte #1**.

**Terminal 3 : frontend**
```bash
cd frontend
npm run dev                 # http://localhost:5173
```

### Configurer MetaMask
1. **Ajouter le réseau** (ou cliquer sur « Changer de réseau » dans l'application, qui le propose automatiquement) :
   - Nom : `Hardhat Local`, RPC : `http://127.0.0.1:8545`, Chain ID : `31337`, symbole : `ETH`
2. **Importer des comptes de test** (MetaMask › Ajouter un compte › Importer) avec les clés affichées par `npx hardhat node` :

| Compte Hardhat | Adresse | Rôle dans la démo |
|---|---|---|
| #0 | `0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266` | Administrateur + agent municipal |
| #1 | `0x70997970C51812dc3A010C7d01b50e0d17dc79C8` | Agent municipal |
| #2 | `0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC` | Citoyen |

---

## 5. Utilisation, scénario pas à pas

Scénario de l'énoncé : *panne d'éclairage public*.

1. **Citoyen** (compte #2) : onglet **Signaler** › type « Éclairage public », localisation, description, priorité « Haute », pseudonyme `Citizen01` › **Enregistrer sur la blockchain**. MetaMask demande la signature, puis l'identifiant attribué s'affiche (ex. `CITY-2026-019`, #19).
2. **Consultation publique** : onglet **Signalements**. Recherchez `CITY-2026-019` : le détail s'ouvre, statut « Signalé ». Cette page fonctionne même sans wallet.
3. **Agent municipal** (compte #1) : onglet **Gestion municipale** › cliquez sur le signalement › saisissez l'équipe `UrbanTeam01` et un commentaire › **Affecter l'équipe**. Le statut passe à « Affecté ».
4. Toujours comme agent : **→ En cours** (« Technicien sur place »), **→ Résolu** (« Ampoule remplacée »), **→ Clôturé**.
5. **Historique** : la frise du panneau de détail liste chaque étape (date, statut, équipe, commentaire, adresse de l'acteur). L'onglet **Journal on-chain** affiche les événements Solidity correspondants, avec bloc et hash de transaction.
6. **Gestion des erreurs** : essayez de réutiliser un identifiant existant, de gérer un signalement avec le compte citoyen, ou de refuser la transaction dans MetaMask. Un message explicite apparaît à chaque fois (les erreurs personnalisées du contrat sont décodées).

---

## 6. Import Excel / CSV

Format attendu (première feuille, première ligne = en-têtes, ordre libre, casse ignorée) :

| Champ | Exemple | Règle de validation |
|---|---|---|
| issueId | CITY-2026-001 | Obligatoire, ≤ 64 caractères, unique dans le fichier **et** absent de la blockchain |
| issueType | StreetLight | Obligatoire. Types standard : StreetLight, Pothole, Waste, WaterLeak, Traffic, GreenSpace, Vandalism, Other (un autre type est accepté avec un avertissement) |
| location | Avenue Mohammed V | Obligatoire, ≤ 500 caractères |
| description | Streetlight not working | Obligatoire, ≤ 500 caractères |
| reportDate | 2026-11-19 | Date Excel, `AAAA-MM-JJ` ou `JJ/MM/AAAA`, pas dans le futur |
| priority | High | Low / Medium / High / Critical (ou Basse / Moyenne / Haute / Critique) |
| reportedBy | Citizen01 | Obligatoire, pseudonyme (≤ 64) |
| assignedTo | UrbanTeam01 | Optionnel, **obligatoire** si le statut est au-delà de Reported |
| status | Reported | Reported / Assigned / InProgress / Resolved / Closed (vide = Reported) |

Une détection de **données personnelles** (email, numéro de téléphone) bloque aussi la ligne, puisque tout ce qui est écrit on-chain est public et définitif.

Déroulé dans l'onglet **Import Excel** :
1. Glisser-déposer `data/urban_issues.xlsx` (ou le télécharger via « Fichier modèle »).
2. Aperçu : chaque ligne est validée, les lignes invalides sont en rouge avec la raison.
3. Cochez ou décochez les lignes à enregistrer (les lignes valides sont présélectionnées).
4. **Enregistrer N signalement(s)** : une transaction `importIssues` par lot de 20. L'opération est atomique par lot : si une ligne échoue, tout le lot est annulé.

Pour voir la validation à l'œuvre, importez `data/urban_issues_with_errors.xlsx`.

Pour régénérer les fichiers : `cd frontend && npm run sample`.

---

## 7. Le smart contract

`blockchain/contracts/UrbanIssueRegistry.sol`

### Fonctions
| Fonction | Accès | Description |
|---|---|---|
| `reportIssue(issueRef, issueType, location, description, priority, reportedBy)` | Tous | Crée un signalement « Reported » |
| `importIssues(IssueInput[])` | Agent | Import en lot (≤ 50), reprend statut et équipe du fichier |
| `assignTeam(id, team, comment)` | Agent | Affecte ou réaffecte une équipe ; Reported → Assigned |
| `updateStatus(id, newStatus, comment)` | Agent | Assigned → InProgress → Resolved → Closed ; Resolved → InProgress (réouverture) |
| `addComment(id, comment)` | Agent | Commentaire d'intervention sans changement de statut |
| `setMunicipality(addr, bool)` / `transferOwnership(addr)` | Owner | Gestion des rôles |
| `getIssue`, `getIssueByRef`, `getIssues`, `getHistory`, `getHistoryLength`, `issueRefExists`, `issueCount` | Lecture | Consultation publique |

### Machine à états
```
             assignTeam                updateStatus         updateStatus        updateStatus
 Reported ─────────────► Assigned ───────────────► InProgress ─────────► Resolved ─────────► Closed
                          ▲   │ assignTeam            ▲   │ assignTeam      │
                          └───┘ (réaffectation)       └───┘                 │ réouverture
                                                      ▲                     │
                                                      └─────────────────────┘
```
Tout autre passage est rejeté avec `InvalidStatusTransition(from, to)`.

### Erreurs personnalisées
`NotOwner`, `NotMunicipality`, `ZeroAddress`, `IssueNotFound`, `IssueRefNotFound`, `DuplicateIssueRef`, `EmptyField`, `FieldTooLong`, `InvalidReportDate`, `InvalidStatusTransition`, `AssignmentRequired`, `AssignmentNotAllowed`, `EmptyBatch`, `BatchTooLarge`. Le frontend les décode et affiche un message en français.

---

## 8. Tests

```bash
cd blockchain
npx hardhat test        # 35 passing
npx hardhat coverage    # rapport de couverture
REPORT_GAS=true npx hardhat test   # coût en gas par fonction
```

| Fichier | Statements | Branches | Functions | Lines |
|---|---|---|---|---|
| UrbanIssueRegistry.sol | 98,68 % | 91,43 % | 100 % | 100 % |

Les tests couvrent :
- les rôles (owner, agents, refus des non-autorisés, adresse zéro) ;
- la création (événement, unicité de l'identifiant, identifiant généré, champs vides ou trop longs, priorité invalide) ;
- la consultation (par id, par référence, pagination, id inexistant) ;
- l'affectation (statut, réaffectation, refus sur un signalement résolu) ;
- le cycle de vie complet avec l'historique (statuts, commentaires, acteurs, horodatage) ;
- les transitions interdites, la réouverture et le verrouillage après clôture ;
- les commentaires ;
- l'import en lot (atomicité, doublons, statut sans équipe, dates invalides, taille du lot).

---

## 9. Déploiement sur Sepolia

1. Récupérez des SepoliaETH sur un faucet et une URL RPC (Infura, Alchemy, publicnode…).
2. `cp blockchain/.env.example blockchain/.env`, puis renseignez `SEPOLIA_RPC_URL` et `PRIVATE_KEY` (**un compte de test dédié**, jamais une clé personnelle). `ETHERSCAN_API_KEY` est optionnel (vérification du code). `MUNICIPALITY_ADDRESSES` est optionnel (agents supplémentaires).
3. Déployez :
   ```bash
   cd blockchain
   npm run deploy:sepolia
   ```
   L'adresse est écrite dans `blockchain/deployments/sepolia.json` **et** dans `frontend/src/contracts/UrbanIssueRegistry.json`. Le frontend bascule alors automatiquement sur Sepolia (liens Etherscan inclus).
4. `cd frontend && npm run build` produit le site statique dans `frontend/dist/`, à héberger sur Vercel, Netlify, GitHub Pages…

La clé privée ne quitte jamais `blockchain/.env`, qui est ignoré par git. Le frontend ne contient aucune clé : toutes les signatures passent par MetaMask.

---

## 10. Adresse du contrat déployé

| Réseau | Adresse |
|---|---|
| Hardhat local (chainId 31337) | **`0x5FbDB2315678afecb367f032d93F642f64180aa3`** |
| Sepolia (chainId 11155111) | *à compléter après `npm run deploy:sepolia` (voir `blockchain/deployments/sepolia.json`)* |

L'adresse locale est déterministe : c'est celle du premier déploiement fait par le compte #0 sur un nœud Hardhat fraîchement démarré. Si vous redéployez sans redémarrer le nœud, l'adresse change, mais `deploy.js` met le frontend à jour automatiquement.

---

## 11. Captures d'écran

Les captures se trouvent dans [`docs/screenshots/`](docs/screenshots/).

| | |
|---|---|
| **Consultation publique**<br>![](docs/screenshots/01-consultation-publique.png) | **Détail + historique d'un signalement clôturé**<br>![](docs/screenshots/02-detail-historique-cloture.png) |
| **Formulaire de signalement (succès)**<br>![](docs/screenshots/03-formulaire-signalement-succes.png) | **Gestion d'erreur (identifiant en double)**<br>![](docs/screenshots/08-gestion-erreur-doublon.png) |
| **Import : validation d'un fichier avec erreurs**<br>![](docs/screenshots/04-import-validation-erreurs.png) | **Import : aperçu et sélection**<br>![](docs/screenshots/04-import-apercu-selection.png) |
| **Import terminé (13 lignes enregistrées)**<br>![](docs/screenshots/04-import-termine.png) | **Tableau de bord municipal**<br>![](docs/screenshots/06-tableau-de-bord-municipal.png) |
| **Actions municipales + frise historique**<br>![](docs/screenshots/07-detail-gestion-historique.png) | **Journal des événements on-chain**<br>![](docs/screenshots/05-journal-evenements.png) |

---

## 12. Démonstration vidéo

🎬 **Vidéo de démonstration : [`docs/video/demo_urbanchain.mp4`](docs/video/demo_urbanchain.mp4)**

Elle a été enregistrée avec MetaMask sur le réseau Hardhat local. On y voit : la déclaration d'un signalement, la consultation publique, le traitement municipal (affectation puis changements de statut jusqu'à la clôture), l'historique et le journal on-chain, l'import Excel avec validation et la gestion des erreurs.

Les captures prises pendant la démonstration réelle avec MetaMask se trouvent dans [`docs/screenshots/demo-metamask/`](docs/screenshots/demo-metamask/).

Déroulé suivi dans la vidéo :

1. **(0:00)** Présentation rapide : architecture, contrat, `npx hardhat test` (35 tests verts).
2. **(0:30)** `npx hardhat node`, `npm run deploy:local`, `npm run dev` ; connexion MetaMask (réseau Hardhat Local).
3. **(1:00)** Compte **citoyen** : déclaration d'une panne d'éclairage, signature MetaMask, identifiant affiché.
4. **(1:40)** Consultation publique : recherche par identifiant, détail, statut « Signalé ».
5. **(2:00)** Compte **agent** : affectation `UrbanTeam01` → En cours → Résolu → Clôturé, avec commentaires.
6. **(2:50)** Historique (frise) et **Journal on-chain** (événements, blocs, hashes).
7. **(3:10)** **Import Excel** : fichier avec erreurs (validation), puis `urban_issues.xlsx`, sélection, enregistrement.
8. **(3:40)** Gestion des erreurs : compte citoyen sur la gestion (accès refusé), identifiant en double, transaction refusée dans MetaMask.

---

## 13. Sécurité et bonnes pratiques

- **Aucune donnée personnelle on-chain** : pseudonymes uniquement. Le formulaire et l'import bloquent les emails et numéros de téléphone.
- **Aucune clé privée dans le frontend** : signature exclusivement via MetaMask. La clé de déploiement Sepolia reste dans `.env`, ignoré par git.
- **Données exclusivement fictives** (fichiers de test, script de seed).
- **Validation à deux niveaux** : côté client (formulaire, import, contrôle des doublons on-chain avant l'envoi) et côté contrat (champs obligatoires, longueurs, dates, unicité, transitions, rôles).
- **Contrôle d'accès** par rôles (owner / agents municipaux) et erreurs personnalisées, moins coûteuses en gas et décodées dans l'interface.
- **Gestion des erreurs de transaction** : refus de signature, mauvais réseau, wallet absent, revert du contrat, nonce désynchronisé, nœud injoignable. Chaque cas produit un message explicite (notifications avec hash de transaction).
- **Import atomique par lot**, avec une limite de 50 éléments par transaction pour rester sous la limite de gas d'un bloc.

---

## 14. Dépannage

| Problème | Solution |
|---|---|
| « Contrat non configuré » | Lancer `npm run deploy:local` dans `blockchain/` (le nœud doit tourner) |
| « Nonce too high » / transactions bloquées après redémarrage du nœud | MetaMask › Paramètres › Avancé › **Effacer les données d'activité** |
| Bandeau « Mauvais réseau » | Cliquer sur **Changer de réseau** (chainId 31337) |
| « Nœud blockchain injoignable » | Vérifier que `npx hardhat node` tourne sur `127.0.0.1:8545` |
| Onglet Gestion « Accès restreint » | Utiliser le compte #0 ou #1, ou accorder le rôle depuis le compte owner (Gestion › Administration des agents) |
| Les signalements ont disparu | Le nœud Hardhat a été redémarré (la chaîne locale est volatile) : relancer deploy + seed |
