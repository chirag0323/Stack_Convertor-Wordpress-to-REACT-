import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { elementIdAttribute } from './elements.js';
import { placementFor } from './insertion.js';
import { canChangeElement, movePlacement } from './hierarchy.js';

const dragThreshold = 5;
const edge = 36;

function contains(rect, x, y) {
  return x >= rect.left && x < rect.right && y >= rect.top && y < rect.bottom;
}

function intersect(a, b) {
  return {
    left: Math.max(a.left, b.left), top: Math.max(a.top, b.top),
    right: Math.min(a.right, b.right), bottom: Math.min(a.bottom, b.bottom),
  };
}

function speed(point, start, end) {
  const margin = Math.min(edge, (end - start) / 3);
  if (point < start + margin) return -Math.ceil(14 * (start + margin - point) / margin);
  if (point > end - margin) return Math.ceil(14 * (point - end + margin) / margin);
  return 0;
}

function scrollAtEdge(scroller, bounds, x, y, horizontal, vertical) {
  if (!contains(bounds, x, y)) return { x: false, y: false };
  const dx = horizontal ? speed(x, bounds.left, bounds.right) : 0;
  const dy = vertical ? speed(y, bounds.top, bounds.bottom) : 0;
  if (!dx && !dy) return { x: false, y: false };
  const left = scroller.scrollLeft;
  const top = scroller.scrollTop;
  scroller.scrollBy({ left: dx, top: dy, behavior: 'instant' });
  return { x: left !== scroller.scrollLeft, y: top !== scroller.scrollTop };
}

function scrollFrame(doc, bounds, x, y) {
  const win = doc.defaultView;
  let moved = { x: false, y: false };
  for (let node = doc.elementFromPoint(x, y); node && node !== doc.scrollingElement; node = node.parentElement) {
    const style = win.getComputedStyle(node);
    const horizontal = !moved.x && /auto|scroll/.test(style.overflowX) && node.scrollWidth > node.clientWidth;
    const vertical = !moved.y && /auto|scroll/.test(style.overflowY) && node.scrollHeight > node.clientHeight;
    if (horizontal || vertical) {
      const result = scrollAtEdge(node, intersect(bounds, node.getBoundingClientRect()), x, y, horizontal, vertical);
      moved = { x: moved.x || result.x, y: moved.y || result.y };
    }
    if (moved.x && moved.y) break;
  }
  const root = doc.scrollingElement;
  if (root) {
    const result = scrollAtEdge(root, bounds, x, y, !moved.x && root.scrollWidth > root.clientWidth,
      !moved.y && root.scrollHeight > root.clientHeight);
    moved = { x: moved.x || result.x, y: moved.y || result.y };
  }
  return moved;
}

function geometry(iframe, stage, x, y) {
  const rect = iframe.getBoundingClientRect();
  const clip = intersect(rect, stage.getBoundingClientRect());
  if (!contains(clip, x, y) || !iframe.clientWidth || !iframe.clientHeight) return null;
  const sx = rect.width / iframe.clientWidth;
  const sy = rect.height / iframe.clientHeight;
  return {
    x: (x - rect.left) / sx, y: (y - rect.top) / sy, clip,
    toFrame(bounds) {
      return { left: (bounds.left - rect.left) / sx, top: (bounds.top - rect.top) / sy,
        right: (bounds.right - rect.left) / sx, bottom: (bounds.bottom - rect.top) / sy };
    },
    toWorkspace(bounds) {
      return { left: rect.left + bounds.left * sx, top: rect.top + bounds.top * sy,
        right: rect.left + bounds.right * sx, bottom: rect.top + bounds.bottom * sy };
    },
  };
}

