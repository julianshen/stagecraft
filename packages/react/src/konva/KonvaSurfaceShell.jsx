import { Component, useLayoutEffect, useRef, useState } from 'react';
import InlineRunEditor from '../InlineRunEditor.jsx';
import KonvaStage from './KonvaStage.jsx';
import { stageViewportLayout } from './stageViewportLayout.js';
import KonvaRulers from './KonvaRulers.jsx';
import { RULER_GUTTER_PX } from './rulerGeometry.js';
import { resolveCanonicalTextFamily } from '@stagecraft/renderer/canonical';
import { AUTHORED_TEXT_COLOR } from '@stagecraft/core/lib/authoredText.js';
import { readGeneralSettings } from '../lib/generalSettings.js';
import { EMPTY_HANDLES } from '../imageHandles.js';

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
  imageHandles = EMPTY_HANDLES,
  imageEpoch = 0,
  showRulers: showRulersOverride,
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
  const [settingShowRulers] = useState(() => readGeneralSettings().showRulers);
  const showRulers = showRulersOverride ?? settingShowRulers;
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

  const rulerGutter = showRulers ? RULER_GUTTER_PX : 0;
  const layout = stageViewportLayout(zoom, scene, viewportSize ?? { width: 1, height: 1 }, rulerGutter);
  const inlineNode = inlineEdit ? scene.nodes.find(candidate => candidate.id === inlineEdit.objectId) : null;
  const inlineBody = inlineNode?.paint?.text?.body;
  const inlineTheme = inlineNode?.paint?.text?.theme;
  const inlineParagraphIndex = inlineEdit
    ? inlineNode?.textIds?.findIndex(item => item.runIds.includes(inlineEdit.runId)) ?? -1
    : -1;
  const inlineRunIndex = inlineParagraphIndex >= 0
    ? inlineNode.textIds[inlineParagraphIndex].runIds.indexOf(inlineEdit.runId)
    : -1;
  const inlineParagraph = inlineBody?.paragraphs?.[inlineParagraphIndex];
  const inlineRun = inlineParagraph?.runs?.[inlineRunIndex];
  const inlineInsets = inlineBody ? {
    top: inlineBody.insetTopEmu ?? 0,
    right: inlineBody.insetRightEmu ?? 0,
    bottom: inlineBody.insetBottomEmu ?? 0,
    left: inlineBody.insetLeftEmu ?? 0,
  } : null;
  const inlineTextStyle = inlineRun ? {
    fontFamily: resolveCanonicalTextFamily(inlineRun, inlineTheme),
    fontSizePt: inlineRun.fontSizePt,
    color: inlineRun.color ?? AUTHORED_TEXT_COLOR,
    fontWeight: inlineRun.bold ? 'bold' : 'normal',
    fontStyle: inlineRun.italic ? 'italic' : 'normal',
    textAlign: inlineParagraph.align ?? 'left',
  } : null;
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
        <div
          className={`stagecraft-konva-scroll-spacer${showRulers ? ' has-rulers' : ''}`}
          style={{
            width: `${layout.spacerWidth}px`,
            height: `${layout.spacerHeight}px`,
            '--konva-ruler-gutter': `${rulerGutter}px`,
          }}
        >
          {showRulers && <KonvaRulers
            sceneWidth={scene.width}
            sceneHeight={scene.height}
            scale={layout.scale}
            paperLeft={layout.paperLeft}
            paperTop={layout.paperTop}
            contentLeft={layout.contentLeft}
            contentTop={layout.contentTop}
          />}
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
          <div className="stagecraft-konva-stage-viewport" style={{ width: `${layout.contentViewportWidth}px`, height: `${layout.contentViewportHeight}px`, top: `${layout.contentTop}px`, left: `${layout.contentLeft}px`, touchAction: 'none' }}>
            <KonvaErrorBoundary resetKey={`${scene.slideId}:${revision}:${fontEpochBump}`} onError={onRenderError}>
              <KonvaStage
                scene={scene}
                imageHandles={imageHandles}
                imageEpoch={imageEpoch}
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
              if (!node || node.type !== 'text' || !inlineRun || !inlineTextStyle) return null;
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
                    fontFamily: inlineTextStyle.fontFamily,
                    fontSize: `${inlineTextStyle.fontSizePt * 96 / 72 * layout.scale}px`,
                    color: inlineTextStyle.color,
                    fontWeight: inlineTextStyle.fontWeight,
                    fontStyle: inlineTextStyle.fontStyle,
                    textAlign: inlineTextStyle.textAlign,
                    padding: `${inlineInsets.top / 9525 * layout.scale}px ${inlineInsets.right / 9525 * layout.scale}px ${inlineInsets.bottom / 9525 * layout.scale}px ${inlineInsets.left / 9525 * layout.scale}px`,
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
