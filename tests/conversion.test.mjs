import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { test } from 'node:test';
import express from 'express';
import { chromium } from 'playwright';
import { renderGeneratedPages, writeGeneratedFiles } from './renderGeneratedPages.mjs';

const modulePath = fileURLToPath(new URL('../src/editor/conversion/', import.meta.url));
const origin = 'https://capture.test';
const gif = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
const navigation = '<nav aria-label="Primary"><a href="/guide?view=full#summary">Guide</a> <a href="/">Home</a></nav>';
const card = '<article class="card"><h3>Starter</h3><p>Reusable card</p></article>';
const home = `<!doctype html><html lang="en"><head>
  <title>Captured home</title><base href="${origin}/assets/source/"><meta name="description" content="Saved description">
  <link rel="stylesheet" href="../external.css" media="print">
  <style>
    :root { --ink: rgb(25, 45, 65); }
    body[data-theme="ink"] > main { max-width: 680px; margin: auto; padding: 20px; color: var(--ink); }
    .cards { display: grid; grid-template-columns: repeat(2, 1fr); gap: 12px; }
    .asset-example { background-image: url("../bg photo.png"); }
    @font-face { font-family: Example; src: url("../example.woff2"); }
    @keyframes entrance { from { opacity: .5; } to { opacity: 1; } }
    @media(max-width: 600px) { .cards { grid-template-columns: 1fr; } }
  </style>
  <meta http-equiv="refresh" content="0;url=https://elsewhere.test">
</head><body data-theme="ink">${navigation}<header><h1>Home</h1></header><main>
  <section id="hero" aria-label="Hero"><h2>Edited heading</h2><p style="font-size:19px;color:#123456 !important;--accent:#BADA55">Edited <strong>copy</strong></p></section>
  <div class="cards">${card}${card}</div>
  <pre id="whitespace">  alpha
    beta &lt;script&gt; {value} &amp;   end</pre>
  <label for="terms">Terms</label><input id="terms" type="checkbox" checked disabled>
  <label for="message">Message</label><textarea id="message">  draft
text</textarea>
  <select aria-label="Plan"><option>A</option><option selected value="b">B</option></select>
  <img id="embedded" src="${gif}" alt="Portable image"><img id="remote" src="../icons/site icon.png" srcset="../icons/small.png 1x, ../icons/large.png 2x" alt="Remote">
  <svg viewBox="0 0 10 10" width="16" height="16" aria-hidden="true"><defs><path id="mark" d="M 0 0 L 10 10"></path></defs><use xlink:href="#mark" stroke-width="2"></use></svg>
  <a id="external" href="https://outside.test/info" target="_blank" rel="opener">External</a>
  <a id="unsafe" href="javascript:void(0)" onclick="console.log('unused')">Unsafe source</a>
  <section data-stack-element-id="editor-id"><p>Useful content</p></section>
  <script>window.__fromCapturedMarkup = true;</script><iframe title="Removed embed"></iframe><object></object>
</main></body></html>`;

function guide(title) {
  return `<!doctype html><html><head><title>${title}</title></head><body>${navigation}<header><h1>${title}</h1></header><main id="summary"><a href="#summary">Summary anchor</a></main></body></html>`;
}

const captures = [
  { url: origin + '/', title: 'Case study', html: home },
  { url: origin + '/guide?view=full', title: 'Case study', html: guide('Full guide') },
  { url: origin + '/guide?view=short', title: 'Case study', html: guide('Short guide') },
];

