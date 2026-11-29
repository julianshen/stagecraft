import { Component, useLayoutEffect, useRef, useState } from 'react';
import KonvaStage from './KonvaStage.jsx';
import { readGeneralSettings } from '../lib/generalSettings.js';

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

function KonvaInlineTextEditor({ inlineEdit, onChange, onCommit, onCancel, frame }) {
  const inputRef = useRef(null);
  useLayoutEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, [inlineEdit.runId]);
  return (
    <textarea
      ref={inputRef}
      className="stagecraft-presentation-inline-editor"
      aria-label="Edit run text"
      value={inlineEdit.draft}
      style={{
        position: 'absolute',
        left: frame.x,
        top: frame.y,
        width: frame.width,
        height: frame.height,
        transform: frame.rotation ? `rotate(${frame.rotation}deg)` : undefined,
        transformOrigin: 'center center',
        pointerEvents: 'auto',
      }}
      onPointerDown={event => event.stopPropagation()}
      onClick={event => event.stopPropagation()}
      onChange={event => onChange?.(event.target.value)}
      onBlur={onCommit}
      onKeyDown={event => {
        event.stopPropagation();
        if (event.key === 'Escape') {
          event.preventDefault();
          onCancel?.();
        } else if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
          event.preventDefault();
          onCommit?.();
        }
      }}
    />
  );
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
  inlineEdit,
  onInlineDraftChange,
  onInlineCommit,
  onInlineCancel,
  onUseSvg,
  onRenderError,
  onError,
}) {
  const viewportRef = useRef(null);
  const overlayWorldRef = useRef(null);
  const horizontalRulerTrackRef = useRef(null);
  const verticalRulerTrackRef = useRef(null);
  const [viewportSize, setViewportSize] = useState(null);
  const [{ showRulers }] = useState(readGeneralSettings);
  const slideWidth = 960 * zoom / 100;
  const slideHeight = (scene.height * slideWidth) / scene.width;

  useLayoutEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return undefined;
    let frame = 0;
    const measure = () => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        const next = { width: viewport.clientWidth, height: viewport.clientHeight };
        setViewportSize(current => (
          current?.width === next.width && current?.height === next.height ? current : next
        ));
      });
    };
    measure();
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(measure) : null;
    observer?.observe(viewport);
    window.addEventListener('resize', measure);
    return () => {
      if (frame) cancelAnimationFrame(frame);
      observer?.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, []);

  const measuredWidth = viewportSize?.width || slideWidth;
  const measuredHeight = viewportSize?.height || slideHeight;
  const stageWidth = Math.max(1, Math.round(Math.min(measuredWidth, slideWidth)));
  const stageHeight = Math.max(1, Math.round(Math.min(measuredHeight, slideHeight)));
  const spacerWidth = Math.max(measuredWidth, slideWidth);
  const spacerHeight = Math.max(measuredHeight, slideHeight);
  const scale = slideWidth / scene.width;
  const rulerTextScale = 1 / scale;
  const centerX = (measuredWidth - stageWidth) / 2;
  const centerY = (measuredHeight - stageHeight) / 2;
  const editingNode = inlineEdit ? scene.nodes.find(node => node.id === inlineEdit.objectId) : null;
  const editingFrame = editingNode?.frame;

  useLayoutEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return undefined;
    const updateOverlayTransforms = () => {
      const x = centerX - viewport.scrollLeft;
      const y = centerY - viewport.scrollTop;
      if (overlayWorldRef.current) {
        overlayWorldRef.current.style.transform = `translate(${x}px, ${y}px) scale(${scale})`;
      }
      if (horizontalRulerTrackRef.current) {
        horizontalRulerTrackRef.current.style.transform = `translateX(${x}px) scaleX(${scale})`;
      }
      if (verticalRulerTrackRef.current) {
        verticalRulerTrackRef.current.style.transform = `translateY(${y}px) scaleY(${scale})`;
      }
    };
    updateOverlayTransforms();
    viewport.addEventListener('scroll', updateOverlayTransforms, { passive: true });
    return () => viewport.removeEventListener('scroll', updateOverlayTransforms);
  }, [centerX, centerY, scale, viewportSize, zoom, scene, editingNode?.id]);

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
        <div className="stagecraft-konva-scroll-spacer" style={{ width: `${spacerWidth}px`, height: `${spacerHeight}px` }}>
          <div className="stagecraft-konva-stage-viewport" style={{ width: `${measuredWidth}px`, height: `${measuredHeight}px` }}>
            <div className="stagecraft-konva-stage-center stagecraft-konva-paper" style={{ width: `${measuredWidth}px`, height: `${measuredHeight}px`, touchAction: 'none' }}>
              <KonvaErrorBoundary resetKey={`${scene.slideId}:${revision}:${fontEpochBump}`} onError={onRenderError}>
                <KonvaStage
                  scene={scene}
                  revision={revision}
                  ownerKey={ownerKey}
                  policyKey={policyKey}
                  selectionId={selectionId}
                  zoom={zoom}
                  viewportSize={{ width: stageWidth, height: stageHeight }}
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
                  onError={onError}
                />
              </KonvaErrorBoundary>
            </div>
            {editingFrame && (
              <div ref={overlayWorldRef} className="stagecraft-konva-overlay-world" aria-label="Slide object overlays">
                <KonvaInlineTextEditor
                  inlineEdit={inlineEdit}
                  frame={editingFrame}
                  onChange={onInlineDraftChange}
                  onCommit={onInlineCommit}
                  onCancel={onInlineCancel}
                />
              </div>
            )}
            {showRulers && (
              <div className="stagecraft-konva-rulers" aria-hidden="true">
                <div className="stagecraft-konva-ruler-horizontal">
                  <div ref={horizontalRulerTrackRef} className="stagecraft-konva-ruler-track" style={{ width: `${scene.width}px` }}>
                    {Array.from({ length: Math.floor(scene.width / 100) + 1 }, (_, index) => index * 100).map(value => (
                      <span key={value} className="stagecraft-konva-ruler-tick" data-ruler-x={value} style={{ left: `${value}px` }}><span style={{ transform: `scaleX(${rulerTextScale})` }}>{value}</span></span>
                    ))}
                  </div>
                </div>
                <div className="stagecraft-konva-ruler-vertical">
                  <div ref={verticalRulerTrackRef} className="stagecraft-konva-ruler-track" style={{ height: `${scene.height}px` }}>
                    {Array.from({ length: Math.floor(scene.height / 100) + 1 }, (_, index) => index * 100).map(value => (
                      <span key={value} className="stagecraft-konva-ruler-tick" data-ruler-y={value} style={{ top: `${value}px` }}><span style={{ transform: `scaleY(${rulerTextScale})` }}>{value}</span></span>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
