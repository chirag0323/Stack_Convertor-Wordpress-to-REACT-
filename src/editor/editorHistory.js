const defaultMaxSteps = 30;
const defaultBudget = 32 * 1024 * 1024;
const defaultMergeWindow = 900;

export function createEditorHistory({
  maxSteps = defaultMaxSteps,
  historyBytes = defaultBudget,
  mergeWindow = defaultMergeWindow,
  now = () => Date.now(),
} = {}) {
  const pages = new Map();
  let order = 0;

  function entry(snapshot) {
    const bytes = 2 * (snapshot.html.length + (snapshot.exportHtml?.length ?? 0));
    return { snapshot, bytes, order: ++order };
  }

  function current(index) {
    const page = pages.get(index);
    return page?.entries[page.cursor].snapshot;
  }

  function initialize(index, snapshot) {
    if (!pages.has(index)) pages.set(index, { entries: [entry(snapshot)], cursor: 0, group: null });
  }

  function endGroup(index) {
    const page = pages.get(index);
    if (page) page.group = null;
  }

  function trim() {
    let bytes = 0;
    for (const page of pages.values()) {
      for (let index = 0; index < page.entries.length; index++) {
        if (index !== page.cursor) bytes += page.entries[index].bytes;
      }
    }

    // Remove only the ends so remaining undo and redo steps stay contiguous.
    while (bytes > historyBytes) {
      let oldest;
      for (const page of pages.values()) {
        const candidates = [];
        if (page.cursor > 0) candidates.push({ page, index: 0 });
        if (page.cursor < page.entries.length - 1) candidates.push({ page, index: page.entries.length - 1 });
        for (const candidate of candidates) {
          if (!oldest || page.entries[candidate.index].order < oldest.page.entries[oldest.index].order) {
            oldest = candidate;
          }
        }
      }
      if (!oldest) break;
      const { page, index } = oldest;
      bytes -= page.entries[index].bytes;
      page.entries.splice(index, 1);
      if (index < page.cursor) page.cursor--;
    }
  }

  function record(index, snapshot, { group = null } = {}) {
    const page = pages.get(index);
    if (!page || current(index).html === snapshot.html) return false;
    const time = now();
    const merge = group !== null && page.group?.key === group &&
      time - page.group.time <= mergeWindow && page.cursor > 0;

    page.entries.splice(page.cursor + 1);
    if (merge) {
      if (page.entries[page.cursor - 1].snapshot.html === snapshot.html) {
        page.entries.pop();
        page.cursor--;
        page.group = null;
      } else {
        page.entries[page.cursor] = entry(snapshot);
        page.group = { key: group, time };
      }
    } else {
      page.entries.push(entry(snapshot));
      page.cursor++;
      page.group = group === null ? null : { key: group, time };
    }

    if (page.cursor > maxSteps) {
      page.entries.splice(0, page.cursor - maxSteps);
      page.cursor = maxSteps;
    }
    trim();
    return true;
  }

  function availability(index) {
    const page = pages.get(index);
    return {
      canUndo: !!page && page.cursor > 0,
      canRedo: !!page && page.cursor < page.entries.length - 1,
    };
  }

  function move(index, direction) {
    const page = pages.get(index);
    if (!page) return false;
    const cursor = page.cursor + direction;
    if (cursor < 0 || cursor >= page.entries.length) return false;
    page.group = null;
    page.cursor = cursor;
    trim();
    return true;
  }

  function hasChanges() {
    for (const index of pages.keys()) {
      if (current(index).exportHtml !== undefined) return true;
    }
    return false;
  }

  return { initialize, current, record, availability, move, endGroup, hasChanges };
}

export function isTextControl(target) {
  return Boolean(target?.isContentEditable || target?.closest?.('input,textarea,select,[role="textbox"]'));
}

export function handleHistoryShortcut(event, move) {
  if (event.defaultPrevented || event.isComposing || event.altKey || (!event.ctrlKey && !event.metaKey)) return;
  if (isTextControl(event.target)) return;
  const key = event.key.toLowerCase();
  let direction;
  if (key === 'z') direction = event.shiftKey ? 1 : -1;
  else if (key === 'y' && event.ctrlKey && !event.metaKey && !event.shiftKey) direction = 1;
  if (direction && move(direction)) event.preventDefault();
}
