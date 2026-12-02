import assert from 'node:assert/strict';
import { test } from 'node:test';
import express from 'express';
import { chromium } from 'playwright';
import { build } from 'vite';
import api from '../server/routes.js';
import { renderGeneratedPages, writeGeneratedFiles } from './renderGeneratedPages.mjs';

function capture(url, title, body) {
  return { url, title, html: `<!doctype html><html><head><base href="${url}"></head><body><h1>${title}</h1>${body}</body></html>` };
}

test('imported editor keeps project changes isolated and exports edited pages', async t => {
  const bundle = await build({ logLevel: 'error', build: { write: false } });
  const assets = new Map(bundle.output.map(file => ['/' + file.fileName, file.code ?? file.source]));
  const app = express();
  app.use(express.json({ limit: '30mb' }));
  app.use('/api', api);
  app.use((request, response) => {
    const path = request.url === '/' ? '/index.html' : request.url;
    const type = path.endsWith('.js') ? 'text/javascript' : path.endsWith('.css') ? 'text/css' : 'text/html';
    const asset = assets.get(path);
    response.writeHead(asset === undefined ? 404 : 200, { 'Content-Type': type });
    response.end(asset);
  });
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve, reject) => {
    server.once('listening', resolve);
    server.once('error', reject);
  });
  t.after(() => server.close());
  const browser = await chromium.launch({ executablePath: process.env.TEST_CHROMIUM_PATH });
  t.after(() => browser.close());

  const alpha = 'https://alpha.test/';
  const beta = 'https://beta.test/';
  const historySite = 'https://history.test/';
  const dragSite = 'https://drag.test/';
  const structureSite = 'https://structure.test/';
  const styleSite = 'https://style.test/';
  const projects = {
    alpha: [
      capture(alpha, 'Alpha home', '<main id="content"><section id="story"><div id="copy"><p id="formatted">Keep <strong>bold</strong> and <em>italic</em>.</p><p id="empty"></p><a href="/about?view=team">Team</a><img alt="Cover image" width="32" height="32"></div></section></main>'),
      capture(alpha + 'about?view=work', 'Alpha work', '<section id="gallery">' +
        Array.from({ length: 120 }, (_, index) => '<p id="entry-' + index + '">Entry ' + index + '</p>').join('') + '</section>'),
      capture(alpha + 'about?view=team', 'Alpha team', '<p id="team">Team text</p>'),
    ],
    beta: [capture(beta, 'Beta home', '<p>Unedited Beta text</p>')],
    history: [
      capture(historySite, 'History home', '<p id="history-copy">Original copy</p>'),
      capture(historySite + 'second', 'History second', '<p id="second-copy">Second copy</p>'),
    ],
    drag: [capture(dragSite, 'Drag layout',
      '<main id="drag-main"><section id="outer"><div id="inner" style="width:min(700px,100%);box-sizing:border-box;padding:24px 70px;min-height:240px;border:1px solid #aaa">' +
      '<p id="first" style="padding:8px;height:42px">First marker</p><p id="second" style="padding:8px;height:42px">Second marker</p></div>' +
      '<p id="guard"><button id="protected-button" type="button">Protected button</button>' +
      '<img id="protected-image" alt="Protected image" width="48" height="48"></p></section>' +
      '<div style="height:950px"></div><section id="bottom" style="height:180px">Bottom container</section>' +
      '<div style="height:160px"></div></main>')],
    structure: [capture(structureSite, 'Structure layout',
      '<main id="layout"><div id="flex-row" style="display:flex;gap:18px">' +
      '<p id="move-a" class="original" style="width:145px">Alpha <strong>text</strong></p><p id="move-b" style="width:145px">Beta text</p></div>' +
      '<section id="nest-source"><div id="cycle-target">Nested content</div></section>' +
      '<section id="nest-target"><p id="existing">Existing content</p></section><p id="outside">External reference</p>' +
      '<section id="references"><p id="note">Help text</p><label for="ref-input">Name</label>' +
      '<input id="ref-input" aria-describedby="note outside"><a href="https://structure.test/#note">Jump</a></section>' +
      '<div id="big-list">' + Array.from({ length: 120 }, (_, index) => '<p id="item-' + index + '">Item ' + index + '</p>').join('') +
      '</div><div id="bottom-grid" style="display:grid;grid-template-columns:140px 140px;gap:15px">' +
      '<p id="bottom-a">Bottom alpha</p><p id="bottom-b">Bottom beta</p></div><div style="height:100px"></div></main>')],
    style: [
      capture(styleSite, 'Style layout', '<style>.style-parent{font-size:20px;color:rgb(20,40,60)}#styled{letter-spacing:2px}</style>' +
        '<main class="style-parent"><p id="styled" style="padding:2px 4px 6px 8px">Styled <strong>copy</strong></p>' +
        '<div id="style-layout" style="padding:12px"><p>First card</p><p>Second card</p></div>' +
        '<picture><source srcset="first.png 1x"><img id="style-image" alt="Original image" width="80" height="48" sizes="50vw"></picture>' +
        '<a id="style-link" href="#styled">Original link</a><button id="style-button">Original button</button></main>'),
      capture(styleSite + 'second', 'Style second', '<p id="other-style" style="font-size:17px">Second page style</p>'),
    ],
    empty: [{ url: 'https://empty.test/', html: '' }],
  };
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  page.setDefaultTimeout(5000);
  await page.route('https://fonts.googleapis.com/**', route => route.abort());
  await page.route('**/api/crawl', route => {
    const { url } = route.request().postDataJSON();
    const id = new URL(url).hostname.split('.')[0];
    return route.fulfill({ status: 202, json: { id } });
  });
  await page.route('**/api/jobs/*', route => {
    const id = new URL(route.request().url()).pathname.split('/').pop();
    return route.fulfill({ json: { status: 'complete', pages: projects[id] } });
  });
  let exported;
  await page.route('**/api/export', route => {
    exported = route.request().postDataJSON();
    return route.continue();
  });
  const baseUrl = 'http://127.0.0.1:' + server.address().port;
  await page.goto(baseUrl);
  const preview = page.frameLocator('iframe');
  const settings = page.getByRole('textbox', { name: 'Text', exact: true });

  await t.test('preserves invalid crawl and missing job response contracts', async () => {
    const invalid = await fetch(baseUrl + '/api/crawl', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: 'invalid' }),
    });
    assert.equal(invalid.status, 400);
    assert.deepEqual(await invalid.json(), { error: 'Enter a valid website URL.' });

    const missing = await fetch(baseUrl + '/api/jobs/missing');
    assert.equal(missing.status, 404);
    assert.deepEqual(await missing.json(), { error: 'Project not found.' });

    const invalidZip = await fetch(baseUrl + '/api/export', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ files: { '../note.txt': 'fixture' } }),
    });
    assert.equal(invalidZip.status, 400);
    assert.deepEqual(await invalidZip.json(), { error: 'Invalid export file path.' });
    assert.equal(invalidZip.headers.has('content-disposition'), false);
  });

  async function importSite(url) {
    await page.getByRole('textbox', { name: 'WordPress website URL' }).fill(url);
    await page.getByRole('button', { name: 'Convert website' }).click();
  }

  await importSite(alpha);
  await preview.getByRole('heading', { name: 'Alpha home' }).waitFor();

  await t.test('reports session status and disables imported history controls', async () => {
    await page.getByText('No session edits').waitFor();
    assert.equal(await page.locator('.preview iframe').getAttribute('sandbox'), 'allow-same-origin');
    assert.equal(await page.getByRole('button', { name: 'Undo' }).isDisabled(), true);
    assert.equal(await page.getByRole('button', { name: 'Redo' }).isDisabled(), true);
  });

  await t.test('zooms the canvas without changing viewport dimensions and fits it again', async () => {
    const iframe = page.locator('.preview iframe');
    const zoom = page.locator('.canvas-zoom-value');
    await page.waitForFunction(() => document.querySelector('.canvas-zoom-value').textContent !== '100%');
    const fitted = Number.parseInt(await zoom.textContent(), 10);
    await page.getByRole('button', { name: 'Zoom in', exact: true }).click();
    assert.ok(Number.parseInt(await zoom.textContent(), 10) > fitted);
    assert.equal(await iframe.evaluate(node => node.clientWidth), 1440);
    assert.equal(await page.getByRole('button', { name: 'Fit to canvas' }).getAttribute('aria-pressed'), 'false');
    await page.getByRole('button', { name: 'Fit to canvas' }).click();
    await page.waitForFunction(expected => document.querySelector('.editor-metrics').textContent.endsWith(expected), fitted + '%');
    assert.equal(Number.parseInt(await zoom.textContent(), 10), fitted);
  });

  await t.test('applies the desktop, tablet, and mobile iframe sizes', async () => {
    const buttons = page.locator('.devices button');
    for (const [index, width, height] of [[1, 768, 1024], [2, 390, 844], [0, 1440, 900]]) {
      await buttons.nth(index).click();
      await page.waitForFunction(({ width, height }) => {
        const frame = document.querySelector('.preview iframe');
        return frame.clientWidth === width && frame.clientHeight === height;
      }, { width, height });
      await preview.getByRole('heading', { name: 'Alpha home' }).waitFor();
    }
  });

  await t.test('preserves inline markup and edits empty elements', async () => {
    await preview.locator('#formatted').dblclick();
    await settings.fill('Keep strong and italic.');
    assert.equal(await preview.locator('#formatted strong').textContent(), 'strong');
    assert.equal(await preview.locator('#formatted em').textContent(), 'italic');
    await preview.locator('#empty').dblclick();
    assert.equal(await settings.inputValue(), '');
    await settings.fill('Previously empty');
    await settings.fill('');
    await settings.fill('Previously empty');
    assert.equal(await preview.locator('#empty').textContent(), 'Previously empty');
    await page.getByText('Changes kept for this session').waitFor();
  });

  await t.test('selects zoomed canvas elements and synchronizes nested Layers and the inspector', async () => {
    await page.getByRole('tab', { name: 'Layers' }).click();
    const tree = page.getByRole('tree', { name: 'Page layers' });
    const story = tree.getByRole('treeitem', { name: 'story <section>' });
    await tree.getByRole('button', { name: 'Collapse story <section>' }).click();
    assert.equal(await story.getAttribute('aria-level'), '3');
    assert.equal(await story.getAttribute('aria-expanded'), 'false');

    await page.getByRole('button', { name: 'Zoom in', exact: true }).click();
    const image = preview.getByRole('img', { name: 'Cover image' });
    await image.hover();
    assert.equal(await image.getAttribute('data-stack-hover'), '');
    await image.click();
    assert.equal(await image.getAttribute('data-stack-selected'), '');
    await preview.locator('[data-stack-editor-label]').filter({ hasText: 'Cover image' }).waitFor();
    const imageLayer = tree.getByRole('treeitem', { name: 'Cover image <img>' });
    assert.equal(await imageLayer.getAttribute('aria-selected'), 'true');
    await page.getByText('No editable text on this element.').waitFor();
    assert.equal(await page.getByRole('textbox', { name: 'Alternative text' }).inputValue(), 'Cover image');

    await page.getByRole('button', { name: 'Select parent copy' }).click();
    assert.equal(await preview.locator('#copy').getAttribute('data-stack-selected'), '');
    const search = page.getByRole('textbox', { name: 'Search layers' });
    await search.fill('formatted');
    assert.equal(await imageLayer.count(), 0);
    await tree.getByRole('button', { name: 'Select formatted <p>' }).click();
    assert.equal(await preview.locator('#formatted').getAttribute('data-stack-selected'), '');
    assert.equal(await settings.inputValue(), 'Keep strong and italic.');
    await search.clear();
    await page.getByRole('button', { name: 'Fit to canvas' }).click();
    await page.getByRole('tab', { name: 'Pages' }).click();
  });

  await t.test('virtualizes an expanded page and reveals a selected offscreen layer', async () => {
    const originalId = await preview.locator('#formatted').getAttribute('data-stack-element-id');
    assert.ok(originalId);
    await page.getByRole('button', { name: 'Alpha work', exact: true }).click();
    await preview.getByRole('heading', { name: 'Alpha work' }).waitFor();
    await page.getByText('No element selected').waitFor();
    await page.getByRole('tab', { name: 'Layers' }).click();
    const lastEntry = preview.locator('#entry-119');
    await lastEntry.click();
    await preview.locator('[data-stack-editor-label]').filter({ hasText: 'entry-119' }).waitFor();
    const layers = page.getByRole('tree', { name: 'Page layers' });
    const selected = layers.getByRole('treeitem', { name: 'entry-119 <p>' });
    await selected.waitFor();
    assert.equal(await selected.getAttribute('aria-selected'), 'true');
    assert.ok(await layers.getByRole('treeitem').count() < 60);
    await page.getByRole('tab', { name: 'Pages' }).click();
    await page.getByRole('button', { name: 'Alpha home', exact: true }).click();
    await preview.locator('#formatted').waitFor();
    assert.equal(await preview.locator('#formatted').getAttribute('data-stack-element-id'), originalId);
    assert.equal(await preview.locator('#formatted').getAttribute('data-stack-selected'), null);
  });

  await t.test('matches query-specific links and keeps edits across page switches', async () => {
    await preview.getByRole('link', { name: 'Team' }).click();
    assert.equal(await preview.getByRole('link', { name: 'Team' }).getAttribute('data-stack-selected'), '');
    await preview.getByRole('heading', { name: 'Alpha home' }).waitFor();
    await page.getByRole('button', { name: 'Preview', exact: true }).click();
    await preview.getByRole('link', { name: 'Team' }).click();
    await preview.getByRole('heading', { name: 'Alpha team' }).waitFor();
    await page.getByRole('button', { name: 'Exit preview', exact: true }).click();
    assert.equal(await settings.count(), 0);
    await preview.locator('#team').dblclick();
    await settings.fill('Edited team');
    await page.getByRole('button', { name: 'Alpha home', exact: true }).click();
    await preview.getByText('Previously empty').waitFor();
    assert.equal(await preview.locator('#formatted strong').textContent(), 'strong');
  });

  await t.test('previews edited content with panels hidden and editing disabled', async () => {
    await page.getByRole('button', { name: 'Preview', exact: true }).click();
    assert.equal(await page.getByRole('tab', { name: 'Pages' }).isVisible(), false);
    assert.equal(await page.getByRole('complementary', { name: 'Property inspector' }).isVisible(), false);
    await preview.locator('#formatted').dblclick();
    assert.equal(await preview.locator('#formatted').getAttribute('contenteditable'), null);
    assert.equal(await preview.locator('#formatted').getAttribute('data-stack-selected'), null);
    assert.equal(await preview.locator('[data-stack-editor-label]').isVisible(), false);
    await page.getByRole('button', { name: 'Exit preview' }).click();
    await preview.locator('#formatted').dblclick();
    assert.equal(await settings.inputValue(), 'Keep strong and italic.');
  });

  await t.test('exposes workspace tabs and inserts existing sections', async () => {
    const pages = page.getByRole('tab', { name: 'Pages' });
    await pages.focus();
    await pages.press('ArrowRight');
    await page.getByRole('tree', { name: 'Page layers' }).waitFor();
    await page.getByRole('tab', { name: 'Insert' }).click();
    const search = page.getByRole('textbox', { name: 'Search insert library' });
    await search.fill('no matching item');
    await page.getByText('No items match your search.').waitFor();
    await search.fill('hero');
    await page.getByRole('button', { name: 'Hero', exact: true }).click();
    const headline = preview.getByRole('heading', { name: 'Your new headline' });
    await headline.waitFor();
    const insertedId = await headline.getAttribute('data-stack-element-id');
    assert.ok(insertedId);
    await page.getByRole('tab', { name: 'Layers' }).click();
    const inserted = page.getByRole('treeitem', { name: 'Hero <section>', selected: true });
    await inserted.waitFor();
    await headline.click();
    assert.equal(await settings.inputValue(), 'Your new headline');
    await pages.click();
    await page.getByRole('button', { name: 'Alpha work', exact: true }).click();
    await preview.getByRole('heading', { name: 'Alpha work' }).waitFor();
    await page.getByRole('button', { name: 'Alpha home', exact: true }).click();
    await headline.waitFor();
    assert.equal(await headline.getAttribute('data-stack-element-id'), insertedId);
  });

  await t.test('keeps the canvas and both panels accessible on a narrow screen', async () => {
    await page.setViewportSize({ width: 390, height: 844 });
    try {
      const canvas = await page.locator('.editor-canvas').boundingBox();
      const sidebar = await page.getByRole('complementary', { name: 'Site workspace' }).boundingBox();
      const inspector = await page.getByRole('complementary', { name: 'Property inspector' }).boundingBox();
      assert.ok(sidebar.y >= canvas.y + canvas.height);
      assert.ok(Math.abs(sidebar.y - inspector.y) <= 1);
      assert.ok(inspector.x + inspector.width <= 390);
    } finally {
      await page.setViewportSize({ width: 1440, height: 900 });
    }
  });

  await t.test('downloads edited active and inactive pages without editor markers', async () => {
    const download = page.waitForEvent('download');
    const zipResponse = page.waitForResponse('**/api/export');
    await page.getByRole('button', { name: 'Export React ZIP' }).click();
    assert.equal((await download).suggestedFilename(), 'alpha-test-react.zip');
    const response = await zipResponse;
    assert.equal(response.status(), 200);
    assert.equal(response.headers()['content-disposition'], 'attachment; filename="alpha-test-react.zip"');
    const zip = await response.body();
    assert.equal(zip.subarray(0, 4).toString('hex'), '504b0304');
    assert.equal(zip.includes(Buffer.from('src/pages/')), true);
    assert.match(exported.files['src/App.jsx'], /BrowserRouter/);
    assert.doesNotMatch(exported.files['src/App.jsx'], /srcDoc|<iframe/);
    const pages = await renderGeneratedPages(exported.files);
    assert.match(pages[0].html, /<strong>strong<\/strong>/);
    assert.match(pages[0].html, /Previously empty/);
    assert.match(pages[2].html, /Edited team/);
    assert.doesNotMatch(pages.map(p => p.html).join(''), /data-stack-(editor-|selected|hover|element-id|added)|contenteditable/);
  });

  await t.test('starts a different, smaller import at its first page with clean state', async () => {
    await page.getByRole('button', { name: 'Alpha team', exact: true }).click();
    await preview.getByText('Edited team').waitFor();
    await preview.locator('#team').dblclick();
    await settings.waitFor();
    await page.locator('.devices button').nth(2).click();
    await page.getByRole('button', { name: 'Back to import' }).click();
    await importSite(beta);
    await preview.getByRole('heading', { name: 'Beta home' }).waitFor();
    await page.getByText('Page 1 of 1').waitFor();
    await page.getByText('No session edits').waitFor();
    assert.equal(await settings.count(), 0);
    assert.equal(await page.locator('.mock-site').count(), 0);
    assert.equal(await preview.getByText('Previously empty').count(), 0);
    assert.equal(await page.locator('.preview.desktop').count(), 1);
  });

  await t.test('handles a result without captured pages on the import screen', async () => {
    await page.getByRole('button', { name: 'Back to import' }).click();
    await importSite('https://empty.test/');
    await page.getByText('No pages could be captured.').waitFor();
    assert.equal(await page.locator('.editor').count(), 0);
  });

  const undo = page.getByRole('button', { name: 'Undo', exact: true });
  const redo = page.getByRole('button', { name: 'Redo', exact: true });
  const historyCopy = preview.locator('#history-copy');
  const pagesTab = page.getByRole('tab', { name: 'Pages' });
  const layersTab = page.getByRole('tab', { name: 'Layers' });
  const insertTab = page.getByRole('tab', { name: 'Insert' });
  const added = preview.getByRole('heading', { name: 'Your new headline' });

  await t.test('groups inspector changes and restores selection, Layers and stable IDs', async () => {
    await importSite(historySite);
    await historyCopy.click();
    const id = await historyCopy.getAttribute('data-stack-element-id');
    await layersTab.click();
    await settings.fill('First draft');
    await settings.fill('Last draft');
    await undo.click();
    await preview.getByText('Original copy').waitFor();
    assert.equal(await settings.inputValue(), 'Original copy');
    assert.equal(await historyCopy.getAttribute('data-stack-element-id'), id);
    const row = page.getByRole('treeitem', { name: 'history-copy <p>', selected: true });
    await row.waitFor();
    assert.equal(await undo.isDisabled(), true);

    await redo.click();
    await preview.getByText('Last draft').waitFor();
    assert.equal(await settings.inputValue(), 'Last draft');
    assert.equal(await historyCopy.getAttribute('data-stack-selected'), '');
    await row.waitFor();

    await page.getByRole('button', { name: 'Preview', exact: true }).click();
    assert.equal(await undo.isDisabled(), true);
    assert.equal(await redo.isDisabled(), true);
    await preview.locator('body').press('Control+z');
    await preview.getByText('Last draft').waitFor();
    await page.getByRole('button', { name: 'Exit preview', exact: true }).click();
  });

  await t.test('handles history shortcuts in the iframe and workspace and clears redo after a new edit', async () => {
    await preview.locator('body').press('Control+z');
    await preview.getByText('Original copy').waitFor();
    await layersTab.press('Meta+Shift+z');
    await preview.getByText('Last draft').waitFor();
    await layersTab.press('Meta+z');
    await preview.getByText('Original copy').waitFor();
    await layersTab.press('Control+y');
    await preview.getByText('Last draft').waitFor();
    await layersTab.press('Control+z');
    await preview.getByText('Original copy').waitFor();
    await layersTab.press('Control+Shift+z');
    await preview.getByText('Last draft').waitFor();

    await undo.click();
    await historyCopy.click();
    await settings.fill('Branch copy');
    await preview.getByText('Branch copy').waitFor();
    assert.equal(await redo.isDisabled(), true);
  });

  async function readHistoryExport() {
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Export React ZIP' }).click();
    await download;
    return renderGeneratedPages(exported.files);
  }

  await t.test('undoes and redoes insertion, clears invalid selection and exports the restored version', async () => {
    await insertTab.click();
    await page.getByRole('button', { name: 'Hero', exact: true }).click();
    await added.waitFor();
    const id = await added.getAttribute('data-stack-element-id');
    await undo.click();
    await page.getByText('No element selected').waitFor();
    assert.equal(await added.count(), 0);
    const undone = await readHistoryExport();
    assert.match(undone[0].html, /Branch copy/);
    assert.doesNotMatch(undone[0].html, /Your new headline/);

    await redo.click();
    await added.waitFor();
    assert.equal(await added.getAttribute('data-stack-element-id'), id);
    assert.equal(await added.getAttribute('data-stack-selected'), null);
    const redone = await readHistoryExport();
    assert.match(redone[0].html, /Your new headline/);
    assert.doesNotMatch(redone[0].html, /data-stack-|contenteditable/);
    await undo.click();
    await preview.getByText('Branch copy').waitFor();
  });

  await t.test('keeps page history independent and leaves native shortcuts in editable controls', async () => {
    await pagesTab.click();
    await page.getByRole('button', { name: 'History second', exact: true }).click();
    const second = preview.locator('#second-copy');
    await second.dblclick();
    assert.equal(await undo.isDisabled(), true);
    assert.equal(await redo.isDisabled(), true);

    const iframe = page.locator('iframe');
    async function assertNativeUndo(field) {
      // Verify forwarding without depending on the headless browser's native undo grouping.
      const originalFrame = await iframe.elementHandle();
      try {
        const allowed = await field.evaluate(element => element.dispatchEvent(new KeyboardEvent('keydown', {
          key: 'z', ctrlKey: true, bubbles: true, cancelable: true,
        })));
        assert.equal(allowed, true);
        assert.equal(await originalFrame.evaluate(node => node.isConnected), true);
      } finally {
        await originalFrame.dispose();
      }
    }

    await second.press('End');
    await second.pressSequentially(' XY');
    await preview.getByText('Second copy XY').waitFor();
    await assertNativeUndo(second);
    assert.equal(await second.getAttribute('contenteditable'), 'plaintext-only');

    // Reset the canvas through document history, then independently exercise the inspector.
    await undo.click();
    await preview.getByText('Second copy', { exact: true }).waitFor();
    await second.click();
    await settings.press('End');
    await settings.pressSequentially('!');
    await preview.getByText('Second copy!').waitFor();
    await assertNativeUndo(settings);
    await undo.click();
    await preview.getByText('Second copy', { exact: true }).waitFor();

    await second.dblclick();
    await second.press('End');
    await second.pressSequentially(' done');
    await preview.getByText('Second copy done').waitFor();
    await undo.click();
    await preview.getByText('Second copy', { exact: true }).waitFor();
    await redo.click();
    await preview.getByText('Second copy done').waitFor();

    await page.getByRole('button', { name: 'History home', exact: true }).click();
    await preview.getByText('Branch copy').waitFor();
    assert.equal(await redo.isEnabled(), true);
    await page.getByRole('button', { name: 'History second', exact: true }).click();
    await preview.getByText('Second copy done').waitFor();
    assert.equal(await redo.isDisabled(), true);
  });

  await t.test('starts the next imported project with empty history', async () => {
    await page.getByRole('button', { name: 'Back to import' }).click();
    await importSite(beta);
    await preview.getByRole('heading', { name: 'Beta home' }).waitFor();
    assert.equal(await undo.isDisabled(), true);
    assert.equal(await redo.isDisabled(), true);
    await page.getByText('No session edits').waitFor();
  });

  const dragPreview = page.locator('.insert-drag-preview');
  const indicator = position => page.locator('.insert-indicator[data-placement="' + position + '"]');
  async function startDrag(name) {
    const item = page.getByRole('button', { name, exact: true });
    await item.scrollIntoViewIfNeeded();
    const { x, y, width, height } = await item.boundingBox();
    await page.mouse.move(x + width / 2, y + height / 2);
    await page.mouse.down();
  }
  async function moveDrag(target, xRatio, yRatio) {
    const { x, y, width, height } = await target.boundingBox();
    await page.mouse.move(x + width * xRatio, y + height * yRatio, { steps: 12 });
  }

  await t.test('rejects invalid nested drops, clears canceled gestures and hides Insert in Preview', async () => {
    await page.getByRole('button', { name: 'Back to import' }).click();
    await importSite(dragSite);
    await preview.getByRole('heading', { name: 'Drag layout' }).waitFor();
    await insertTab.click();

    await startDrag('Heading');
    await moveDrag(preview.locator('#protected-button'), .8, .5);
    await indicator('invalid').waitFor();
    await page.mouse.up();
    await dragPreview.waitFor({ state: 'hidden' });
    assert.equal(await preview.getByRole('heading', { name: 'New heading' }).count(), 0);
    assert.equal(await undo.isDisabled(), true);

    await startDrag('Link');
    await moveDrag(preview.locator('#protected-button'), .8, .5);
    await indicator('after').waitFor();
    await page.keyboard.press('Escape');
    await page.mouse.up();
    await dragPreview.waitFor({ state: 'hidden' });
    assert.equal(await preview.getByRole('link', { name: 'Read more' }).count(), 0);
    assert.equal(await undo.isDisabled(), true);

    await startDrag('Heading');
    await moveDrag(preview.locator('#protected-image'), .5, .5);
    await indicator('invalid').waitFor();
    await page.mouse.up();
    assert.equal(await undo.isDisabled(), true);
    await page.getByRole('button', { name: 'Preview', exact: true }).click();
    assert.equal(await page.getByRole('button', { name: 'Heading', exact: true }).isVisible(), false);
    assert.equal(await dragPreview.isVisible(), false);
    await page.getByRole('button', { name: 'Exit preview', exact: true }).click();
  });

  await t.test('places real pointer drops before, inside and after nested elements at non-default zoom', async () => {
    await page.getByRole('button', { name: 'Zoom in', exact: true }).click();
    const inner = preview.locator('#inner');
    await startDrag('Heading');
    await moveDrag(preview.locator('#first'), .5, .1);
    await indicator('before').waitFor();
    await page.mouse.up();
    await inner.locator('h2 + #first').waitFor();

    await startDrag('Divider');
    await moveDrag(preview.locator('#second'), .5, .9);
    await indicator('after').waitFor();
    await page.mouse.up();
    await inner.locator('#second + hr').waitFor();

    await startDrag('About');
    await moveDrag(inner, .06, .5);
    await indicator('inside').waitFor();
    await page.mouse.up();
    const about = inner.locator('section[aria-label="About"]');
    await about.waitFor();
    const id = await about.getAttribute('data-stack-element-id');
    assert.ok(id);
    assert.notEqual(await about.locator('h2').getAttribute('data-stack-element-id'), id);
    assert.equal(await about.getAttribute('data-stack-selected'), '');
    await layersTab.click();
    await page.getByRole('treeitem', { name: 'About <section>', selected: true }).waitFor();
    await undo.click();
    await about.waitFor({ state: 'detached' });
    await inner.locator('#second + hr').waitFor();
    assert.equal(await inner.locator('h2 + #first, #second + hr').count(), 2);
    await redo.click();
    await about.waitFor();
    assert.equal(await about.getAttribute('data-stack-element-id'), id);
    await page.getByRole('button', { name: 'Fit to canvas' }).click();
  });

  await t.test('auto-scrolls the iframe during a drag and exports nested placements in DOM order', async () => {
    await page.keyboard.press('Escape');
    await page.mouse.up();
    await insertTab.click();
    await startDrag('Testimonials');
    const frameBounds = await page.locator('.preview iframe').boundingBox();
    const canvasBounds = await page.locator('.canvas').boundingBox();
    await page.mouse.move(frameBounds.x + frameBounds.width / 2,
      Math.min(frameBounds.y + frameBounds.height, canvasBounds.y + canvasBounds.height) - 8, { steps: 12 });
    const bottom = preview.locator('#bottom');
    await page.waitForFunction(() => {
      const iframe = document.querySelector('.preview iframe');
      const win = iframe.contentWindow;
      return win.scrollY > 0 && iframe.contentDocument.querySelector('#bottom').getBoundingClientRect().bottom < win.innerHeight - 30;
    });
    await moveDrag(bottom, .7, .5);
    await indicator('inside').waitFor();
    await page.mouse.up();
    await bottom.locator('section[aria-label="Testimonials"]').waitFor();

    await preview.locator('#first').click();
    await page.getByRole('button', { name: 'Paragraph', exact: true }).press('Enter');
    await preview.locator('#first + p').filter({ hasText: 'Write a short paragraph here.' }).waitFor();
    const current = await readHistoryExport();
    const order = await page.evaluate(html => {
      const doc = new DOMParser().parseFromString(html, 'text/html');
      return [...doc.querySelector('#inner').children].map(node => node.id || node.getAttribute('aria-label') || node.localName);
    }, current[0].html);
    assert.deepEqual(order, ['h2', 'first', 'p', 'second', 'hr', 'About']);
    assert.match(current[0].html, /id="bottom"[^>]*>Bottom container<section[^>]*aria-label="Testimonials"/);
    assert.doesNotMatch(current[0].html, /data-stack-|contenteditable/);
  });

  async function grab(handle) {
    await handle.scrollIntoViewIfNeeded();
    const bounds = await handle.boundingBox();
    await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
    await page.mouse.down();
  }

  const structureTree = page.getByRole('tree', { name: 'Page layers' });
  const layer = name => structureTree.getByRole('treeitem', { name, exact: true });
  const layerGrip = name => structureTree.getByRole('button', { name: 'Drag ' + name, exact: true });
  const inspector = page.getByRole('complementary', { name: 'Property inspector' });
  const canvasGrip = page.getByRole('button', { name: 'Drag selected element' });

  await t.test('reorders flex siblings in the canvas and keeps identity through history', async () => {
    await page.getByRole('button', { name: 'Back to import' }).click();
    await importSite(structureSite);
    const a = preview.locator('#move-a');
    const b = preview.locator('#move-b');
    await a.click({ position: { x: 5, y: 5 } });
    const id = await a.getAttribute('data-stack-element-id');
    await page.getByRole('button', { name: 'Zoom in', exact: true }).click();

    await grab(canvasGrip);
    await moveDrag(b, .1, .5);
    await indicator('invalid').waitFor();
    await page.mouse.up();
    assert.equal(await undo.isDisabled(), true);

    await grab(canvasGrip);
    await moveDrag(b, .9, .5);
    await indicator('after').waitFor();
    await page.mouse.up();
    await preview.locator('#move-b + #move-a').waitFor();
    assert.equal(await a.getAttribute('data-stack-element-id'), id);
    assert.equal(await a.getAttribute('class'), 'original');
    await a.locator('strong').waitFor();
    await undo.click();
    await preview.locator('#move-a + #move-b').waitFor();
    await redo.click();
    await preview.locator('#move-b + #move-a').waitFor();

    const bottom = preview.locator('#bottom-a');
    await bottom.click({ position: { x: 5, y: 5 } });
    await grab(canvasGrip);
    await moveDrag(preview.locator('#bottom-b'), .9, .5);
    await indicator('after').waitFor();
    await page.mouse.up();
    await preview.locator('#bottom-b + #bottom-a').waitFor();
    await page.getByRole('button', { name: 'Fit to canvas' }).click();
  });

  await t.test('moves a Layers subtree into a collapsed container and rejects cycles', async () => {
    await layersTab.click();
    await structureTree.getByRole('button', { name: 'Expand nest-source <section>' }).click();
    await grab(layerGrip('nest-source <section>'));
    await moveDrag(layer('cycle-target <div>'), .5, .5);
    await indicator('invalid').waitFor();
    await page.mouse.up();
    await preview.locator('#layout > #nest-source > #cycle-target').waitFor();

    const destination = layer('nest-target <section>');
    assert.equal(await destination.getAttribute('aria-expanded'), 'false');
    await grab(layerGrip('nest-source <section>'));
    await moveDrag(destination, .5, .5);
    await indicator('inside').waitFor();
    await layer('existing <p>').waitFor();
    await page.mouse.up();
    await preview.locator('#nest-target > #nest-source > #cycle-target').waitFor();
    assert.equal(await layer('nest-source <section>').getAttribute('aria-selected'), 'true');
    await grab(layerGrip('nest-source <section>'));
    await moveDrag(layer('existing <p>'), .5, .5);
    await indicator('invalid').waitFor();
    await page.mouse.up();
    await preview.locator('#nest-target > #nest-source').waitFor();
    await undo.click();
    await preview.locator('#layout > #nest-source').waitFor();
    await redo.click();
    await preview.locator('#nest-target > #nest-source').waitFor();
  });

  await t.test('duplicates local references safely and exposes keyboard and menu element actions', async () => {
    const search = page.getByRole('textbox', { name: 'Search layers' });
    await search.fill('references');
    await structureTree.getByRole('button', { name: 'Select references <section>' }).click();
    const summary = inspector.getByLabel('Element actions');
    await summary.press('Control+d');
    const copy = preview.locator('#references-copy');
    await copy.waitFor();
    const id = await copy.getAttribute('data-stack-element-id');
    assert.ok(id);
    assert.equal(await copy.locator('label').getAttribute('for'), 'ref-input-copy');
    assert.equal(await copy.locator('input').getAttribute('aria-describedby'), 'note-copy outside');
    assert.equal(await copy.locator('a').getAttribute('href'), structureSite + '#note-copy');
    const unique = await copy.evaluate(node => {
      const ids = [...node.ownerDocument.querySelectorAll('[data-stack-element-id]')].map(el => el.getAttribute('data-stack-element-id'));
      return new Set(ids).size === ids.length;
    });
    assert.equal(unique, true);
    await summary.click();
    await inspector.getByRole('button', { name: 'Move up', exact: true }).click();
    await preview.locator('#references-copy + #references').waitFor();
    await summary.click();
    await inspector.getByRole('button', { name: 'Move down', exact: true }).click();
    await preview.locator('#references + #references-copy').waitFor();
    await summary.press('Delete');
    await copy.waitFor({ state: 'detached' });
    assert.equal(await preview.locator('#big-list').getAttribute('data-stack-selected'), '');
    await undo.click();
    await copy.waitFor();
    assert.equal(await copy.getAttribute('data-stack-element-id'), id);
    await redo.click();
    await copy.waitFor({ state: 'detached' });
  });

  await t.test('reorders through a virtualized filtered Layers list and exports the resulting hierarchy', async () => {
    const search = page.getByRole('textbox', { name: 'Search layers' });
    await search.fill('item-');
    await grab(layerGrip('item-0 <p>'));
    const list = await structureTree.boundingBox();
    await page.mouse.move(list.x + list.width / 2, list.y + list.height - 5, { steps: 12 });
    await layer('item-119 <p>').waitFor({ timeout: 10_000 });
    await page.waitForFunction(() => {
      const list = document.querySelector('.layers-list');
      return list.scrollTop + list.clientHeight >= list.scrollHeight - 2;
    });
    await moveDrag(layer('item-119 <p>'), .5, .88);
    await indicator('after').waitFor();
    await page.mouse.up();
    await preview.locator('#item-119 + #item-0').waitFor();
    await grab(layerGrip('item-0 <p>'));
    await moveDrag(layer('item-119 <p>'), .5, .1);
    await indicator('before').waitFor();
    await page.keyboard.press('Escape');
    await page.mouse.up();
    await preview.locator('#item-119 + #item-0').waitFor();

    const output = (await readHistoryExport())[0].html;
    assert.match(output, /id="nest-target"[^>]*><p id="existing"[^>]*>Existing content<\/p><section id="nest-source"/);
    assert.match(output, /id="item-119"[^>]*>Item 119<\/p><p id="item-0"/);
    assert.doesNotMatch(output, /data-stack-|contenteditable|references-copy/);
    await page.getByRole('button', { name: 'Preview', exact: true }).click();
    await preview.locator('body').press('Control+d');
    assert.equal(await canvasGrip.isVisible(), false);
    assert.equal(await undo.isDisabled(), true);
    assert.equal(await preview.locator('#references-copy').count(), 0);
  });

  async function openGroup(name) {
    const summary = inspector.locator('summary').filter({ hasText: new RegExp('^' + name + '$') });
    if (!(await summary.evaluate(node => node.parentElement.open))) await summary.click();
  }

  const field = name => inspector.getByRole('textbox', { name, exact: true });
  const choice = name => inspector.getByRole('combobox', { name, exact: true });
  const sourceBadge = property => inspector.locator('[data-property="' + property + '"] .style-source');

  async function waitForStyle(selector, property, value, inline = false) {
    await page.waitForFunction(({ selector, property, value, inline }) => {
      const iframe = document.querySelector('.preview iframe');
      const node = iframe?.contentDocument?.querySelector(selector);
      if (!node) return false;
      const style = inline ? node.style : iframe.contentWindow.getComputedStyle(node);
      return style.getPropertyValue(property) === value;
    }, { selector, property, value, inline });
  }

  await t.test('reads computed typography, labels its source and groups live style edits', async () => {
    await page.getByRole('button', { name: 'Back to import' }).click();
    await importSite(styleSite);
    await preview.locator('#styled').click({ position: { x: 5, y: 5 } });
    await openGroup('Typography');
    assert.equal(await field('Font size').inputValue(), '20px');
    assert.equal(await sourceBadge('font-size').textContent(), 'Inherited');
    assert.equal(await field('Letter spacing').inputValue(), '2px');
    assert.equal(await sourceBadge('letter-spacing').textContent(), 'Imported / default');

    await field('Font size').fill('28px');
    await field('Font size').fill('32px');
    await waitForStyle('#styled', 'font-size', '32px');
    assert.equal(await sourceBadge('font-size').textContent(), 'Override');
    await undo.click();
    await waitForStyle('#styled', 'font-size', '20px');
    assert.equal(await undo.isDisabled(), true);
    await redo.click();
    await waitForStyle('#styled', 'font-size', '32px');

    await inspector.getByLabel('Text color picker', { exact: true }).fill('#456789');
    await waitForStyle('#styled', 'color', 'rgb(69, 103, 137)');
    await field('Text color').fill('url(https://example.test/color)');
    assert.equal(await field('Text color').getAttribute('aria-invalid'), 'true');
    await waitForStyle('#styled', 'color', 'rgb(69, 103, 137)');
    await inspector.getByRole('button', { name: 'Reset font size' }).click();
    await waitForStyle('#styled', 'font-size', '20px');
    await waitForStyle('#styled', 'color', 'rgb(69, 103, 137)');
    await preview.locator('#styled strong').waitFor();
  });

  await t.test('edits linked spacing and appearance and restores the imported shorthand on reset', async () => {
    await openGroup('Spacing');
    assert.equal(await field('Padding left').inputValue(), '8px');
    await inspector.getByRole('button', { name: 'Link padding sides' }).click();
    await field('Padding top').fill('1rem');
    for (const side of ['top', 'right', 'bottom', 'left']) await waitForStyle('#styled', 'padding-' + side, '1rem', true);
    await inspector.getByRole('button', { name: 'Reset padding left' }).click();
    await waitForStyle('#styled', 'padding-left', '8px');
    await waitForStyle('#styled', 'padding-right', '1rem', true);
    await field('Margin left').fill('auto');
    await waitForStyle('#styled', 'margin-left', 'auto', true);

    await openGroup('Appearance');
    await field('Background color').fill('#ddeeff');
    await choice('Border style').selectOption('solid');
    await field('Border width').fill('2px');
    await waitForStyle('#styled', 'background-color', 'rgb(221, 238, 255)');
    await waitForStyle('#styled', 'border-top-width', '2px');
    const opacity = inspector.getByRole('slider', { name: 'Opacity slider' });
    await opacity.press('ArrowLeft');
    await opacity.press('ArrowLeft');
    await waitForStyle('#styled', 'opacity', '0.98');
    await undo.click();
    await waitForStyle('#styled', 'opacity', '1');
    await waitForStyle('#styled', 'border-top-width', '2px');
  });

  await t.test('shows relevant flex and grid controls and keeps style history per page', async () => {
    await preview.locator('#style-layout').click({ position: { x: 5, y: 3 } });
    await openGroup('Layout');
    assert.equal(await choice('Flex direction').count(), 0);
    await choice('Display type').selectOption('flex');
    await choice('Flex direction').selectOption('column');
    await choice('Flex wrapping').selectOption('wrap');
    await choice('Justify content').selectOption('space-between');
    await choice('Align items').selectOption('center');
    await field('Gap').fill('12px');
    await waitForStyle('#style-layout', 'flex-direction', 'column');
    await waitForStyle('#style-layout', 'gap', '12px');

    await choice('Display type').selectOption('grid');
    assert.equal(await choice('Flex direction').count(), 0);
    await field('Grid columns').fill('repeat(2, 1fr)');
    await field('Grid rows').fill('auto 1fr');
    await field('Width').fill('50%');
    await waitForStyle('#style-layout', 'width', '50%', true);
    await waitForStyle('#style-layout', 'grid-template-columns', 'repeat(2, 1fr)', true);
    await pagesTab.click();
    await page.getByRole('button', { name: 'Style second', exact: true }).click();
    await preview.locator('#other-style').click();
    await openGroup('Typography');
    assert.equal(await field('Font size').inputValue(), '17px');
    assert.equal(await undo.isDisabled(), true);
    await page.getByRole('button', { name: 'Style layout', exact: true }).click();
    await waitForStyle('#style-layout', 'display', 'grid');
    await undo.click({ trial: true });
    assert.equal(await undo.isEnabled(), true);
  });

  await t.test('validates contextual image, link and button attributes and exports clean styled markup', async () => {
    const image = preview.locator('#style-image');
    await image.click();
    await field('Image source').fill('data:image/svg+xml,<svg/>');
    assert.equal(await field('Image source').getAttribute('aria-invalid'), 'true');
    assert.equal(await image.getAttribute('src'), null);
    const raster = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
    await field('Image source').fill(raster);
    await field('Alternative text').fill('Updated image');
    await choice('Object fit').selectOption('cover');
    await field('Object position').fill('25% 75%');
    assert.equal(await image.getAttribute('src'), raster);
    assert.equal(await preview.locator('picture source').getAttribute('srcset'), null);
    await waitForStyle('#style-image', 'object-fit', 'cover');

    const link = preview.locator('#style-link');
    await link.click();
    await field('Destination URL').fill('javascript:void(0)');
    assert.equal(await field('Destination URL').getAttribute('aria-invalid'), 'true');
    assert.equal(await link.getAttribute('href'), '#styled');
    await field('Destination URL').fill('/second');
    await choice('Link target').selectOption('_blank');
    await inspector.getByRole('textbox', { name: 'Link text', exact: true }).fill('Updated link');
    assert.equal(await link.getAttribute('href'), styleSite + 'second');
    assert.equal(await link.getAttribute('rel'), 'noopener noreferrer');
    assert.equal(await link.textContent(), 'Updated link');

    const button = preview.locator('#style-button');
    await button.click();
    await inspector.getByRole('textbox', { name: 'Button text', exact: true }).fill('Updated button');
    await choice('Button type').selectOption('button');
    await inspector.getByRole('checkbox', { name: 'Disabled', exact: true }).check();
    await openGroup('Attributes');
    await field('HTML ID').fill('styled');
    assert.equal(await field('HTML ID').getAttribute('aria-invalid'), 'true');
    await field('Accessible label').fill('Primary action');
    assert.equal(await button.getAttribute('aria-label'), 'Primary action');

    await preview.locator('#styled').click({ position: { x: 5, y: 5 } });
    await inspector.getByLabel('Element actions').press('Control+d');
    await waitForStyle('#styled-copy', 'color', 'rgb(69, 103, 137)');
    await openGroup('Typography');
    await inspector.getByRole('button', { name: 'Reset text color' }).click();
    await waitForStyle('#styled-copy', 'color', 'rgb(20, 40, 60)');
    await waitForStyle('#styled', 'color', 'rgb(69, 103, 137)');

    const output = await readHistoryExport();
    if (process.env.TEST_EDITED_OUTPUT) await writeGeneratedFiles(exported.files, process.env.TEST_EDITED_OUTPUT);
    const exportedColumns = await page.evaluate(html => (
      new DOMParser().parseFromString(html, 'text/html').querySelector('#style-layout').style.gridTemplateColumns
    ), output[0].html);
    assert.equal(exportedColumns, 'repeat(2, 1fr)');
    assert.match(output[0].html, /object-fit:cover/);
    assert.ok(Object.values(exported.files).some(source => source.includes('withPriority({ "object-fit": "cover"')));
    assert.match(output[0].html, /Updated button/);
    assert.match(output[1].html, /font-size:17px/);
    assert.doesNotMatch(output[0].html, /data-stack-|javascript:|image\/svg\+xml/);
    await page.getByRole('button', { name: 'Preview', exact: true }).click();
    assert.equal(await inspector.isVisible(), false);
  });
});
