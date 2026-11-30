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

function KonvaInlineTextEditor({ scene, layout, frame, rotation = 0, scrollLeft = 0, scrollTop = 0, textStyle, value, onChange, onCommit, onCancel }) {
  const inputRef = useRef(null);
  const composingRef = useRef(false);
  useLayoutEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, []);
  return (
    <div
      className="stagecraft-konva-inline-world"
      data-konva-inline-world
      style={{
        width: `${scene.width}px`,
        height: `${scene.height}px`,
        transform: `translate(${layout.paperLeft - scrollLeft}px, ${layout.paperTop - scrollTop}px) scale(${layout.scale})`,
      }}
    >
      <textarea
        ref={inputRef}
        aria-label="Edit text"
        className="stagecraft-presentation-inline-editor stagecraft-konva-inline-editor"
        style={{
          left: `${frame.x}px`, top: `${frame.y}px`, width: `${frame.width}px`, height: `${frame.height}px`,
          borderWidth: `${2 / layout.scale}px`,
          ...textStyle,
          transform: rotation ? `rotate(${rotation}deg)` : undefined,
        }}
        value={value}
        onPointerDown={event => event.stopPropagation()}
        onClick={event => event.stopPropagation()}
        onDoubleClick={event => event.stopPropagation()}
        onCompositionStart={() => { composingRef.current = true; }}
        onCompositionEnd={() => { composingRef.current = false; }}
        onChange={event => onChange?.(event.target.value)}
        onBlur={() => onCommit?.(false, 'blur')}
        onKeyDown={event => {
          event.stopPropagation();
          if (composingRef.current || event.nativeEvent?.isComposing || event.keyCode === 229) return;
          if (event.key === 'Escape') {
            event.preventDefault();
            onCancel?.();
          } else if (event.key === 'Enter' && !event.shiftKey) {
            event.preventDefault();
            onCommit?.(true, 'enter');
          }
        }}
      />
    </div>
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
  const [scrollOffset, setScrollOffset] = useState({ left: 0, top: 0 });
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

  useLayoutEffect(() => {
    if (!inlineEdit) return;
    const viewport = viewportRef.current;
    if (!viewport) return;
    setScrollOffset(current => current.left === viewport.scrollLeft && current.top === viewport.scrollTop
      ? current
      : { left: viewport.scrollLeft, top: viewport.scrollTop });
  }, [inlineEdit?.objectId, inlineEdit?.runId]);

  function handleViewportScroll(event) {
    if (inlineEdit) {
      const next = { left: event.currentTarget.scrollLeft, top: event.currentTarget.scrollTop };
      setScrollOffset(current => current.left === next.left && current.top === next.top ? current : next);
    }
    onViewportScroll?.();
  }

  const layout = stageViewportLayout(zoom, scene, viewportSize ?? { width: 1, height: 1 });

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
                onViewportScroll={onViewportScroll}
                onError={onError}
              />
            </KonvaErrorBoundary>
            {inlineEdit && (() => {
              const node = scene.nodes.find(candidate => candidate.id === inlineEdit.objectId);
              if (!node || node.type !== 'text') return null;
              return <KonvaInlineTextEditor
                key={`${inlineEdit.objectId}:${inlineEdit.runId}`}
                scene={scene}
                layout={layout}
                frame={node.frame}
                rotation={node.frame.rotation}
                scrollLeft={scrollOffset.left}
                scrollTop={scrollOffset.top}
                textStyle={inlineEdit.textStyle}
                value={inlineEdit.draft}
                onChange={onInlineDraftChange}
                onCommit={onInlineCommit}
                onCancel={onInlineCancel}
              />;
            })()}
          </div>
        </div>
      </div>
    </div>
  );
}
