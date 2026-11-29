import { Component, useLayoutEffect, useRef, useState } from 'react';
import KonvaStage from './KonvaStage.jsx';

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
          <div
            className="stagecraft-konva-paper-rect"
            aria-hidden="true"
            style={{
              left: `${Math.max(0, (measuredWidth - slideWidth) / 2)}px`,
              top: `${Math.max(0, (measuredHeight - slideHeight) / 2)}px`,
              width: `${slideWidth}px`,
              height: `${slideHeight}px`,
              background: scene.background ?? '#ffffff',
            }}
          />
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
          </div>
        </div>
      </div>
    </div>
  );
}
