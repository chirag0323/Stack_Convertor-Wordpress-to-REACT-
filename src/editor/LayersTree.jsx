import React, { useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { Box, ChevronDown, ChevronRight, Grip, Image, Link2, MousePointer2, Search, Type } from 'lucide-react';
import { getAncestors } from './elements.js';
import ElementActions from './ElementActions.jsx';

const rowHeight = 30;
const overscan = 6;

function layerIcon(tag) {
  if (tag === 'img' || tag === 'svg' || tag === 'picture') return Image;
  if (tag === 'a') return Link2;
  if (tag === 'button' || tag === 'input') return MousePointer2;
  if (/^h[1-6]$/.test(tag) || ['p', 'span', 'li', 'blockquote', 'figcaption'].includes(tag)) return Type;
  return Box;
}

function visibleLayers(tree, expanded, query) {
  const matching = query ? new Set() : null;
  if (matching) {
    // Registry insertion order is preorder. Walking backwards visits children first.
    for (const node of Array.from(tree.nodes.values()).reverse()) {
      if (matching.has(node.id) || (node.name + ' ' + node.tag).toLowerCase().includes(query)) {
        matching.add(node.id);
        if (node.parentId) matching.add(node.parentId);
      }
    }
  }

  const rows = [];
  const pending = [...tree.roots].reverse();
  while (pending.length) {
    const id = pending.pop();
    if (matching && !matching.has(id)) continue;
    const node = tree.nodes.get(id);
    const children = matching ? node.children.filter(child => matching.has(child)) : node.children;
    const open = children.length > 0 && (matching !== null || expanded.has(id));
    rows.push({ node, open, hasChildren: children.length > 0 });
    if (open) {
      for (let index = children.length - 1; index >= 0; index--) pending.push(children[index]);
    }
  }
  return rows;
}

export default function LayersTree({ tree, selectedId, onSelect, visible, controller, onMoveStart, actions, onAction }) {
  const [expanded, setExpanded] = useState(() => new Set(tree.roots));
  const [search, setSearch] = useState('');
  const [scrollTop, setScrollTop] = useState(0);
  const [height, setHeight] = useState(250);
  const list = useRef(null);
  const query = search.trim().toLowerCase();
  const rows = useMemo(() => visibleLayers(tree, expanded, query), [tree, expanded, query]);
  const selectedIndex = useMemo(() => rows.findIndex(({ node }) => node.id === selectedId), [rows, selectedId]);

  useImperativeHandle(controller, () => ({
    expand(id) {
      if (tree.nodes.get(id)?.children.length) {
        setExpanded(previous => previous.has(id) ? previous : new Set([...previous, id]));
      }
    },
  }), [tree]);

  useEffect(() => {
    const element = list.current;
    function measure() { setHeight(element.clientHeight); }
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    measure();
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!selectedId) return;
    const ancestors = getAncestors(tree, selectedId).slice(0, -1);
    setExpanded(previous => {
      if (ancestors.every(node => previous.has(node.id))) return previous;
      return new Set([...previous, ...ancestors.map(node => node.id)]);
    });
    setSearch(previous => {
      const filter = previous.trim().toLowerCase();
      if (!filter || visibleLayers(tree, null, filter).some(({ node }) => node.id === selectedId)) return previous;
      return '';
    });
  }, [tree, selectedId]);

  useEffect(() => {
    if (!visible || selectedIndex < 0 || !height) return;
    const element = list.current;
    const start = selectedIndex * rowHeight;
    const end = start + rowHeight;
    if (start < element.scrollTop) element.scrollTop = start;
    else if (end > element.scrollTop + height) element.scrollTop = end - height;
    setScrollTop(element.scrollTop);
  }, [height, selectedIndex, visible]);

  function toggle(id) {
    setExpanded(previous => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  const start = Math.max(0, Math.floor(scrollTop / rowHeight) - overscan);
  const end = Math.min(rows.length, start + Math.ceil(height / rowHeight) + overscan * 2);
  return (
    <>
      <div className="layers-toolbar">
      <label className="insert-search layers-search">
        <Search aria-hidden="true"/>
        <input
          aria-label="Search layers"
          placeholder="Search layers…"
          value={search}
          onChange={event => {
            setSearch(event.target.value);
            list.current.scrollTop = 0;
            setScrollTop(0);
          }}
        />
      </label>
      <ElementActions actions={actions} onAction={onAction}/>
      </div>
      {!rows.length && <p className="editor-page-limit" role="status">No layers match your search.</p>}
      <div className="layers-list" role="tree" aria-label="Page layers" ref={list} onScroll={event => setScrollTop(event.currentTarget.scrollTop)}>
        <div role="presentation" style={{ height: rows.length * rowHeight }}>
          <div role="presentation" style={{ paddingTop: start * rowHeight }}>
            {rows.slice(start, end).map(({ node, open, hasChildren }) => {
              const Icon = layerIcon(node.tag);
              const Disclosure = open ? ChevronDown : ChevronRight;
              const title = node.name + ' <' + node.tag + '>';
              return (
                <div
                  className="layer-row"
                  key={node.id}
                  role="treeitem"
                  aria-label={title}
                  aria-level={node.depth + 1}
                  aria-selected={selectedId === node.id}
                  aria-expanded={hasChildren ? open : undefined}
                  data-layer-id={node.id}
                  style={{ paddingLeft: Math.min(node.depth, 7) * 10 }}
                >
                  {hasChildren && !query ? (
                    <button
                      className="layer-disclosure"
                      title={(open ? 'Collapse ' : 'Expand ') + title}
                      aria-label={(open ? 'Collapse ' : 'Expand ') + title}
                      onClick={() => toggle(node.id)}
                    ><Disclosure aria-hidden="true"/></button>
                  ) : <span className="layer-disclosure" aria-hidden="true"/>}
                  <button className="layer-name" aria-label={'Select ' + title} title={title} onClick={() => onSelect(node.id)}>
                    <Icon aria-hidden="true"/><span>{node.name}</span><code>{node.tag}</code>
                  </button>
                  {node.parentId && (
                    <button className="layer-grip" aria-label={'Drag ' + title} title={'Drag ' + title}
                      onPointerDown={event => onMoveStart(event, node.id, node.name, Icon)}>
                      <Grip aria-hidden="true"/>
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </>
  );
}
