import { Component, useLayoutEffect, useRef, useState } from 'react';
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
  onUseSvg,
  onRenderError,
  onError,
}) {
  const viewportRef = useRef(null);
  const [viewportSize, setViewportSize] = useState(null);
  const fallbackLayout = stageViewportLayout(zoom, scene);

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

  const layout = stageViewportLayout(zoom, scene, viewportSize ?? {
    width: fallbackLayout.slideWidth,
    height: fallbackLayout.slideHeight,
  });
  const hasMeasuredViewport = viewportSize?.width > 0 && viewportSize?.height > 0;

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
              {hasMeasuredViewport && (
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
                    onError={onError}
                  />
                </KonvaErrorBoundary>
              )}
          </div>
        </div>
      </div>
    </div>
  );
}
