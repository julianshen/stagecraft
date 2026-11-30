import { describe, expect, it } from 'vitest';
import { transitionInlineEdit, INLINE_TEXT_CONFLICT_MESSAGE, INLINE_TEXT_ACKNOWLEDGE_MESSAGE, INLINE_TEXT_CONFIRM_MESSAGE } from './inlineEditState.js';

const conflictMessage = 'This text was changed elsewhere. Press Enter to replace it with your text, or Escape to keep the other change.';
const reviewMessage = 'The text changed again. Press Enter to review the latest change, or Escape to keep it.';
const confirmationMessage = 'This text changed again. Press Enter once more to replace it with your text, or Escape to keep the newer change.';

describe('inline text edit state transitions', () => {
  it('requires review and then a second Enter after an unseen external edit', () => {
    let result = transitionInlineEdit(null, { type: 'start', edit: { objectId: 'o1', runId: 'r1', initialText: 'old', draft: 'mine', startRevision: 1 } });
    result = transitionInlineEdit(result.state, { type: 'documentChanged', contextValid: true, liveTextPresent: true, liveText: 'external 1', revision: 2 });
    expect(result.state.mode).toBe('conflict');
    expect(result.effects).toEqual([{ type: 'reportConflict', message: INLINE_TEXT_CONFLICT_MESSAGE }]);

    result = transitionInlineEdit(result.state, { type: 'documentChanged', contextValid: true, liveTextPresent: true, liveText: 'external 2', revision: 3 });
    expect(result.state.mode).toBe('needsConfirmation');
    expect(result.effects).toEqual([{ type: 'reportConflict', message: INLINE_TEXT_ACKNOWLEDGE_MESSAGE }]);

    result = transitionInlineEdit(result.state, { type: 'commit', trigger: 'enter', liveText: 'external 2', revision: 3, editable: true });
    expect(result.state.mode).toBe('conflict');
    expect(result.effects).toEqual([{ type: 'reportConflict', message: INLINE_TEXT_CONFIRM_MESSAGE }]);
    result = transitionInlineEdit(result.state, { type: 'commit', trigger: 'enter', liveText: 'external 2', revision: 3, editable: true });
    expect(result.state).toBeNull();
    expect(result.effects).toEqual([
      { type: 'setRunText', runId: 'r1', text: 'mine', expectedRevision: 3 },
      { type: 'clearError' },
    ]);
  });

  it('cancels conflicted drafts on selection or slide changes, but commits normal drafts', () => {
    const editing = { mode: 'editing', objectId: 'o1', runId: 'r1', initialText: 'old', draft: 'mine', startRevision: 1 };
    const conflict = { ...editing, mode: 'conflict', conflictText: 'external', externalConflict: true };
    expect(transitionInlineEdit(conflict, { type: 'selectionChanged', objectId: 'o2' })).toEqual({ state: null, effects: [{ type: 'clearError' }] });
    expect(transitionInlineEdit(conflict, { type: 'slideChanged', slideId: 's2' })).toEqual({ state: null, effects: [{ type: 'clearError' }] });
    expect(transitionInlineEdit(editing, { type: 'zoomChanged' })).toEqual({ state: null, effects: [{ type: 'commitDraft', trigger: 'automatic' }] });
  });

  it('keeps a conflicted draft when selectionChanged reports the same target', () => {
    const conflict = { mode: 'conflict', objectId: 'o1', slideId: 's1', runId: 'r1', initialText: 'old', draft: 'mine', conflictText: 'external', externalConflict: true };
    expect(transitionInlineEdit(conflict, { type: 'selectionChanged', objectId: 'o1', slideId: 's1' })).toEqual({ state: conflict, effects: [] });
  });
});
