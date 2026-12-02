import React, { useLayoutEffect, useRef } from 'react';
import { Grip } from 'lucide-react';
import { elementIdAttribute } from './elements.js';

export default function CanvasDragHandle({ frame, selection, zoom, tree, onStart }) {
  const handle = useRef(null);
  const id = selection.id;
  useLayoutEffect(() => {
    const iframe = frame.current;
    const stage = iframe?.closest('.canvas');
    const doc = iframe?.contentDocument;
    const element = doc?.querySelector('[' + elementIdAttribute + '="' + CSS.escape(id) + '"]');
    const button = handle.current;
    if (!element || !stage) {
      button.hidden = true;
      return;
    }

    let animation = 0;
    function position() {
      animation = 0;
      const viewport = iframe.getBoundingClientRect();
      const canvas = stage.getBoundingClientRect();
      const bounds = element.getBoundingClientRect();
      const sx = viewport.width / iframe.clientWidth;
      const sy = viewport.height / iframe.clientHeight;
      const left = Math.max(viewport.left, canvas.left);
      const top = Math.max(viewport.top, canvas.top);
      const rootLeft = viewport.left + bounds.left * sx;
      const rootTop = viewport.top + bounds.top * sy;
      const right = Math.min(viewport.right, canvas.right);
      const bottom = Math.min(viewport.bottom, canvas.bottom);
      button.hidden = !bounds.width || !bounds.height || rootLeft >= right || rootTop >= bottom ||
        viewport.left + bounds.right * sx <= left || viewport.top + bounds.bottom * sy <= top;
      if (button.hidden) return;
      button.style.left = Math.min(right - 27, Math.max(left + 1, rootLeft - 27)) + 'px';
      button.style.top = Math.min(bottom - 26, Math.max(top + 1, rootTop + 1)) + 'px';
    }

    function schedule() {
      if (!animation) animation = requestAnimationFrame(position);
    }

    position();
    const observer = new ResizeObserver(schedule);
    observer.observe(element);
    observer.observe(stage);
    window.addEventListener('scroll', schedule, true);
    doc.addEventListener('scroll', schedule, true);
    doc.defaultView.addEventListener('resize', schedule);
    return () => {
      cancelAnimationFrame(animation);
      observer.disconnect();
      window.removeEventListener('scroll', schedule, true);
      doc.removeEventListener('scroll', schedule, true);
      doc.defaultView?.removeEventListener('resize', schedule);
    };
  }, [frame, id, tree, zoom]);

  return (
    <button ref={handle} className="canvas-drag-handle" aria-label="Drag selected element" title="Drag selected element"
      onPointerDown={event => onStart(event, id, selection.name, Grip)}>
      <Grip aria-hidden="true"/>
    </button>
  );
}
