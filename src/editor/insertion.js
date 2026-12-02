export const insertionLibrary = [
  ['Elements', [
    ['Heading', 'heading'], ['Paragraph', 'text'], ['Button', 'button'], ['Image', 'image'],
    ['Link', 'link'], ['Container', 'container'], ['Divider', 'divider'], ['Spacer', 'spacer'],
  ]],
  ['Sections', [
    ['Hero', 'hero'], ['Features', 'features'], ['About', 'about'],
    ['Testimonials', 'testimonials'], ['Call to action', 'cta'], ['Footer', 'footer'],
  ]],
];

const types = new Set(insertionLibrary.flatMap(([, items]) => items.map(([, type]) => type)));
const inlineTypes = new Set(['button', 'image', 'link']);
const restrictedTypes = new Set(['heading', 'hero', 'features', 'about', 'testimonials', 'cta', 'footer']);
const flowParents = 'body,main,div,section,article,aside,header,footer,nav,blockquote,figure,figcaption,li,dd,td,th,details,dialog,fieldset,form,address';
const inlineParents = 'p,h1,h2,h3,h4,h5,h6,span,strong,em,small,b,i,dt';
const forbiddenAncestors = 'a,button,label,summary,select,option,textarea,pre,[contenteditable]:not([contenteditable="false"])';
const htmlNamespace = 'http://www.w3.org/1999/xhtml';

function accepts(parent, type) {
  if (!types.has(type) || parent?.namespaceURI !== htmlNamespace || parent.closest(forbiddenAncestors)) return false;
  if (type === 'footer' && parent.closest('header,footer,address')) return false;
  if (restrictedTypes.has(type) && parent.closest('address,dt,th')) return false;
  return parent.matches(flowParents) || (inlineTypes.has(type) && parent.matches(inlineParents));
}

export function destinationFor(anchor, position) {
  if (!anchor?.isConnected || !anchor.ownerDocument.body.contains(anchor)) return null;
  if (!['before', 'inside', 'after'].includes(position)) return null;
  const parent = position === 'inside' ? anchor : anchor.parentElement;
  return anchor.ownerDocument.body.contains(parent) ? parent : null;
}

export function placementFor(anchor, position, type) {
  const parent = destinationFor(anchor, position);
  if (!accepts(parent, type)) return null;
  return { anchor, position };
}

export function clickPlacement(doc, selected, type) {
  for (let element = selected; element && element !== doc.body; element = element.parentElement) {
    const placement = placementFor(element, 'inside', type) || placementFor(element, 'after', type);
    if (placement) return placement;
  }
  return placementFor(doc.querySelector('main'), 'inside', type) || placementFor(doc.body, 'inside', type);
}

const sectionStyle = 'box-sizing:border-box;padding:clamp(1rem,4vw,3rem);overflow-wrap:anywhere';
const gridStyle = 'display:grid;gap:1rem;grid-template-columns:repeat(auto-fit,minmax(min(100%,12rem),1fr))';
const buttonStyle = 'font:inherit;color:inherit;padding:.55em 1em;border:1px solid currentColor;border-radius:.25em;cursor:pointer';
const placeholderImage = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

function createTemplate(doc, type) {
  function node(tag, content, attributes = {}) {
    const element = doc.createElement(tag);
    for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value);
    if (typeof content === 'string') element.textContent = content;
    else if (content) element.append(...content);
    return element;
  }

  const heading = text => node('h2', text);
  const paragraph = text => node('p', text);
  const button = text => node('button', text, { type: 'button', style: buttonStyle });
  const link = text => node('a', text, { href: '#', rel: 'noopener noreferrer' });
  const section = (name, children) => node('section', children, { 'aria-label': name, style: sectionStyle });

  switch (type) {
    case 'heading': return heading('New heading');
    case 'text': return paragraph('Write a short paragraph here.');
    case 'button': return button('Learn more');
    case 'image': return node('img', null, {
      src: placeholderImage, alt: 'Image placeholder', width: '480', height: '270',
      style: 'display:block;max-width:100%;height:auto;aspect-ratio:16/9;background:#e7e9ef;object-fit:cover',
    });
    case 'link': return link('Read more');
    case 'container': return node('div', [paragraph('Add content to this container.')], { style: 'box-sizing:border-box;padding:1rem' });
    case 'divider': return node('hr', null, { style: 'margin:1.5rem 0;border:0;border-top:1px solid currentColor;opacity:.3' });
    case 'spacer': return node('div', null, { 'aria-hidden': 'true', style: 'min-height:clamp(1rem,5vw,3rem)' });
    case 'hero': return section('Hero', [
      node('h1', 'Your new headline'), paragraph('Introduce your website with one clear message.'), button('Get started'),
    ]);
    case 'features': return section('Features', [
      heading('Features'),
      node('ul', [
        node('li', [node('h3', 'Quick setup'), paragraph('Help visitors get started in a few steps.')]),
        node('li', [node('h3', 'Flexible design'), paragraph('Adapt the layout to different screens.')]),
        node('li', [node('h3', 'Clear information'), paragraph('Keep the details people need easy to find.')]),
      ], { style: gridStyle + ';padding:0;list-style:none' }),
    ]);
    case 'about': return section('About', [
      heading('About us'), paragraph('Tell visitors who you are and what you do.'),
      paragraph('Share what led you to start and what matters to your team.'),
    ]);
    case 'testimonials': return section('Testimonials', [
      heading('Testimonials'),
      node('figure', [
        node('blockquote', [paragraph('Add a customer quote here.')]),
        node('figcaption', 'Customer name'),
      ]),
    ]);
    case 'cta': return section('Call to action', [
      heading('Ready to get started?'), paragraph('Tell visitors what they can do next.'), button('Get started'),
    ]);
    case 'footer': return node('footer', [
      paragraph('Your organization'),
      node('nav', [link('Contact')], { 'aria-label': 'Footer navigation' }),
    ], { 'aria-label': 'Site footer', style: sectionStyle });
    default: return null;
  }
}

export function insertTemplate(doc, type, placement) {
  if (!placement || placement.anchor.ownerDocument !== doc ||
      !placementFor(placement.anchor, placement.position, type)) return null;
  const element = createTemplate(doc, type);
  const { anchor, position } = placement;
  if (position === 'inside') anchor.append(element);
  else if (position === 'before') anchor.before(element);
  else anchor.after(element);
  return element;
}
