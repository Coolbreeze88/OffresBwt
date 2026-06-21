import Database from 'better-sqlite3';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dbPath = path.join(__dirname, 'data', 'db.sqlite');

const db = new Database(dbPath);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

export function initDatabase() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS clients (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      address TEXT,
      postal_code TEXT,
      city TEXT,
      country TEXT DEFAULT 'BELGIQUE',
      contact_name TEXT,
      contact_title TEXT DEFAULT 'Monsieur',
      language TEXT DEFAULT 'fr',
      delivery_address TEXT,
      billing_address TEXT
    );

    CREATE TABLE IF NOT EXISTS prices (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code_fr TEXT,
      code_be TEXT,
      code_fourn TEXT,
      label_fr TEXT NOT NULL,
      label_nl TEXT,
      price_2025 REAL,
      price_2026 REAL
    );

    CREATE TABLE IF NOT EXISTS offers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      offer_number TEXT NOT NULL,
      revision TEXT DEFAULT '01',
      client_id INTEGER REFERENCES clients(id),
      client_reference TEXT,
      date TEXT NOT NULL,
      status TEXT DEFAULT 'En cours',
      validity TEXT DEFAULT '1 mois',
      delivery_time TEXT DEFAULT '2-4 semaines',
      remarks TEXT,
      custom_body TEXT,
      total_ht REAL DEFAULT 0,
      po_number TEXT,
      won_amount REAL DEFAULT 0,
      offer_type TEXT DEFAULT 'offre',
      intervention_dates TEXT,
      accepted_line_ids TEXT,
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS offer_lines (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      offer_id INTEGER REFERENCES offers(id) ON DELETE CASCADE,
      position INTEGER DEFAULT 0,
      article_ref TEXT,
      description TEXT NOT NULL,
      quantity REAL DEFAULT 1,
      unit_price REAL DEFAULT 0,
      total_price REAL DEFAULT 0,
      is_discount INTEGER DEFAULT 0,
      discount_type TEXT
    );

    CREATE TABLE IF NOT EXISTS offer_followups (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      offer_id INTEGER REFERENCES offers(id) ON DELETE CASCADE,
      date TEXT NOT NULL,
      channel TEXT DEFAULT 'email',
      note TEXT,
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE UNIQUE INDEX IF NOT EXISTS idx_offer_number_revision ON offers(offer_number, revision);
    CREATE INDEX IF NOT EXISTS idx_followups_offer ON offer_followups(offer_id);
  `);

  // Migrations: add new columns if missing (for existing DBs)
  const offerCols = db.prepare(`PRAGMA table_info(offers)`).all().map(c => c.name);
  if (!offerCols.includes('offer_type')) {
    db.exec(`ALTER TABLE offers ADD COLUMN offer_type TEXT DEFAULT 'offre'`);
  }
  if (!offerCols.includes('intervention_dates')) {
    db.exec(`ALTER TABLE offers ADD COLUMN intervention_dates TEXT`);
  }
  if (!offerCols.includes('accepted_line_ids')) {
    db.exec(`ALTER TABLE offers ADD COLUMN accepted_line_ids TEXT`);
  }

  // Seed clients if empty
  const clientCount = db.prepare('SELECT COUNT(*) as c FROM clients').get().c;
  if (clientCount === 0) {
    const insertClient = db.prepare(`INSERT INTO clients (name, address, postal_code, city, country, contact_name, contact_title, language, delivery_address, billing_address) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
    const clients = [
      ['UCB Pharma', "Avenue de l'industrie", '1420', "Braine l'Alleud", 'BELGIQUE', '', 'Monsieur', 'fr', "UCB Pharma\nChemin du foriest\n1420 Braine l'Alleud\nBELGIQUE", "UCB Pharma\nAvenue de l'industrie\n1420 Braine l'Alleud\nBELGIQUE"],
      ['Novo Nordisk', 'Font St Landry 10', '1120', 'Bruxelles', 'BELGIQUE', 'David Bochkoltz', 'Monsieur', 'fr', "Novo Nordisk Production Belgium SA\nFont St Landry 10\n1120 Neder-over-Hembeek", "Novo Nordisk Production Belgium SA\nFont St Landry 10\n1120 Bruxelles\nBELGIQUE"],
      ['Janssen Pharma', '', '', '', 'BELGIQUE', '', 'Monsieur', 'fr', '', ''],
      ['Fujirebio', 'Technologiepark 6', '9052', 'Zwijnaarde', 'BELGIQUE', 'Marc van Roy', 'Beste', 'nl', "TECHNOLOGIE PARK 6\n9052 Zwijnaarde\nBELGIQUE", "Fujirebio\nTechnologiepark 6\n9052 Zwijnaarde\nBELGIQUE"],
      ['BWT BE', '', '', '', 'BELGIQUE', '', 'Monsieur', 'fr', '', ''],
      ['ThermoFisher', '', '', '', 'BELGIQUE', '', 'Monsieur', 'fr', '', ''],
      ['Estee Lauder', '', '', '', 'BELGIQUE', '', 'Monsieur', 'fr', '', ''],
      ['GSK WN36', '', '', '', 'BELGIQUE', '', 'Monsieur', 'fr', '', ''],
      ['Purna', '', '', '', 'BELGIQUE', '', 'Monsieur', 'fr', '', ''],
    ];
    for (const c of clients) insertClient.run(...c);
  }

  // Seed prices if empty
  const priceCount = db.prepare('SELECT COUNT(*) as c FROM prices').get().c;
  if (priceCount === 0) {
    const insertPrice = db.prepare(`INSERT INTO prices (code_fr, code_be, code_fourn, label_fr, label_nl, price_2025, price_2026) VALUES (?, ?, ?, ?, ?, ?, ?)`);
    const prices = [
      ['P00DEPLA', 'DPH', null, 'Deplacement', 'Verplaatsing', null, 123],
      ['P00MOHPE', 'MPH1', null, "Main d'oeuvre 8h-17h lu-ven", 'Arbeidsloon 8u-17u ma-vr', null, 135],
      ['P0015675', 'SB1221058', null, 'Tube Quartz 130 W', 'Kwartsbuis 130 W', null, 128],
      ['C0945562', 'SB1181537', null, 'JT TOR D40*3 EPDM BEWADES', 'JT TOR D40*3 EPDM BEWADES', null, 6.5],
      ['C0090344', 'SB1189267', '1-189267', 'JT PLA 32*24,5*3 PTFE BEWADES', 'JT PLA 32*24,5*3 PTFE BEWADES', null, 6.5],
      ['P0959132', 'K152005', null, 'INDICATEUR TESTOMAT TYPE TH 2005 500M', 'INDICATOR TESTOMAT TYPE TH 2005 500M', null, 215],
      ['P0959133', 'K152025', null, 'INDICATEUR TESTOMAT TYPE TH 2025 500M', 'INDICATOR TESTOMAT TYPE TH 2025 500M', null, 215],
      ['P0959134', 'K152100', null, 'INDICATEUR TESTOMAT TYPE TH 2100 500M', 'INDICATOR TESTOMAT TYPE TH 2100 500M', null, 215],
      ['P0959759', 'K152250', null, 'INDICATEUR TESTOMAT TYPE TH 2250 500M', 'INDICATOR TESTOMAT TYPE TH 2250 500M', null, 215],
      ['C0090343', 'SB1181539', null, 'JT TOR D30*5 EPDM BEWADES', 'JT TOR D30*5 EPDM BEWADES', null, 6.5],
      [null, '2620030195', null, 'Cell controller Membrel MK3/4', 'CELL-CONTROLLER MEMBREL MK III/IV', null, 5350],
      ['125697450', 'K8604047', null, 'Charge 9L p Piege Ozone SL5K', 'Lading 9L voor Ozon val SL5K', null, 625],
      [null, '2620030195', null, 'Cell controller Membrel MK3/4', 'Cell controller Membrel MK3/4', null, 5666],
      ['P0948436', 'K162022', '162022', 'Cellheart generateur d\'ozone', 'Cellheart ozon generator', null, 3750],
      ['P0015676', 'B23936', null, 'Lampe UV 130W', 'UV-lamp 130W', null, 646],
      [null, null, null, 'Spacers & joint Fleck 3900', 'Spacers & pakking Fleck 3900', null, 530],
      ['P0994201', null, null, 'Lampe UV 200 W', 'UV-lamp 200 W', null, 768],
      ['P0045538', 'SB1407181', null, 'Sensor pharma Bewades', 'Sensor pharma Bewades', null, 995],
      ['P0007472A', null, null, 'Osmoclean A', 'Osmoclean A', null, 217],
      ['P0007473A', null, null, 'Osmoclean B', 'Osmoclean B', null, 233],
      ['C0261557', 'SB2060608', '2-060608', 'Membrane de service duo 2-3', 'Service membraan duo 2-3', null, null],
      ['C0985601', 'SB2060567', '2-060567', 'Membrane de service duo 6-10', 'Service membraan duo 6-10', null, null],
      ['P0094571', 'K040999', '40999', 'Kit entretien Testomat', 'Onderhoudkit Testomat', null, null],
      ['P0944760', 'C144913', '144913', 'Kit electrovanne Septron line', 'Elektroventiel kit Septron line', null, null],
      ['P0915873', null, null, 'Membrane sul g20 TS', 'Membraan sul g20 TS', null, null],
    ];
    for (const p of prices) insertPrice.run(...p);
  }

  // Seed historical offers if empty
  const offerCount = db.prepare('SELECT COUNT(*) as c FROM offers').get().c;
  if (offerCount === 0) {
    const insertOffer = db.prepare(`INSERT INTO offers (offer_number, revision, client_id, client_reference, date, status, total_ht, po_number, won_amount) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`);
    const getClientId = (name) => {
      const row = db.prepare('SELECT id FROM clients WHERE name LIKE ?').get(`%${name}%`);
      return row ? row.id : null;
    };
    const offers = [
      ['PEX25100009', '01', 'Janssen', '', '2026-03-17', 'En cours', 5098, null, 0],
      ['NALB2025001', '01', 'UCB', '', '2025-11-14', 'En cours', 2090, null, 0],
      ['NALB2025002', '01', 'BWT', '', '2025-11-18', 'Gagne', 2106, null, 2106],
      ['NALB2025003', '01', 'Janssen', '', '2025-11-20', 'Perdu', 11716.53, null, 0],
      ['NALB2025004', '01', 'Janssen', '', '2025-11-20', 'Gagne', 2282.96, '4301644131', 2282.96],
      ['NALB2025005', '01', 'UCB', '', '2025-11-20', 'En cours', 1193, null, 0],
      ['NALB2025006', '01', 'Novo', '', '2025-11-24', 'En cours', 5840, null, 0],
      ['NALB2025007', '01', 'UCB', '', '2025-11-25', 'En cours', 629.16, null, 0],
      ['NALB2025008', '01', 'UCB', '', '2025-11-25', 'En cours', 1552.32, null, 0],
      ['PEX25100009-02', '01', 'Janssen', '', '2025-10-13', 'En cours', 4845.24, null, 0],
      ['NALB2025009', '01', 'ThermoFisher', '', '2025-12-15', 'Gagne', 8652.5, null, 8652.5],
      ['NALB2025010', '01', 'UCB', '', '2025-12-15', 'En cours', 2819, null, 0],
      ['NALB2025011', '01', 'Fujirebio', '', '2025-12-17', 'Perdu', 8357, null, 0],
      ['NALB2025012', '01', 'BWT', '', '2025-12-23', 'Gagne', 2819, null, 2819],
      ['NALB2025013', '01', 'UCB', '', '2025-12-23', 'Gagne', 14811, null, 14811],
      ['NALB20260001', '01', 'Fujirebio', '', '2026-01-08', 'En cours', 4826, null, 0],
      ['NALB20260002', '01', 'UCB', '6000027184', '2026-01-09', 'Gagne', 1481.5, null, 1481.5],
      ['NALB20260003', '01', 'UCB', '6000027206', '2026-01-09', 'Gagne', 685, null, 685],
      ['NALB20260004', '01', 'UCB', '', '2026-01-12', 'Gagne', 528, null, 528],
      ['NALB20260005', '01', 'ThermoFisher', '', '2026-01-12', 'Gagne', 1039, null, 1039],
      ['NALB20260006', '01', 'UCB', '6000027169', '2026-01-14', 'Gagne', 105, null, 105],
      ['NALB20260007', '01', 'Janssen', '', '2026-01-22', 'En cours', 6329, null, 0],
      ['NALB20260008', '01', 'UCB', '6000027253', '2026-01-22', 'En cours', 17565, null, 0],
      ['NALB20260009', '01', 'BWT', '', '2026-01-22', 'En cours', 10284, null, 0],
      ['NALB20260010', '01', 'UCB', '6000027022', '2026-01-29', 'En cours', 2405, null, 0],
      ['NALB20260011', '01', 'UCB', 'Intervention 28-29/01/2026', '2026-01-29', 'En cours', 4976, null, 0],
      ['NALB20260012', '01', 'Novo', '', '2026-02-02', 'En cours', 2656, null, 0],
      ['NALB20260013', '01', 'UCB', '6000027376', '', 'En cours', 0, null, 0],
      ['NALB20260014', '01', 'UCB', '6000027558', '2026-02-09', 'En cours', 4687, null, 0],
      ['NALB20260015', '01', 'UCB', 'Intervention 11-02-2026', '2026-02-12', 'Gagne', 4278, null, 4278],
      ['NALB20260016', '01', 'Estee', '', '2026-02-16', 'Perdu', 14863, null, 0],
      ['NALB20260017', '01', 'Novo', '', '2026-02-16', 'En cours', 3503, null, 0],
      ['NALB20260018', '01', 'UCB', '', '2026-02-16', 'En cours', 1625, null, 0],
      ['NALB20260019', '01', 'UCB', 'Intervention 17 & 19/02/2026', '2026-02-19', 'En cours', 1948, null, 0],
      ['NALB20260020', '01', 'Estee', 'Split NALB20260016', '2026-02-16', 'Perdu', 14200, null, 0],
      ['NALB20260021', '01', 'UCB', '6000027737', '2026-03-01', 'En cours', 6142, null, 0],
      ['NALB20260022', '01', 'GSK', 'Demande d\'offre', '2026-02-25', 'En cours', 116, null, 0],
      ['NALB20260023', '01', 'UCB', '6000027761', '2026-03-01', 'En cours', 25475, null, 0],
      ['NALB20260024', '01', 'Novo', 'Intervention du 02/03/2026', '2026-03-03', 'Gagne', 1068, '25702400', 1068],
      ['NALB20260025', '01', 'UCB', '', '2026-03-09', 'En cours', 4186, null, 0],
      ['NALB20260026', '01', 'UCB', 'Livraison Vanne fleck', '2026-03-09', 'En cours', 4740, null, 0],
      ['NALB20260027', '01', 'Purna', 'Intervention du 06/03/2026', '2026-03-13', 'En cours', 1385, null, 0],
      ['NALB20260028', '01', 'UCB', 'Reparation Testomat B7', '2026-03-17', 'En cours', 0, null, 0],
      ['NALB20260029', '01', 'Janssen', 'Intervention Janvier', '2026-03-17', 'En cours', 14939, null, 0],
      ['NALB20260030', '01', 'Janssen', 'Remplacement de membranes 146', '2026-03-17', 'En cours', 7461, null, 0],
      ['NALB20260031', '01', 'UCB', 'Remplacement membranes SUL', '2026-03-19', 'En cours', 9025, null, 0],
      ['NALB20260032', '01', 'UCB', 'intervention innovatec', '2026-03-19', 'En cours', 5648, null, 0],
      ['NALB20260033', '01', 'UCB', 'Demande d\'offre piece fleck', '2026-03-19', 'En cours', 0, null, 0],
      ['NALB20260034', '01', 'UCB', '6000028149', '2026-03-26', 'En cours', 3460, null, 0],
      ['NALB20260035', '01', 'GSK', 'Demande BC remplacement membranes', '2026-03-26', 'En cours', 0, null, 0],
      ['NALB20260036', '01', 'UCB', '', '2026-03-26', 'En cours', 0, null, 0],
      ['NALB20260037', '01', 'BWT', 'intervention GSK', '2026-03-26', 'En cours', 2086, null, 0],
      ['NALB20260038', '01', 'UCB', '6000027960', '2026-03-30', 'En cours', 601, null, 0],
      ['NALB20260039', '01', 'UCB', '6000027376', '2026-03-30', 'En cours', 4555, null, 0],
      ['NALB20260040', '01', 'UCB', '6000027720', '2026-03-30', 'En cours', 2649, null, 0],
      ['NALB20260041', '01', 'UCB', 'intervention de remplacement de cellule', '2026-04-01', 'Gagne', 4401, null, 4401],
      ['NALB20260042', '01', 'Novo', 'remplacement modules', '2026-04-14', 'En cours', 34058, null, 0],
      ['NALB20260043', '01', 'UCB', '', '', 'En cours', 0, null, 0],
    ];
    for (const o of offers) {
      const clientId = getClientId(o[2]);
      insertOffer.run(o[0], o[1], clientId, o[3], o[4], o[5], o[6], o[7], o[8]);
    }
  }
}

export default db;
