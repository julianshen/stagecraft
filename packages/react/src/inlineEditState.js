export const INLINE_TEXT_CONFLICT_MESSAGE = 'This text was changed elsewhere. Press Enter to replace it with your draft, or Escape to keep the other change.';
export const INLINE_TEXT_ACKNOWLEDGE_MESSAGE = 'The text changed again while you were deciding. Press Enter to confirm replacing it with your draft, or Escape to keep the newer text.';
export const INLINE_TEXT_CONFIRM_MESSAGE = 'Press Enter once more to replace the newer text with your draft, or Escape to keep the newer text.';

const editingState = edit => ({ ...edit, mode: 'editing', externalConflict: false, conflictNeedsConfirmation: false });
const conflictState = (edit, mode, conflictText, revision) => ({
  ...edit,
  mode,
  externalConflict: true,
  conflictNeedsConfirmation: mode === 'needsConfirmation',
  conflictText,
  startRevision: revision,
});
const result = (state, ...effects) => ({ state, effects });

/** Pure state transitions for the inline text draft. Effects are interpreted by PresentationEditor. */
export function transitionInlineEdit(state, event) {
  switch (event.type) {
    case 'start':
      return result(editingState(event.edit));
    case 'draft':
      return state ? result({ ...state, draft: event.value }) : result(null);
    case 'documentChanged': {
      if (!state) return result(null);
      if (!event.contextValid || !event.liveTextPresent) {
        return result(null, ...(state.externalConflict ? [{ type: 'clearError' }] : []));
      }
      const liveText = event.liveText ?? '';
      if (state.externalConflict) {
        if (liveText === state.draft) return result(null, { type: 'clearError' });
        if (liveText !== state.conflictText) {
          return result(conflictState(state, 'needsConfirmation', liveText, event.revision), {
            type: 'reportConflict', message: INLINE_TEXT_ACKNOWLEDGE_MESSAGE,
          });
        }
        return result(state);
      }
      if (event.revision === state.startRevision) return result(state);
      if (liveText !== state.initialText && state.draft !== state.initialText) {
        if (liveText === state.draft) return result(null, { type: 'clearError' });
        return result(conflictState(state, 'conflict', liveText, event.revision), {
          type: 'reportConflict', message: INLINE_TEXT_CONFLICT_MESSAGE,
        });
      }
      const adopted = liveText !== state.initialText;
      return result({
        ...state,
        startRevision: event.revision,
        ...(adopted ? { initialText: liveText, draft: liveText } : {}),
      });
    }
    case 'commit': {
      if (!state) return result(null);
      const liveText = event.liveText ?? '';
      if (state.externalConflict) {
        if (event.trigger !== 'enter') return result(state);
        if (liveText === state.draft) return result(null, { type: 'clearError' });
        if (state.mode === 'needsConfirmation' || liveText !== state.conflictText) {
          return result(conflictState(state, 'conflict', liveText, event.revision), {
            type: 'reportConflict', message: INLINE_TEXT_CONFIRM_MESSAGE,
          });
        }
        return result(null, {
          type: 'setRunText', runId: state.runId, text: state.draft, expectedRevision: event.revision,
        }, { type: 'clearError' });
      }
      if (event.editable && state.draft !== state.initialText) {
        return result(null, {
          type: 'setRunText', runId: state.runId, text: state.draft, expectedRevision: state.startRevision,
        });
      }
      return result(null);
    }
    case 'cancel':
      return result(null, ...(state?.externalConflict ? [{ type: 'clearError' }] : []));
    case 'selectionChanged':
      if (!state) return result(null);
      if (event.objectId === state.objectId && event.slideId === state.slideId) return result(state);
      if (state.externalConflict) return result(null, { type: 'clearError' });
      return result(null, { type: 'commitDraft', trigger: 'automatic' });
    case 'slideChanged':
      if (!state) return result(null);
      if (state.externalConflict) return result(null, { type: 'clearError' });
      return result(null, { type: 'commitDraft', trigger: 'automatic' });
    case 'zoomChanged':
      if (!state) return result(null);
      return state.externalConflict ? result(state) : result(null, { type: 'commitDraft', trigger: 'automatic' });
    default:
      return result(state);
  }
}
