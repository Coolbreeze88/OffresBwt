import express from 'express';
import cors from 'cors';
import path from 'path';
import { fileURLToPath } from 'url';
import { initDatabase } from './database.js';
import offersRouter from './routes/offers.js';
import clientsRouter from './routes/clients.js';
import pricesRouter from './routes/prices.js';
import generateRouter from './routes/generate.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json());

// Serve frontend static files
app.use(express.static(path.join(__dirname, '..', 'frontend', 'dist')));

// API routes
app.use('/api/offers', offersRouter);
app.use('/api/clients', clientsRouter);
app.use('/api/prices', pricesRouter);
app.use('/api/generate', generateRouter);

// SPA fallback - toutes les routes non-API renvoient index.html
app.get('*', (req, res) => {
  if (req.path.startsWith('/api')) return res.status(404).json({ error: 'Not found' });
  res.sendFile(path.join(__dirname, '..', 'frontend', 'dist', 'index.html'));
});

initDatabase();

app.listen(PORT, '0.0.0.0', () => {
  console.log(`BWT Offres server running on http://localhost:${PORT}`);
});
