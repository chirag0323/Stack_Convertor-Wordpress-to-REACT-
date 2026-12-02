import cors from 'cors';
import express from 'express';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import api from './routes.js';

const app = express();
const port = process.env.PORT || 3001;
const dist = fileURLToPath(new URL('../dist', import.meta.url));

app.use(cors());
app.use(express.json({ limit: '30mb' }));
app.use('/api', api);

try {
  await fs.access(dist);
  app.use(express.static(dist));
  app.get('*', (_request, response) => response.sendFile(path.join(dist, 'index.html')));
} catch {
  // Vite serves the frontend in development.
}

app.listen(port, () => console.log(`Stack converter API running on http://localhost:${port}`));
