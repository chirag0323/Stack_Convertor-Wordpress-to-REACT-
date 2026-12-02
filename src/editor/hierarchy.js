import { elementIdAttribute } from './elements.js';
import { destinationFor } from './insertion.js';
import { rewriteStyleBaseline } from './properties.js';

const htmlNamespace = 'http://www.w3.org/1999/xhtml';
const structuralParent = {
  li: 'ul,ol,menu', dt: 'dl,div', dd: 'dl,div', caption: 'table', colgroup: 'table', col: 'colgroup',
  thead: 'table', tbody: 'table', tfoot: 'table', tr: 'table,thead,tbody,tfoot', td: 'tr', th: 'tr',
  option: 'select,optgroup,datalist', optgroup: 'select', legend: 'fieldset', summary: 'details',
  figcaption: 'figure', area: 'map', source: 'picture,audio,video', track: 'audio,video',
};
const specialized = {
  ul: 'li', ol: 'li', menu: 'li', dl: 'dt,dd,div', table: 'caption,colgroup,thead,tbody,tfoot,tr',
  thead: 'tr', tbody: 'tr', tfoot: 'tr', tr: 'td,th', colgroup: 'col', select: 'option,optgroup',
  optgroup: 'option', datalist: 'option', picture: 'img,source',
};
const flow = 'body,main,div,section,article,aside,header,footer,nav,blockquote,figure,figcaption,li,dd,td,th,details,dialog,fieldset,form,address,dt,caption,search,map';
const phrasingParent = 'p,h1,h2,h3,h4,h5,h6,span,strong,em,small,b,i,u,s,mark,sub,sup,abbr,cite,code,del,ins,time,q';
const phrasing = 'a,abbr,audio,b,bdi,bdo,br,button,cite,code,data,del,dfn,em,i,img,input,ins,kbd,label,map,mark,meter,output,picture,progress,q,ruby,s,samp,select,small,span,strong,sub,sup,svg,time,u,var,video,wbr';
const singletons = new Set(['caption', 'thead', 'tfoot', 'legend', 'summary', 'figcaption']);

export function canChangeElement(element) {
  return Boolean(element?.isConnected && element !== element.ownerDocument.body && element.hasAttribute(elementIdAttribute) &&
    element.ownerDocument.body.contains(element));
}

export function movePlacement(element, anchor, position) {
  const parent = destinationFor(anchor, position);
  if (!canChangeElement(element) || !parent || parent.ownerDocument !== element.ownerDocument ||
      anchor === element || element.contains(parent) || parent.namespaceURI !== htmlNamespace ||
      parent.closest('a,button,label,summary,pre,[contenteditable]:not([contenteditable="false"])')) return null;

  const tag = element.localName;
  const required = structuralParent[tag];
  const allowed = specialized[parent.localName];
  if (required && !parent.matches(required)) return null;
  if (allowed ? !element.matches(allowed) :
    !parent.matches(flow) && !(parent.matches(phrasingParent) && element.matches(phrasing))) return null;
  if (parent.closest('header,footer,address,dt,th') && (element.matches('header,footer') || element.querySelector('header,footer'))) return null;
  if (parent.closest('address,dt,th') && (element.matches('h1,h2,h3,h4,h5,h6,section,aside,article,nav') ||
      element.querySelector('h1,h2,h3,h4,h5,h6,section,aside,article,nav'))) return null;
  if (parent.closest('form') && (tag === 'form' || element.querySelector('form'))) return null;
  if (singletons.has(tag) &&
      Array.from(parent.children).some(child => child !== element && child.localName === tag)) return null;
  const next = position === 'before' ? anchor : position === 'after' ? anchor.nextElementSibling : null;
  const previous = position === 'before' ? anchor.previousElementSibling : position === 'after' ? anchor : parent.lastElementChild;
  if (['caption', 'legend', 'summary'].includes(tag) && previous && previous !== element) return null;
  if (next?.matches('caption,legend,summary') && next !== element) return null;
  if (tag === 'figcaption' && previous && previous !== element && next && next !== element) return null;

  if (position === 'inside' && element.parentElement === parent &&
      (!element.nextElementSibling || element.nextElementSibling.hasAttribute('data-stack-editor-label'))) return null;
  if (position === 'before' && element.nextElementSibling === anchor) return null;
  if (position === 'after' && element.previousElementSibling === anchor) return null;
  return { anchor, position };
}

export function canDuplicate(element) {
  return canChangeElement(element) && !singletons.has(element.localName);
}

export function relocate(element, placement) {
  if (!placement || !movePlacement(element, placement.anchor, placement.position)) return false;
  const { anchor, position } = placement;
  if (position === 'inside') anchor.append(element);
  else if (position === 'before') anchor.before(element);
  else anchor.after(element);
  return true;
}

const idReferences = new Set([
  'for', 'headers', 'list', 'form', 'aria-activedescendant', 'aria-controls', 'aria-describedby',
  'aria-details', 'aria-errormessage', 'aria-flowto', 'aria-labelledby', 'aria-owns', 'popovertarget', 'commandfor', 'itemref',
]);

export function cloneSubtree(element) {
  const doc = element.ownerDocument;
  const copy = element.cloneNode(true);
  const members = [copy, ...copy.querySelectorAll('*')];
  const occupied = new Set(Array.from(doc.querySelectorAll('[id]'), node => node.id));
  const replacements = new Map();
  for (const node of members) {
    if (node.hasAttribute('data-stack-selected')) node.removeAttribute('contenteditable');
    for (const name of [elementIdAttribute, 'data-stack-selected', 'data-stack-hover']) node.removeAttribute(name);
    if (!node.id) continue;
    const original = node.id;
    let candidate = original + '-copy';
    for (let suffix = 2; occupied.has(candidate); suffix++) candidate = original + '-copy-' + suffix;
    occupied.add(candidate);
    node.id = candidate;
    if (!replacements.has(original)) replacements.set(original, candidate);
  }

  const base = new URL(doc.baseURI);
  base.hash = '';
  const rewriteCss = text => text.replace(/url\(\s*(['"]?)#([^\s)'"]+)\1\s*\)/g, (match, quote, id) =>
    replacements.has(id) ? 'url(' + quote + '#' + replacements.get(id) + quote + ')' : match);
  for (const node of members) {
    rewriteStyleBaseline(node, rewriteCss);
    for (const attribute of Array.from(node.attributes)) {
      const name = attribute.localName;
      let value = attribute.value;
      if (idReferences.has(name)) value = value.replace(/\S+/g, id => replacements.get(id) ?? id);
      if (name === 'href' || name === 'usemap') {
        try {
          const url = new URL(value, base);
          const src = new URL(url);
          src.hash = '';
          const id = decodeURIComponent(url.hash.slice(1));
          if (src.href === base.href && replacements.has(id)) {
            value = value.startsWith('#') ? '#' + encodeURIComponent(replacements.get(id)) :
              src.href + '#' + encodeURIComponent(replacements.get(id));
          }
        } catch { /* Leave malformed references unchanged. */ }
      }
      if (name === 'style' || ['clip-path', 'mask', 'filter', 'fill', 'stroke', 'marker-start', 'marker-mid', 'marker-end'].includes(name)) {
        value = rewriteCss(value);
      }
      if (value !== attribute.value) attribute.value = value;
    }
  }
  return copy;
}
