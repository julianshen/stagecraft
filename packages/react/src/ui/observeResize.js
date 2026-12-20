/**
 * Calls `onResize` when `node` (or any of an array of nodes) changes size; returns the function that stops it.
 * Where the browser has no ResizeObserver the window's resize is the only signal there is, so that is what it
 * follows.
 */
export function observeResize(node, onResize) {
  const nodes = [node].flat().filter(Boolean);
  if (!nodes.length) return () => {};
  if (typeof ResizeObserver === 'undefined') {
    const listener = () => onResize();
    window.addEventListener('resize', listener);
    return () => window.removeEventListener('resize', listener);
  }
  const observer = new ResizeObserver(() => onResize());
  for (const each of nodes) observer.observe(each);
  return () => observer.disconnect();
}
