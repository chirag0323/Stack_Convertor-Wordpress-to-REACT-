import { randomUUID } from 'node:crypto';
import { crawlWebsite } from './crawler.js';

const jobs = new Map();

export function createJob(origin) {
  const job = { id: randomUUID(), url: origin.href, status: 'crawling', pages: [], error: null };
  jobs.set(job.id, job);
  return job;
}

export function getJob(id) {
  return jobs.get(id);
}

export async function runJob(job, origin) {
  try {
    await crawlWebsite(origin, page => job.pages.push(page));
    job.status = job.pages.some(page => page.html) ? 'complete' : 'failed';
    if (job.status === 'failed') job.error = 'The site could not be read. Check the URL and try again.';
  } catch (error) {
    job.status = 'failed';
    job.error = error.message;
  }
}
