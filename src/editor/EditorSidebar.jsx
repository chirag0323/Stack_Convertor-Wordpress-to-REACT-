import React, { useRef, useState } from 'react';
import { Box, FileText, Heading, Image, Info, LayoutTemplate, Link2, ListPlus, Megaphone, MessageSquareQuote, Minus, MousePointer2, PanelBottom, PanelTop, Search, Space, Text } from 'lucide-react';
import { insertionLibrary } from './insertion.js';
import LayersTree from './LayersTree.jsx';

const tabs = ['Pages', 'Layers', 'Insert'];
const icons = {
  heading: Heading, text: Text, button: MousePointer2, image: Image, link: Link2, container: Box,
  divider: Minus, spacer: Space, hero: PanelTop, features: LayoutTemplate, about: Info,
  testimonials: MessageSquareQuote, cta: Megaphone, footer: PanelBottom,
};

export default function EditorSidebar({
  pages, pageIndex, onSelectPage, insertion, canInsert, tree, selectedId, onSelectElement, layerController, actions, onAction,
}) {
  const [tab, setTab] = useState('Pages');
  const [filter, setFilter] = useState('');
  const tabList = useRef(null);
  const query = filter.trim().toLowerCase();

  function navigateTabs(event) {
    const current = tabs.indexOf(tab);
    const next = {
      ArrowLeft: (current - 1 + tabs.length) % tabs.length,
      ArrowRight: (current + 1) % tabs.length,
      Home: 0,
      End: tabs.length - 1,
    }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    setTab(tabs[next]);
    tabList.current.children[next].focus();
  }

  return (
    <aside className="editor-sidebar" aria-label="Site workspace">
      <div className="editor-tabs" role="tablist" aria-label="Workspace panels" ref={tabList} onKeyDown={navigateTabs}>
        {tabs.map(name => (
          <button
            key={name}
            type="button"
            role="tab"
            id={'editor-tab-' + name}
            aria-controls={'editor-panel-' + name}
            aria-selected={tab === name}
            tabIndex={tab === name ? 0 : -1}
            onClick={() => setTab(name)}
          >{name}</button>
        ))}
      </div>

      <div className="editor-panel" role="tabpanel" id="editor-panel-Pages" aria-labelledby="editor-tab-Pages" hidden={tab !== 'Pages'}>
        <h2 className="editor-panel-heading">Imported pages <span>{pages.length}</span></h2>
        <nav className="editor-pages" aria-label="Imported pages">
          {pages.map((page, index) => {
            const url = new URL(page.url);
            const name = page.title || url.pathname;
            return (
              <button
                key={page.url}
                aria-label={name}
                aria-current={index === pageIndex ? 'page' : undefined}
                title={page.url}
                onClick={() => onSelectPage(index)}
              >
                <FileText aria-hidden="true"/>
                <span><strong>{name}</strong><small>{url.pathname + url.search}</small></span>
              </button>
            );
          })}
        </nav>
        {pages.length >= 12 && <p className="editor-page-limit">12-page crawl limit reached.</p>}
      </div>

      <div className="editor-panel layers-panel" role="tabpanel" id="editor-panel-Layers" aria-labelledby="editor-tab-Layers" hidden={tab !== 'Layers'}>
        {tree
          ? <LayersTree key={pageIndex} tree={tree} selectedId={selectedId} onSelect={onSelectElement} visible={tab === 'Layers'}
              controller={layerController} onMoveStart={insertion.startMove} actions={actions} onAction={onAction}/>
          : <p className="editor-page-limit" role="status">Loading layers…</p>}
      </div>

      <div className="editor-panel" role="tabpanel" id="editor-panel-Insert" aria-labelledby="editor-tab-Insert" hidden={tab !== 'Insert'}>
        <label className="insert-search">
          <Search aria-hidden="true"/>
          <input aria-label="Search insert library" placeholder="Search library…" value={filter} onChange={event => setFilter(event.target.value)}/>
        </label>
        {insertionLibrary.map(([group, items]) => {
          const matches = items.filter(([name]) => name.toLowerCase().includes(query));
          if (!matches.length) return null;
          return (
            <section className="insert-group" key={group}>
              <h2>{group}</h2>
              {matches.map(([name, type]) => {
                const Icon = icons[type];
                return (
                  <button
                    key={type}
                    disabled={!canInsert}
                    title={'Drag to the canvas or click to insert ' + name.toLowerCase()}
                    onPointerDown={event => insertion.start(event, type, name, Icon)}
                    onClick={event => insertion.click(event, type)}
                  >
                    <Icon aria-hidden="true"/> {name}<ListPlus aria-hidden="true"/>
                  </button>
                );
              })}
            </section>
          );
        })}
        {!insertionLibrary.some(([, items]) => items.some(([name]) => name.toLowerCase().includes(query))) &&
          <p className="editor-page-limit" role="status">No items match your search.</p>}
      </div>
    </aside>
  );
}
