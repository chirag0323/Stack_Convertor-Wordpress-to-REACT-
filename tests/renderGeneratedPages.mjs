import path from 'node:path';
import { mkdir, writeFile } from 'node:fs/promises';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { transformWithEsbuild } from 'vite';

export async function renderGeneratedPages(files) {
  const sources = new Map(await Promise.all(Object.entries(files)
    .filter(([name]) => /^src\/.+\.(js|jsx)$/.test(name))
    .map(async ([name, input]) => [
      name, (await transformWithEsbuild(input, name, { format: 'cjs', jsx: 'transform' })).code,
    ])));
  const cache = new Map();

  function load(name) {
    if (cache.has(name)) return cache.get(name).exports;
    if (!sources.has(name)) throw new Error('Missing generated module ' + name);
    const module = { exports: {} };
    cache.set(name, module);
    const require = specifier => {
      if (specifier === 'react') return React;
      if (specifier === 'react-router-dom') {
        return { Link: ({ to, ...props }) => React.createElement('a', { ...props, href: to }) };
      }
      const resolved = path.posix.join(path.posix.dirname(name), specifier);
      if (resolved.endsWith('?raw')) return files[resolved.slice(0, -4)];
      return load(resolved);
    };
    new Function('require', 'module', 'exports', sources.get(name))(require, module, module.exports);
    return module.exports;
  }

  return load('src/routes.js').default.map(({ Page, document, paths, search }) => ({
    html: renderToStaticMarkup(React.createElement(Page)), document, paths, search,
  }));
}

export async function writeGeneratedFiles(files, directory) {
  for (const [name, contents] of Object.entries(files)) {
    const file = path.join(directory, name);
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, contents);
  }
}
