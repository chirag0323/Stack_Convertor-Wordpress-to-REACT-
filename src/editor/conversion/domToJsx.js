import { resolveCss, resolveSrcSet } from './assets.js';

const htmlNamespace = 'http://www.w3.org/1999/xhtml';
const svgNamespace = 'http://www.w3.org/2000/svg';
const mathNamespace = 'http://www.w3.org/1998/Math/MathML';
const blocked = new Set([
  'script', 'noscript', 'iframe', 'frame', 'frameset', 'object', 'embed', 'applet', 'portal', 'fencedframe',
  'template', 'base', 'noembed', 'noframes', 'xmp', 'plaintext', 'foreignobject', 'annotation-xml',
  'animate', 'animatemotion', 'animatetransform', 'animatecolor', 'set', 'discard', 'handler', 'listener',
]);
const voidTags = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'keygen', 'link', 'meta', 'param', 'source', 'track', 'wbr']);
const blockedAttributes = new Set([
  'srcdoc', 'action', 'formaction', 'ping', 'archive', 'classid', 'codebase', 'data', 'code', 'profile', 'manifest',
  'attributionsrc', 'imagesrcset', 'xml:base', 'contenteditable', 'autofocus', 'is', 'ref', 'key',
  'dangerouslysetinnerhtml', 'innerhtml', 'children', 'suppresshydrationwarning', 'suppresscontenteditablewarning',
]);
const booleanAttributes = new Set([
  'allowfullscreen', 'async', 'autoplay', 'controls', 'default', 'defer', 'disabled', 'disablepictureinpicture',
  'disableremoteplayback', 'formnovalidate', 'hidden', 'inert', 'ismap', 'loop', 'multiple', 'muted',
  'nomodule', 'novalidate', 'open', 'playsinline', 'readonly', 'required', 'reversed', 'scoped',
]);
const overloaded = new Set(['download', 'capture']);
const attributeNames = {
  class: 'className', for: 'htmlFor', 'accept-charset': 'acceptCharset', 'http-equiv': 'httpEquiv',
  'xlink:href': 'xlinkHref', 'xml:lang': 'xmlLang', 'xml:space': 'xmlSpace', 'xml:base': 'xmlBase',
  'xlink:actuate': 'xlinkActuate', 'xlink:arcrole': 'xlinkArcrole', 'xlink:role': 'xlinkRole',
  'xlink:show': 'xlinkShow', 'xlink:title': 'xlinkTitle', 'xlink:type': 'xlinkType',
  'xmlns:xlink': 'xmlnsXlink',
};
for (const name of [
  'accessKey', 'allowFullScreen', 'autoCapitalize', 'autoComplete', 'autoPlay', 'cellPadding', 'cellSpacing',
  'charSet', 'classID', 'colSpan', 'contentEditable', 'contextMenu', 'crossOrigin', 'dateTime',
  'disablePictureInPicture', 'disableRemotePlayback', 'encType', 'enterKeyHint', 'fetchPriority',
  'formEncType', 'formMethod', 'formNoValidate', 'formTarget', 'frameBorder', 'hrefLang', 'inputMode',
  'itemID', 'itemProp', 'itemRef', 'itemScope', 'itemType', 'isMap', 'marginHeight', 'marginWidth',
  'maxLength', 'minLength', 'noModule', 'noValidate', 'playsInline', 'readOnly', 'referrerPolicy',
  'rowSpan', 'spellCheck', 'srcLang', 'srcSet', 'tabIndex', 'useMap',
]) attributeNames[name.toLowerCase()] = name;
booleanAttributes.add('itemscope');

