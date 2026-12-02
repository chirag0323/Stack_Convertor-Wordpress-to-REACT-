import { useCallback, useEffect, useRef } from 'react';
import { editText } from './editText.js';
import { clickPlacement, insertTemplate } from './insertion.js';
import { canChangeElement, canDuplicate, cloneSubtree, movePlacement, relocate } from './hierarchy.js';
import { buildElementTree, canEditInspectorText, editableSelector, elementIdAttribute, inspectElement } from './elements.js';
import { changeAttribute, changeStyles, inspectStyles, overrideAttribute, readStyleSources } from './properties.js';

const selectedAttribute = 'data-stack-selected';
const hoverAttribute = 'data-stack-hover';
const editorUi = '[data-stack-editor-style],[data-stack-editor-label]';

function serializePage(doc, includeExport) {
  const html = doc.documentElement.cloneNode(true);
  html.querySelectorAll(editorUi).forEach(node => node.remove());
  html.querySelectorAll('[' + selectedAttribute + '],[' + hoverAttribute + ']').forEach(node => {
    if (node.hasAttribute(selectedAttribute)) node.removeAttribute('contenteditable');
    node.removeAttribute(selectedAttribute);
    node.removeAttribute(hoverAttribute);
  });
  // The reload snapshot retains IDs; export uses the same DOM clone with IDs removed.
  const snapshot = { html: '<!doctype html>\n' + html.outerHTML };
  if (includeExport) {
    html.querySelectorAll('[' + elementIdAttribute + '],[data-stack-added],[' + overrideAttribute + ']').forEach(node => {
      node.removeAttribute(elementIdAttribute);
      node.removeAttribute('data-stack-added');
      node.removeAttribute(overrideAttribute);
    });
    snapshot.exportHtml = '<!doctype html>\n' + html.outerHTML;
  }
  return snapshot;
}

function matchesPage(url, target) {
  const normalize = pathname => pathname.replace(/\/+$/, '') || '/';
  return url.origin === target.origin && url.search === target.search &&
    normalize(url.pathname) === normalize(target.pathname);
}

