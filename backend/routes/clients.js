import { Router } from 'express';
import db from '../database.js';

const router = Router();

router.get('/', (req, res) => {
  const clients = db.prepare('SELECT * FROM clients ORDER BY name').all();
  res.json(clients);
});

router.get('/:id', (req, res) => {
  const client = db.prepare('SELECT * FROM clients WHERE id = ?').get(req.params.id);
  if (!client) return res.status(404).json({ error: 'Client not found' });
  res.json(client);
});

router.post('/', (req, res) => {
  const { name, address, postal_code, city, country, contact_name, contact_title, language, delivery_address, billing_address } = req.body;
  const result = db.prepare(`INSERT INTO clients (name, address, postal_code, city, country, contact_name, contact_title, language, delivery_address, billing_address) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(name, address || '', postal_code || '', city || '', country || 'BELGIQUE', contact_name || '', contact_title || 'Monsieur', language || 'fr', delivery_address || '', billing_address || '');
  res.json({ id: result.lastInsertRowid });
});

router.put('/:id', (req, res) => {
  const { name, address, postal_code, city, country, contact_name, contact_title, language, delivery_address, billing_address } = req.body;
  db.prepare(`UPDATE clients SET name=?, address=?, postal_code=?, city=?, country=?, contact_name=?, contact_title=?, language=?, delivery_address=?, billing_address=? WHERE id=?`)
    .run(name, address, postal_code, city, country, contact_name, contact_title, language, delivery_address, billing_address, req.params.id);
  res.json({ ok: true });
});

router.delete('/:id', (req, res) => {
  db.prepare('DELETE FROM clients WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
});

export default router;
