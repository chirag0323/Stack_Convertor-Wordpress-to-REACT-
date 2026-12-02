import { styleFields } from './styleProperties.js';

export const overrideAttribute = 'data-stack-style-overrides';
const allowedStyles = new Set(styleFields.map(field => field.property));
const naturallyInherited = new Set([
  'font-family', 'font-size', 'font-weight', 'line-height', 'letter-spacing', 'text-align', 'color', 'text-transform',
]);
const unsafeCss = /[;{}@\\\u0000-\u001f\u007f]|\/\*|(?:url|src|image|image-set|-webkit-image-set|cross-fade|paint|element|expression|attr|var|env)\s*\(/i;
const rasterData = /^data:image\/(?:png|jpeg|gif|webp|avif|bmp|x-icon);base64,[a-z0-9+/=]+$/i;
const generalAttributes = new Set(['id', 'class', 'title', 'aria-label']);
const byTag = { img: ['src', 'alt'], a: ['href', 'target'], button: ['name', 'value', 'type', 'disabled'] };

function readOverrides(element) {
  const raw = element.getAttribute(overrideAttribute);
  return raw ? JSON.parse(raw) : { base: element.getAttribute('style'), values: {} };
}

export function rewriteStyleBaseline(element, rewrite) {
  if (!element.hasAttribute(overrideAttribute)) return;
  const ledger = readOverrides(element);
  if (ledger.base !== null) {
    ledger.base = rewrite(ledger.base);
    element.setAttribute(overrideAttribute, JSON.stringify(ledger));
  }
}

function restoreInline(element, base) {
  if (base === null) element.removeAttribute('style');
  else element.setAttribute('style', base);
}

export function readStyleSources(element) {
  const win = element.ownerDocument.defaultView;
  const authored = new Set();
  const visited = new Set();
  let incomplete = false;

  function scanRules(rules) {
    for (const rule of rules) {
      if (rule.type === win.CSSRule.MEDIA_RULE && !win.matchMedia(rule.conditionText).matches) continue;
      if (rule.type === win.CSSRule.SUPPORTS_RULE && !win.CSS.supports(rule.conditionText)) continue;
      if (rule.selectorText && rule.style) {
        try {
          if (element.matches(rule.selectorText)) {
            for (const property of naturallyInherited) {
              const value = rule.style.getPropertyValue(property) || rule.style.getPropertyValue('all');
              if (value && value !== 'inherit' && value !== 'unset') authored.add(property);
            }
          }
        } catch { incomplete = true; }
      }
      if (rule.styleSheet) scanSheet(rule.styleSheet);
      else if (rule.cssRules) scanRules(rule.cssRules);
    }
  }

  function scanSheet(sheet) {
    if (visited.has(sheet) || sheet.disabled || (sheet.media?.mediaText && !win.matchMedia(sheet.media.mediaText).matches)) return;
    visited.add(sheet);
    try { scanRules(sheet.cssRules); } catch { incomplete = true; }
  }

  for (const sheet of element.ownerDocument.styleSheets) {
    if (!sheet.ownerNode?.hasAttribute('data-stack-editor-style')) scanSheet(sheet);
  }
  return { authored, incomplete };
}

export function inspectStyles(element, sources) {
  const win = element.ownerDocument.defaultView;
  const styles = win.getComputedStyle(element);
  const parent = element.parentElement && win.getComputedStyle(element.parentElement);
  const { values } = readOverrides(element);
  return Object.fromEntries(styleFields.map(({ property }) => {
    const computed = styles.getPropertyValue(property);
    const override = values[property];
    const inline = element.style.getPropertyValue(property) || element.style.getPropertyValue('all');
    const inherited = inline === 'inherit' || (naturallyInherited.has(property) && (inline === 'unset' ||
      (!inline && !sources.authored.has(property) && computed === parent?.getPropertyValue(property))));
    let source = 'Imported / default';
    if (override !== undefined) source = 'Override';
    else if (inherited) source = sources.incomplete && inline !== 'inherit' ? 'Possibly inherited' : 'Inherited';
    return [property, { computed, override, source }];
  }));
}

export function changeStyles(element, changes) {
  const ledger = readOverrides(element);
  let changed = false;
  for (const { property, value } of changes) {
    if (!allowedStyles.has(property)) return { error: 'This CSS property is unavailable.' };
    if (value === null) {
      if (Object.hasOwn(ledger.values, property)) {
        delete ledger.values[property];
        changed = true;
      }
      continue;
    }
    if (typeof value !== 'string') return { error: 'Enter a CSS value.' };
    const text = value.trim();
    if (!text || text.length > 512 || unsafeCss.test(text) ||
      !element.ownerDocument.defaultView.CSS.supports(property, text)) return { error: 'Enter a valid CSS value.' };
    if (ledger.values[property] !== text) {
      ledger.values[property] = text;
      changed = true;
    }
  }
  if (!changed) return {};
  restoreInline(element, ledger.base);
  for (const [property, value] of Object.entries(ledger.values)) element.style.setProperty(property, value, 'important');
  if (Object.keys(ledger.values).length) element.setAttribute(overrideAttribute, JSON.stringify(ledger));
  else element.removeAttribute(overrideAttribute);
  return { changed };
}

function safeUrl(element, name, raw) {
  if (/[\\\u0000-\u001f\u007f]/.test(raw)) return null;
  if (name === 'src' && rasterData.test(raw)) return raw;
  try {
    const url = new URL(raw, element.ownerDocument.baseURI);
    if (url.username || url.password) return null;
    if (name === 'href' && ['mailto:', 'tel:'].includes(url.protocol)) return url.href;
    if (!['http:', 'https:'].includes(url.protocol)) return null;
    return name === 'href' && raw.startsWith('#') ? raw : url.href;
  } catch { return null; }
}

export function changeAttribute(element, name, value) {
  const allowed = Object.hasOwn(byTag, element.localName) && byTag[element.localName].includes(name);
  if (!generalAttributes.has(name) && !allowed) return { error: 'This attribute is unavailable.' };
  if (typeof value !== 'string' || value.length > (name === 'src' ? 256_000 : 4096) || /[\u0000-\u001f\u007f]/.test(value)) {
    return { error: 'This attribute value is invalid or too long.' };
  }
  let text = ['src', 'href', 'id', 'target', 'type'].includes(name) ? value.trim() : value;
  if (name === 'id' && text) {
    if (/\s|[\u0000-\u001f\u007f]/.test(text)) return { error: 'An HTML ID cannot contain spaces or control characters.' };
    const existing = element.ownerDocument.getElementById(text);
    if (existing && existing !== element) return { error: 'This HTML ID is already in use.' };
  }
  if ((name === 'src' || name === 'href') && text) {
    text = safeUrl(element, name, text);
    if (text === null) return { error: 'Enter a supported URL without credentials.' };
  }
  if (name === 'target' && text && !['_self', '_blank'].includes(text)) return { error: 'Choose a supported link target.' };
  if (name === 'type' && text && !['button', 'submit', 'reset'].includes(text)) return { error: 'Choose a button type.' };
  if (name === 'disabled') {
    if (!['', 'true'].includes(value)) return { error: 'Choose whether the button is disabled.' };
    if (element.hasAttribute(name) === Boolean(value)) return {};
    element.toggleAttribute(name, Boolean(value));
    return { changed: true };
  }
  const emptyIsValue = ['alt', 'value'].includes(name);
  const next = text || emptyIsValue ? text : null;
  if (next === element.getAttribute(name)) return {};
  if (next === null) element.removeAttribute(name);
  else element.setAttribute(name, next);

  if (name === 'href' || name === 'target') {
    element.relList.add('noopener', 'noreferrer');
  }
  if (name === 'src') {
    element.removeAttribute('srcset');
    element.removeAttribute('sizes');
    if (element.parentElement?.localName === 'picture') {
      for (const child of element.parentElement.children) {
        if (child.localName === 'source') child.removeAttribute('srcset');
      }
    }
  }
  return { changed: true, structure: ['id', 'alt', 'title', 'aria-label'].includes(name) };
}
