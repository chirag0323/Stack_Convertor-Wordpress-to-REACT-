import assert from 'node:assert/strict';
import { createServer, get, request } from 'node:http';
import { connect } from 'node:net';
import { test } from 'node:test';
import { chromium } from 'playwright';
import { crawlBrowserOptions } from '../server/crawler.js';
import { startCrawlProxy } from '../server/crawlProxy.js';
import { isPublicAddress, parsePublicUrl, resolvePublicAddress } from '../server/publicUrl.js';
import { sanitizeCapture } from '../server/sanitizeCapture.js';
import { validateExport } from '../server/zip.js';

const publicV4 = { address: '93.184.216.34', family: 4 };
const publicV6 = { address: '2606:4700::1111', family: 6 };
const privateV4 = { address: '10.0.0.1', family: 4 };

test('destination policy rejects special-use IPv4 and IPv6 and mixed DNS answers', async () => {
  for (const address of [
    '0.0.0.0', '10.0.0.1', '100.64.0.1', '127.0.0.2', '168.63.129.16', '169.254.169.254',
    '172.31.0.1', '192.0.2.1', '192.168.0.1', '198.18.0.1', '224.0.0.1', '255.255.255.255',
    '::', '::1', '::ffff:127.0.0.1', '64:ff9b::a00:1', 'fc00::1', 'fe80::1',
    '2001:db8::1', '2002::1', '3fff::1', 'ff00::1',
  ]) assert.equal(isPublicAddress(address), false, address);
  for (const url of [
    'ftp://example.test/', 'http://localhost/', 'http://service.internal/',
    'http://127.1/', 'http://[::1]/', 'http://example.test:0/', 'http://user@example.test/',
  ]) assert.throws(() => parsePublicUrl(url), undefined, url);
  assert.equal(isPublicAddress(publicV4.address), true);
  assert.equal(isPublicAddress(publicV6.address), true);
  const url = parsePublicUrl('https://www.example.test');
  await assert.rejects(resolvePublicAddress(url, async () => [publicV4, privateV4]), /cannot be crawled/);
  await assert.rejects(resolvePublicAddress(url, async () => []), /cannot be crawled/);
  assert.deepEqual(await resolvePublicAddress(url, async () => [publicV6]), publicV6);
});

test('proxy pins the approved address and revalidates on subsequent connections', async t => {
  const calls = [];
  let lookupCount = 0;
  const fixture = createServer((req, res) => res.end(req.headers.host));
  await new Promise(resolve => fixture.listen(0, '127.0.0.1', resolve));
  t.after(() => fixture.close());
  const proxy = await startCrawlProxy({
    lookup: async () => [++lookupCount <= 2 ? publicV4 : privateV4],
    dial: target => {
      calls.push(target);
      return connect({ host: '127.0.0.1', port: fixture.address().port });
    },
  });
  t.after(() => proxy.close());
  const endpoint = new URL(proxy.settings.server);
  const url = 'http://site.fixture.test/';
  const fetchThroughProxy = () => new Promise((resolve, reject) => {
    get({ hostname: endpoint.hostname, port: endpoint.port, path: url }, response => {
      let body = '';
      response.setEncoding('utf8');
      response.on('data', chunk => { body += chunk; });
      response.on('end', () => resolve([response.statusCode, body]));
      response.on('error', reject);
    }).on('error', reject);
  });
  const connectThroughProxy = () => new Promise((resolve, reject) => {
    const tunnel = request({
      hostname: endpoint.hostname, port: endpoint.port, method: 'CONNECT', path: 'site.fixture.test:443',
    });
    tunnel.on('connect', (response, socket) => {
      socket.destroy();
      resolve(response.statusCode);
    });
    tunnel.on('error', reject);
    tunnel.end();
  });

  assert.deepEqual(await fetchThroughProxy(), [200, 'site.fixture.test']);
  assert.equal(await connectThroughProxy(), 200);
  assert.deepEqual(await fetchThroughProxy(), [403, '']);
  assert.equal(await connectThroughProxy(), 403);
  assert.deepEqual(calls, [
    { host: publicV4.address, family: 4, port: 80 },
    { host: publicV4.address, family: 4, port: 443 },
  ]);
});

