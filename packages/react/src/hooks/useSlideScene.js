import { useMemo, useRef } from 'react';
import { buildScene } from '@stagecraft/renderer/canvas/scene.js';
import { envMetrics } from '@stagecraft/renderer/canvas/paint.js';
import { COMPILED_LAYOUTS } from '@stagecraft/core/lib/slideLayouts.js';
import { slideDims } from '@stagecraft/core/lib/slideDims.js';
import { DECK_CHROME_FIELDS } from '../components/slides/SlideRenderer.jsx';
import { shallowEqual } from '../lib/shallowEqual.js';

const NONE = Object.freeze({});

// The last value that was shallowly different, so an equal copy keeps its identity.
function useSteady(value) {
  const ref = useRef(value);
  if (!shallowEqual(ref.current, value)) ref.current = value;
  return ref.current;
}

/**
 * The scene of a slide, with the field of `typing` (its key) as it is typed in (buildScene), laid out with `env`'s fonts and built again only when its render key changes
 * (docs/CANVAS-EDITOR.md §6, decision 2): the slide, the slide size, and for a template layout what it prints (its
 * place in the deck, the deck's details) and the fonts it was laid out with. An unrelated deck edit changes none of
 * them (flattenDeck wraps every slide anew, hence the comparison by value), so it doesn't rebuild every thumbnail.
 */
export function useSlideScene(givenSlide, { deck, sectionName, num, total }, env, typing) {
  const slide = useSteady(givenSlide);
  const prints = COMPILED_LAYOUTS.has(slide?.layout);
  const chrome = useSteady(prints ? Object.fromEntries(DECK_CHROME_FIELDS.map((field) => [field, deck?.[field]])) : NONE);
  const place = useSteady(prints ? { sectionName, num, total } : NONE);
  const { w, h } = slideDims(deck);
  const fontEpoch = prints ? env.fontEpoch : 0; // not read by the memo: the metrics follow the env's fonts
  return useMemo(
    () => buildScene(slide, { w, h }, { deck: chrome, ...place, typing, metrics: prints ? envMetrics(env) : undefined }),
    [slide, chrome, place, prints, w, h, env, fontEpoch, typing],
  );
}
