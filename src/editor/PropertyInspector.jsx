import React, { useEffect, useMemo, useRef } from 'react';
import { ChevronRight, MousePointer2, SlidersHorizontal } from 'lucide-react';
import { getAncestors } from './elements.js';
import ElementActions from './ElementActions.jsx';
import InspectorFields from './InspectorFields.jsx';

export default function PropertyInspector({
  selection, tree, onSelect, onChange, onBlur, onPropertyChange, canEdit, actions, onAction,
}) {
  const selectionId = selection?.id;
  const ancestors = useMemo(() => getAncestors(tree, selectionId), [tree, selectionId]);
  const breadcrumb = useRef(null);

  useEffect(() => {
    if (breadcrumb.current) breadcrumb.current.scrollLeft = breadcrumb.current.scrollWidth;
  }, [ancestors]);

  return (
    <aside className="editor-inspector" aria-label="Property inspector">
      <div className="inspector-header">
        <h2 className="editor-panel-heading"><SlidersHorizontal aria-hidden="true"/> Properties</h2>
        <ElementActions actions={actions} onAction={onAction}/>
      </div>
      {selection ? (
        <>
          <section className="inspector-section">
            <nav className="inspector-breadcrumb" aria-label="Element ancestry" ref={breadcrumb}>
              {ancestors.map((node, index) => (
                <React.Fragment key={node.id}>
                  {index > 0 && <ChevronRight aria-hidden="true"/>}
                  {node.id === selectionId
                    ? <code aria-current="true" title={node.name}>{node.tag}</code>
                    : <button title={node.name} aria-label={'Select parent ' + node.name} onClick={() => onSelect(node.id)}>{node.tag}</button>}
                </React.Fragment>
              ))}
            </nav>
            <h3 className="inspector-element-name">{selection.name} <code>&lt;{selection.tag}&gt;</code></h3>
          </section>
          <InspectorFields key={selection.id} selection={selection} onChange={onChange} onPropertyChange={onPropertyChange}
            onBlur={onBlur} canEdit={canEdit}/>
        </>
      ) : (
        <div className="editor-empty">
          <MousePointer2 aria-hidden="true"/>
          <strong>No element selected</strong>
          <p>Select an element on the canvas or in Layers. Double-click text to edit it directly.</p>
        </div>
      )}
    </aside>
  );
}
