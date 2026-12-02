import { generateProject } from './conversion/generateProject.js';

export async function downloadProject(host, pages) {
  const files = generateProject(pages);
  const response = await fetch('/api/export', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: host + '-react', files }),
  });
  if (!response.ok) throw new Error('Export failed');

  const download = document.createElement('a');
  const objectUrl = URL.createObjectURL(await response.blob());
  download.href = objectUrl;
  download.download = host.replace(/[^a-z0-9-]/gi, '-') + '-react.zip';
  download.click();
  URL.revokeObjectURL(objectUrl);
}
