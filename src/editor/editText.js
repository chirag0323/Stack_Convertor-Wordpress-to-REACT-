// Replace the changed span without replacing any of the surrounding elements.
export function editText(element, value) {
  const previous = element.textContent;
  if (previous === value) return;

  let start = 0;
  while (start < previous.length && previous[start] === value[start]) start++;

  let suffix = 0;
  while (
    suffix < previous.length - start &&
    suffix < value.length - start &&
    previous[previous.length - 1 - suffix] === value[value.length - 1 - suffix]
  ) suffix++;

  const end = previous.length - suffix;
  const replacement = value.slice(start, value.length - suffix);
  const walker = element.ownerDocument.createTreeWalker(element, 4); // SHOW_TEXT
  let offset = 0;
  let inserted = false;
  let last;
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    last = node;
    const next = offset + node.length;
    if (next > start && (offset < end || !inserted)) {
      const from = Math.max(0, start - offset);
      const to = Math.min(node.length, end - offset);
      node.replaceData(from, to - from, inserted ? '' : replacement);
      inserted = true;
    }
    offset = next;
  }
  if (!inserted) {
    if (last) last.appendData(replacement);
    else element.append(replacement);
  }
}
