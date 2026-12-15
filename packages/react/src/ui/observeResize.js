/**
 * Calls `onResize` when `node` changes size; returns the function that stops it. Where the browser has no
 * ResizeObserver the window's resize is the only signal there is, so that is what it follows.
 */
export function observeResize(node, onResize) {
  if (!node) return () => {};
  if (typeof ResizeObserver === 'undefined') {
    const listener = () => onResize();
    window.addEventListener('resize', listener);
    return () => window.removeEventListener('resize', listener);
  }
  const observer = new ResizeObserver(() => onResize());
  observer.observe(node);
  return () => observer.disconnect();
}
