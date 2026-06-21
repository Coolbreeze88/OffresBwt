import { Router } from 'express';
import ExcelJS from 'exceljs';
import db from '../database.js';
import { generateStatsPdf } from '../services/statsPdf.js';

const router = Router();

// Helper: calculate total from lines (handles discounts)
function calcTotal(lines) {
  let subtotal = 0;
  for (const l of (lines || [])) {
    if (l.is_discount) {
      if (l.discount_type === 'percent') {
        subtotal -= subtotal * (l.unit_price / 100);
      } else {
        subtotal -= l.unit_price;
      }
    } else {
      subtotal += (l.quantity || 0) * (l.unit_price || 0);
    }
  }
  return subtotal;
}

// Helper: compute won amount when a subset of lines is accepted.
// Discounts are applied proportionally: % discount stays %, fixed discount is prorated by accepted/total ratio.
function calcAcceptedAmount(lines, acceptedIds) {
  const accSet = new Set((acceptedIds || []).map(String));
  let subtotalAll = 0;
  let subtotalAccepted = 0;
  for (const l of lines) {
    if (l.is_discount) continue;
    const lineTotal = (l.quantity || 0) * (l.unit_price || 0);
    subtotalAll += lineTotal;
    if (accSet.has(String(l.id))) subtotalAccepted += lineTotal;
  }
  if (subtotalAll === 0) return 0;
  const ratio = subtotalAccepted / subtotalAll;
  let total = subtotalAccepted;
  for (const l of lines) {
    if (!l.is_discount) continue;
    if (l.discount_type === 'percent') {
      total -= subtotalAccepted * ((l.unit_price || 0) / 100);
    } else {
      total -= (l.unit_price || 0) * ratio;
    }
  }
  return Math.max(0, total);
}

