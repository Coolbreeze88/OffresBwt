# Plan — Version desktop portable "Offres"

Projet **indépendant** de la version web actuelle. Aucune connexion, aucune synchro. Exécutable Windows unique, base SQLite intégrée à côté de l'exe.

---

## 1. Décisions cadrées

| Point | Choix |
|---|---|
| Stack | Electron + Vite + React + Tailwind + better-sqlite3 |
| Communication | IPC (pas de serveur HTTP interne) |
| Base de données | SQLite, fichier `offres.db` à côté de l'exe (Option A) |
| Packaging | `electron-builder` target `portable` → un seul `.exe` |
| Indépendance | Zéro lien avec le projet web `d:\www\offres` |
| Périmètre v1 | CRUD offres · suivi · import Excel · KPI · export base |
| Type de document | `offre` ou `bon_commande` (BC ⇒ dates d'intervention obligatoires) |
| Données internes | Type et dates d'intervention **n'apparaissent pas** sur le document édité : usage statistique uniquement |

### Conséquences de l'Option A (DB à côté de l'exe)

- Copier l'exe = copier les données. Partage via clé USB ou email/Drive.
- **Piège UAC** : si l'utilisateur met l'exe dans `C:\Program Files`, Windows bloque l'écriture. Documenter dans le README : *mettre l'exe dans `Documents`, sur le Bureau, ou sur une clé USB*.
- **Mise à jour** : remplacer l'exe sans écraser `offres.db`. Le code doit détecter une DB existante et appliquer les migrations au démarrage.
- **Confidentialité** : prévoir un écran d'accueil qui rappelle que partager l'exe partage aussi la base.

---

## 2. Structure du nouveau projet

```
offres-desktop/
├── package.json
├── electron-builder.yml
├── vite.config.js
├── tailwind.config.js
├── postcss.config.js
├── index.html
├── README.md
│
├── electron/                       # Process principal (Node)
│   ├── main.js                     # Entrée Electron, création fenêtre
│   ├── preload.js                  # Expose API IPC au renderer
│   ├── db/
│   │   ├── index.js                # Ouverture DB, résolution chemin exe
│   │   ├── schema.sql              # Schéma initial
│   │   └── migrations/             # Migrations versionnées
│   │       └── 001_init.sql
│   ├── ipc/
│   │   ├── offers.js               # Handlers CRUD offres
│   │   ├── clients.js              # Handlers clients
│   │   ├── import.js               # Import Excel
│   │   ├── kpi.js                  # Agrégations dashboard
│   │   └── backup.js               # Export/backup DB
│   └── services/
│       └── excelImport.js          # Parsing Excel + mapping colonnes
│
├── src/                            # Renderer React
│   ├── main.jsx
│   ├── App.jsx
│   ├── index.css
│   ├── api/
│   │   └── client.js               # Wrapper autour de window.api.*
│   ├── components/
│   │   ├── Layout.jsx
│   │   ├── ErrorBoundary.jsx
│   │   └── ...
│   ├── pages/
│   │   ├── Dashboard.jsx           # KPI + filtres (période, mois, client, type, statut)
│   │   ├── Offers.jsx              # Liste + suivi (mêmes filtres que dashboard)
│   │   ├── OfferEdit.jsx           # Création / édition + bloc interventions si BC
│   │   ├── Clients.jsx
│   │   ├── Import.jsx              # Import Excel
│   │   └── Settings.jsx            # Backup, info DB
│   └── components/
│       ├── DashboardFilters.jsx    # Barre de filtres réutilisable
│       └── InterventionDatesEditor.jsx  # Gestion des dates d'intervention (BC)
│
└── resources/
    └── icon.ico
```

---

## 3. Dépendances

### Runtime
- `electron`
- `better-sqlite3` — DB synchrone, idéal pour Electron
- `exceljs` — lecture/écriture Excel (plus riche que `xlsx` pour les cas pros)
- `date-fns` — formatage dates KPI

### Renderer
- `react`, `react-dom`, `react-router-dom`
- `tailwindcss`, `postcss`, `autoprefixer`
- `recharts` — graphiques KPI

### Dev
- `vite`, `@vitejs/plugin-react`
- `electron-builder`
- `electron-vite` (recommandé) ou config maison
- `concurrently`, `wait-on` si config maison

**Recommandation** : utiliser **`electron-vite`** comme scaffold. Il gère main + preload + renderer en une seule config, HMR fonctionne partout, et le build produit la bonne structure pour `electron-builder`.

---

## 4. Schéma SQLite initial (proposition)

```sql
-- electron/db/migrations/001_init.sql

CREATE TABLE IF NOT EXISTS clients (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  nom         TEXT NOT NULL,
  contact     TEXT,
  email       TEXT,
  telephone   TEXT,
  adresse     TEXT,
  notes       TEXT,
  created_at  TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS offers (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  reference       TEXT UNIQUE NOT NULL,
  client_id       INTEGER REFERENCES clients(id) ON DELETE SET NULL,
  type_document   TEXT NOT NULL DEFAULT 'offre'
                    CHECK (type_document IN ('offre', 'bon_commande')),
    -- offre = demande d'offre | bon_commande = demande de BC
    -- NOTE: champ interne, ne doit PAS apparaître sur le document édité
  titre           TEXT NOT NULL,
  description     TEXT,
  statut          TEXT NOT NULL DEFAULT 'brouillon',
    -- brouillon | envoyee | acceptee | refusee | expiree
  montant_ht      REAL NOT NULL DEFAULT 0,
  tva_taux        REAL NOT NULL DEFAULT 20,
  date_creation   TEXT NOT NULL DEFAULT (date('now')),
  date_envoi      TEXT,
  date_reponse    TEXT,
  date_validite   TEXT,
  notes           TEXT,
  created_at      TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at      TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Dates d'intervention : uniquement pour les bons de commande.
-- Plusieurs dates possibles (interventions récurrentes ou étalées).
-- Champ interne, NON visible sur le document édité.
CREATE TABLE IF NOT EXISTS offer_intervention_dates (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  offer_id       INTEGER NOT NULL REFERENCES offers(id) ON DELETE CASCADE,
  date_intervention TEXT NOT NULL,   -- YYYY-MM-DD
  commentaire    TEXT,
  created_at     TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_intervention_offer ON offer_intervention_dates(offer_id);
CREATE INDEX idx_intervention_date  ON offer_intervention_dates(date_intervention);

CREATE TABLE IF NOT EXISTS offer_lines (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  offer_id    INTEGER NOT NULL REFERENCES offers(id) ON DELETE CASCADE,
  position    INTEGER NOT NULL DEFAULT 0,
  designation TEXT NOT NULL,
  quantite    REAL NOT NULL DEFAULT 1,
  prix_unit   REAL NOT NULL DEFAULT 0,
  remise_pct  REAL NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS offer_history (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  offer_id    INTEGER NOT NULL REFERENCES offers(id) ON DELETE CASCADE,
  statut      TEXT NOT NULL,
  commentaire TEXT,
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS schema_version (
  version INTEGER PRIMARY KEY
);
INSERT OR IGNORE INTO schema_version (version) VALUES (1);

CREATE INDEX idx_offers_statut ON offers(statut);
CREATE INDEX idx_offers_client ON offers(client_id);
CREATE INDEX idx_offers_date   ON offers(date_creation);
CREATE INDEX idx_offers_type   ON offers(type_document);
```

---

## 5. Points techniques clés

### 5.1 Chemin de la base (Option A)

```js
// electron/db/index.js
import path from 'node:path';
import { app } from 'electron';
import Database from 'better-sqlite3';

function resolveDbPath() {
  if (app.isPackaged) {
    // À côté de l'exe
    return path.join(path.dirname(app.getPath('exe')), 'offres.db');
  }
  // En dev : dossier projet
  return path.join(app.getAppPath(), 'dev.offres.db');
}

export const db = new Database(resolveDbPath());
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');
```

### 5.2 Migrations au démarrage

Lire `schema_version`, appliquer chaque `NNN_*.sql` dont le numéro est > version actuelle, bumper la version. Permet d'évoluer sans casser les bases existantes des utilisateurs.

### 5.3 IPC sécurisé (preload)

```js
// electron/preload.js
import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('api', {
  offers: {
    list:   (filter) => ipcRenderer.invoke('offers:list', filter),
    get:    (id)     => ipcRenderer.invoke('offers:get', id),
    create: (data)   => ipcRenderer.invoke('offers:create', data),
    update: (id, d)  => ipcRenderer.invoke('offers:update', id, d),
    remove: (id)     => ipcRenderer.invoke('offers:remove', id),
    setStatus: (id, s, note) => ipcRenderer.invoke('offers:setStatus', id, s, note),
  },
  clients: { /* ... */ },
  kpi: {
    summary: (range) => ipcRenderer.invoke('kpi:summary', range),
  },
  importExcel: {
    preview: (filePath) => ipcRenderer.invoke('import:preview', filePath),
    commit:  (mapping)  => ipcRenderer.invoke('import:commit', mapping),
  },
  backup: {
    export: () => ipcRenderer.invoke('backup:export'),
    path:   () => ipcRenderer.invoke('backup:path'),
  },
});
```

**`contextIsolation: true` et `nodeIntegration: false`** dans `BrowserWindow`. Aucune exception.

### 5.4 Import Excel

Flux en 2 temps :
1. **Preview** — l'utilisateur choisit un `.xlsx`, on lit la première feuille, on renvoie les 10 premières lignes + en-têtes.
2. **Mapping** — UI pour associer chaque colonne Excel à un champ `offers` (référence, client, titre, montant…).
3. **Commit** — validation ligne par ligne, insertion dans une transaction, retour d'un rapport (OK / erreurs / doublons).

Dédoublonnage par `reference` avec choix : *ignorer / écraser / créer quand même*.

### 5.5 KPI dashboard

Agrégations SQL simples, pas besoin d'un ORM.

**Widgets :**
- Nb documents par statut (camembert)
- Répartition offres vs bons de commande (camembert ou KPI card)
- Montant total par mois (barres)
- Taux de conversion (acceptées / envoyées)
- Top clients par CA
- Documents en attente de réponse depuis > N jours (alerte)
- **Calendrier des interventions** (BC uniquement) : interventions du mois courant, à venir, en retard

**Filtres du dashboard (barre en haut) :**

| Filtre | Comportement |
|---|---|
| Période | Presets (ce mois / 3 mois / année / tout) + plage personnalisée (`date_du`, `date_au`) |
| Mois | Sélecteur rapide mois + année (raccourci de la période) |
| Client | Multi-select alimenté depuis `clients` |
| Type de document | `Tous` / `Offre` / `Bon de commande` |
| Statut | Multi-select (brouillon, envoyée, acceptée, refusée, expirée) |

Tous les filtres sont combinables (ET logique). Le filtre "Période" s'applique par défaut sur `date_creation` ; pour les BC, basculer sur `date_intervention` via un toggle "Filtrer par date d'intervention".

**Signature IPC du handler KPI :**

```js
// window.api.kpi.summary(filters) → { byStatus, byType, monthly, conversion, topClients, relances, interventions }

filters = {
  dateFrom:   '2026-01-01' | null,
  dateTo:     '2026-04-30' | null,
  dateField:  'creation' | 'intervention',   // défaut: 'creation'
  clientIds:  number[] | null,               // null = tous
  typeDocument: 'offre' | 'bon_commande' | null, // null = tous
  statuts:    string[] | null,               // null = tous
}
```

**Exemple de requête filtrée (offres par statut) :**

```sql
SELECT statut, COUNT(*) AS n, SUM(montant_ht) AS total
FROM offers
WHERE (@dateFrom IS NULL OR date_creation >= @dateFrom)
  AND (@dateTo   IS NULL OR date_creation <= @dateTo)
  AND (@typeDoc  IS NULL OR type_document = @typeDoc)
  AND (@clientList IS NULL OR client_id IN (SELECT value FROM json_each(@clientList)))
GROUP BY statut;
```

Passer les listes en JSON via `json_each` évite le SQL dynamique et garde les requêtes préparées.

### 5.6 Packaging

```yaml
# electron-builder.yml
appId: com.tonnom.offres
productName: OffresPortable
directories:
  output: dist-release
win:
  target:
    - target: portable
      arch: [x64]
  icon: resources/icon.ico
portable:
  artifactName: OffresPortable-${version}.exe
asar: true
```

Résultat : `dist-release/OffresPortable-1.0.0.exe` (~80-120 Mo), autonome.

---

## 6. Étapes d'implémentation (ordre recommandé)

### Phase 0 — Scaffold (1/2 journée)
1. `npm create @quick-start/electron@latest offres-desktop -- --template react`
2. Configurer Tailwind
3. Vérifier que `npm run dev` lance l'app vide
4. Ajouter `better-sqlite3` et tester un insert simple
5. Configurer `electron-builder` et faire un premier build portable

### Phase 1 — Socle DB + IPC (1 journée)
6. `electron/db/index.js` + migrations + schéma initial
7. Module de migrations qui tourne au démarrage
8. Premier handler IPC `offers:list` + test end-to-end depuis le renderer
9. Wrapper `src/api/client.js` qui expose `window.api`

### Phase 2 — CRUD offres + clients (2 journées)
10. Handlers IPC complets pour `offers`, `clients`, `intervention_dates`
11. Composant `DashboardFilters` réutilisable (période / mois / client / type / statut)
12. Page **Offres** : liste + filtres (réutilise `DashboardFilters`)
13. Page **Édition offre** :
    - Sélecteur **type de document** (offre / bon de commande)
    - Si BC → bloc `InterventionDatesEditor` (ajout/suppression de dates + commentaire par date)
    - Validation : BC ⇒ au moins une date d'intervention
    - Formulaire + lignes + calcul total
14. Page **Clients** : CRUD simple
15. Changement de statut + historique automatique
16. **Vérifier** que le type et les dates d'intervention n'apparaissent PAS dans la vue/impression du document

### Phase 3 — Import Excel (1 journée)
15. Sélection fichier via `dialog.showOpenDialog`
16. Service de preview (headers + sample)
17. UI de mapping colonnes
18. Commit transactionnel + rapport d'import

### Phase 4 — KPI (1 journée)
19. Handler `kpi:summary(filters)` avec les agrégations SQL filtrables
20. Composant `DashboardFilters` branché (période / mois / client / type / statut + toggle date_creation vs date_intervention)
21. Dashboard Recharts :
    - statuts (camembert)
    - répartition offre vs bon de commande (camembert)
    - CA mensuel (barres)
    - taux de conversion (KPI card)
    - top clients (barres horizontales)
    - calendrier interventions BC (liste triée)
22. Persistance des filtres en `localStorage` pour retrouver sa vue au prochain lancement

### Phase 5 — Finitions (1 journée)
23. Page **Paramètres** : bouton "Exporter la base" (copie du `.db`), chemin DB affiché
24. Écran d'accueil première ouverture : avertissement confidentialité
25. Icône, nom, version
26. Build portable final + test sur machine vierge
27. README utilisateur (où mettre l'exe, comment sauvegarder, comment partager)

**Total estimé : ~6,5 journées** pour une v1 stable.

---

## 7. Checklist avant livraison

- [ ] L'exe démarre sur une machine Windows sans Node ni rien d'installé
- [ ] La DB se crée automatiquement au premier lancement à côté de l'exe
- [ ] Les migrations s'appliquent sur une DB existante sans perte de données
- [ ] Import Excel testé avec un fichier réaliste (100+ lignes)
- [ ] Export de la base produit un fichier ouvrable par un autre exe
- [ ] Test du cas "exe dans Program Files" → message d'erreur clair
- [ ] `contextIsolation` activé, aucun usage de `nodeIntegration` côté renderer
- [ ] Taille de l'exe < 150 Mo
- [ ] README utilisateur clair sur le fonctionnement portable
- [ ] Type de document (offre / BC) enregistré et filtrable dans le dashboard
- [ ] Un BC sans date d'intervention est refusé par la validation
- [ ] Dates d'intervention **invisibles** sur le document édité (vérification visuelle)
- [ ] Filtres dashboard combinables (période + mois + client + type + statut)
- [ ] Toggle "filtrer par date de création / date d'intervention" fonctionnel
- [ ] Filtres persistés en localStorage entre deux lancements

---

## 8. Évolutions post-v1 (hors scope pour l'instant)

- Génération DOCX/PDF d'offre (portage de `docxGenerator.js` de la version web)
- Signature électronique
- Rappels automatiques d'offres en attente
- Mode multi-utilisateur sur réseau local (DB sur partage SMB)
- Mise à jour auto via `electron-updater` (nécessite un serveur)

---

## 9. Ce qu'on NE fait PAS

- ❌ Pas de serveur Express interne (IPC direct)
- ❌ Pas de connexion à la version web
- ❌ Pas de compte utilisateur / authentification
- ❌ Pas de synchronisation cloud
- ❌ Pas de réutilisation du code backend du projet web
