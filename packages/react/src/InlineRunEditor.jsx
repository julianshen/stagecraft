import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { canonicalInlineTextFontFamily, canonicalInlineTextMetrics } from '@stagecraft/renderer/canonical';
import { inputMethodHas } from './lib/domEvents.js';
import { useDevicePixelRatio } from './lib/useDevicePixelRatio.js';

/** Shared local-draft textarea used by the SVG and Konva surfaces. */
export default function InlineRunEditor({
  draft, commitOnEnter = false, onChange, onCommit, onCancel,
  className = 'stagecraft-presentation-inline-editor', style, ariaLabel = 'Edit run text', selectOnMount = false, draftLayout,
}) {
  const dpr = useDevicePixelRatio();
  const ref = useRef(null);
  const composingRef = useRef(false);
  const skipNextBlurRef = useRef(false);
  const lastPropDraft = useRef(draft);
  const [value, setValue] = useState(draft);
  const draftMetrics = useMemo(() => {
    const input = draftLayout;
    if (!input?.body || !Number.isInteger(input.paragraphIndex) || !Number.isInteger(input.runIndex)) return null;
    const paragraph = input.body.paragraphs?.[input.paragraphIndex];
    if (!paragraph?.runs?.[input.runIndex]) return null;
    const body = {
      ...input.body,
      paragraphs: input.body.paragraphs.map((item, paragraphIndex) => paragraphIndex !== input.paragraphIndex ? item : {
        ...item,
        runs: item.runs.map((run, runIndex) => runIndex !== input.runIndex ? run : { ...run, text: value }),
      }),
    };
    const context = typeof CanvasRenderingContext2D === 'function'
      ? document.createElement('canvas').getContext('2d') : null;
    return context ? canonicalInlineTextMetrics(context, body, input.width, input.height, input.theme) : null;
  }, [draftLayout?.body, draftLayout?.paragraphIndex, draftLayout?.runIndex, draftLayout?.width, draftLayout?.height, draftLayout?.theme, value]);
  const draftFontFamily = useMemo(() => {
    const input = draftLayout;
    if (!input?.body || !Number.isInteger(input.paragraphIndex) || !Number.isInteger(input.runIndex)) return null;
    const context = typeof CanvasRenderingContext2D === 'function'
      ? document.createElement('canvas').getContext('2d') : null;
    return context ? canonicalInlineTextFontFamily(
      context, input.body, input.width, input.height, input.theme,
      input.paragraphIndex, input.runIndex, value,
    ) : null;
  }, [draftLayout?.body, draftLayout?.paragraphIndex, draftLayout?.runIndex, draftLayout?.width, draftLayout?.height, draftLayout?.theme, value]);
  const [baselineOffset, setBaselineOffset] = useState(null);
  const draftLayoutTop = draftLayout && draftMetrics
    ? Math.min(0, draftMetrics.firstLineTopPx)
    : 0;
  const draftLayoutBottom = draftLayout && draftMetrics
    ? Math.max(draftLayout.height, draftMetrics.lastLineBottomPx)
    : draftLayout?.height ?? 0;
  const hasDraftOverflow = draftLayout && draftMetrics
    && (draftLayoutTop < 0 || draftLayoutBottom > draftLayout.height);
  // The one-device-pixel baseline inset belongs to rendering, not to the measurement: a density
  // change re-renders the style without re-running getComputedStyle/measureText. It is part of the
  // correction too, so the overflow extents keep the arithmetic they had before the split.
  const devicePixelInset = 1 / dpr;
  const baselineCorrection = Number.isFinite(baselineOffset) ? baselineOffset + devicePixelInset : 0;
  const topCorrection = hasDraftOverflow ? Math.min(0, baselineCorrection) : 0;
  const bottomCorrection = hasDraftOverflow ? Math.max(0, baselineCorrection) : 0;
  // Native textarea scrollHeight rounds its final line beyond the painter line box.
  const overflowSafety = hasDraftOverflow ? 4 * draftLayout.scale : 0;
  const requestedPaddingTop = Number.isFinite(baselineOffset)
    ? baselineOffset + devicePixelInset
    : Number.parseFloat(style?.paddingTop) || 0;
  useLayoutEffect(() => {
    const textarea = ref.current;
    if (!draftLayout || !draftMetrics || !textarea || !Number.isFinite(draftLayout.scale)) {
      setBaselineOffset(null);
      return;
    }
    if (typeof CanvasRenderingContext2D !== 'function') {
      setBaselineOffset(null);
      return;
    }
    const context = document.createElement('canvas').getContext('2d');
    if (!context) {
      setBaselineOffset(null);
      return;
    }
    const css = getComputedStyle(textarea);
    context.font = `${css.fontStyle} ${css.fontWeight} ${css.fontSize} ${css.fontFamily}`;
    const font = context.measureText('Mg');
    if (![font.fontBoundingBoxAscent, font.fontBoundingBoxDescent].every(Number.isFinite)) {
      setBaselineOffset(null);
      return;
    }
    const lineHeight = draftMetrics.lineHeightPx * draftLayout.scale;
    const lineBaseline = (lineHeight - font.fontBoundingBoxAscent - font.fontBoundingBoxDescent) / 2 + font.fontBoundingBoxAscent;
    const next = draftMetrics.baselinePx * draftLayout.scale - draftLayoutTop * draftLayout.scale - lineBaseline;
    setBaselineOffset(current => current !== null && Math.abs(current - next) < 0.01 ? current : next);
  }, [draftLayout?.scale, draftMetrics, draftLayoutTop, style?.fontFamily, style?.fontSize, style?.fontWeight, style?.fontStyle]);
  const editorStyle = {
    ...style,
    ...(draftFontFamily ? { fontFamily: draftFontFamily } : {}),
    ...(draftLayout && draftMetrics ? {
      top: `${draftLayoutTop * draftLayout.scale + topCorrection}px`,
      bottom: 'auto',
      height: `${(draftLayoutBottom - draftLayoutTop) * draftLayout.scale + bottomCorrection - topCorrection + overflowSafety}px`,
    } : {}),
    ...(draftMetrics && draftLayout && Number.isFinite(draftMetrics.lineHeightPx)
      ? { lineHeight: `${draftMetrics.lineHeightPx * draftLayout.scale}px` } : {}),
    ...(draftLayout && draftMetrics
      ? { paddingTop: `${Math.max(0, requestedPaddingTop)}px` }
      // The same inset as the measured branch, so the padding never jumps by half a device pixel
      // when a draft loses its layout mid-edit.
      : Number.isFinite(baselineOffset) ? { paddingTop: `${baselineOffset + devicePixelInset}px` } : {}),
  };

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
      style={editorStyle}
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
        if (composingRef.current || inputMethodHas(event)) return;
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
