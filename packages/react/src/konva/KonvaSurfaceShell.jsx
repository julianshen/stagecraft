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
  onViewportScroll,
  onUseSvg,
  onRenderError,
  onError,
}) {
  const viewportRef = useRef(null);
  const [viewportSize, setViewportSize] = useState(null);
  const [inlineBaselineOffset, setInlineBaselineOffset] = useState(0);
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

  function handleViewportScroll(event) {
    onViewportScroll?.();
  }

  const layout = stageViewportLayout(zoom, scene, viewportSize ?? { width: 1, height: 1 });
  const baselineZoomCorrection = Math.max(0, layout.scale - (960 / scene.width));
  const inlineBaseline = inlineEdit?.textStyle?.baselinePx;
  const inlineLineHeight = inlineEdit?.textStyle?.lineHeightPx;
  useLayoutEffect(() => {
    const textarea = viewportRef.current?.querySelector('.stagecraft-konva-inline-editor');
    if (!textarea || !Number.isFinite(inlineBaseline) || !Number.isFinite(inlineLineHeight)) {
      setInlineBaselineOffset(0);
      return;
    }
    const style = getComputedStyle(textarea);
    if (typeof CanvasRenderingContext2D !== 'function') {
      setInlineBaselineOffset(0);
      return;
    }
    const context = document.createElement('canvas').getContext('2d');
    if (!context) {
      setInlineBaselineOffset(0);
      return;
    }
    context.font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
    const font = context.measureText('Mg');
    if (![font.fontBoundingBoxAscent, font.fontBoundingBoxDescent].every(Number.isFinite)) {
      setInlineBaselineOffset(0);
      return;
    }
    const probe = document.createElement('div');
    const line = document.createElement('span');
    line.textContent = textarea.value || ' ';
    Object.assign(probe.style, {
      position: 'fixed', left: '-10000px', top: '0', margin: '0', padding: '0', border: '0',
      width: `${Math.max(1, textarea.clientWidth)}px`, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere',
      fontFamily: style.fontFamily, fontSize: style.fontSize, fontWeight: style.fontWeight,
      fontStyle: style.fontStyle, lineHeight: style.lineHeight,
    });
    probe.append(line);
    document.body.append(probe);
    const range = document.createRange();
    range.selectNodeContents(line);
    const lineBoxTop = range.getBoundingClientRect().top - probe.getBoundingClientRect().top;
    probe.remove();
    const lineHeight = inlineLineHeight * layout.scale;
    const fontAscent = font.fontBoundingBoxAscent;
    const fontDescent = font.fontBoundingBoxDescent;
    const lineBaseline = (lineHeight - fontAscent - fontDescent) / 2 + fontAscent;
    const next = inlineBaseline * layout.scale - lineBoxTop - lineBaseline;
    setInlineBaselineOffset(current => Math.abs(current - next) < 0.01 ? current : next);
  }, [inlineEdit?.objectId, inlineEdit?.runId, inlineBaseline, inlineLineHeight, layout.scale, fontEpochBump]);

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
      <div ref={viewportRef} className="stagecraft-konva-scroll-viewport" data-konva-scroll-viewport onScroll={handleViewportScroll}>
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
                onViewportScroll={handleViewportScroll}
                onError={onError}
              />
            </KonvaErrorBoundary>
          </div>
          {inlineEdit && (() => {
              const node = scene.nodes.find(candidate => candidate.id === inlineEdit.objectId);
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
                    // Match the browser's text raster phase to the scene's 100% scale.
                    paddingTop: `${inlineBaselineOffset + baselineZoomCorrection}px`,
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
