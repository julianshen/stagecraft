// Where every layout puts its content, held to a recording (docs/CANVAS-EDITOR.md, K7.3): it was made while each of these
// slides was still compared with the HTML renderer's, word by word and box by box. A change here is a change of how
// slides look and export: look at the diff, and update the recording (`-u`) only for one that is meant.
import { describe, expect, it } from 'vitest';
import { SAMPLE_DECK } from '../data/deck.js';
import { layoutBackground, layoutElements } from './slideLayouts.js';
import { estimatedMetrics } from './estimatedMetrics.js';
import { LAYOUT_SLIDES } from '../../../../tests/helpers/layoutSlides.js';

const CONTEXT = { deck: SAMPLE_DECK, sectionName: 'Market', num: 3, total: 14 };
// One line an element. (A graphic's own drawing is chartGraphic.test.js's and tests/graphic-paint's.)
const lineOf = ({ id, type, x, y, w, h, graphic, content, ...style }) => [
  type, `${x},${y}`, `${w}x${h}`, ...(content == null ? [] : [JSON.stringify(content)]), ...(Object.keys(style).length ? [JSON.stringify(style)] : []),
].join(' ');
const record = (slide, height) => [layoutBackground(slide), ...layoutElements(slide, { ...CONTEXT, height }, estimatedMetrics).map(lineOf)];

describe('a layout\'s content stays where it is', () => {
  it.each(LAYOUT_SLIDES.map((s) => [s.layout, s.id, s]))('%s (%s)', (_, __, slide) => {
    expect(record(slide, 1080)).toMatchSnapshot();
  });
  it.each(['cover', 'divider', 'text', 'thanks'])('%s, on a 4:3 slide', (layout) => {
    expect(record(LAYOUT_SLIDES.find((s) => s.layout === layout), 1440)).toMatchSnapshot();
  });
});
