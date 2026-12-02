import React, { useState } from 'react';
import { Link2, RotateCcw, Unlink2 } from 'lucide-react';
import { align, appearance, flex, grid, imageStyles, layout, sides, typography } from './styleProperties.js';

const numeric = /^[-+]?(?:\d+\.?\d*|\.\d+)$/;
const lengthValue = /^[-+]?(?:\d+\.?\d*|\.\d+)([a-z%]*)$/i;

export function InspectorGroup({ name, children, defaultOpen = false }) {
  return (
    <details className="inspector-group" open={defaultOpen}>
      <summary>{name}</summary>
      <div className="inspector-fields">{children}</div>
    </details>
  );
}

function DraftInput({ label, value, onInput, onBlur, placeholder, type = 'text', mode, normalize }) {
  const [draft, setDraft] = useState(null);
  const [error, setError] = useState('');
  return (
    <>
      <input
        aria-label={label}
        aria-invalid={Boolean(error)}
        type={type}
        step={type === 'number' ? 'any' : undefined}
        inputMode={mode}
        value={draft ?? value}
        placeholder={placeholder}
        onFocus={() => setDraft(value)}
        onChange={event => {
          const text = event.target.value;
          setDraft(text);
          const message = text === '' && normalize ? '' : onInput(normalize ? normalize(text) : text)?.error;
          setError(message ?? '');
        }}
        onBlur={() => {
          setDraft(null);
          setError('');
          onBlur();
        }}
      />
      {error && <small className="inspector-error" role="alert">{error}</small>}
    </>
  );
}

