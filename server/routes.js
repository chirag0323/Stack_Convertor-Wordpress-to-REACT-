import { Router } from 'express';
import { createJob, getJob, runJob } from './jobs.js';
import { parsePublicUrl } from './publicUrl.js';
import { streamZip, validateExport } from './zip.js';

const api = Router();

api.post('/crawl', (request, response) => {
  let origin;
  try {
    origin = parsePublicUrl(request.body?.url);
  } catch (error) {
    return response.status(400).json({ error: error.message });
  }

  const job = createJob(origin);
  response.status(202).json({ id: job.id });
  void runJob(job, origin);
});

api.get('/jobs/:id', (request, response) => {
  const job = getJob(request.params.id);
  if (!job) return response.status(404).json({ error: 'Project not found.' });
  if (job.status === 'crawling') {
    return response.json({ id: job.id, status: job.status, pagesFound: job.pages.length });
  }
  return response.json({ ...job, pages: job.pages.map(({ screenshot, ...page }) => page) });
});

api.post('/export', (request, response) => {
  let archive;
  try {
    archive = validateExport(request.body);
  } catch (error) {
    return response.status(400).json({ error: error.message });
  }
  streamZip(response, archive);
});

export default api;
