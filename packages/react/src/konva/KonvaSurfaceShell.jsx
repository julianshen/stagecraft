import { Component, useLayoutEffect, useRef, useState } from 'react';
import InlineRunEditor from '../InlineRunEditor.jsx';
import KonvaStage from './KonvaStage.jsx';
import { stageViewportLayout } from './stageViewportLayout.js';

class KonvaErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { failed: false };
  }
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error) {
    this.props.onError?.(error);
  }
  componentDidUpdate(prevProps) {
    if (this.state.failed && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ failed: false });
    }
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

export default function KonvaSurfaceShell({
  scene,
  revision,
  ownerKey,
  policyKey,
  selectionId,
  zoom = 100,
  readOnly = false,
  canMove,
  canRotate,
  isGestureActiveRef,
  fontEpochBump = 0,
  cancelToken = 0,
  invalidateGestureRef,
  cancelGestureRef,
  onSelect,
  onMove,
  onRequestTextEdit,
  inlineEdit = null,
  onInlineDraftChange,
  onInlineCommit,
  onInlineCancel,
  onUseSvg,
  onRenderError,
  onError,
}) {
  const viewportRef = useRef(null);
  const [viewportSize, setViewportSize] = useState(null);
  const [inlineBaselineOffset, setInlineBaselineOffset] = useState(null);
  useLayoutEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return undefined;
    const measure = () => {
      const next = { width: viewport.clientWidth, height: viewport.clientHeight };
      setViewportSize(current => (
        current?.width === next.width && current?.height === next.height ? current : next
      ));
    };
    measure();
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(measure) : null;
    observer?.observe(viewport);
    if (!observer) window.addEventListener('resize', measure);
    return () => {
      observer?.disconnect();
      if (!observer) window.removeEventListener('resize', measure);
    };
  }, []);

  const layout = stageViewportLayout(zoom, scene, viewportSize ?? { width: 1, height: 1 });
  const inlineBaseline = inlineEdit?.textStyle?.baselinePx;
  const inlineLineHeight = inlineEdit?.textStyle?.lineHeightPx;
  useLayoutEffect(() => {
    const textarea = viewportRef.current?.querySelector('.stagecraft-konva-inline-editor');
    if (!textarea || !Number.isFinite(inlineBaseline) || !Number.isFinite(inlineLineHeight)) {
      setInlineBaselineOffset(null);
      return;
    }
    const style = getComputedStyle(textarea);
    if (typeof CanvasRenderingContext2D !== 'function') {
      setInlineBaselineOffset(null);
      return;
    }
    const context = document.createElement('canvas').getContext('2d');
    if (!context) {
      setInlineBaselineOffset(null);
      return;
    }
    context.font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
    const font = context.measureText('Mg');
    if (![font.fontBoundingBoxAscent, font.fontBoundingBoxDescent].every(Number.isFinite)) {
      setInlineBaselineOffset(null);
      return;
    }
    const lineHeight = inlineLineHeight * layout.scale;
    const lineBaseline = (lineHeight - font.fontBoundingBoxAscent - font.fontBoundingBoxDescent) / 2 + font.fontBoundingBoxAscent;
    const dpr = Number.isFinite(window.devicePixelRatio) && window.devicePixelRatio > 0 ? window.devicePixelRatio : 1;
    const next = inlineBaseline * layout.scale - lineBaseline + 1 / dpr;
    setInlineBaselineOffset(current => current !== null && Math.abs(current - next) < 0.01 ? current : next);
  }, [inlineEdit?.objectId, inlineEdit?.runId, inlineBaseline, inlineLineHeight, layout.scale, fontEpochBump]);
  const inlinePaddingTop = Number.isFinite(inlineBaselineOffset) && inlineBaselineOffset >= 0
    ? inlineBaselineOffset
    : Number.isFinite(inlineEdit?.textStyle?.paddingTopEmu)
      ? inlineEdit.textStyle.paddingTopEmu / 9525 * layout.scale
      : 0;
  const inlineNode = inlineEdit ? scene.nodes.find(candidate => candidate.id === inlineEdit.objectId) : null;
  const inlineBody = inlineNode?.paint?.text?.body ?? inlineEdit?.textLayout?.body;
  const inlineTheme = inlineNode?.paint?.text?.theme ?? inlineEdit?.textLayout?.theme;
  const inlineParagraphIndex = inlineEdit?.textLayout?.paragraphIndex ?? 0;
  const inlineRunIndex = inlineEdit?.textLayout?.runIndex ?? 0;
  const inlineDraftLayout = inlineBody && inlineNode ? {
    body: inlineBody,
    width: inlineNode.frame.width,
    height: inlineNode.frame.height,
    theme: inlineTheme,
    paragraphIndex: inlineParagraphIndex,
    runIndex: inlineRunIndex,
    scale: layout.scale,
  } : undefined;

  return (
    <div className="stagecraft-konva-surface">
      <div className="stagecraft-konva-controls">
        <button type="button" className="stagecraft-konva-escape" onClick={onUseSvg}>
          Switch to standard view
        </button>
        <div role="group" aria-label="Canvas objects" className="stagecraft-konva-object-list">
          {scene.nodes.map((node, index) => (
            <button
              key={node.id}
              type="button"
              aria-label={`Select object ${node.id}`}
              aria-pressed={selectionId === node.id}
              onClick={() => onSelect?.(node.id)}
              onKeyDown={event => {
                if (event.key === 'Enter' && (node.type === 'text' || node.textIds.length > 0)) {
                  event.preventDefault();
                  onRequestTextEdit?.(node.id);
                }
              }}
            >
              {node.type === 'text' ? `Text ${index + 1}` : `Shape ${index + 1}`}
            </button>
          ))}
        </div>
      </div>
      <div ref={viewportRef} className="stagecraft-konva-scroll-viewport" data-konva-scroll-viewport>
        <div className="stagecraft-konva-scroll-spacer" style={{ width: `${layout.spacerWidth}px`, height: `${layout.spacerHeight}px` }}>
          <div
            className="stagecraft-konva-paper-rect"
            aria-hidden="true"
            style={{
              left: `${layout.paperLeft}px`,
              top: `${layout.paperTop}px`,
              width: `${layout.slideWidth}px`,
              height: `${layout.slideHeight}px`,
            }}
          />
          <div className="stagecraft-konva-stage-viewport stagecraft-konva-paper" style={{ width: `${layout.viewportWidth}px`, height: `${layout.viewportHeight}px`, touchAction: 'none' }}>
            <KonvaErrorBoundary resetKey={`${scene.slideId}:${revision}:${fontEpochBump}`} onError={onRenderError}>
              <KonvaStage
                scene={scene}
                revision={revision}
                ownerKey={ownerKey}
                policyKey={policyKey}
                selectionId={selectionId}
                zoom={zoom}
                layout={layout}
                scrollContainerRef={viewportRef}
                readOnly={readOnly}
                canMove={canMove}
                canRotate={canRotate}
                isGestureActiveRef={isGestureActiveRef}
                fontEpochBump={fontEpochBump}
                cancelToken={cancelToken}
                invalidateGestureRef={invalidateGestureRef}
                cancelGestureRef={cancelGestureRef}
                onSelect={onSelect}
                onMove={onMove}
                onRequestTextEdit={onRequestTextEdit}
                editingObjectId={inlineEdit?.objectId ?? null}
                onError={onError}
              />
            </KonvaErrorBoundary>
          </div>
          {inlineEdit && (() => {
              const node = inlineNode;
              if (!node || node.type !== 'text') return null;
              return <div className="stagecraft-konva-inline-frame" style={{
                left: `${layout.paperLeft + node.frame.x * layout.scale}px`,
                top: `${layout.paperTop + node.frame.y * layout.scale}px`,
                width: `${node.frame.width * layout.scale}px`,
                height: `${node.frame.height * layout.scale}px`,
                transform: node.frame.rotation ? `rotate(${node.frame.rotation}deg)` : undefined,
              }}>
                <InlineRunEditor
                  key={`${inlineEdit.objectId}:${inlineEdit.runId}`}
                  ariaLabel="Edit text"
                  selectOnMount
                  className="stagecraft-presentation-inline-editor stagecraft-konva-inline-editor"
                  style={{
                    fontFamily: inlineEdit.textStyle.fontFamily,
                    fontSize: `${inlineEdit.textStyle.fontSizePt * 96 / 72 * layout.scale}px`,
                    color: inlineEdit.textStyle.color,
                    fontWeight: inlineEdit.textStyle.fontWeight,
                    fontStyle: inlineEdit.textStyle.fontStyle,
                    textAlign: inlineEdit.textStyle.textAlign,
                    paddingTop: `${inlinePaddingTop}px`,
                    ...(Number.isFinite(inlineEdit.textStyle.lineHeightPx)
                      ? { lineHeight: `${inlineEdit.textStyle.lineHeightPx * layout.scale}px` }
                      : Number.isFinite(inlineEdit.textStyle.lineSpacingPercent)
                        ? { lineHeight: `${inlineEdit.textStyle.lineSpacingPercent}%` } : {}),
                    ...(Number.isFinite(inlineEdit.textStyle.paddingTopEmu) ? {
                      paddingRight: `${inlineEdit.textStyle.paddingRightEmu / 9525 * layout.scale}px`,
                      paddingBottom: `${inlineEdit.textStyle.paddingBottomEmu / 9525 * layout.scale}px`,
                      paddingLeft: `${inlineEdit.textStyle.paddingLeftEmu / 9525 * layout.scale}px`,
                    } : {}),
                  }}
                  draft={inlineEdit.draft}
                  draftLayout={inlineDraftLayout}
                  commitOnEnter
                  onChange={onInlineDraftChange}
                  onCommit={onInlineCommit}
                  onCancel={onInlineCancel}
                />
              </div>;
            })()}
        </div>
      </div>
    </div>
  );
}