const svgHyphenated = new Set([
  'accent-height', 'alignment-baseline', 'baseline-shift', 'cap-height', 'clip-path', 'clip-rule',
  'color-interpolation', 'color-interpolation-filters', 'color-profile', 'color-rendering',
  'dominant-baseline', 'enable-background', 'fill-opacity', 'fill-rule', 'flood-color', 'flood-opacity',
  'font-family', 'font-size', 'font-size-adjust', 'font-stretch', 'font-style', 'font-variant', 'font-weight',
  'glyph-name', 'glyph-orientation-horizontal', 'glyph-orientation-vertical', 'horiz-adv-x', 'horiz-origin-x',
  'image-rendering', 'letter-spacing', 'lighting-color', 'marker-end', 'marker-mid', 'marker-start',
  'overline-position', 'overline-thickness', 'paint-order', 'panose-1', 'pointer-events', 'shape-rendering',
  'stop-color', 'stop-opacity', 'strikethrough-position', 'strikethrough-thickness',
  'stroke-dasharray', 'stroke-dashoffset', 'stroke-linecap', 'stroke-linejoin', 'stroke-miterlimit',
  'stroke-opacity', 'stroke-width', 'text-anchor', 'text-decoration', 'text-rendering',
  'underline-position', 'underline-thickness', 'unicode-bidi', 'unicode-range', 'units-per-em',
  'v-alphabetic', 'v-hanging', 'v-ideographic', 'v-mathematical', 'vector-effect', 'vert-adv-y',
  'vert-origin-x', 'vert-origin-y', 'word-spacing', 'writing-mode', 'x-height',
]);
const urlAttributes = new Set(['href', 'xlink:href', 'src', 'poster', 'background', 'cite', 'longdesc', 'itemid', 'usemap']);
const svgAssetAttributes = new Set(['fill', 'stroke', 'clip-path', 'filter', 'mask', 'marker-start', 'marker-mid', 'marker-end']);

export function literal(value) {
  return JSON.stringify(value).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
}

function camel(name) {
  return name.replace(/-([a-z0-9])/g, (_, next) => next.toUpperCase());
}

function cssKey(name) {
  return name.startsWith('--') ? name : camel(name.replace(/^-ms-/, 'ms-'));
}

function objectSource(entries) {
  return '{ ' + entries.map(([name, value]) => (
    (/^[$a-zA-Z_][$\w]*$/.test(name) && name !== '__proto__' ? name : literal(name)) + ': ' + literal(value)
  )).join(', ') + ' }';
}

function serializeStyle(element, context, scope) {
  const style = element.style;
  if (!style?.length) return [];
  const entries = [];
  const priorities = [];
  for (const property of Array.from(style)) {
    const value = resolveCss(style.getPropertyValue(property), context.base, context.resolve);
    if (['behavior', '-moz-binding'].includes(property)) {
      context.warnings.add('Omitted a legacy executable CSS declaration.');
      continue;
    }
    entries.push([cssKey(property), value]);
    if (style.getPropertyPriority(property)) priorities.push([property, value]);
  }
  if (priorities.length) scope.priority = true;
  return [
    ...(entries.length ? ['style={' + objectSource(entries) + '}'] : []),
    ...(priorities.length ? ['ref={withPriority(' + objectSource(priorities) + ')}'] : []),
  ];
}

function attributesFor(element, context, scope, routed) {
  const html = element.namespaceURI === htmlNamespace;
  const tag = element.localName;
  const fields = [];
  let hasRel = false;
  for (const attr of element.attributes) {
    const lower = attr.name.toLowerCase();
    if (lower.startsWith('data-stack-')) continue;
    if (lower.startsWith('on') || blockedAttributes.has(lower) ||
      (!/^[a-zA-Z_][\w-]*$/.test(attr.name) && !Object.hasOwn(attributeNames, lower))) {
      context.warnings.add('Omitted unsupported or unsafe attributes.');
      continue;
    }
    if (lower === 'style') {
      fields.push(...serializeStyle(element, context, scope));
      continue;
    }
    if (html && ((tag === 'option' && lower === 'selected') ||
      (['select', 'textarea'].includes(tag) && lower === 'value'))) continue;
    if (html && tag === 'input' && lower === 'value' && element.type === 'file') continue;
    let value = attr.value;
    let name = Object.hasOwn(attributeNames, lower) ? attributeNames[lower] : attr.name;
    if (!html && svgHyphenated.has(lower)) name = camel(lower);
    if (lower === 'value' && tag === 'input' && html) name = 'defaultValue';
    if (lower === 'checked' && tag === 'input' && html) {
      fields.push('defaultChecked={true}');
      continue;
    }
    if (lower === 'href' && routed) {
      fields.push('to={' + literal(routed) + '}');
      continue;
    }
    if (urlAttributes.has(lower)) {
      if (!html && tag === 'use' && !value.trim().startsWith('#')) {
        context.warnings.add('Omitted an external SVG use reference.');
        continue;
      }
      value = context.resolve(value, context.base, {
        contact: ['a', 'area'].includes(tag) && lower === 'href',
        fragment: ['href', 'xlink:href', 'usemap'].includes(lower),
        embedded: ['img', 'image', 'source', 'video', 'audio'].includes(tag),
        label: lower + ' reference',
      });
      if (!value) continue;
    } else if (lower === 'srcset') {
      value = resolveSrcSet(value, context.base, context.resolve);
      if (!value) continue;
    } else if (!html && svgAssetAttributes.has(lower)) {
      value = resolveCss(value, context.base, context.resolve);
    }
    if (['a', 'area'].includes(tag) && lower === 'target' && !['_self', '_blank'].includes(value)) {
      context.warnings.add('Omitted an unsupported browsing target.');
      continue;
    }
    if (['a', 'area'].includes(tag) && lower === 'rel') {
      value = safeRel(value);
      hasRel = true;
    }
    if (html && (booleanAttributes.has(lower) || (overloaded.has(lower) && value === ''))) {
      fields.push(name + '={true}');
    } else {
      fields.push(name + '={' + literal(value) + '}');
    }
  }
  if (['a', 'area'].includes(tag) && element.getAttribute('target') === '_blank' && !hasRel) {
    fields.push('rel="noopener noreferrer"');
  }
  if (html && tag === 'textarea') fields.push('defaultValue={' + literal(element.textContent) + '}');
  if (html && tag === 'select') {
    const values = Array.from(element.options).filter(option => option.hasAttribute('selected')).map(option => option.value);
    if (values.length) fields.push('defaultValue={' + literal(element.multiple ? values : values.at(-1)) + '}');
  }
  return fields;
}

