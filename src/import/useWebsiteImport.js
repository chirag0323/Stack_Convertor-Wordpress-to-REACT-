import { useEffect, useState } from 'react';

export function useWebsiteImport() {
  const [url, setUrl] = useState('');
  const [error, setError] = useState('');
  const [isCrawling, setCrawling] = useState(false);
  const [jobId, setJobId] = useState(null);
  const [project, setProject] = useState(null);

  async function startImport(event) {
    event.preventDefault();
    setError('');
    try {
      new URL(url);
    } catch {
      setError('Add a valid website URL to get started.');
      return;
    }

    setProject(null);
    setJobId(null);
    setCrawling(true);
    try {
      const response = await fetch('/api/crawl', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      setJobId(result.id);
    } catch (error) {
      setError(error.message);
      setCrawling(false);
    }
  }

  useEffect(() => {
    if (!isCrawling || !jobId) return;
    let active = true;
    let timer;

    async function poll() {
      try {
        const response = await fetch('/api/jobs/' + jobId);
        const result = await response.json();
        if (!active) return;
        if (!response.ok) throw new Error(result.error);
        if (result.status === 'crawling') {
          timer = setTimeout(poll, 1200);
          return;
        }
        if (result.status !== 'complete') throw new Error(result.error || 'Could not read that website.');
        const pages = result.pages.filter(page => page.html);
        if (!pages.length) throw new Error('No pages could be captured.');

        setProject({ host: new URL(url).hostname.replace(/^www\./, ''), pages });
        setCrawling(false);
      } catch (error) {
        if (active) {
          setError(error.message);
          setCrawling(false);
        }
      }
    }

    poll();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [isCrawling, jobId, url]);

  return { url, setUrl, error, isCrawling, startImport, project, closeProject: () => setProject(null) };
}
