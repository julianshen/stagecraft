import { describe, expect, it } from 'vitest';
import { findInlineEditRun } from './inlineEditSelectors.js';

describe('inline edit selectors', () => {
  it('finds a run on a nested object in the active slide and ignores other slides', () => {
    const run = { id: 'target-run', text: 'target' };
    const active = { id: 'active', objects: [{ id: 'group', children: [{ id: 'child', type: 'text', text: { paragraphs: [{ runs: [run] }] } }] }] };
    const other = { id: 'other', objects: [{ id: 'foreign', text: { paragraphs: [{ runs: [{ id: 'foreign-run', text: 'foreign' }] }] } }] };
    const document = { slides: [active, other], layouts: [{ id: 'layout', objects: [{ id: 'child', text: { paragraphs: [{ runs: [run] }] } }] }] };
    expect(findInlineEditRun(document, { slideId: 'active', objectId: 'child', runId: 'target-run' })).toBe(run);
    expect(findInlineEditRun(document, { slideId: 'active', objectId: 'foreign', runId: 'foreign-run' })).toBeNull();
    expect(findInlineEditRun(document, { slideId: 'other', objectId: 'child', runId: 'target-run' })).toBeNull();
  });
});