// Helper: insert offer lines
function insertLines(offerId, lines) {
  const stmt = db.prepare(`INSERT INTO offer_lines (offer_id, position, article_ref, description, quantity, unit_price, total_price, is_discount, discount_type) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  (lines || []).forEach((line, i) => {
    let totalPrice;
    if (line.is_discount) {
      // total_price will be recalculated on read
      totalPrice = line.discount_type === 'percent' ? 0 : -(line.unit_price || 0);
    } else {
      totalPrice = (line.quantity || 0) * (line.unit_price || 0);
    }
    stmt.run(offerId, i, line.article_ref || '', line.description || '', line.quantity || 0, line.unit_price || 0, totalPrice, line.is_discount ? 1 : 0, line.discount_type || null);
  });
}

// Get next offer number
router.get('/next-number', (req, res) => {
  const year = new Date().getFullYear();
  const prefix = `NALB${year}`;
  const rows = db.prepare(`SELECT offer_number FROM offers WHERE offer_number LIKE ?`).all(`${prefix}%`);
  let maxNum = 0;
  for (const row of rows) {
    const numStr = row.offer_number.replace(prefix, '');
    const num = parseInt(numStr, 10);
    if (!isNaN(num) && num > maxNum) maxNum = num;
  }
  const offerNumber = `${prefix}${String(maxNum + 1).padStart(4, '0')}`;
  res.json({ offer_number: offerNumber });
});

// Helper: SQL for latest revision per offer_number
const LATEST_REVISION_SQL = `
  SELECT o.* FROM offers o
  INNER JOIN (
    SELECT offer_number, MAX(CAST(revision AS INTEGER)) as max_rev
    FROM offers GROUP BY offer_number
  ) latest ON o.offer_number = latest.offer_number
    AND CAST(o.revision AS INTEGER) = latest.max_rev
`;

// Dashboard stats (latest version only) - Partiel splits between gagne (won_amount) and perdu (total_ht - won_amount)
router.get('/stats', (req, res) => {
  const gagne = db.prepare(`SELECT COALESCE(SUM(won_amount), 0) as total FROM (${LATEST_REVISION_SQL}) WHERE status = 'Gagne'`).get();
  const partielGagne = db.prepare(`SELECT COALESCE(SUM(won_amount), 0) as total FROM (${LATEST_REVISION_SQL}) WHERE status = 'Partiel'`).get();
  const perdu = db.prepare(`SELECT COALESCE(SUM(total_ht), 0) as total FROM (${LATEST_REVISION_SQL}) WHERE status = 'Perdu'`).get();
  const partielPerdu = db.prepare(`SELECT COALESCE(SUM(total_ht - won_amount), 0) as total FROM (${LATEST_REVISION_SQL}) WHERE status = 'Partiel'`).get();
  const encours = db.prepare(`SELECT COALESCE(SUM(total_ht), 0) as total FROM (${LATEST_REVISION_SQL}) WHERE status = 'En cours'`).get();
  const count = db.prepare(`SELECT status, COUNT(*) as c FROM (${LATEST_REVISION_SQL}) GROUP BY status`).all();
  res.json({
    gagne: gagne.total + partielGagne.total,
    perdu: perdu.total + partielPerdu.total,
    en_cours: encours.total,
    counts: Object.fromEntries(count.map(r => [r.status, r.c]))
  });
});

// Export offers to XLSX (option A: merged cells, one row per line, offer info merged)
router.get('/export', async (req, res) => {
  try {
    const { status, type, client_id, month, date_from, date_to } = req.query;

    // Latest revision per offer_number
    const offers = db.prepare(`
      SELECT o.*, c.name as client_name
      FROM (${LATEST_REVISION_SQL}) o
      LEFT JOIN clients c ON o.client_id = c.id
      ORDER BY o.date DESC, o.offer_number DESC
    `).all();

    const filtered = offers.filter(o => {
      if (status && o.status !== status) return false;
      if (type && (o.offer_type || 'offre') !== type) return false;
      if (client_id && String(o.client_id) !== String(client_id)) return false;
      if (month && !(o.date || '').startsWith(month)) return false;
      if (date_from && (o.date || '') < date_from) return false;
      if (date_to && (o.date || '') > date_to) return false;
      return true;
    });

    const wb = new ExcelJS.Workbook();
    wb.creator = 'BWT Offres';
    wb.created = new Date();
    const ws = wb.addWorksheet('Offres');

    ws.columns = [
      { header: 'N° Offre',     key: 'offer',     width: 18 },
      { header: 'Client',       key: 'client',    width: 24 },
      { header: 'Date',         key: 'date',      width: 12 },
      { header: 'Statut',       key: 'status',    width: 10 },
      { header: 'Type',         key: 'type',      width: 16 },
      { header: 'Reference',    key: 'ref',       width: 14 },
      { header: 'Designation',  key: 'desc',      width: 40 },
      { header: 'Qte',          key: 'qty',       width: 8  },
      { header: 'PU HT',        key: 'pu',        width: 12 },
      { header: 'Total ligne',  key: 'lineTotal', width: 13 },
      { header: 'Total offre',  key: 'offerTotal',width: 14 },
    ];

    // Header row styling
    ws.getRow(1).eachCell(c => {
      c.font = { bold: true, color: { argb: 'FFFFFFFF' } };
      c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E5AA8' } };
      c.alignment = { vertical: 'middle', horizontal: 'center' };
      c.border = { bottom: { style: 'thin', color: { argb: 'FF888888' } } };
    });
    ws.getRow(1).height = 22;
    ws.views = [{ state: 'frozen', ySplit: 1 }];

    const eurFmt = '#,##0.00 "€"';
    let row = 2;

    for (const o of filtered) {
      const lines = db.prepare('SELECT * FROM offer_lines WHERE offer_id = ? ORDER BY position').all(o.id);
      // Render at least one row per offer even if no lines, but normally there are lines
      const display = lines.length > 0 ? lines : [{ article_ref: '', description: '(aucune ligne)', quantity: '', unit_price: '', is_discount: 0 }];
      const startRow = row;
      const offerLabel = `${o.offer_number}-${o.revision}`;
      const typeLabel = (o.offer_type || 'offre') === 'bon_commande' ? 'Bon de commande' : "Demande d'offre";
      let statusLabel = o.status;
      if (o.status === 'Partiel') statusLabel = `Partiel (${(o.won_amount || 0).toLocaleString('fr-FR', { minimumFractionDigits: 2 })} € gagne)`;

      for (let i = 0; i < display.length; i++) {
        const l = display[i];
        const isDiscount = !!l.is_discount;
        let lineTotal;
        if (isDiscount) {
          lineTotal = l.discount_type === 'percent'
            ? `-${l.unit_price}%`
            : -(l.unit_price || 0);
        } else {
          lineTotal = (l.quantity || 0) * (l.unit_price || 0);
        }
        ws.addRow({
          offer:      i === 0 ? offerLabel : '',
          client:     i === 0 ? (o.client_name || '') : '',
          date:       i === 0 ? (o.date || '') : '',
          status:     i === 0 ? statusLabel : '',
          type:       i === 0 ? typeLabel : '',
          ref:        isDiscount ? 'REMISE' : (l.article_ref || ''),
          desc:       l.description || '',
          qty:        isDiscount ? '' : (l.quantity || 0),
          pu:         isDiscount && l.discount_type === 'percent' ? '' : (l.unit_price || 0),
          lineTotal:  lineTotal,
          offerTotal: i === 0 ? (o.total_ht || 0) : '',
        });
        const r = ws.getRow(row);
        r.getCell('pu').numFmt = eurFmt;
        if (typeof lineTotal === 'number') r.getCell('lineTotal').numFmt = eurFmt;
        r.getCell('offerTotal').numFmt = eurFmt;
        if (isDiscount) {
          r.eachCell(c => { c.font = { italic: true, color: { argb: 'FFB45309' } }; });
        }
        row++;
      }

      const endRow = row - 1;
      // Merge offer-level cells vertically
      if (endRow > startRow) {
        for (const col of ['A', 'B', 'C', 'D', 'E', 'K']) {
          ws.mergeCells(`${col}${startRow}:${col}${endRow}`);
          const cell = ws.getCell(`${col}${startRow}`);
          cell.alignment = { vertical: 'middle', horizontal: col === 'K' ? 'right' : (col === 'A' || col === 'C' ? 'center' : 'left') };
        }
      }

      // Bottom border on last line of the offer
      ws.getRow(endRow).eachCell(c => {
        c.border = { ...(c.border || {}), bottom: { style: 'thin', color: { argb: 'FFCCCCCC' } } };
      });
    }

    const buffer = await wb.xlsx.writeBuffer();
    const stamp = new Date().toISOString().slice(0, 10);
    const filename = `Offres_${stamp}.xlsx`;
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(Buffer.from(buffer));
  } catch (err) {
    console.error('Export error:', err);
    res.status(500).json({ error: err.message });
  }
});

// Export stats as PDF (honors same filters as Excel export)
router.get('/stats-pdf', async (req, res) => {
  try {
    const filters = {
      status: req.query.status,
      type: req.query.type,
      client_id: req.query.client_id,
      month: req.query.month,
      date_from: req.query.date_from,
      date_to: req.query.date_to,
    };
    const buffer = await generateStatsPdf(filters);
    const stamp = new Date().toISOString().slice(0, 10);
    const filename = `Stats_offres_${stamp}.pdf`;
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(buffer);
  } catch (err) {
    console.error('Stats PDF error:', err);
    res.status(500).json({ error: err.message });
  }
});

// List all offers (with follow-up summary: count + last follow-up date)
router.get('/', (req, res) => {
  const offers = db.prepare(`
    SELECT o.*, c.name as client_name, c.language as client_language,
      (SELECT MAX(CAST(revision AS INTEGER)) FROM offers o2 WHERE o2.offer_number = o.offer_number) as max_revision,
      (SELECT COUNT(*) FROM offer_followups f WHERE f.offer_id = o.id) as followup_count,
      (SELECT MAX(f.date) FROM offer_followups f WHERE f.offer_id = o.id) as last_followup
    FROM offers o
    LEFT JOIN clients c ON o.client_id = c.id
    ORDER BY o.offer_number DESC, CAST(o.revision AS INTEGER) DESC
  `).all();
  res.json(offers);
});

// List follow-ups for an offer
router.get('/:id/followups', (req, res) => {
  const rows = db.prepare('SELECT * FROM offer_followups WHERE offer_id = ? ORDER BY date DESC, id DESC').all(req.params.id);
  res.json(rows);
});

// Add a follow-up (relance) to an offer
router.post('/:id/followups', (req, res) => {
  try {
    const offer = db.prepare('SELECT id FROM offers WHERE id = ?').get(req.params.id);
    if (!offer) return res.status(404).json({ error: 'Offer not found' });
    const { date, channel, note } = req.body;
    const d = date || new Date().toISOString().split('T')[0];
    const result = db.prepare('INSERT INTO offer_followups (offer_id, date, channel, note) VALUES (?, ?, ?, ?)')
      .run(req.params.id, d, channel || 'email', note || '');
    res.json({ id: result.lastInsertRowid, date: d, channel: channel || 'email', note: note || '' });
  } catch (err) {
    console.error('Add follow-up error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// Delete a follow-up
router.delete('/:id/followups/:followupId', (req, res) => {
  try {
    db.prepare('DELETE FROM offer_followups WHERE id = ? AND offer_id = ?').run(req.params.followupId, req.params.id);
    res.json({ ok: true });
  } catch (err) {
    console.error('Delete follow-up error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// Get single offer with lines
router.get('/:id', (req, res) => {
  const offer = db.prepare(`
    SELECT o.*, c.name as client_name, c.language as client_language
    FROM offers o
    LEFT JOIN clients c ON o.client_id = c.id
    WHERE o.id = ?
  `).get(req.params.id);
  if (!offer) return res.status(404).json({ error: 'Offer not found' });
  const lines = db.prepare('SELECT * FROM offer_lines WHERE offer_id = ? ORDER BY position').all(req.params.id);
  res.json({ ...offer, lines });
});

// Create offer
router.post('/', (req, res) => {
  try {
    const { offer_number, revision, client_id, client_reference, date, status, validity, delivery_time, remarks, custom_body, lines, po_number, offer_type, intervention_dates } = req.body;
    const total_ht = calcTotal(lines);
    const rev = revision || '01';

    const existing = db.prepare('SELECT id FROM offers WHERE offer_number = ? AND revision = ?').get(offer_number, rev);
    if (existing) {
      return res.status(409).json({ error: `L'offre ${offer_number}-${rev} existe deja` });
    }

    const result = db.prepare(`INSERT INTO offers (offer_number, revision, client_id, client_reference, date, status, validity, delivery_time, remarks, custom_body, total_ht, po_number, won_amount, offer_type, intervention_dates) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`)
      .run(offer_number, rev, client_id, client_reference || '', date || new Date().toISOString().split('T')[0], status || 'En cours', validity || '1 mois', delivery_time || '2-4 semaines', remarks || '', custom_body || '', total_ht, po_number || '', offer_type || 'offre', intervention_dates || '');

    insertLines(result.lastInsertRowid, lines);
    res.json({ id: result.lastInsertRowid, offer_number });
  } catch (err) {
    console.error('Create offer error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// Update offer
router.put('/:id', (req, res) => {
  try {
    const { offer_number, revision, client_id, client_reference, date, status, validity, delivery_time, remarks, custom_body, lines, po_number, won_amount, offer_type, intervention_dates } = req.body;
    const total_ht = calcTotal(lines);

    db.prepare(`UPDATE offers SET offer_number=?, revision=?, client_id=?, client_reference=?, date=?, status=?, validity=?, delivery_time=?, remarks=?, custom_body=?, total_ht=?, po_number=?, won_amount=?, offer_type=?, intervention_dates=? WHERE id=?`)
      .run(offer_number, revision, client_id, client_reference, date, status, validity, delivery_time, remarks, custom_body, total_ht, po_number || '', won_amount || 0, offer_type || 'offre', intervention_dates || '', req.params.id);

    db.prepare('DELETE FROM offer_lines WHERE offer_id = ?').run(req.params.id);
    insertLines(req.params.id, lines);

    res.json({ ok: true });
  } catch (err) {
    console.error('Update offer error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// Update status only
router.patch('/:id/status', (req, res) => {
  const { status, won_amount, accepted_line_ids } = req.body;

  if (status === 'Partiel') {
    const ids = Array.isArray(accepted_line_ids) ? accepted_line_ids : [];
    const lines = db.prepare('SELECT * FROM offer_lines WHERE offer_id = ? ORDER BY position').all(req.params.id);
    const computed = calcAcceptedAmount(lines, ids);
    db.prepare('UPDATE offers SET status=?, won_amount=?, accepted_line_ids=? WHERE id=?')
      .run('Partiel', computed, JSON.stringify(ids), req.params.id);
    return res.json({ ok: true, won_amount: computed });
  }

  // Other statuses: clear partial selection
  if (won_amount !== undefined) {
    db.prepare('UPDATE offers SET status=?, won_amount=?, accepted_line_ids=NULL WHERE id=?').run(status, won_amount, req.params.id);
  } else {
    db.prepare('UPDATE offers SET status=?, accepted_line_ids=NULL WHERE id=?').run(status, req.params.id);
  }
  res.json({ ok: true });
});

// Create new version of an offer
router.post('/:id/new-version', (req, res) => {
  try {
    const offer = db.prepare('SELECT * FROM offers WHERE id = ?').get(req.params.id);
    if (!offer) return res.status(404).json({ error: 'Offer not found' });
    const lines = db.prepare('SELECT * FROM offer_lines WHERE offer_id = ? ORDER BY position').all(req.params.id);

    const maxRev = db.prepare('SELECT MAX(CAST(revision AS INTEGER)) as max_rev FROM offers WHERE offer_number = ?').get(offer.offer_number);
    const newRev = String((maxRev.max_rev || 1) + 1).padStart(2, '0');
    const today = new Date().toISOString().split('T')[0];

    const result = db.prepare(`INSERT INTO offers (offer_number, revision, client_id, client_reference, date, status, validity, delivery_time, remarks, custom_body, total_ht, po_number, won_amount, offer_type, intervention_dates) VALUES (?, ?, ?, ?, ?, 'En cours', ?, ?, ?, ?, ?, ?, 0, ?, ?)`)
      .run(offer.offer_number, newRev, offer.client_id, offer.client_reference, today, offer.validity, offer.delivery_time, offer.remarks, offer.custom_body, offer.total_ht, offer.po_number || '', offer.offer_type || 'offre', offer.intervention_dates || '');

    const newId = result.lastInsertRowid;
    const insertLine = db.prepare(`INSERT INTO offer_lines (offer_id, position, article_ref, description, quantity, unit_price, total_price, is_discount, discount_type) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`);
    lines.forEach(l => insertLine.run(newId, l.position, l.article_ref, l.description, l.quantity, l.unit_price, l.total_price, l.is_discount || 0, l.discount_type || null));

    res.json({ id: newId, offer_number: offer.offer_number, revision: newRev });
  } catch (err) {
    console.error('New version error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// Duplicate offer (new number)
router.post('/:id/duplicate', (req, res) => {
  try {
    const offer = db.prepare('SELECT * FROM offers WHERE id = ?').get(req.params.id);
    if (!offer) return res.status(404).json({ error: 'Offer not found' });
    const lines = db.prepare('SELECT * FROM offer_lines WHERE offer_id = ? ORDER BY position').all(req.params.id);

    const year = new Date().getFullYear();
    const prefix = `NALB${year}`;
    const rows = db.prepare(`SELECT offer_number FROM offers WHERE offer_number LIKE ?`).all(`${prefix}%`);
    let maxNum = 0;
    for (const row of rows) {
      const num = parseInt(row.offer_number.replace(prefix, ''), 10);
      if (!isNaN(num) && num > maxNum) maxNum = num;
    }
    const newNumber = `${prefix}${String(maxNum + 1).padStart(4, '0')}`;
    const today = new Date().toISOString().split('T')[0];

    const result = db.prepare(`INSERT INTO offers (offer_number, revision, client_id, client_reference, date, status, validity, delivery_time, remarks, custom_body, total_ht, po_number, won_amount, offer_type, intervention_dates) VALUES (?, '01', ?, ?, ?, 'En cours', ?, ?, ?, ?, ?, '', 0, ?, ?)`)
      .run(newNumber, offer.client_id, offer.client_reference, today, offer.validity, offer.delivery_time, offer.remarks, offer.custom_body, offer.total_ht, offer.offer_type || 'offre', offer.intervention_dates || '');

    const newId = result.lastInsertRowid;
    const insertLine = db.prepare(`INSERT INTO offer_lines (offer_id, position, article_ref, description, quantity, unit_price, total_price, is_discount, discount_type) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`);
    lines.forEach(l => insertLine.run(newId, l.position, l.article_ref, l.description, l.quantity, l.unit_price, l.total_price, l.is_discount || 0, l.discount_type || null));

    res.json({ id: newId, offer_number: newNumber });
  } catch (err) {
    console.error('Duplicate error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

router.delete('/:id', (req, res) => {
  try {
    db.prepare('DELETE FROM offer_lines WHERE offer_id = ?').run(req.params.id);
    db.prepare('DELETE FROM offers WHERE id = ?').run(req.params.id);
    res.json({ ok: true });
  } catch (err) {
    console.error('Delete error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

export default router;
