export const generatedApp = `import React, { useLayoutEffect } from 'react';
import { createPortal } from 'react-dom';
import { BrowserRouter, Link, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import pages from './routes.js';
import { applyDocument } from './document.js';

function normalize(path) {
  return path.replace(/\\/+$/, '') || '/';
}

function PageOutlet() {
  const location = useLocation();
  const pathname = normalize(location.pathname);
  const matches = pages.filter(page => page.paths.includes(pathname));
  const page = matches.find(entry => entry.search === location.search) ??
    matches.find(entry => !entry.search) ?? matches[0];

  useLayoutEffect(() => applyDocument(page?.document), [page]);

  useLayoutEffect(() => {
    if (!location.hash) {
      window.scrollTo(0, 0);
      return;
    }
    const raw = location.hash.slice(1);
    let id = raw;
    try { id = decodeURIComponent(raw); } catch { /* Keep the literal fragment. */ }
    const target = document.getElementById(id) ?? document.getElementsByName(id)[0];
    target?.scrollIntoView();
  }, [page, location.pathname, location.search, location.hash]);

  if (!page && pathname === '/') {
    return <Navigate replace to={pages[0].paths[0] + pages[0].search + location.hash} />;
  }
  if (!page) {
    return createPortal(
      <main>
        <h1>Page unavailable</h1>
        <p>This path was outside the captured pages.</p>
        <Link to={pages[0].paths[0] + pages[0].search}>Return to the exported site</Link>
      </main>,
      document.body,
    );
  }
  const Page = page.Page;
  return createPortal(<Page key={page.paths[0] + page.search} />, document.body);
}

export default function App() {
  return (
    <BrowserRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <Routes><Route path="*" element={<PageOutlet />} /></Routes>
    </BrowserRouter>
  );
}
`;

export const generatedDocument = `function setAttributes(element, attributes) {
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value);
}

export function applyDocument(page) {
  if (!page) {
    const title = document.title;
    document.title = 'Page unavailable';
    return () => { document.title = title; };
  }

  const title = document.title;
  const headNodes = [];
  const restore = [];
  document.title = page.title;
  const viewport = document.querySelector('meta[name="viewport"]');
  if (page.viewport && viewport) {
    const previous = viewport.content;
    viewport.content = page.viewport;
    restore.push(() => { viewport.content = previous; });
  }

  for (const [element, attrs] of [[document.documentElement, page.html], [document.body, page.body]]) {
    for (const [name, value] of Object.entries(attrs)) {
      const old = element.getAttribute(name);
      element.setAttribute(name, value);
      restore.push(() => {
        if (old === null) element.removeAttribute(name);
        else element.setAttribute(name, old);
      });
    }
  }

  for (const descriptor of page.head) {
    const element = document.createElement(descriptor.tag);
    setAttributes(element, descriptor.attrs);
    if (descriptor.css !== undefined) element.textContent = descriptor.css;
    document.head.append(element);
    headNodes.push(element);
  }

  return () => {
    for (const element of headNodes) element.remove();
    for (const reset of restore) reset();
    document.title = title;
  };
}

export function withPriority(declarations) {
  return element => {
    if (!element) return;
    for (const [property, value] of Object.entries(declarations)) {
      element.style.setProperty(property, value, 'important');
    }
  };
}
`;

const materialize = `import { mkdir, readFile, writeFile } from 'node:fs/promises';

const assets = JSON.parse(await readFile(new URL('../assets.json', import.meta.url), 'utf8'));
const directory = new URL('../public/assets/', import.meta.url);
await mkdir(directory, { recursive: true });
for (const { name, base64 } of assets) {
  if (!/^capture-[1-9]\\d*\\.(png|jpg|gif|webp|avif|bmp|ico|woff|woff2)$/.test(name) ||
      typeof base64 !== 'string' || !/^[a-z0-9+/]+={0,2}$/i.test(base64)) {
    throw new Error('Invalid embedded asset record');
  }
  await writeFile(new URL(name, directory), Buffer.from(base64, 'base64'));
}
`;

export function scaffold(files, assets, warnings) {
  const hasAssets = assets.size > 0;
  const scripts = { dev: 'vite', build: 'vite build', preview: 'vite preview' };
  if (hasAssets) {
    scripts.predev = 'node scripts/materialize-assets.mjs';
    scripts.prebuild = scripts.predev;
    files['assets.json'] = JSON.stringify([...assets.values()], null, 2);
    files['scripts/materialize-assets.mjs'] = materialize;
  }
  files['package.json'] = JSON.stringify({
    name: 'converted-react-site', version: '1.0.0', private: true, type: 'module',
    scripts,
    dependencies: { react: '^18.3.1', 'react-dom': '^18.3.1', 'react-router-dom': '^6.30.1' },
    devDependencies: { vite: '^6.0.5' },
    engines: { node: '>=20' },
  }, null, 2) + '\n';
  files['vite.config.js'] = "import { defineConfig } from 'vite';\n\nexport default defineConfig({ appType: 'spa' });\n";
  files['index.html'] = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta name="referrer" content="no-referrer" />
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline' http: https:; img-src 'self' http: https: data:; font-src 'self' http: https: data:; media-src 'self' http: https: data:; connect-src 'self' ws: wss:; form-action 'none'; base-uri 'none'; object-src 'none'; frame-src 'none'; worker-src 'none'" />
    <title>Converted website</title>
    <script type="module" src="/src/main.jsx"></script>
  </head>
  <body></body>
</html>
`;
  files['src/main.jsx'] = `import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';

// The app's portal renders directly into body to preserve imported body-child selectors.
createRoot(document.createDocumentFragment()).render(<App />);
`;
  files['src/App.jsx'] = generatedApp;
  files['src/document.js'] = generatedDocument;
  files['public/.gitkeep'] = '';
  if (!Object.keys(files).some(path => path.startsWith('src/components/'))) files['src/components/.gitkeep'] = '';
  files['README.md'] = [
    '# Converted React website', '',
    'Install Node.js 20 or newer, then run:', '',
    '```sh', 'npm install', 'npm run dev', 'npm run build', 'npm run preview', '```', '',
    'Pages live in `src/pages`, shared semantic sections in `src/components`, and captured styles in `src/styles`.',
    'Deploy `dist/` with a fallback to `index.html` for client-side routes. Keep the content-security policy when deploying.',
    'Imported stylesheets and remote assets use their original sources. They can change or become unavailable, and some origins restrict font or asset sharing.',
    hasAssets ? 'Supported embedded raster images and WOFF fonts are written to `public/assets` before dev and build.' : 'The capture provided no supported embedded binary assets.',
    '',
    '## Capture limits', '',
    'The generated site renders captured content and local navigation. WordPress scripts, plugin behavior, authentication, databases, and server-side form submission are outside the capture.',
    'Form fields retain their captured defaults. The content-security policy blocks submissions and frames.',
    'Same-page fragments and captured routes navigate locally. Links to uncaptured pages use their original destinations.',
    'CSS that depends on JavaScript state, host restrictions, or a different browser viewport can render differently.',
    ...(warnings.size ? ['', '### Conversion notes', '', ...[...warnings].sort().map(warning => '- ' + warning)] : []),
    '',
  ].join('\n');
}
