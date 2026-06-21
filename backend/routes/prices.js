import { Router } from 'express';
import db from '../database.js';

const router = Router();

router.get('/', (req, res) => {
  const prices = db.prepare('SELECT * FROM prices ORDER BY label_fr').all();
  res.json(prices);
});

router.post('/', (req, res) => {
  const { code_fr, code_be, code_fourn, label_fr, label_nl, price_2025, price_2026 } = req.body;
  const result = db.prepare(`INSERT INTO prices (code_fr, code_be, code_fourn, label_fr, label_nl, price_2025, price_2026) VALUES (?, ?, ?, ?, ?, ?, ?)`)
    .run(code_fr || null, code_be || null, code_fourn || null, label_fr, label_nl || null, price_2025 || null, price_2026 || null);
  res.json({ id: result.lastInsertRowid });
});

router.put('/:id', (req, res) => {
  const { code_fr, code_be, code_fourn, label_fr, label_nl, price_2025, price_2026 } = req.body;
  db.prepare(`UPDATE prices SET code_fr=?, code_be=?, code_fourn=?, label_fr=?, label_nl=?, price_2025=?, price_2026=? WHERE id=?`)
    .run(code_fr || null, code_be || null, code_fourn || null, label_fr, label_nl || null, price_2025 || null, price_2026 || null, req.params.id);
  res.json({ ok: true });
});

router.delete('/:id', (req, res) => {
  db.prepare('DELETE FROM prices WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
});

export default router;
