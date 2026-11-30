import { useEffect, useRef, useState } from 'react';

/** Shared local-draft textarea used by the SVG and Konva surfaces. */
export default function InlineRunEditor({
  draft, commitOnEnter = false, onChange, onCommit, onCancel,
  className = 'stagecraft-presentation-inline-editor', style, ariaLabel = 'Edit run text', selectOnMount = false,
}) {
  const ref = useRef(null);
  const composingRef = useRef(false);
  const skipNextBlurRef = useRef(false);
  const lastPropDraft = useRef(draft);
  const [value, setValue] = useState(draft);

  useEffect(() => {
    ref.current?.focus({ preventScroll: true });
    if (selectOnMount) ref.current?.select();
  }, []);
  useEffect(() => {
    if (lastPropDraft.current !== draft) {
      lastPropDraft.current = draft;
      setValue(draft);
    }
  }, [draft]);

  return (
    <textarea
      ref={ref}
      aria-label={ariaLabel}
      className={className}
      style={style}
      value={value}
      onPointerDown={event => event.stopPropagation()}
      onClick={event => event.stopPropagation()}
      onDoubleClick={event => event.stopPropagation()}
      onCompositionStart={() => { composingRef.current = true; }}
      onCompositionEnd={() => { composingRef.current = false; }}
      onChange={event => { setValue(event.target.value); onChange?.(event.target.value); }}
      onBlur={() => {
        if (skipNextBlurRef.current) {
          skipNextBlurRef.current = false;
          return;
        }
        onCommit(false, 'blur');
      }}
      onKeyDown={event => {
        event.stopPropagation();
        if (composingRef.current || event.nativeEvent?.isComposing || event.keyCode === 229) return;
        if (event.key === 'Escape') {
          event.preventDefault();
          skipNextBlurRef.current = true;
          onCancel();
        } else if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
          event.preventDefault();
          skipNextBlurRef.current = true;
          if (onCommit(true, 'enter') === false) skipNextBlurRef.current = false;
        } else if (commitOnEnter && event.key === 'Enter' && !event.shiftKey) {
          event.preventDefault();
          skipNextBlurRef.current = true;
          if (onCommit(true, 'enter') === false) skipNextBlurRef.current = false;
        }
      }}
    />
  );
}
