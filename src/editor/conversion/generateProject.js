import { createAssetResolver, resolveCss } from './assets.js';
import { literal, renderNode } from './domToJsx.js';
import { scaffold } from './projectFiles.js';

const cleanPath = path => path.replace(/\/+$/, '') || '/';
const routeKey = url => url.origin + cleanPath(url.pathname);
const documentAttrs = new Set(['lang', 'dir', 'class', 'id', 'title', 'role', 'style', 'itemscope', 'itemtype']);
const metadataLinks = new Set(['stylesheet', 'icon', 'shortcut icon', 'apple-touch-icon', 'canonical']);

function nameAllocator() {
  const taken = new Set(['app', 'link', 'react', 'withpriority', 'pageoutlet']);
  return wanted => {
    const words = wanted.normalize('NFKD').replace(/\p{M}/gu, '').match(/[a-z0-9]+/gi) ?? [];
    const combined = words.map(word => word[0].toUpperCase() + word.slice(1)).join('').slice(0, 65);
    const root = /^[A-Z]/.test(combined) ? combined : 'Section' + combined;
    let name = root;
    for (let suffix = 2; taken.has(name.toLowerCase()); suffix++) name = root + suffix;
    taken.add(name.toLowerCase());
    return name;
  };
}

function createScope() {
  return { components: new Set(), link: false, priority: false };
}

function moduleSource(name, scope, body, isPage) {
  const imports = ["import React from 'react';"];
  if (scope.link) imports.push("import { Link } from 'react-router-dom';");
  if (scope.priority) imports.push("import { withPriority } from '../document.js';");
  for (const component of scope.components) {
    imports.push(`import ${component} from '${isPage ? '../components/' : './'}${component}.jsx';`);
  }
  return imports.join('\n') + `\n\nexport default function ${name}() {\n  return (\n` +
    (isPage ? '    <>\n' + body + '\n    </>' : body) + '\n  );\n}\n';
}

function baseUrl(doc, input) {
  const original = new URL(input);
  try {
    const base = new URL(doc.querySelector('head base[href]')?.getAttribute('href') ?? '', original);
    if (['http:', 'https:'].includes(base.protocol) && !base.username && !base.password) return base;
  } catch { /* Fall back to the import URL. */ }
  return original;
}

function labelFor(element) {
  return element.getAttribute('aria-label') || element.querySelector('h1,h2,h3')?.textContent.trim() || element.id;
}

function sectionName(element, duplicates) {
  if (element.namespaceURI !== 'http://www.w3.org/1999/xhtml') return null;
  const tag = element.localName;
  const hints = (element.id + ' ' + element.getAttribute('class') + ' ' + element.getAttribute('aria-label')).toLowerCase();
  if (tag === 'nav') return 'Navbar';
  if (tag === 'header') return 'Header';
  if (tag === 'footer') return 'Footer';
  if (tag === 'aside') return 'Sidebar';
  if (/\bhero\b/.test(hints) && ['div', 'section', 'article'].includes(tag)) return 'Hero';
  if (/\bfeatures?\b/.test(hints) && ['div', 'section', 'article'].includes(tag)) return 'Features';
  if (duplicates.has(element.outerHTML)) return 'Card';
  if (['article', 'section'].includes(tag) && element.children.length >= 2) {
    return labelFor(element)?.slice(0, 46) || (tag === 'article' ? 'Article' : 'ContentSection');
  }
  return null;
}

function repeatedCards(doc) {
  const counts = new Map();
  for (const element of doc.body.querySelectorAll('article,li,div')) {
    if (!/\bcard\b/i.test(element.getAttribute('class') ?? '') || element.children.length < 2) continue;
    const html = element.outerHTML;
    counts.set(html, (counts.get(html) ?? 0) + 1);
  }
  return new Set([...counts].filter(([, count]) => count > 1).map(([html]) => html));
}