function dropTarget(iframe, stage, doc, x, y, place) {
  const coords = geometry(iframe, stage, x, y);
  if (!coords) return null;
  const hit = doc.elementFromPoint(coords.x, coords.y);
  if (!hit) return null;
  const anchor = hit.closest('[' + elementIdAttribute + ']');
  if (!anchor) return null;
  const win = doc.defaultView;
  const parent = win.getComputedStyle(anchor.parentElement);
  const style = win.getComputedStyle(anchor);
  const bounds = anchor.getBoundingClientRect();
  const flexRow = parent.display.includes('flex') && parent.flexDirection.startsWith('row');
  const gridRow = parent.display.includes('grid') && (parent.gridAutoFlow.startsWith('column') ||
    [anchor.previousElementSibling, anchor.nextElementSibling].some(sibling => {
      if (!sibling?.hasAttribute(elementIdAttribute)) return false;
      const rect = sibling.getBoundingClientRect();
      return rect.top < bounds.bottom && rect.bottom > bounds.top && rect.left !== bounds.left;
    }));
  const horizontal = flexRow || gridRow || style.display.startsWith('inline');
  const reversed = horizontal && ((parent.direction === 'rtl') !== (flexRow && parent.flexDirection === 'row-reverse'));
  const span = horizontal ? bounds.width : bounds.height;
  const amount = horizontal ? coords.x - bounds.left : coords.y - bounds.top;
  const fraction = span ? (reversed ? 1 - amount / span : amount / span) : .5;
  const inside = place(anchor, 'inside');
  const position = inside && (anchor === doc.body || (fraction > .25 && fraction < .75))
    ? 'inside' : fraction < .5 ? 'before' : 'after';
  const placement = position === 'inside' ? inside : place(anchor, position);

  let indicator = coords.toWorkspace(anchor === doc.body ? coords.toFrame(coords.clip) : bounds);
  if (placement && position !== 'inside') {
    const firstEdge = (position === 'before') !== reversed;
    if (horizontal) {
      const left = firstEdge ? indicator.left : indicator.right;
      indicator = { ...indicator, left: left - 1, right: left + 1 };
    } else {
      const top = firstEdge ? indicator.top : indicator.bottom;
      indicator = { ...indicator, top: top - 1, bottom: top + 1 };
    }
  }
  indicator = intersect(indicator, coords.clip);
  return { placement, indicator, position };
}

function layerSurface(x, y) {
  return document.elementsFromPoint(x, y).map(element => element.closest('.layers-list')).find(Boolean);
}

function layerTarget(list, doc, x, y, place) {
  const row = document.elementsFromPoint(x, y).map(element => element.closest('[data-layer-id]'))
    .find(element => element && list.contains(element));
  if (!row) return null;
  const anchor = doc.querySelector('[' + elementIdAttribute + '="' + CSS.escape(row.dataset.layerId) + '"]');
  if (!anchor) return null;
  const bounds = row.getBoundingClientRect();
  const fraction = (y - bounds.top) / bounds.height;
  const position = fraction < .25 ? 'before' : fraction > .75 ? 'after' : 'inside';
  const placement = place(anchor, position);
  const line = position === 'before' ? bounds.top : bounds.bottom;
  const indicator = intersect(placement && position !== 'inside'
    ? { left: bounds.left, right: bounds.right, top: line - 1, bottom: line + 1 } : bounds,
  list.getBoundingClientRect());
  return { placement, indicator, position, layerId: row.dataset.layerId };
}