function safeRel(value) {
  return [...new Set([...value.split(/\s+/).filter(token => token && token.toLowerCase() !== 'opener'), 'noopener', 'noreferrer'])].join(' ');
}

export function isRenderable(element, warnings) {
  const lower = element.localName.toLowerCase();
  if (['link', 'style', 'meta', 'title'].includes(lower)) return false;
  if (blocked.has(lower) || !/^[a-z][a-z0-9-]*$/i.test(element.localName) ||
    ![htmlNamespace, svgNamespace, mathNamespace].includes(element.namespaceURI)) {
    warnings.add('Omitted unsupported or unsafe <' + lower + '> elements.');
    return false;
  }
  // Uppercase-first JSX names are interpreted as JavaScript identifiers.
  if (!/^[a-z]/.test(element.localName)) {
    warnings.add('Omitted an unsupported case-sensitive element name.');
    return false;
  }
  return true;
}

export function renderNode(node, context, scope, depth = 0, allowExtract = true) {
  const indent = '  '.repeat(depth);
  if (node.nodeType === 3) return node.data ? indent + '{' + literal(node.data) + '}' : '';
  if (node.nodeType !== 1 || !isRenderable(node, context.warnings)) return '';
  const tag = node.localName;
  const html = node.namespaceURI === htmlNamespace;
  const name = allowExtract && context.extract(node);
  if (name) {
    scope.components.add(name);
    return indent + '<' + name + ' />';
  }
  const href = html && tag === 'a' && node.getAttribute('href');
  const target = node.getAttribute('target');
  const route = href && (!target || target === '_self' || target === '_blank') && !node.hasAttribute('download') &&
    context.destination(href, context.base);
  if (route) scope.link = true;
  const jsxTag = route ? 'Link' : tag;
  const attrs = attributesFor(node, context, scope, route);
  const prefix = indent + '<' + jsxTag;
  const long = attrs.length > 3 || attrs.join(' ').length > 96;
  const open = prefix + (long ? '\n' + attrs.map(attr => indent + '  ' + attr).join('\n') + '\n' + indent :
    (attrs.length ? ' ' + attrs.join(' ') : ''));
  if (html && (voidTags.has(tag) || tag === 'textarea')) return open + ' />';
  const children = Array.from(node.childNodes, child => renderNode(child, context, scope, depth + 1, allowExtract)).filter(Boolean);
  if (!children.length) return open + ' />';
  if (children.length === 1 && node.firstChild?.nodeType === 3 && !long && children[0].length < 88) {
    return open + '>' + children[0].trimStart() + '</' + jsxTag + '>';
  }
  return [open + '>', ...children, indent + '</' + jsxTag + '>'].join('\n');
}
