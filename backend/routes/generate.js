import { Router } from 'express';
import db from '../database.js';
import { generateOfferDocx } from '../services/docxGenerator.js';
import fs from 'fs';
import path from 'path';

const router = Router();
const OUTPUT_DIR = process.env.OUTPUT_DIR || '/app/output';

router.get('/:offerId', async (req, res) => {
  try {
    const offer = db.prepare('SELECT * FROM offers WHERE id = ?').get(req.params.offerId);
    if (!offer) return res.status(404).json({ error: 'Offer not found' });

    const client = db.prepare('SELECT * FROM clients WHERE id = ?').get(offer.client_id);
    if (!client) return res.status(404).json({ error: 'Client not found' });

    const lines = db.prepare('SELECT * FROM offer_lines WHERE offer_id = ? ORDER BY position').all(offer.id);
    const buffer = await generateOfferDocx(offer, client, lines);

    const filename = `BWT PB DVI - ${client.name} - ${offer.offer_number}-${offer.revision}.docx`;

    // Save to output dir
    if (!fs.existsSync(OUTPUT_DIR)) fs.mkdirSync(OUTPUT_DIR, { recursive: true });
    fs.writeFileSync(path.join(OUTPUT_DIR, filename), buffer);

    // Also send as download
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(buffer);
  } catch (err) {
    console.error('Generate error:', err);
    res.status(500).json({ error: err.message });
  }
});

export default router;
