import { describe, expect, it } from 'vitest';
import { buildScene } from '@stagecraft/renderer/canvas/scene.js';
import { sceneText } from './SlideCanvas.jsx';

const box = { x: 0, y: 0, w: 400, h: 120 };
const label = (elements) => sceneText(buildScene({ layout: 'blank', elements }));

describe('sceneText (the canvas slide\'s accessible label)', () => {
  it('reads text elements in z-order', () => {
    expect(label([{ id: 'a', type: 'text', ...box, content: ' One ', color: '#000000' }, { id: 'b', type: 'text', ...box, content: 'Two', color: '#000000' }])).toBe('One. Two');
  });

  it('reads a table\'s cells, header first, and skips empty ones', () => {
    expect(label([{ id: 't', type: 'table', ...box, columns: ['Region', 'Q1'], rows: [['North', ''], ['South', '8']] }])).toBe('Region. Q1. North. South. 8');
  });

  it('reads nothing for shapes or a table whose stored data is malformed', () => {
    expect(label([{ id: 'r', type: 'rect', ...box, fill: '#000000' }, { id: 't', type: 'table', ...box, columns: ['A'], rows: 3 }])).toBe('');
  });
});