export function useCapturedFrame({
  pages, pageIndex, frameVersion, history, restoreSelection, onSelectPage, onSelection,
  onTree, onEdit, onEndEdit, onHistoryKey, onReady,
}) {
  const frame = useRef(null);
  const active = useRef(null);
  const nextId = useRef(0);
  const readOnly = useRef(false);

  const setReadOnly = useCallback(value => {
    readOnly.current = value;
    if (value) active.current?.clearIndicators();
  }, []);

  useEffect(() => {
    const iframe = frame.current;
    const source = pages[pageIndex];
    const html = history.current(pageIndex)?.html ?? source.html;
    let detachDocument;

    function attachDocument() {
      const doc = iframe.contentDocument;
      if (doc?.URL !== 'about:srcdoc' || active.current?.doc === doc) return;
      detachDocument?.();
      const win = doc.defaultView;
      const allocateId = () => 'element-' + ++nextId.current;
      let registry = buildElementTree(doc, allocateId);
      let selected = null;
      let styleSources = null;
      let hovered = null;
      let paintRequest = 0;

      const style = doc.createElement('style');
      style.setAttribute('data-stack-editor-style', '');
      style.textContent = `
        :is(${editableSelector}):empty { min-height: 1em; }
        [${hoverAttribute}]:not([${selectedAttribute}]) { outline: 1px solid #887cf5 !important; outline-offset: -1px; }
        [${selectedAttribute}] { outline: 2px solid #5544d3 !important; outline-offset: -1px; }
        [data-stack-editor-label] {
          all: initial; position: fixed; z-index: 2147483647; pointer-events: none;
          padding: 3px 6px; border-radius: 3px; background: #5544d3; color: white;
          font: 600 13px/16px system-ui, sans-serif; white-space: nowrap;
          max-width: calc(100vw - 12px); overflow: hidden; text-overflow: ellipsis;
        }
        [data-stack-editor-label][hidden] { display: none !important; }
      `;
      doc.head.append(style);
      const label = doc.createElement('div');
      label.setAttribute('data-stack-editor-label', '');
      label.setAttribute('aria-hidden', 'true');
      label.hidden = true;
      doc.body.append(label);

      function scheduleLabel() {
        if (paintRequest) return;
        paintRequest = win.requestAnimationFrame(() => {
          paintRequest = 0;
          if (!selected || readOnly.current) {
            label.hidden = true;
            return;
          }
          const rect = selected.getBoundingClientRect();
          label.hidden = !rect.width || !rect.height || rect.right <= 0 || rect.bottom <= 0 ||
            rect.left >= win.innerWidth || rect.top >= win.innerHeight;
          if (!label.hidden) {
            label.style.left = Math.max(4, Math.min(rect.left, win.innerWidth - label.offsetWidth - 4)) + 'px';
            label.style.top = Math.max(4, rect.top - label.offsetHeight - 3) + 'px';
          }
        });
      }

      const resize = new ResizeObserver(scheduleLabel);
      resize.observe(doc.documentElement);

      function setHover(element) {
        if (hovered === element) return;
        hovered?.removeAttribute(hoverAttribute);
        hovered = element;
        hovered?.setAttribute(hoverAttribute, '');
      }

      function clearIndicators() {
        setHover(null);
        if (selected) {
          resize.unobserve(selected);
          selected.removeAttribute(selectedAttribute);
          selected.removeAttribute('contenteditable');
          selected = null;
          styleSources = null;
        }
        label.hidden = true;
      }

      function publishSelection() {
        const node = registry.tree.nodes.get(selected?.getAttribute(elementIdAttribute));
        if (node && !styleSources) styleSources = readStyleSources(selected);
        onSelection(node ? { ...inspectElement(selected, node), styles: inspectStyles(selected, styleSources) } : null);
        if (node) label.textContent = node.name + ' · <' + node.tag + '>';
        scheduleLabel();
      }

      function refreshStyleInspection() {
        if (selected && !readOnly.current) {
          styleSources = null;
          publishSelection();
        } else scheduleLabel();
      }

      function select(id, { scroll = false, edit = false } = {}) {
        const element = registry.elements.get(id);
        if (!element || readOnly.current) return;
        if (selected !== element) {
          onEndEdit();
          clearIndicators();
          selected = element;
          selected.setAttribute(selectedAttribute, '');
          resize.observe(selected);
        }
        if (scroll) element.scrollIntoView({ block: 'nearest', inline: 'nearest' });
        if (edit && element.matches(editableSelector)) {
          element.setAttribute('contenteditable', 'plaintext-only');
          element.focus({ preventScroll: true });
        }
        publishSelection();
      }

      function nearest(target) {
        return target?.closest?.('[' + elementIdAttribute + ']');
      }

      function handleClick(event) {
        const link = event.target.closest('a[href],area[href]');
        if (readOnly.current) {
          if (!link) return;
          event.preventDefault();
          event.stopPropagation();
          let target;
          try {
            target = new URL(link.getAttribute('href'), doc.baseURI);
          } catch {
            return;
          }
          if (!['http:', 'https:', 'mailto:', 'tel:'].includes(target.protocol) || target.username || target.password) return;
          if (target.hash && matchesPage(new URL(source.url), target)) {
            let fragment = target.hash.slice(1);
            try { fragment = decodeURIComponent(fragment); } catch { /* Keep the raw fragment. */ }
            doc.getElementById(fragment)?.scrollIntoView();
            return;
          }
          const index = pages.findIndex(page => matchesPage(new URL(page.url), target));
          if (index >= 0) onSelectPage(index);
          else window.open(target.href, '_blank', 'noopener,noreferrer');
          return;
        }

        if (event.target.closest('a[href],area[href],button,input,select,textarea,label,summary,audio,video')) {
          event.preventDefault();
          event.stopPropagation();
        }
        const editable = event.detail >= 2 && event.target.closest(editableSelector);
        const element = editable || nearest(event.target);
        if (element) select(element.getAttribute(elementIdAttribute), { edit: Boolean(editable) });
      }

      function handlePointer(event) {
        if (!readOnly.current) setHover(nearest(event.target) || null);
      }

      function handlePointerExit(event) {
        if (!event.relatedTarget) setHover(null);
      }

      function refreshTree() {
        styleSources = null;
        registry = buildElementTree(doc, allocateId, registry.elements);
        onTree(registry.tree);
        if (selected && registry.elements.get(selected.getAttribute(elementIdAttribute)) !== selected) {
          clearIndicators();
          onSelection(null);
        }
      }

      function save(transaction) {
        onEdit(serializePage(doc, true), transaction);
      }

      function handleInput(event) {
        if (readOnly.current || !selected?.contains(event.target)) return;
        const id = selected.getAttribute(elementIdAttribute);
        // Plain-text editing can still insert or remove elements when splitting a line.
        refreshTreeIfNeeded();
        publishSelection();
        save({ group: 'canvas-text:' + id });
      }

      function handleFocusOut(event) {
        if (event.target.isContentEditable && !selected?.contains(event.relatedTarget)) onEndEdit();
      }

      const structureObserver = new MutationObserver(records => {
        if (hasStructureChanges(records)) {
          refreshTree();
          save();
        }
      });
      function hasStructureChanges(records) {
        return records.some(record => !label.contains(record.target) &&
          [...record.addedNodes, ...record.removedNodes].some(node => node.nodeType === 1));
      }
      function refreshTreeIfNeeded() {
        if (hasStructureChanges(structureObserver.takeRecords())) refreshTree();
      }

      structureObserver.observe(doc.body, { childList: true, subtree: true });

      function sibling(element, direction) {
        return direction === 'up' ? element.previousElementSibling : element.nextElementSibling;
      }

      function step(element, direction) {
        return movePlacement(element, sibling(element, direction), direction === 'up' ? 'before' : 'after');
      }

      function finishStructure(element) {
        refreshTreeIfNeeded();
        select(element.getAttribute(elementIdAttribute), { scroll: true });
        save();
        return true;
      }

      active.current = {
        doc, select, clearIndicators,
        actions(id) {
          const element = registry.elements.get(id);
          const change = canChangeElement(element);
          return {
            up: change && Boolean(step(element, 'up')), down: change && Boolean(step(element, 'down')),
            duplicate: canDuplicate(element), delete: change,
            parent: registry.tree.nodes.get(id)?.parentId ?? null,
          };
        },
        move(id, placement) {
          const element = registry.elements.get(id);
          return relocate(element, placement) && finishStructure(element);
        },
        act(id, action) {
          const element = registry.elements.get(id);
          if (action === 'parent') {
            const parent = registry.tree.nodes.get(id)?.parentId;
            if (!parent) return false;
            select(parent, { scroll: true });
            return true;
          }
          if (!canChangeElement(element)) return false;
          if (action === 'up' || action === 'down') return this.move(id, step(element, action));
          if (action === 'duplicate' && canDuplicate(element)) {
            const copy = cloneSubtree(element);
            element.after(copy);
            return finishStructure(copy);
          }
          if (action === 'delete') {
            const next = [element.nextElementSibling, element.previousElementSibling, element.parentElement]
              .find(node => registry.elements.has(node?.getAttribute(elementIdAttribute)));
            element.remove();
            return finishStructure(next ?? doc.body);
          }
          return false;
        },
        insert(type, placement) {
          const element = insertTemplate(doc, type, placement ?? clickPlacement(doc, selected, type));
          if (!element) return;
          return finishStructure(element);
        },
        update(value) {
          if (!selected || !canEditInspectorText(selected)) return;
          editText(selected, value);
          publishSelection();
          save({ group: 'inspector-text:' + selected.getAttribute(elementIdAttribute) });
        },
        property(id, change) {
          if (selected?.getAttribute(elementIdAttribute) !== id) return { error: 'Select the element again.' };
          const result = change.kind === 'style'
            ? changeStyles(selected, change.values)
            : changeAttribute(selected, change.name, change.value);
          if (!result.changed) return result;
          if (change.kind === 'attribute') styleSources = null;
          if (result.structure) refreshTree();
          publishSelection();
          save({ group: change.group ? 'property:' + id + ':' + change.group : null });
          return result;
        },
      };

      doc.addEventListener('click', handleClick, true);
      doc.addEventListener('input', handleInput, true);
      doc.addEventListener('focusout', handleFocusOut);
      doc.addEventListener('keydown', onHistoryKey);
      doc.addEventListener('pointerover', handlePointer, true);
      doc.addEventListener('pointerout', handlePointerExit, true);
      doc.addEventListener('scroll', scheduleLabel, true);
      win.addEventListener('resize', refreshStyleInspection);
      if (!history.current(pageIndex)) history.initialize(pageIndex, serializePage(doc, false));
      onTree(registry.tree);
      const selectionId = restoreSelection.current;
      restoreSelection.current = null;
      if (!readOnly.current && registry.elements.has(selectionId)) select(selectionId, { scroll: true });
      else onSelection(null);
      onReady(pageIndex);

      detachDocument = () => {
        doc.removeEventListener('click', handleClick, true);
        doc.removeEventListener('input', handleInput, true);
        doc.removeEventListener('focusout', handleFocusOut);
        doc.removeEventListener('keydown', onHistoryKey);
        doc.removeEventListener('pointerover', handlePointer, true);
        doc.removeEventListener('pointerout', handlePointerExit, true);
        doc.removeEventListener('scroll', scheduleLabel, true);
        win.removeEventListener('resize', refreshStyleInspection);
        resize.disconnect();
        structureObserver.disconnect();
        if (paintRequest) win.cancelAnimationFrame(paintRequest);
        label.remove();
        style.remove();
        active.current = null;
      };
    }

    iframe.addEventListener('load', attachDocument);
    if (iframe.srcdoc !== html) iframe.srcdoc = html;
    else if (iframe.contentDocument?.readyState === 'complete') attachDocument();
    return () => {
      iframe.removeEventListener('load', attachDocument);
      detachDocument?.();
    };
  }, [pages, pageIndex, frameVersion, history, restoreSelection, onSelectPage, onSelection, onTree, onEdit, onEndEdit, onHistoryKey, onReady]);

  function withFrame(action) {
    const current = active.current;
    if (!readOnly.current && current?.doc && frame.current?.contentDocument === current.doc) return action(current);
  }

  return {
    frame, setReadOnly,
    selectElement: id => withFrame(current => current.select(id, { scroll: true })),
    insertBlock: (type, placement) => withFrame(current => current.insert(type, placement)),
    moveElement: (id, placement) => withFrame(current => current.move(id, placement)),
    elementActions: id => withFrame(current => current.actions(id)),
    actOnElement: (id, action) => withFrame(current => current.act(id, action)),
    updateText: value => withFrame(current => current.update(value)),
    updateProperty: (id, change) => withFrame(current => current.property(id, change)),
  };
}
