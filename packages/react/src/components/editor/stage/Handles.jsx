import { Group, Shape } from 'react-konva/es/ReactKonvaCore';
import { HANDLES, HANDLE_PX, KNOB_PX, KNOB_STEM_PX, SELECTION, SELECTION_PX } from '../slideChrome.js';

// A grip's outline, `inset` px inside its edge, about its middle.
function square(ctx, inset) {
  const half = HANDLE_PX / 2 - inset;
  ctx.beginPath();
  ctx.rect(-half, -half, 2 * half, 2 * half);
}
function round(ctx, inset) {
  ctx.beginPath();
  ctx.arc(0, 0, KNOB_PX / 2 - inset, 0, 2 * Math.PI);
}
// From the knob down to the handle below it.
function stem(ctx) {
  ctx.setAttr('fillStyle', SELECTION);
  ctx.fillRect(-0.5, 0, 1, KNOB_STEM_PX - HANDLE_PX / 2);
}

// Drawn in screen px, `px` slide px each. `grab` and `cursor` are attributes the stage reads (StageSlide): react-konva
// would take an `on…` prop for an event.
function Grip({ x, y, px, outline, under, grab, cursor }) {
  return (
    <Shape
      x={x} y={y} scaleX={px} scaleY={px} grab={grab} cursor={cursor} preventDefault={false}
      sceneFunc={(ctx) => {
        under?.(ctx);
        outline(ctx, SELECTION_PX / 2);
        ctx.setAttr('fillStyle', 'white');
        ctx.fill();
        ctx.setAttr('strokeStyle', SELECTION);
        ctx.setAttr('lineWidth', SELECTION_PX);
        ctx.stroke();
      }}
      hitFunc={(ctx, shape) => { outline(ctx, 0); ctx.fillShape(shape); }}
    />
  );
}

/**
 * The selection's resize handles and rotate knob, for the `frame` useSlideGestures gives, the same size on the screen
 * at any zoom (`scale` screen px per slide px). Without `onRotate` there is no knob.
 */
export function Handles({ frame: { x, y, w, h, rot, onResize, onRotate }, scale }) {
  const px = 1 / scale;
  return (
    <Group x={x + w / 2} y={y + h / 2} rotation={rot || 0}>
      {HANDLES.map(({ id, at: [fx, fy], cursor }) => (
        <Grip key={id} x={(fx - 0.5) * w} y={(fy - 0.5) * h} px={px} outline={square} cursor={cursor} grab={(e) => onResize(e, id)} />
      ))}
      {onRotate && <Grip x={0} y={-h / 2 - KNOB_STEM_PX * px} px={px} outline={round} under={stem} cursor="grab" grab={onRotate} />}
    </Group>
  );
}
