import { chromium } from 'playwright';
import { startCrawlProxy } from './crawlProxy.js';
import { parsePublicUrl } from './publicUrl.js';
import { sanitizeCapture } from './sanitizeCapture.js';

const pageLimit = 12;

export function crawlBrowserOptions(proxy) {
  return {
    headless: true,
    chromiumSandbox: true,
    proxy,
    args: [
      '--disable-quic',
      '--force-webrtc-ip-handling-policy=disable_non_proxied_udp',
      '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1',
    ],
  };
}

export async function crawlWebsite(origin, onPage) {
  const proxy = await startCrawlProxy();
  let browser;
  try {
    browser = await chromium.launch(crawlBrowserOptions(proxy.settings));
    const context = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      serviceWorkers: 'block',
    });
    const page = await context.newPage();
    const captureContext = await browser.newContext({
      offline: true,
      javaScriptEnabled: false,
      serviceWorkers: 'block',
    });
    await captureContext.route('**/*', route => route.abort());
    const capturePage = await captureContext.newPage();
    const queue = [origin.href];
    const visited = new Set();

    while (queue.length && visited.size < pageLimit) {
      const url = queue.shift();
      if (visited.has(url)) continue;
      visited.add(url);

      try {
        const response = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 25000 });
        if (response?.headers()['x-stack-crawl-blocked'] === '1') {
          throw new Error('The destination is blocked by the crawl network policy.');
        }
        await page.waitForTimeout(700);
        const { links, ...capture } = await capturePage.evaluate(sanitizeCapture, {
          html: await page.content(),
          url: parsePublicUrl(page.url()).href,
        });
        const image = await page.screenshot({ type: 'jpeg', quality: 60, fullPage: true });

        for (const href of links) {
          try {
            const target = new URL(href);
            if (
              target.origin === origin.origin && !visited.has(target.href) &&
              !queue.includes(target.href) && !target.hash &&
              !/\.(pdf|zip|png|jpe?g|gif|webp)$/i.test(target.pathname)
            ) {
              queue.push(target.href);
            }
          } catch {
            // Ignore invalid links and continue following the remaining URLs.
          }
        }
        onPage({ url, ...capture, screenshot: 'data:image/jpeg;base64,' + image.toString('base64') });
      } catch (error) {
        onPage({ url, title: new URL(url).pathname, error: error.message, html: '', css: [] });
      }
    }
  } finally {
    await browser?.close().catch(() => {});
    await proxy.close();
  }
}