test('converts captured DOM to readable JSX, preserves CSS and builds safe routes and assets', async t => {
  const app = express();
  app.use('/modules', express.static(modulePath));
  app.get('/', (_request, response) => response.send('<!doctype html><title>Conversion test</title>'));
  const server = app.listen(0, '127.0.0.1');
  t.after(() => server.close());
  await new Promise((resolve, reject) => { server.once('listening', resolve); server.once('error', reject); });
  const browser = await chromium.launch({ executablePath: process.env.TEST_CHROMIUM_PATH });
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.route('https://**', route => route.abort());
  await page.goto('http://127.0.0.1:' + server.address().port);
  const files = await page.evaluate(async captures => {
    const { generateProject } = await import('/modules/generateProject.js');
    return generateProject(captures);
  }, captures);
  const pages = await renderGeneratedPages(files);
  const output = process.env.TEST_CONVERSION_OUTPUT;
  if (output) await writeGeneratedFiles(files, output);

  assert.deepEqual(Object.keys(files).filter(name => name.startsWith('src/pages/')), [
    'src/pages/PageCaseStudy.jsx', 'src/pages/PageCaseStudy2.jsx', 'src/pages/PageCaseStudy3.jsx',
  ]);
  assert.ok(files['src/components/Navbar.jsx']);
  assert.ok(files['src/components/Header.jsx'] && files['src/components/Header2.jsx']);
  assert.ok(files['src/components/Hero.jsx']);
  assert.equal((files['src/pages/PageCaseStudy.jsx'].match(/<Card \/>/g) ?? []).length, 2);
  assert.equal(Object.keys(files).filter(name => /src\/components\/Card\d*\.jsx/.test(name)).length, 1);
  assert.ok(files['src/pages/PageCaseStudy3.jsx'].includes('import Navbar'));
  assert.equal(pages[0].document.title, 'Captured home');
  assert.equal(pages[0].document.body['data-theme'], 'ink');
  const styles = pages[0].document.head.filter(descriptor => ['link', 'style'].includes(descriptor.tag));
  assert.equal(styles[0].attrs.href, origin + '/assets/external.css');
  assert.match(styles[1].css, /url\("https:\/\/capture.test\/assets\/bg%20photo.png"\)/);
  assert.match(styles[1].css, /@font-face[\s\S]+@keyframes[\s\S]+@media/);
  assert.ok(pages[0].document.head.some(descriptor => descriptor.attrs.name === 'description'));
  assert.deepEqual(pages.map(entry => [entry.paths[0], entry.search]), [['/', ''], ['/guide', '?view=full'], ['/guide', '?view=short']]);
  assert.match(pages[0].html, /href="\/guide\?view=full#summary"/);
  assert.match(pages[0].html, /href="https:\/\/outside.test\/info" target="_blank" rel="noopener noreferrer"/);
  assert.match(pages[0].html, /src="https:\/\/capture.test\/assets\/icons\/site%20icon.png"/);
  assert.match(pages[0].html, /srcset="https:\/\/capture.test\/assets\/icons\/small.png 1x/i);
  assert.match(pages[0].html, /for="terms"/);
  assert.match(pages[0].html, /checked=""/);
  assert.match(pages[0].html, /<option value="b" selected="">B/);
  assert.match(pages[0].html, /<svg viewBox="0 0 10 10"/);
  assert.match(pages[0].html, /xlink:href="#mark" stroke-width="2"/);
  assert.match(pages[0].html, /&lt;script&gt; \{value\} &amp;/);
  assert.match(pages[0].html, /<a id="unsafe">Unsafe source<\/a>/);
  assert.match(pages[0].html, /src="\/assets\/capture-1\.gif"/);
  const allSource = Object.values(files).join('\n');
  assert.doesNotMatch(allSource, /data-stack-|javascript:|__fromCapturedMarkup|dangerouslySetInnerHTML/);
  assert.match(files['README.md'], /Omitted unsupported or unsafe <script>/);
  assert.match(files['src/components/Hero.jsx'], /withPriority\(\{ color: "(?:#123456|rgb\(18, 52, 86\))" \}\)/);

});

const builtProject = process.env.TEST_CONVERSION_PROJECT;
test('production export matches desktop and mobile layout and navigates without an iframe', { skip: !builtProject }, async t => {
  const viteEntry = path.join(builtProject, 'node_modules', 'vite', 'dist', 'node', 'index.js');
  const { preview } = await import(pathToFileURL(viteEntry).href);
  const server = await preview({ root: builtProject, logLevel: 'silent', preview: { host: '127.0.0.1', port: 4201 } });
  t.after(() => server.httpServer.close());
  const previewUrl = 'http://127.0.0.1:' + server.httpServer.address().port + '/';
  const browser = await chromium.launch({ executablePath: process.env.TEST_CHROMIUM_PATH });
  t.after(() => browser.close());
  const baseline = await browser.newPage();
  const exported = await browser.newPage();
  for (const tab of [baseline, exported]) await tab.route('https://**', route => route.abort());
  const browserErrors = [];
  exported.on('pageerror', error => browserErrors.push(error.message));

  for (const width of [900, 430]) {
    for (const tab of [baseline, exported]) await tab.setViewportSize({ width, height: 720 });
    // Use the captured content with its active script and refresh already removed.
    await baseline.setContent(home.replace(/<meta http-equiv="refresh"[^>]*>|<script>[\s\S]*?<\/script>|<iframe[\s\S]*?<\/iframe>|<object><\/object>/g, ''));
    await exported.goto(previewUrl);
    await exported.getByRole('heading', { name: 'Edited heading' }).waitFor();
    const measure = tab => tab.evaluate(() => {
      const main = document.querySelector('main');
      const cards = [...document.querySelectorAll('.card')].map(card => {
        const box = card.getBoundingClientRect();
        return [box.x, box.y, box.width, box.height];
      });
      return {
        width: main.getBoundingClientRect().width, cards, whitespace: document.querySelector('pre').textContent,
        color: getComputedStyle(document.querySelector('#hero p')).color,
        font: getComputedStyle(document.querySelector('#hero p')).fontSize,
      };
    });
    assert.deepEqual(await measure(exported), await measure(baseline));
    await exported.waitForFunction(() => document.querySelector('#embedded')?.naturalWidth === 1);
  }

  assert.equal(await exported.title(), 'Captured home');
  assert.equal(await exported.locator('iframe').count(), 0);
  assert.equal(await exported.evaluate(() => window.__fromCapturedMarkup), undefined);
  await exported.evaluate(() => { window.__routeTest = 1; });
  await exported.getByRole('link', { name: 'Guide' }).click();
  await exported.getByRole('heading', { name: 'Full guide' }).waitFor();
  assert.equal(new URL(exported.url()).search, '?view=full');
  assert.equal(new URL(exported.url()).hash, '#summary');
  assert.equal(await exported.evaluate(() => window.__routeTest), 1);
  assert.equal(await exported.title(), 'Full guide');
  await exported.goto(new URL('/guide?view=short', previewUrl).href);
  await exported.getByRole('heading', { name: 'Short guide' }).waitFor();
  await exported.goto(new URL('/missing', previewUrl).href);
  await exported.getByRole('heading', { name: 'Page unavailable' }).waitFor();
  assert.deepEqual(browserErrors, []);
});
