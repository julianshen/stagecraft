import { useLayoutEffect, useState } from 'react';

// Whether `ref`'s element is on the screen or within a screenful of it (true where a browser cannot say).
export function useNearScreen(ref) {
  const [near, setNear] = useState(false);
  useLayoutEffect(() => {
    if (typeof IntersectionObserver === 'undefined') { setNear(true); return undefined; }
    const { top, bottom } = ref.current.getBoundingClientRect();
    setNear(bottom >= -window.innerHeight && top <= 2 * window.innerHeight); // before the first paint; the observer answers after it
    const io = new IntersectionObserver((entries) => setNear(entries.at(-1).isIntersecting), { rootMargin: '100%', scrollMargin: '100%' });
    io.observe(ref.current);
    return () => io.disconnect();
  }, [ref]);
  return near;
}
