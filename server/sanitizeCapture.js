// Run in an offline Playwright context, never in a crawled page's JavaScript realm.
export function sanitizeCapture({ html, url }) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const removed = new Set([
    'script', 'noscript', 'iframe', 'frame', 'frameset', 'object', 'embed', 'applet',
    'portal', 'fencedframe', 'template', 'base', 'noembed', 'noframes', 'xmp', 'plaintext',
    'foreignobject', 'annotation-xml', 'animate', 'animatemotion', 'animatetransform',
    'animatecolor', 'set', 'discard', 'handler', 'listener',
  ]);
  const urlAttributes = new Set([
    'href', 'src', 'poster', 'background', 'cite', 'longdesc', 'itemid',
  ]);
  const removedAttributes = new Set([
    'srcdoc', 'action', 'formaction', 'ping', 'archive', 'classid', 'codebase',
    'data', 'code', 'profile', 'manifest', 'attributionsrc', 'imagesrcset',
    'xml:base', 'contenteditable', 'autofocus',
  ]);
  const rasterData = /^data:image\/(?:png|jpeg|gif|webp|avif|bmp|x-icon);base64,[a-z0-9+/=\s]+$/i;

  function safeUrl(raw, allowRaster = false, allowContact = false) {
    try {
      const target = new URL(raw, url);
      if (['http:', 'https:'].includes(target.protocol) && !target.username && !target.password) {
        return target.href;
      }
      if (allowContact && ['mailto:', 'tel:'].includes(target.protocol)) return target.href;
      if (allowRaster && rasterData.test(raw)) return raw;
    } catch {
      // Invalid URLs are removed from the snapshot.
    }
    return null;
  }

  function safeSrcset(raw) {
    // Keep ordinary URL candidates and descriptors. Embedded commas and data URLs are omitted.
    if (/\bdata:/i.test(raw)) return '';
    return raw.split(',').flatMap(candidate => {
      const parts = candidate.trim().match(/^(\S+)(?:\s+(\d+w|\d+(?:\.\d+)?x))?$/);
      if (!parts) return [];
      const target = safeUrl(parts[1]);
      return target && !target.includes(',') ? [target + (parts[2] ? ' ' + parts[2] : '')] : [];
    }).join(', ');
  }

  for (const element of doc.querySelectorAll('*')) {
    const tag = element.localName.toLowerCase();
    if (
      removed.has(tag) ||
      (tag === 'meta' && (element.hasAttribute('http-equiv') || element.getAttribute('name')?.toLowerCase() === 'referrer')) ||
      (tag === 'link' && element.getAttribute('rel')?.trim().toLowerCase() !== 'stylesheet')
    ) {
      element.remove();
      continue;
    }
    for (const attribute of [...element.attributes]) {
      const name = attribute.name.toLowerCase();
      const local = attribute.localName.toLowerCase();
      if (local.startsWith('on') || name.startsWith('data-stack-') || removedAttributes.has(name)) {
        element.removeAttributeNode(attribute);
      } else if (local === 'srcset') {
        const value = safeSrcset(attribute.value);
        if (value) attribute.value = value;
        else element.removeAttributeNode(attribute);
      } else if (urlAttributes.has(local)) {
        const raw = attribute.value.trim();
        const value = tag === 'use' && local === 'href'
          ? (raw.startsWith('#') ? raw : null)
          : safeUrl(raw, ['src', 'poster', 'background'].includes(local) || tag === 'image', tag === 'a' && local === 'href');
        if (value) attribute.value = raw.startsWith('#') ? raw : value;
        else element.removeAttributeNode(attribute);
      }
    }
    if (tag === 'a' || tag === 'area') element.setAttribute('rel', 'noopener noreferrer');
  }

  const policy = doc.createElement('meta');
  policy.httpEquiv = 'Content-Security-Policy';
  policy.content = [
    "default-src 'none'", "script-src 'none'", "object-src 'none'", "frame-src 'none'",
    "form-action 'none'", "base-uri http: https:", "img-src http: https: data:",
    "style-src 'unsafe-inline' http: https:", "font-src http: https: data:", "media-src http: https:",
  ].join('; ');
  const base = doc.createElement('base');
  base.href = url;
  const referrer = doc.createElement('meta');
  referrer.name = 'referrer';
  referrer.content = 'no-referrer';
  doc.head.prepend(policy, base, referrer);

  const scrollFix = doc.createElement('style');
  scrollFix.textContent = 'html,body{height:auto!important;min-height:100%!important;overflow-x:hidden!important;overflow-y:auto!important;touch-action:auto!important}html.fp-enabled,body.fp-enabled,.fp-enabled body{height:auto!important;overflow:auto!important;touch-action:auto!important}#fullpage{height:auto!important;transform:none!important}.fp-section{position:relative!important;height:auto!important;min-height:100vh!important;transform:none!important}.fp-tableCell{display:table-cell!important;height:100vh!important;vertical-align:middle!important}.fp-scrollable{height:auto!important;overflow:visible!important}.fp-scroller{transform:none!important;transition:none!important}';
  doc.head.append(scrollFix);

  return {
    title: doc.title,
    description: doc.querySelector('meta[name="description"]')?.content || '',
    html: '<!doctype html>\n' + doc.documentElement.outerHTML,
    css: Array.from(doc.querySelectorAll('link[rel="stylesheet"][href]'), link => link.href),
    links: Array.from(doc.querySelectorAll('a[href]'), link => link.href),
  };
}