function readDocument(page, files, context) {
  const { doc, name, base } = page;
  const { resolve, warnings } = context;
  function rootAttributes(element) {
    return Object.fromEntries(Array.from(element.attributes, ({ name, value }) => (
      [name, name === 'style' ? resolveCss(value, base, resolve) : value]
    )).filter(([name]) => documentAttrs.has(name) || /^(?:aria|data)-(?!stack-)[\w.-]+$/.test(name)));
  }
  const descriptors = [];
  const imports = [];
  for (const node of doc.querySelectorAll('style,link,meta')) {
    const tag = node.localName;
    if (node.closest('iframe,object,embed,noembed,noscript,foreignObject,annotation-xml')) continue;
    if (tag === 'style') {
      const type = node.getAttribute('type');
      if (type && type.toLowerCase() !== 'text/css') {
        warnings.add('Omitted a non-CSS style block.');
        continue;
      }
      const filename = name + '-' + (imports.length + 1) + '.css';
      const variable = 'css' + (imports.length + 1);
      files['src/styles/' + filename] = resolveCss(node.textContent, base, resolve) + '\n';
      imports.push(`import ${variable} from './${filename}?raw';`);
      const attrs = Object.fromEntries(['media', 'title'].filter(key => node.hasAttribute(key)).map(key => [key, node.getAttribute(key)]));
      descriptors.push('{ tag: "style", attrs: ' + literal(attrs) + ', css: ' + variable + ' }');
    } else if (tag === 'link') {
      const rel = node.getAttribute('rel')?.trim().toLowerCase();
      if (!metadataLinks.has(rel)) {
        if (rel) warnings.add('Omitted link relations outside stylesheets, icons, and canonical metadata.');
        continue;
      }
      const href = resolve(node.getAttribute('href') ?? '', base,
        { fragment: false, embedded: rel.includes('icon'), label: 'stylesheet or metadata link' });
      if (!href) continue;
      const attrs = { rel, href };
      for (const key of ['media', 'integrity', 'crossorigin', 'referrerpolicy', 'sizes', 'type', 'title', 'disabled']) {
        if (node.hasAttribute(key)) attrs[key] = node.getAttribute(key);
      }
      descriptors.push(literal({ tag, attrs }));
    } else if (
      node.hasAttribute('content') && !node.hasAttribute('http-equiv') &&
      !['viewport', 'referrer'].includes(node.getAttribute('name')?.toLowerCase())
    ) {
      const attrs = { content: node.getAttribute('content') };
      for (const key of ['name', 'property', 'itemprop']) if (node.hasAttribute(key)) attrs[key] = node.getAttribute(key);
      if (Object.keys(attrs).length > 1) descriptors.push(literal({ tag, attrs }));
    }
  }

  files['src/styles/' + name + '.js'] = (imports.length ? imports.join('\n') + '\n\n' : '') +
    `export default {\n  title: ${literal(doc.title || page.title || page.url)},\n` +
    `  viewport: ${literal(doc.querySelector('meta[name="viewport" i]')?.content || null)},\n` +
    `  html: ${literal(rootAttributes(doc.documentElement))},\n  body: ${literal(rootAttributes(doc.body))},\n` +
    '  head: [\n' + descriptors.map(item => '    ' + item + ',').join('\n') + '\n  ],\n};\n';
}

export function generateProject(captures, Parser = DOMParser) {
  if (!captures.length) throw new Error('At least one captured page is required.');
  const files = {};
  const warnings = new Set();
  const { resolve, assets } = createAssetResolver(warnings);
  const allocate = nameAllocator();
  const parser = new Parser();
  const pages = captures.map(capture => {
    const doc = parser.parseFromString(capture.html, 'text/html');
    const url = new URL(capture.url);
    const base = baseUrl(doc, url);
    return { ...capture, doc, base, original: url,
      name: allocate('Page ' + (capture.title || doc.title || url.pathname || 'Home')) };
  });

  const used = new Set();
  const destinations = new Map();
  for (const page of pages) {
    const path = cleanPath(page.original.pathname);
    const search = page.original.search;
    const key = path + search;
    page.paths = [used.has(key) ? '/_converted/' + page.name.toLowerCase() : path];
    page.search = search;
    if (used.has(key)) warnings.add('Colliding captured paths received an alternate local route.');
    used.add(key);
    const alias = cleanPath(page.base.pathname);
    if (alias !== path && !pages.some(other => cleanPath(other.original.pathname) === alias)) page.paths.push(alias);
    for (const url of [page.original, page.base]) {
      const originPath = routeKey(url);
      if (!destinations.has(originPath)) destinations.set(originPath, new Map());
      const map = destinations.get(originPath);
      if (!map.has(url.search)) map.set(url.search, page.paths[0]);
    }
  }
  function destination(href, base) {
    if (href.trim().startsWith('#')) return null;
    try {
      const url = new URL(href, base);
      if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return null;
      const variants = destinations.get(routeKey(url));
      if (!variants) return null;
      return (variants.get(url.search) ?? variants.values().next().value) + url.search + url.hash;
    } catch { return null; }
  }

  const shared = new Map();
  for (const page of pages) {
    const { base, doc, name } = page;
    const duplicates = repeatedCards(doc);
    const context = { base, resolve, destination, warnings,
      extract(element) {
        let depth = 0;
        for (let parent = element.parentElement; parent && parent !== doc.body; parent = parent.parentElement) depth++;
        if (depth > 4) return null;
        const label = sectionName(element, duplicates);
        if (!label) return null;
        const scope = createScope();
        const body = renderNode(element, context, scope, 2, false);
        if (shared.has(body)) return shared.get(body);
        const component = allocate(label);
        shared.set(body, component);
        files['src/components/' + component + '.jsx'] = moduleSource(component, scope, body, false);
        return component;
      },
    };
    const scope = createScope();
    const jsx = Array.from(doc.body.childNodes, node => renderNode(node, context, scope, 3)).filter(Boolean).join('\n');
    files['src/pages/' + name + '.jsx'] = moduleSource(name, scope, jsx, true);
    readDocument(page, files, context);
  }

  const imports = pages.flatMap(({ name }) => [
    `import ${name} from './pages/${name}.jsx';`,
    `import document${name} from './styles/${name}.js';`,
  ]);
  files['src/routes.js'] = imports.join('\n') + '\n\nexport default [\n' + pages.map(({ name, paths, search }) => (
    `  { paths: ${literal(paths)}, search: ${literal(search)}, Page: ${name}, document: document${name} },`
  )).join('\n') + '\n];\n';
  scaffold(files, assets, warnings);
  return files;
}
