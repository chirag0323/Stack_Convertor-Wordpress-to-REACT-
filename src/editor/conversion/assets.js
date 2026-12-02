const controls = /[\u0000-\u001f\u007f\\]/;
const raster = {
  'image/png': ['png', /^\x89PNG\r\n\x1a\n/],
  'image/jpeg': ['jpg', /^\xff\xd8\xff/],
  'image/gif': ['gif', /^GIF8[79]a/],
  'image/webp': ['webp', /^RIFF....WEBP/s],
  'image/avif': ['avif', /^....ftyp(?:avif|avis)/s],
  'image/bmp': ['bmp', /^BM/],
  'image/x-icon': ['ico', /^\x00\x00\x01\x00/],
  'font/woff': ['woff', /^wOFF/],
  'font/woff2': ['woff2', /^wOF2/],
};

export function createAssetResolver(warnings) {
  const assets = new Map();
  function resolve(input, base, { contact = false, fragment = true, embedded = false, label = 'URL' } = {}) {
    const raw = input.trim();
    if (!raw) return null;
    if (fragment && raw.startsWith('#')) return raw;
    const data = embedded && raw.match(/^data:([\w/+.-]+);base64,([a-z0-9+/]+={0,2})$/i);
    if (data && Object.hasOwn(raster, data[1].toLowerCase())) {
      const [extension, signature] = raster[data[1].toLowerCase()];
      try {
        if (signature.test(atob(data[2].slice(0, 32)))) {
          if (!assets.has(raw)) assets.set(raw, { name: 'capture-' + (assets.size + 1) + '.' + extension, base64: data[2] });
          return '/assets/' + assets.get(raw).name;
        }
      } catch { /* Invalid base64 is omitted below. */ }
    }
    if (!controls.test(raw)) {
      try {
        const url = new URL(raw, base);
        if (!url.username && !url.password && (
          ['http:', 'https:'].includes(url.protocol) || (contact && ['mailto:', 'tel:'].includes(url.protocol))
        )) return url.href;
      } catch { /* Invalid URL is omitted below. */ }
    }
    warnings.add('Omitted an invalid or unsupported ' + label + '.');
    return null;
  }

  return { resolve, assets };
}

function cssUnescape(value) {
  return value.replace(/\\(?:([a-f\d]{1,6})(?:\r\n|[\t\n\r\f ])?|([^\n\r\f]))/gi, (_match, hex, character) => {
    if (!hex) return character;
    const code = parseInt(hex, 16);
    return String.fromCodePoint(code > 0 && code <= 0x10ffff ? code : 0xfffd);
  });
}

function readString(css, start) {
  const quote = css[start];
  let end = start + 1;
  while (end < css.length && css[end] !== quote) end += css[end] === '\\' ? 2 : 1;
  return Math.min(end + 1, css.length);
}

function readIdentifier(css, start) {
  let end = start;
  while (end < css.length) {
    if (/[\w-]/.test(css[end])) end++;
    else if (css[end] === '\\') {
      const escape = css.slice(end).match(/^\\(?:[a-f\d]{1,6}(?:\r\n|[\t\n\r\f ])?|[^\n\r\f])/i);
      if (!escape) break;
      end += escape[0].length;
    } else break;
  }
  return end;
}

function skipSpace(css, offset) {
  while (offset < css.length) {
    if (/\s/.test(css[offset])) offset++;
    else if (css.startsWith('/*', offset)) {
      const end = css.indexOf('*/', offset + 2);
      offset = end < 0 ? css.length : end + 2;
    } else break;
  }
  return offset;
}

function quotedCss(value) {
  return '"' + value.replace(/[\\"\n\r\f]/g, character => '\\' + character.codePointAt(0).toString(16) + ' ') + '"';
}

export function resolveCss(css, base, resolve) {
  let output = '';
  const functions = [];
  for (let i = 0; i < css.length;) {
    if (css.startsWith('/*', i)) {
      const end = css.indexOf('*/', i + 2);
      const next = end < 0 ? css.length : end + 2;
      output += css.slice(i, next);
      i = next;
      continue;
    }
    if (css[i] === '"' || css[i] === "'") {
      const end = readString(css, i);
      if (['image-set', '-webkit-image-set'].includes(functions.at(-1))) {
        const url = resolve(cssUnescape(css.slice(i + 1, end - 1)), base, { embedded: true, label: 'CSS image URL' });
        output += quotedCss(url ?? 'about:invalid');
      } else output += css.slice(i, end);
      i = end;
      continue;
    }

    const atRule = css[i] === '@';
    const start = atRule ? i + 1 : i;
    const end = readIdentifier(css, start);
    const name = cssUnescape(css.slice(start, end)).toLowerCase();
    const next = name === 'url' || (atRule && name === 'import') ? skipSpace(css, end) : end;
    if (atRule && name === 'import' && (css[next] === '"' || css[next] === "'")) {
      const close = readString(css, next);
      const url = resolve(cssUnescape(css.slice(next + 1, close - 1)), base, { fragment: false, label: 'CSS import' });
      output += url ? '@import ' + quotedCss(url) : '@import url("about:invalid")';
      i = close;
    } else if (name === 'url' && css[next] === '(') {
      let close = skipSpace(css, next + 1);
      const begin = close;
      let value;
      if (css[close] === '"' || css[close] === "'") {
        close = readString(css, close);
        value = css.slice(begin + 1, close - 1);
        close = skipSpace(css, close);
      } else {
        while (close < css.length && css[close] !== ')') close += css[close] === '\\' ? 2 : 1;
        value = css.slice(begin, close);
      }
      const url = resolve(cssUnescape(value.trim()), base, { embedded: true, label: 'CSS asset URL' });
      output += 'url(' + quotedCss(url ?? 'about:invalid') + ')';
      i = css[close] === ')' ? close + 1 : close;
    } else if (!atRule && name && css[end] === '(') {
      functions.push(name);
      output += css.slice(i, end + 1);
      i = end + 1;
    } else {
      if (css[i] === '(') functions.push(null);
      if (css[i] === ')') functions.pop();
      const after = Math.max(i + 1, end);
      output += css.slice(i, after);
      i = after;
    }
  }
  return output;
}

export function resolveSrcSet(input, base, resolve) {
  const candidates = [];
  for (let index = 0; index < input.length;) {
    while (index < input.length && /[\s,]/.test(input[index])) index++;
    const start = index;
    while (index < input.length && !/\s/.test(input[index])) index++;
    let url = input.slice(start, index);
    let descriptor = '';
    if (url.endsWith(',')) url = url.replace(/,+$/, '');
    else {
      const begin = index;
      while (index < input.length && input[index] !== ',') index++;
      descriptor = input.slice(begin, index).trim();
      if (descriptor && !/^(?:\d+w|(?:\d+(?:\.\d+)?|\.\d+)x)$/.test(descriptor)) continue;
    }
    const resolved = resolve(url, base, { fragment: false, embedded: true, label: 'responsive image URL' });
    if (resolved) candidates.push(resolved + (descriptor ? ' ' + descriptor : ''));
  }
  return candidates.join(', ');
}
