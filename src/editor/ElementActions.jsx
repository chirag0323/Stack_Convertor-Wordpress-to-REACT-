import React, { useRef } from 'react';
import { ArrowDown, ArrowUp, Copy, CornerUpLeft, Ellipsis, Trash2 } from 'lucide-react';

const commands = [
  ['up', 'Move up', ArrowUp],
  ['down', 'Move down', ArrowDown],
  ['duplicate', 'Duplicate', Copy],
  ['delete', 'Delete', Trash2],
  ['parent', 'Select parent', CornerUpLeft],
];

export default function ElementActions({ actions, onAction }) {
  const menu = useRef(null);
  if (!actions) return null;

  return (
    <details className="element-actions" ref={menu} onKeyDown={event => {
      if (event.key === 'Escape' && menu.current.open) {
        menu.current.open = false;
        menu.current.querySelector('summary').focus();
        event.stopPropagation();
      }
    }}>
      <summary className="editor-icon" aria-label="Element actions" title="Element actions"><Ellipsis aria-hidden="true"/></summary>
      <div className="element-action-panel" role="group" aria-label="Actions for the selected element">
        {commands.map(([action, label, Icon]) => (
          <button key={action} disabled={!actions[action]} onClick={() => {
            menu.current.open = false;
            menu.current.querySelector('summary').focus();
            onAction(action);
          }}>
            <Icon aria-hidden="true"/> {label}
          </button>
        ))}
      </div>
    </details>
  );
}