export function useEditorDrag({ frame, enabled, onInsert, onMove, layerController }) {
  const [visual, setVisual] = useState(null);
  const gesture = useRef(null);
  const suppressClick = useRef(false);
  const displayed = useRef(null);
  useLayoutEffect(() => { displayed.current = visual; }, [visual]);

  useEffect(() => {
    if (!enabled) gesture.current?.finish();
    return () => gesture.current?.finish();
  }, [enabled]);

  function begin(event, operation, name, Icon) {
    if (!enabled || !event.isPrimary || event.button !== 0 || gesture.current) return;
    const target = event.currentTarget;
    const pointerId = event.pointerId;
    const iframe = frame.current;
    const doc = iframe?.contentDocument;
    const stage = iframe?.closest('.canvas');
    if (!doc || !stage) return;
    const moving = operation.id && doc.querySelector('[' + elementIdAttribute + '="' + CSS.escape(operation.id) + '"]');
    if (operation.id && !canChangeElement(moving)) return;
    const place = moving
      ? (anchor, position) => movePlacement(moving, anchor, position)
      : (anchor, position) => placementFor(anchor, position, operation.type);
    const captureTarget = target.closest('.editor');
    const origin = { x: event.clientX, y: event.clientY };
    let point = origin;
    let dragging = false;
    let animation = 0;
    let hoveredLayer = null;
    let hoverStarted = 0;
    suppressClick.current = false;
    target.setPointerCapture(pointerId);

    function currentFrame() {
      return frame.current === iframe && iframe.contentDocument === doc;
    }

    function resolve(point, list = moving && layerSurface(point.x, point.y)) {
      return list ? layerTarget(list, doc, point.x, point.y, place) :
        dropTarget(iframe, stage, doc, point.x, point.y, place);
    }

    function paint() {
      if (!currentFrame()) {
        finish();
        return;
      }
      const list = moving && layerSurface(point.x, point.y);
      if (list) scrollAtEdge(list, list.getBoundingClientRect(), point.x, point.y, false, true);
      else {
        const coords = geometry(iframe, stage, point.x, point.y);
        const moved = coords ? scrollFrame(doc, coords.toFrame(coords.clip), coords.x, coords.y) : {};
        scrollAtEdge(stage, stage.getBoundingClientRect(), point.x, point.y, !moved.x, !moved.y);
      }
      const result = resolve(point, list);
      const nextLayer = result?.placement && result.position === 'inside' ? result.layerId : null;
      if (nextLayer !== hoveredLayer) {
        hoveredLayer = nextLayer;
        hoverStarted = performance.now();
      } else if (nextLayer && performance.now() - hoverStarted >= 450) {
        layerController.current?.expand(nextLayer);
        hoverStarted = Infinity;
      }
      setVisual(previous => {
        const next = { ...point, name, Icon, moving: Boolean(moving), operation, ...result };
        const a = previous?.indicator;
        const b = next.indicator;
        if (previous?.x === next.x && previous.y === next.y &&
          previous.placement?.anchor === next.placement?.anchor && previous.position === next.position &&
          a?.left === b?.left && a?.right === b?.right && a?.top === b?.top && a?.bottom === b?.bottom) return previous;
        return next;
      });
      animation = requestAnimationFrame(paint);
    }

    function move(event) {
      if (event.pointerId !== pointerId) return;
      point = { x: event.clientX, y: event.clientY };
      if (!dragging && Math.hypot(point.x - origin.x, point.y - origin.y) >= dragThreshold) {
        dragging = true;
        suppressClick.current = true;
        target.removeEventListener('lostpointercapture', cancelPointer);
        // A virtualized source row can disappear while the list scrolls.
        captureTarget.setPointerCapture(pointerId);
        captureTarget.addEventListener('lostpointercapture', cancelPointer);
        paint();
      }
      if (dragging) event.preventDefault();
    }

    function drop(event) {
      if (event.pointerId !== pointerId) return;
      if (Math.hypot(event.clientX - origin.x, event.clientY - origin.y) >= dragThreshold) suppressClick.current = true;
      const result = dragging && currentFrame() ? resolve({ x: event.clientX, y: event.clientY }) : null;
      const shown = displayed.current;
      finish();
      if (!result?.placement || shown?.operation !== operation || result.placement.anchor !== shown.placement?.anchor ||
          result.placement.position !== shown.placement.position) return;
      if (moving) onMove(operation.id, result.placement);
      else onInsert(operation.type, result.placement);
    }

    function cancelPointer(event) {
      if (event.pointerId === pointerId &&
          (event.type !== 'lostpointercapture' || event.target === event.currentTarget)) finish();
    }

    function cancelKey(event) {
      if (event.key === 'Escape') {
        event.preventDefault();
        finish();
      }
    }

    function finish() {
      if (!gesture.current) return;
      gesture.current = null;
      cancelAnimationFrame(animation);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', drop);
      window.removeEventListener('pointercancel', cancelPointer);
      window.removeEventListener('keydown', cancelKey);
      window.removeEventListener('blur', finish);
      target.removeEventListener('lostpointercapture', cancelPointer);
      captureTarget.removeEventListener('lostpointercapture', cancelPointer);
      if (target.hasPointerCapture(pointerId)) target.releasePointerCapture(pointerId);
      if (captureTarget.hasPointerCapture(pointerId)) captureTarget.releasePointerCapture(pointerId);
      if (dragging) setVisual(null);
    }

    gesture.current = { finish };
    window.addEventListener('pointermove', move, { passive: false });
    window.addEventListener('pointerup', drop);
    window.addEventListener('pointercancel', cancelPointer);
    window.addEventListener('keydown', cancelKey);
    window.addEventListener('blur', finish);
    target.addEventListener('lostpointercapture', cancelPointer);
  }

  function click(event, type) {
    if (event.detail && suppressClick.current) {
      suppressClick.current = false;
      return;
    }
    if (enabled) onInsert(type);
  }

  return {
    start: (event, type, name, Icon) => begin(event, { type }, name, Icon),
    startMove: (event, id, name, Icon) => begin(event, { id }, name, Icon),
    click, visual,
  };
}
