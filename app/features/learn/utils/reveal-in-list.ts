/**
 * Scrolls the list around a row until the row is in view, in the middle. Only that list moves: `scrollIntoView` would
 * move the page too.
 */
export function revealInList(row: HTMLElement) {
  for (let box = row.parentElement; box && box !== document.body; box = box.parentElement) {
    if (box.scrollHeight <= box.clientHeight || !/auto|scroll/.test(getComputedStyle(box).overflowY)) continue;
    const inner = row.getBoundingClientRect();
    const outer = box.getBoundingClientRect();
    if (inner.top < outer.top || inner.bottom > outer.bottom) box.scrollTop += inner.top - outer.top - (outer.height - inner.height) / 2;
    return;
  }
}
