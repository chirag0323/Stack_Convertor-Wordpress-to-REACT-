const length = ['px', 'rem', 'em', '%', 'vw', 'vh'];
const dimension = [...length, 'auto'];
const field = (property, label, options = {}) => ({ property, label, ...options });
const list = (property, label, choices) => field(property, label, { choices: choices.split('|') });

export const typography = [
  field('font-family', 'Font family'),
  field('font-size', 'Font size', { units: length }),
  list('font-weight', 'Font weight', '100|200|300|400|500|600|700|800|900'),
  field('line-height', 'Line height', { units: ['', ...length] }),
  field('letter-spacing', 'Letter spacing', { units: length }),
  list('text-align', 'Text alignment', 'start|end|left|center|right|justify'),
  field('color', 'Text color', { color: true }),
  list('text-decoration-line', 'Text decoration', 'none|underline|overline|line-through'),
  list('text-transform', 'Text transformation', 'none|uppercase|lowercase|capitalize'),
];

export const layout = [
  list('display', 'Display type', 'block|inline|inline-block|flex|inline-flex|grid|inline-grid|contents|table|list-item|none'),
  field('width', 'Width', { units: dimension }),
  field('height', 'Height', { units: dimension }),
  field('min-width', 'Minimum width', { units: dimension }),
  field('min-height', 'Minimum height', { units: dimension }),
  field('max-width', 'Maximum width', { units: length }),
  field('max-height', 'Maximum height', { units: length }),
  list('overflow', 'Overflow', 'visible|hidden|clip|auto|scroll'),
];

export const align = [
  list('justify-content', 'Justify content', 'normal|start|end|flex-start|flex-end|center|space-between|space-around|space-evenly|stretch'),
  list('align-items', 'Align items', 'normal|stretch|start|end|flex-start|flex-end|center|baseline'),
  field('gap', 'Gap', { units: length }),
];
export const flex = [
  list('flex-direction', 'Flex direction', 'row|row-reverse|column|column-reverse'),
  list('flex-wrap', 'Flex wrapping', 'nowrap|wrap|wrap-reverse'),
];
export const grid = [
  field('grid-template-columns', 'Grid columns', { placeholder: 'repeat(2, 1fr)' }),
  field('grid-template-rows', 'Grid rows', { placeholder: 'auto 1fr' }),
];
export const appearance = [
  field('background-color', 'Background color', { color: true }),
  field('border-color', 'Border color', { color: true }),
  field('border-width', 'Border width', { units: length }),
  list('border-style', 'Border style', 'none|solid|dashed|dotted|double|groove|ridge|inset|outset'),
  field('border-radius', 'Border radius', { units: length }),
  field('opacity', 'Opacity', { slider: true }),
  field('box-shadow', 'Box shadow', { placeholder: '0 4px 12px #0003' }),
];
export const imageStyles = [
  list('object-fit', 'Object fit', 'fill|contain|cover|none|scale-down'),
  field('object-position', 'Object position'),
];
export const sides = ['top', 'right', 'bottom', 'left'];
const spacing = ['margin', 'padding'].flatMap(kind => sides.map(side => field(kind + '-' + side, kind + ' ' + side)));
export const styleFields = [...typography, ...layout, ...flex, ...grid, ...align, ...appearance, ...imageStyles, ...spacing];