test('Chromium loads public fixture assets and blocks private redirects and subrequests', async t => {
  const requests = [];
  const fixture = createServer((req, res) => {
    requests.push(req.url);
    if (req.url === '/redirect') {
      res.writeHead(302, { Location: 'http://private.fixture.test/protected' }).end();
    } else if (req.url === '/styles.css') {
      res.writeHead(200, { 'Content-Type': 'text/css' }).end('h1 { color: rgb(11, 22, 33); }');
    } else {
      res.writeHead(200, { 'Content-Type': 'text/html' }).end(
        '<link rel="stylesheet" href="http://cdn.fixture.test/styles.css"><h1>Public fixture</h1>' +
        '<img src="http://private.fixture.test/protected"><img src="http://127.0.0.1:' +
        fixture.address().port + '/protected">',
      );
    }
  });
  await new Promise(resolve => fixture.listen(0, '127.0.0.1', resolve));
  t.after(() => fixture.close());

  const hosts = [];
  const proxy = await startCrawlProxy({
    lookup: async hostname => {
      hosts.push(hostname);
      if (hostname === 'private.fixture.test') return [privateV4];
      if (['site.fixture.test', 'cdn.fixture.test'].includes(hostname)) return [publicV4];
      throw new Error('Host outside fixture');
    },
    dial: () => connect({ host: '127.0.0.1', port: fixture.address().port }),
  });
  t.after(() => proxy.close());
  const browser = await chromium.launch({
    ...crawlBrowserOptions(proxy.settings),
    // Some restricted development hosts can run their installed browser only for fixtures.
    ...(process.env.TEST_CHROMIUM_PATH && {
      executablePath: process.env.TEST_CHROMIUM_PATH,
      chromiumSandbox: false,
    }),
  });
  t.after(() => browser.close());
  const page = await browser.newPage({ serviceWorkers: 'block' });
  await page.goto('http://site.fixture.test/');
  assert.equal(await page.locator('h1').evaluate(node => getComputedStyle(node).color), 'rgb(11, 22, 33)');
  assert.ok(hosts.includes('private.fixture.test'));

  const privateLookups = hosts.filter(host => host === 'private.fixture.test').length;
  await assert.rejects(page.goto('http://site.fixture.test/redirect'), /ERR_HTTP_RESPONSE_CODE_FAILURE/);
  assert.ok(hosts.filter(host => host === 'private.fixture.test').length > privateLookups);
  assert.ok(requests.includes('/redirect'));
  assert.equal(requests.includes('/protected'), false);
  assert.ok(requests.includes('/styles.css'));
});

test('offline capture sanitization removes active content while retaining text and styling', async t => {
  const browser = await chromium.launch({ executablePath: process.env.TEST_CHROMIUM_PATH });
  t.after(() => browser.close());
  const page = await browser.newPage({ offline: true, javaScriptEnabled: false });
  const captured = await page.evaluate(sanitizeCapture, {
    url: 'https://www.fixture.test/path/',
    html: `<html><head><title>Example</title>
      <base href="https://override.fixture.test/"><meta http-equiv="refresh" content="60">
      <link rel="stylesheet" href="/site.css"><link rel="prefetch" href="/irrelevant"></head>
      <body><script type="application/json">{}</script>
      <p onclick="" style="color:green" data-stack-selected>Keep <strong>formatting</strong>.</p>
      <a href="javascript:void(0)">Unsafe scheme</a><a href="/about">About</a>
      <img src="photo.png" srcset="photo.png 1x, photo-large.png 2x" onload="">
      <iframe title="Embedded content"></iframe><object></object><template>Inert</template>
      <svg><foreignObject><p>Embedded HTML</p></foreignObject><path d="M0 0"/></svg>
      <form action="/send"><input name="value"></form></body></html>`,
  });
  const summary = await page.evaluate(html => {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    return {
      firstMeta: doc.head.firstElementChild.httpEquiv,
      badElements: doc.querySelectorAll('script,iframe,object,template,foreignObject,[onclick],[onload],[data-stack-selected],[action]').length,
      refresh: doc.querySelector('meta[http-equiv="refresh"]')?.outerHTML ?? null,
      hrefs: [...doc.querySelectorAll('a')].map(a => a.getAttribute('href')),
      formatted: doc.querySelector('p').innerHTML,
      style: doc.querySelector('p').style.color,
      base: doc.querySelector('base').href,
      srcset: doc.querySelector('img').getAttribute('srcset'),
    };
  }, captured.html);
  assert.deepEqual(summary, {
    firstMeta: 'Content-Security-Policy',
    badElements: 0,
    refresh: null,
    hrefs: [null, 'https://www.fixture.test/about'],
    formatted: 'Keep <strong>formatting</strong>.',
    style: 'green',
    base: 'https://www.fixture.test/path/',
    srcset: 'https://www.fixture.test/path/photo.png 1x, https://www.fixture.test/path/photo-large.png 2x',
  });
  assert.deepEqual(captured.css, ['https://www.fixture.test/site.css']);
  assert.deepEqual(captured.links, ['https://www.fixture.test/about']);
});

test('ZIP validation rejects unsafe paths, collisions and malformed payloads', () => {
  for (const path of ['../note.txt', 'src/../note.txt', '/note.txt', 'C:/note.txt', 'src\\note.txt',
    'src//note.txt', 'src/note.txt.', 'src/aux.txt', 'src/COM¹.txt', 'note.txt:alternate',
  ]) assert.throws(() => validateExport({ files: { [path]: 'fixture' } }), /path/, path);

  for (const payload of [
    null, [], {}, { files: [] }, { files: {} }, { files: { 'a.txt': 42 } },
    { files: { a: '', 'a/b': '' } }, { files: { 'a.txt': '', 'A.txt': '' } },
    { name: 42, files: { 'a.txt': '' } },
  ]) assert.throws(() => validateExport(payload));
  assert.deepEqual(validateExport({ name: 'www.example.test', files: { 'src/App.jsx': 'fixture' } }), {
    filename: 'www-example-test.zip', entries: [['src/App.jsx', 'fixture']],
  });
});
