export const elementIdAttribute = 'data-stack-element-id';
export const editableSelector = 'h1,h2,h3,h4,p,li,blockquote,figcaption';

const excluded = 'script,style,link,meta,base,title,noscript,template,iframe,object,embed,source,track,br,wbr,[data-stack-editor-label]';
const names = {
  body: 'Page body', main: 'Main content', div: 'Container', section: 'Section', article: 'Article',
  aside: 'Sidebar', nav: 'Navigation', header: 'Header', footer: 'Footer',
  p: 'Paragraph', img: 'Image', svg: 'Graphic', a: 'Link', button: 'Button',
  ul: 'List', ol: 'Ordered list', li: 'List item', span: 'Inline text', input: 'Input',
};

function describe(element) {
  const tag = element.localName;
  const customName = element.getAttribute('aria-label') || element.getAttribute('alt') ||
    element.id || element.getAttribute('title');
  const fallback = /^h[1-6]$/.test(tag) ? 'Heading ' + tag[1] : names[tag] || tag[0].toUpperCase() + tag.slice(1);
  return { tag, name: customName?.trim().slice(0, 100) || fallback };
}

export function buildElementTree(doc, allocateId, previousElements) {
  const nodes = new Map();
  const elements = new Map();
  const roots = [];
  const pending = [[doc.body, null, 0]];
  while (pending.length) {
    const [element, parentId, depth] = pending.pop();
    if (element.matches(excluded)) continue;

    let id = element.getAttribute(elementIdAttribute);
    const previous = previousElements?.get(id);
    if (!id || nodes.has(id) || (previous && previous !== element && previous.isConnected)) {
      id = allocateId();
      element.setAttribute(elementIdAttribute, id);
    }
    const node = { id, parentId, depth, children: [], ...describe(element) };
    nodes.set(id, node);
    elements.set(id, element);
    (parentId ? nodes.get(parentId).children : roots).push(id);

    // Treat vector graphics as one selectable object.
    if (element.localName === 'svg') continue;
    for (let child = element.lastElementChild; child; child = child.previousElementSibling) {
      pending.push([child, id, depth + 1]);
    }
  }
  return { tree: { nodes, roots }, elements };
}

export function getAncestors(tree, id) {
  const path = [];
  for (let node = tree?.nodes.get(id); node; node = tree.nodes.get(node.parentId)) path.push(node);
  return path.reverse();
}

export function inspectElement(element, node) {
  const attributes = ['id', 'class', 'title', 'role', 'aria-label', 'href', 'target', 'src', 'alt', 'type', 'name', 'value', 'disabled']
    .filter(name => element.hasAttribute(name))
    .map(name => [name, element.getAttribute(name)]);
  return {
    ...node, attributes,
    text: canEditInspectorText(element) ? element.textContent : null,
  };
}

export function canEditInspectorText(element) {
  return element.matches(editableSelector) || (element.matches('a,button') &&
    !element.querySelector('img,svg,section,div,article,p,h1,h2,h3,h4,h5,h6'));
}
