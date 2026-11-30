import { describe, expect, it } from 'vitest';
import { eachObject, findObject, findObjectInSlide } from './index.js';

describe('document object walk', () => {
  it('finds and visits nested text objects inside a group', () => {
    const nested = { id: 'nested-text', type: 'text', text: { paragraphs: [{ id: 'p', runs: [{ id: 'r', text: 'inside' }] }] } };
    const document = {
      slides: [{ id: 'slide', objects: [{ id: 'group', type: 'group', children: [nested] }] }],
      layouts: [],
      masters: [],
    };
    const visited = [];
    eachObject(document, object => visited.push(object.id));
    expect(visited).toEqual(['group', 'nested-text']);
    expect(findObject(document, 'nested-text')).toBe(nested);
  });

  it('walks available object roots when optional layout and master arrays are absent', () => {
    const object = { id: 'slide-object', type: 'shape' };
    const visited = [];
    eachObject({ slides: [{ objects: [object] }] }, item => visited.push(item));
    expect(visited).toEqual([object]);
    expect(findObject({ slides: [{ objects: [object] }] }, object.id)).toBe(object);
  });

  it('finds nested objects only inside the supplied slide', () => {
    const nested = { id: 'nested-in-slide', type: 'text' };
    const slide = { id: 'active', objects: [{ id: 'group', type: 'group', children: [nested] }] };
    const document = { slides: [slide, { id: 'other', objects: [{ id: 'foreign', type: 'text' }] }], layouts: [{ id: 'layout', objects: [{ id: 'layout-object', type: 'text' }] }], masters: [] };
    expect(findObjectInSlide(slide, 'nested-in-slide')).toBe(nested);
    expect(findObjectInSlide(slide, 'foreign')).toBeNull();
    expect(findObjectInSlide(slide, 'layout-object')).toBeNull();
    expect(findObjectInSlide(null, 'nested-in-slide')).toBeNull();
    expect(document.slides).toContain(slide);
  });
});
