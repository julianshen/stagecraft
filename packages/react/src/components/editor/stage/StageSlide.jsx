// The slide being edited, on a Konva stage (docs/CANVAS-EDITOR.md, K5; the hidden `canvasEditor` setting). Loaded
// only when it is used: it is what brings Konva in (see SlideSurface).
//
// Three layers, each one canvas: the background with a template layout's own content, the slide's elements (one shape
// each, which is also what a press hits), and the editor's marks over them. The gestures are useSlideGestures', as on
// the HTML surface, and so is the field that types in a text box or a table's cell (useSlideTyping, SlideField), over
// the stage: a template layout's own text too, which the background is drawn without meanwhile. What the layout has no
// field for (a chart's labels), text from right to left, and any by touch, is typed in the HTML slide itself: while it
// is, that stands in for the background, under the elements, with its fields and the format toolbar as they are there.
import { memo, useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { Layer, Shape, Stage } from 'react-konva/es/ReactKonvaCore';
import { hitBox } from '@stagecraft/core/lib/elements.js';
import { slideDims } from '@stagecraft/core/lib/slideDims.js';
import { elementNode } from '@stagecraft/renderer/canvas/scene.js';
import { paintNode, paintSlide, paintsAs } from '@stagecraft/renderer/canvas/paint.js';
import { sharedPaintEnv } from '@stagecraft/renderer/canvas/assets.js';
import { useSceneAssets } from '../../../hooks/useSceneAssets.js';
import { useSlideFrame } from '../../../hooks/useSlideFrame.js';
import { frameBox, useSlideGestures } from '../../../hooks/useSlideGestures.js';
import { useSlideScene } from '../../../hooks/useSlideScene.js';
import { useSlideTyping } from '../../../hooks/useSlideTyping.js';
import { useStageView } from '../../../hooks/useStageView.js';
import { typeInText, typeInTextAt } from '../../../lib/editableText.js';
import { keepNodes } from '../../../lib/keepNodes.js';
import { shallowEqual } from '../../../lib/shallowEqual.js';
import { useCanvasPixelRatio } from '../../../lib/useDevicePixelRatio.js';
import { ScaledSlide } from '../../ui/Primitives.jsx';
import { sceneText } from '../../ui/SlideCanvas.jsx';
import SlideField from '../SlideField.jsx';
import { HANDLE_PX, KNOB_PX, KNOB_STEM_PX } from '../slideChrome.js';
import { Handles } from './Handles.jsx';
import { enterBox, paintOverlay } from './overlay.js';

const NONE = Object.freeze([]);
// Konva hands a shape its own wrapper of the canvas context; the painters take the browser's.
const native = (ctx) => ctx._context;

// What a press on an element hits, and what its outline goes round.
const pressBox = (node) => ({ ...hitBox(node), rot: node.rot });

// How far right and down there is something to scroll to, at a scale: the slide's own edges, or those of an element or
// of the selection's handles beyond them.
function reachOf(elements, selectedIds, { w, h }, scale) {
  const reach = { w, h };
  const include = (box, by = 0) => {
    const turn = ((box.rot || 0) * Math.PI) / 180;
    const cos = Math.abs(Math.cos(turn)), sin = Math.abs(Math.sin(turn));
    const bw = box.w + 2 * by, bh = box.h + 2 * by;
    reach.w = Math.max(reach.w, box.x + (box.w + bw * cos + bh * sin) / 2);
    reach.h = Math.max(reach.h, box.y + (box.h + bw * sin + bh * cos) / 2);
  };
  const drawn = (Array.isArray(elements) ? elements : []).filter((el) => {
    const node = elementNode(el);
    if (node) include(pressBox(node));
    return node;
  });
  const frame = frameBox(drawn.filter((el) => selectedIds.includes(el.id)));
  if (frame && scale > 0) {
    include(frame, HANDLE_PX / 2 / scale);
    const turn = ((frame.rot || 0) * Math.PI) / 180;
    const out = frame.h / 2 + KNOB_STEM_PX / scale; // from the middle to the knob's
    const knob = KNOB_PX / 2 / scale;
    reach.w = Math.max(reach.w, frame.x + frame.w / 2 + out * Math.sin(turn) + knob);
    reach.h = Math.max(reach.h, frame.y + frame.h / 2 - out * Math.cos(turn) + knob);
  }
  return reach;
}

// `assetsRev` is only there to draw again: the painter reads the pictures and fonts off the env.
const Background = memo(function Background({ scene, env, assetsRev }) {
  return <Shape assetsRev={assetsRev} sceneFunc={(ctx) => paintSlide(native(ctx), scene, env)} />;
});

// One element, cut at the slide's edge. A press hits its box, at least as large as a finger or a pointer needs
// (hitBox), and beyond the slide too, so an element dragged off it can be brought back. A `typed` one is not drawn:
// the field that types in it shows its text.
const ElementShape = memo(function ElementShape({ element, node, typed, w, h, env, assetsRev }) {
  return (
    <Shape
      element={element}
      cursor="move"
      assetsRev={assetsRev}
      preventDefault={false}
      sceneFunc={(ctx) => {
        if (typed) return;
        const c = native(ctx);
        c.save();
        c.beginPath();
        c.rect(0, 0, w, h);
        c.clip();
        paintNode(c, node, env);
        c.restore();
      }}
      hitFunc={(ctx, shape) => {
        const box = enterBox(ctx, pressBox(node));
        ctx.beginPath();
        ctx.rect(...box);
        ctx.fillShape(shape);
      }}
    />
  );
});

// Whether `b` is `a` somewhere else, or turned.
const placeless = ({ x, y, rot, ...rest }) => rest;
const onlyPlaced = (a, b) => shallowEqual(placeless(a), placeless(b));

const elementOf = (target) => target?.getAttr('element') ?? null;

/**
 * The same props as CanvasSlide, and the same answers in `surfaceRef`: `elementAt(event)`, the id of the element under
 * a pointer or mouse event, and `covers(event)`, whether it is on the slide or on what an element has beyond it.
 */
export default function StageSlide({ slide, deckCtx, renderSlide, zoom, fit, magnify, selectedIds, onSelectElement, onUpdateElements, onChangeElement, onTypeField, onKeyboardDone, onMarqueeSelect, drawTool = null, onDrawElement, editRef, gestureRef, surfaceRef }) {
  const size = slideDims(deckCtx.deck);
  const { w, h } = size;
  const env = sharedPaintEnv;
  const stageRef = useRef(null);
  const { frameRef, style } = useSlideFrame({ fit, zoom, magnify, size });
  const reachAt = useCallback((scale) => reachOf(slide.elements, selectedIds, { w, h }, scale), [slide.elements, selectedIds, w, h]);
  const view = useStageView(frameRef, size, reachAt);
  const reach = useMemo(() => reachAt(view.scale), [reachAt, view.scale]);
  const { baseElements, elements, selectedSet, single, frame, guides, marquee, penStroke, startMove, startOnSlide, toSlide } = useSlideGestures({
    frameRef, scale: view.scale, size, slide, selectedIds, drawTool, gestureRef, onSelectElement, onMarqueeSelect, onUpdateElements, onDrawElement,
    onTypeIn: (el, e) => beginTyping(el, e),
    onTapSlide: typeInSlideText,
  });
  const fieldsRef = useRef(NONE); // the layout's, as drawn
  const { edited, hiddenId, beginTyping, typeInField, typedField, onPressOver, onDoublePress, field } = useSlideTyping({
    slide, baseElements, single, toSlide, frameRef, onChangeElement, onKeyboardDone, editRef,
    fieldsRef, onTypeField, typeInHtml,
  });
  // The slide whose own text is being typed in, while it is the one shown.
  const [textSlideId, setTextSlideId] = useState(null);
  const typingText = textSlideId === slide.id;
  // The field typed in. React tells of no blur when it takes a focused field away (another slide, a layout without it):
  // the typing ends with the field.
  const textField = useRef(null);
  useLayoutEffect(() => {
    if (textSlideId !== null && textField.current && !textField.current.isConnected) setTextSlideId(null);
  });

  const shown = typedField?.slide ?? slide;
  const bare = useMemo(() => ({ ...shown, elements: NONE }), [shown]);
  const template = useSlideScene(bare, deckCtx, env, typedField?.key);
  fieldsRef.current = template.fields;
  // The element of the field being typed in, which its editor draws over the stage in the place of the background.
  const typedEl = typedField && template.fields.find((f) => f.key === typedField.key)?.el;
  // Typing compiles the whole layout again: what it did not change is not laid out or painted again.
  const lastBackground = useRef(null);
  const background = useMemo(
    () => keepNodes(lastBackground.current, typedEl ? { ...template, nodes: template.nodes.filter((node) => node.id !== typedEl.id) } : template),
    [template, typedEl],
  );
  useLayoutEffect(() => { lastBackground.current = background; });
  // An element keeps its node, and so its laid-out text, until it changes: a drag lays out what it moves, no more.
  const nodes = useRef(new WeakMap()).current;
  const nodeOf = (el) => {
    if (typeof el !== 'object') return null; // junk in the deck, as elementNode takes it
    if (!nodes.has(el)) nodes.set(el, elementNode(el));
    return nodes.get(el);
  };
  const drawn = elements.map((element, i) => {
    const node = nodeOf(element);
    const stored = baseElements[i];
    if (node && element !== stored && onlyPlaced(stored, element)) paintsAs(env, node, nodeOf(stored));
    return { element, node };
  }).filter(({ node }) => node);
  const selected = drawn.filter(({ element }) => selectedSet.has(element.id)).map(({ node }) => pressBox(node));
  // Not drawn again as the stage scrolls.
  const textSlide = useMemo(() => typingText && renderSlide(bare, deckCtx), [typingText, renderSlide, bare, deckCtx]);
  // The slide as it is stored, not as a gesture shows it.
  const scene = useMemo(() => ({ ...background, nodes: [...background.nodes, ...baseElements.map(nodeOf).filter(Boolean)] }), [background, slide.elements]);
  const label = useMemo(() => sceneText(scene), [scene]);
  const assetsRev = useSceneAssets(scene, env, view.scale);

  // A resized canvas is empty until it is drawn, and Konva draws in the next frame: draw now, before this one is
  // shown. A scroll changes neither, and comes early enough in its frame for Konva's own draw.
  const dpr = useCanvasPixelRatio();
  useLayoutEffect(() => {
    for (const layer of stageRef.current.getLayers()) if (layer.getCanvas().getPixelRatio() !== dpr) layer.getCanvas().setPixelRatio(dpr);
    stageRef.current.draw();
  }, [view.w, view.h, view.scale, dpr]);

  // By what the event is on first: a drawer or a menu can lie over the stage.
  const onStage = ({ target }) => stageRef.current.container().contains(target);
  const markAt = (event) => {
    if (!onStage(event)) return null;
    const stage = stageRef.current;
    stage.setPointersPositions(event);
    return stage.getIntersection(stage.getPointerPosition());
  };
  // The stage is wider than the slide, and beside it there is nothing.
  const onPaper = ({ clientX, clientY }) => {
    const { x, y } = toSlide(clientX, clientY);
    return x >= 0 && y >= 0 && x <= w && y <= h;
  };
  useLayoutEffect(() => {
    surfaceRef.current = {
      elementAt: (event) => elementOf(markAt(event))?.id ?? null,
      covers: (event) => (onStage(event) ? onPaper(event) || markAt(event) != null : frameRef.current.contains(event.target)),
    };
    return () => { surfaceRef.current = null; };
  });

  function onPress({ target, evt }) {
    const element = elementOf(target);
    const grab = target.getAttr('grab');
    if (grab) grab(evt);
    else if (element) startMove(evt, element);
    else if (onPaper(evt)) startOnSlide(evt);
  }
  // In the same event as the press, which is what lets a phone show its keyboard.
  function typeInSlideText(e) {
    const { x, y } = toSlide(e.clientX, e.clientY);
    const pressed = template.fields.findLast(({ el }) => el && x >= el.x && y >= el.y && x <= el.x + el.w && y <= el.y + el.h);
    if (!typeInField(pressed, e)) openHtml(() => typeInTextAt(e.clientX, e.clientY));
  }
  // The field with a key, or the first, in the HTML slide.
  function typeInHtml(key, selection) { openHtml(() => typeInText(frameRef.current, key, selection)); }
  // `find` focuses the field to type in, if there is one.
  function openHtml(find) {
    if (slide.layout === 'blank') return; // it has none
    textField.current = null;
    flushSync(() => setTextSlideId(slide.id));
    if (!find()) setTextSlideId(null);
  }
  // A window that loses the focus blurs the field too, and gives it back: the field is still the active element then.
  function onTextBlur({ currentTarget, target, relatedTarget }) {
    if (!currentTarget.contains(relatedTarget) && document.activeElement !== target) setTextSlideId(null);
  }
  function onDoubleClick(e) {
    if (markAt(e.nativeEvent)?.getAttr('grab')) return; // a handle, whatever is under it
    onDoublePress(e, (event) => elementOf(markAt(event.nativeEvent)), typeInSlideText);
  }
  function onHover({ target, evt }) {
    if (evt.buttons) return; // a gesture keeps the cursor it began with, whatever it passes
    const cursor = drawTool ? onPaper(evt) && 'crosshair' : target.getAttr('cursor');
    stageRef.current.container().style.cursor = cursor || '';
  }

  return (
    <div className="slide-frame" ref={frameRef} style={style}>
      {(reach.w > w || reach.h > h) && <div style={{ position: 'absolute', left: 0, top: 0, width: reach.w * view.scale, height: reach.h * view.scale, pointerEvents: 'none' }} />}
      {typingText && (
        <div style={{ position: 'absolute', inset: 0 }} onFocus={(e) => { textField.current = e.target; }} onBlur={onTextBlur}>
          <ScaledSlide size={size}>{textSlide}</ScaledSlide>
        </div>
      )}
      <div className="slide-stage" role="img" aria-label={label || slide.title || ''} onPointerDownCapture={onPressOver} onDoubleClick={onDoubleClick}
        style={{ position: 'absolute', left: view.x, top: view.y, width: view.w, height: view.h, touchAction: 'none', pointerEvents: typingText ? 'none' : undefined }}>
        <Stage ref={stageRef} width={view.w} height={view.h} x={-view.x} y={-view.y} scaleX={view.scale} scaleY={view.scale} onPointerDown={onPress} onPointerMove={onHover}>
          <Layer visible={!typingText} listening={false} clipX={0} clipY={0} clipWidth={w} clipHeight={h}><Background scene={background} env={env} assetsRev={assetsRev} /></Layer>
          {/* A draw tool draws over what is there. */}
          <Layer listening={!drawTool}>
            {drawn.map(({ element, node }, i) => <ElementShape key={element.id ?? i} element={element} node={node} typed={hiddenId != null && hiddenId === element.id} w={w} h={h} env={env} assetsRev={assetsRev} />)}
          </Layer>
          <Layer listening={Boolean(frame)}>
            <Shape listening={false} sceneFunc={(ctx) => paintOverlay(native(ctx), { selected, guides, marquee, penStroke }, size, view.scale)} />
            {frame && view.scale > 0 && <Handles frame={frame} scale={view.scale} />}
          </Layer>
        </Stage>
      </div>
      {(edited ?? typedEl) && <SlideField edited={edited ?? typedEl} field={field} scale={view.scale} frame={frameRef.current} />}
    </div>
  );
}