function colorPickerValue(css) {
  if (/^#[0-9a-f]{6}$/i.test(css)) return css;
  const rgb = css.match(/^rgba?\(\s*(\d+)[, ]+\s*(\d+)[, ]+\s*(\d+)/i);
  if (!rgb) return '#000000';
  return '#' + rgb.slice(1).map(value => Math.min(255, +value).toString(16).padStart(2, '0')).join('');
}

function StyleControl({ field, entry, apply, onBlur, compact = false }) {
  const { property, label, choices, units, color, slider, placeholder } = field;
  const value = entry.override ?? entry.computed;
  const activeUnit = value.match(lengthValue)?.[1] ?? units?.[0] ?? 'px';
  const newValue = (text, grouped = false) => apply([{ property, value: text }], grouped ? property : null);
  const allChoices = choices && !choices.includes(value) ? [value, ...choices] : choices;
  return (
    <div className={compact ? 'style-control compact-style-control' : 'style-control'} data-property={property}>
      <div className="style-field-heading" title={compact ? entry.source : undefined}>
        <span>{compact ? label.split(' ').at(-1) : label}</span>
        <small className="style-source" data-source={entry.source} title={entry.source}>{entry.source}</small>
      </div>
      <div className="style-field-inputs">
        {choices ? (
          <select aria-label={label} value={value} onChange={event => newValue(event.target.value)}>
            {allChoices.map(option => <option key={option} value={option}>{option || 'Default'}</option>)}
          </select>
        ) : (
          <>
            {color && <input className="inspector-color" type="color" aria-label={label + ' picker'} value={colorPickerValue(entry.computed)}
              onChange={event => newValue(event.target.value, true)} onBlur={onBlur}/>}
            <div className="style-draft">
              <DraftInput label={label} value={value} onInput={text => newValue(text, true)}
                onBlur={onBlur} placeholder={placeholder} type={slider && numeric.test(value) ? 'number' : 'text'}
                mode={units || compact ? 'decimal' : undefined}
                normalize={text => numeric.test(text) && (units || compact) ? text + (activeUnit === 'auto' ? 'px' : activeUnit) : text}/>
            </div>
            {units && (
              <select className="inspector-unit" aria-label={label + ' unit'}
                value={value.trim() === 'auto' && units.includes('auto') ? 'auto' : units.includes(activeUnit) ? activeUnit : units[0]}
                onChange={event => {
                  const unit = event.target.value;
                  const number = parseFloat(value) || 0;
                  newValue(unit === 'auto' ? 'auto' : number + unit);
                }}>
                {units.map(unit => <option key={unit} value={unit}>{unit || '×'}</option>)}
              </select>
            )}
          </>
        )}
        {entry.override !== undefined && (
          <button className="style-reset" type="button" aria-label={'Reset ' + label.toLowerCase()} title={'Reset ' + label.toLowerCase()}
            onClick={() => apply([{ property, value: null }], null)}><RotateCcw aria-hidden="true"/></button>
        )}
      </div>
      {slider && (
        <input className="inspector-slider" type="range" aria-label="Opacity slider" min="0" max="1" step=".01"
          value={Number(entry.computed)} onChange={event => newValue(event.target.value, true)} onBlur={onBlur}
          onPointerUp={onBlur}/>
      )}
      {entry.override !== undefined && entry.computed !== entry.override &&
        <small className="style-computed" title={entry.computed}>Computed {entry.computed || '—'}</small>}
    </div>
  );
}

function Spacing({ kind, styles, apply, onBlur }) {
  const [linked, setLinked] = useState(false);
  const Icon = linked ? Link2 : Unlink2;
  const sideLabels = sides.map(side => {
    const property = kind.toLowerCase() + '-' + side;
    return { property, label: kind + ' ' + side };
  });
  return (
    <div className={'box-model box-model-' + kind.toLowerCase()}>
      <div className="box-model-caption">
        <span>{kind}</span>
        <button className="style-reset" type="button" title={'Link ' + kind.toLowerCase() + ' sides'}
          aria-label={'Link ' + kind.toLowerCase() + ' sides'} aria-pressed={linked} onClick={() => setLinked(!linked)}>
          <Icon aria-hidden="true"/>
        </button>
      </div>
      <div className="box-model-sides">
        {sideLabels.map(field => (
          <StyleControl key={field.property} field={field} entry={styles[field.property]} compact onBlur={onBlur}
            apply={(changes, group) => {
              const { value } = changes[0];
              if (linked && value !== null) return apply(sideLabels.map(({ property }) => ({ property, value })), group ? kind : null);
              return apply(changes, group);
            }}/>
        ))}
      </div>
    </div>
  );
}

function AttributeField({ name, label, attributes, change, onBlur, choices, toggle }) {
  const value = attributes.get(name) ?? '';
  return (
    <div className="style-control">
      <span className="style-field-heading">{label}</span>
      {toggle ? (
        <input aria-label={label} type="checkbox" checked={attributes.has(name)}
          onChange={event => change(name, event.target.checked ? 'true' : '', null)}/>
      ) : choices ? (
        <select aria-label={label} value={value} onChange={event => change(name, event.target.value, null)}>
          {value && !choices.some(([option]) => option === value) && <option value={value}>{value} (imported)</option>}
          {choices.map(([option, text]) => <option key={option} value={option}>{text}</option>)}
        </select>
      ) : (
        <DraftInput label={label} value={value} onInput={text => change(name, text, name)} onBlur={onBlur}/>
      )}
    </div>
  );
}

export default function InspectorFields({ selection, onChange, onPropertyChange, onBlur, canEdit }) {
  const { id, tag, text, styles } = selection;
  const attributes = new Map(selection.attributes);
  const apply = (values, group) => onPropertyChange(id, { kind: 'style', values, group });
  const change = (name, value, group) => onPropertyChange(id, { kind: 'attribute', name, value, group });
  const styleControls = fields => fields.map(field => (
    <StyleControl key={field.property} field={field} entry={styles[field.property]} apply={apply} onBlur={onBlur}/>
  ));
  const attr = (name, label, options) => (
    <AttributeField name={name} label={label} attributes={attributes} change={change} onBlur={onBlur} {...options}/>
  );
  const display = styles.display.computed;
  const showFlex = display.includes('flex');
  const showGrid = display.includes('grid');
  return (
    <fieldset className="inspector-fieldset" disabled={!canEdit}>
      <InspectorGroup name="Content" defaultOpen>
        {text === null ? <p className="inspector-hint">No editable text on this element.</p>
          : <label>{tag === 'a' ? 'Link text' : tag === 'button' ? 'Button text' : 'Text'}
              <textarea rows="4" value={text} onChange={event => onChange(event.target.value)} onBlur={onBlur}/>
            </label>}
        {tag === 'img' && (
          <>
            {attr('src', 'Image source')}
            {attr('alt', 'Alternative text')}
            {styleControls(imageStyles)}
          </>
        )}
        {tag === 'a' && (
          <>
            {attr('href', 'Destination URL')}
            {attr('target', 'Link target', { choices: [['', 'Default'], ['_self', 'Same tab'], ['_blank', 'New tab']] })}
          </>
        )}
        {tag === 'button' && (
          <>
            {attr('type', 'Button type', { choices: [['', 'Default'], ['button', 'Button'], ['submit', 'Submit'], ['reset', 'Reset']] })}
            {attr('name', 'Button name')}
            {attr('value', 'Button value')}
            {attr('disabled', 'Disabled', { toggle: true })}
          </>
        )}
      </InspectorGroup>
      <InspectorGroup name="Layout">
        {styleControls(layout)}
        {(showFlex || showGrid) && styleControls(align)}
        {showFlex && styleControls(flex)}
        {showGrid && styleControls(grid)}
      </InspectorGroup>
      <InspectorGroup name="Typography">{styleControls(typography)}</InspectorGroup>
      <InspectorGroup name="Spacing">
        <Spacing kind="Margin" styles={styles} apply={apply} onBlur={onBlur}/>
        <Spacing kind="Padding" styles={styles} apply={apply} onBlur={onBlur}/>
      </InspectorGroup>
      <InspectorGroup name="Appearance">{styleControls(appearance)}</InspectorGroup>
      <InspectorGroup name="Attributes">
        {attr('id', 'HTML ID')}
        {attr('class', 'Class names')}
        {attr('title', 'Title')}
        {attr('aria-label', 'Accessible label')}
        {attributes.has('role') && <p className="inspector-hint">Role {attributes.get('role')}</p>}
      </InspectorGroup>
    </fieldset>
  );
}
