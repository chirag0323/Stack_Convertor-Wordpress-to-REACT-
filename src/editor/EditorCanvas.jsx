import React, { useEffect, useRef, useState } from 'react';
import { ExternalLink, Globe2, LoaderCircle, Maximize, Minus, Plus } from 'lucide-react';

const minimumZoom = 0.15;
const maximumZoom = 2;

export default function EditorCanvas({ source, frameKey, frame, device, isReady, onZoomChange }) {
  const canvas = useRef(null);
  const [fitZoom, setFitZoom] = useState(1);
  const [manualZoom, setManualZoom] = useState(null);
  const zoom = manualZoom ?? fitZoom;
  const fitting = manualZoom === null;
  const { width, height } = device;
  const pageName = source.title || new URL(source.url).pathname;

  useEffect(() => {
    const stage = canvas.current;
    function fit() {
      const style = getComputedStyle(stage);
      const bounds = stage.getBoundingClientRect();
      const availableWidth = bounds.width - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
      const availableHeight = bounds.height - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom) -
        parseFloat(style.getPropertyValue('--caption-height'));
      setFitZoom(Math.max(0.05, Math.min(1, availableWidth / width, availableHeight / height)));
    }

    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(stage);
    return () => observer.disconnect();
  }, [width, height]);

  useEffect(() => onZoomChange(zoom), [onZoomChange, zoom]);

  function adjustZoom(direction) {
    const next = Math.round((zoom + direction * 0.1) * 100) / 100;
    setManualZoom(Math.min(maximumZoom, Math.max(minimumZoom, next)));
  }

  function fitToCanvas() {
    setManualZoom(null);
    canvas.current.scrollTo(0, 0);
  }

  return (
    <main className="editor-canvas">
      <div className="canvas-toolbar">
        <div className="canvas-page">
          <strong title={pageName}>{pageName}</strong>
          <a className="editor-icon" href={source.url} target="_blank" rel="noopener noreferrer" aria-label="View source" title="View source">
            <ExternalLink aria-hidden="true"/>
          </a>
        </div>
        <div className="canvas-zoom" role="group" aria-label="Canvas zoom">
          <button className="editor-icon" aria-label="Zoom out" title="Zoom out" onClick={() => adjustZoom(-1)} disabled={zoom <= minimumZoom}><Minus aria-hidden="true"/></button>
          <span className="canvas-zoom-value" aria-live="polite">{Math.round(zoom * 100)}%</span>
          <button className="editor-icon" aria-label="Zoom in" title="Zoom in" onClick={() => adjustZoom(1)} disabled={zoom >= maximumZoom}><Plus aria-hidden="true"/></button>
          <button className="editor-icon canvas-fit" aria-label="Fit to canvas" title="Fit to canvas" aria-pressed={fitting} onClick={fitToCanvas}><Maximize aria-hidden="true"/></button>
        </div>
      </div>
      <div className="canvas" ref={canvas} aria-busy={!isReady}>
        <div className="canvas-content" style={{ '--frame-width': width * zoom + 'px', '--frame-height': height * zoom + 'px' }}>
          <div className={'preview ' + device.name.toLowerCase()}>
            <iframe
              key={frameKey}
              ref={frame}
              title={pageName + ' site canvas'}
              sandbox="allow-same-origin"
              referrerPolicy="no-referrer"
              style={{ width, height, transform: `scale(${zoom})` }}
            />
            {!isReady && <div className="canvas-loading" role="status"><LoaderCircle className="spin" aria-hidden="true"/> Loading page…</div>}
          </div>
          <div className="canvas-address" title={source.url}>
            <Globe2 aria-hidden="true"/> <span>{source.url.replace(/^https?:\/\//, '')}</span>
          </div>
        </div>
      </div>
    </main>
  );
}
