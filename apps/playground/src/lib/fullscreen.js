// Full screen for the slide show, where the browser allows it: desktop browsers, Android and iPad. Safari on an
// iPhone does not (only a <video> can go full screen there); there the app gets the whole screen when it is
// opened from the Home Screen (see `isStandalone` and the page's manifest).

// Calls a full-screen request or exit, which may throw, return nothing (the prefixed WebKit ones) or return a
// promise that may reject; resolves true once it went through, false otherwise.
function settle(call, target) {
  try {
    return Promise.resolve(call.call(target)).then(() => true, () => false);
  } catch {
    return Promise.resolve(false);
  }
}

export function canFullscreen(doc = document) {
  return Boolean(doc.fullscreenEnabled || doc.webkitFullscreenEnabled);
}

export function fullscreenElement(doc = document) {
  return doc.fullscreenElement || doc.webkitFullscreenElement || null;
}

// Resolves true once the element is full screen, false where the browser does not allow it or refuses (no user
// gesture, a permissions policy): the show then goes on in the window, which is what it did before.
export function enterFullscreen(el = document.documentElement) {
  const request = el.requestFullscreen || el.webkitRequestFullscreen;
  if (!request || !canFullscreen(el.ownerDocument)) return Promise.resolve(false);
  // Called at once, not in a later task: the browser allows full screen only during the user's own gesture.
  return settle(request, el);
}

// Never throws: Safari on an iPhone can name a full-screen element while offering no way to leave it, and a
// browser may refuse; either way the caller has its own work to finish (ending the show).
export function exitFullscreen(doc = document) {
  if (!fullscreenElement(doc)) return Promise.resolve();
  const exit = doc.exitFullscreen || doc.webkitExitFullscreen || doc.webkitCancelFullScreen;
  if (typeof exit !== 'function') return Promise.resolve();
  return settle(exit, doc).then(() => undefined);
}

export function onFullscreenChange(handler, doc = document) {
  doc.addEventListener('fullscreenchange', handler);
  doc.addEventListener('webkitfullscreenchange', handler);
  return () => {
    doc.removeEventListener('fullscreenchange', handler);
    doc.removeEventListener('webkitfullscreenchange', handler);
  };
}

// Opened from the Home Screen (or installed): the browser's own bars are not there.
export function isStandalone(win = window) {
  const mode = (query) => Boolean(win.matchMedia?.(query).matches);
  return win.navigator?.standalone === true || mode('(display-mode: standalone)') || mode('(display-mode: fullscreen)');
}
