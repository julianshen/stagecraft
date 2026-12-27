import { Group, Shape } from 'react-konva/es/ReactKonvaCore';
import { HANDLES, HANDLE_PX, KNOB_PX, KNOB_STEM_PX, SELECTION } from '../slideChrome.js';

const EDGE = 1.5; // screen px, inside the handle

// The mark is painted and pressed as the same path. `grab` and `cursor` are attributes the stage reads (StageSlide): react-konva would take an `on…` prop for an event.
function Grip({ x, y, px, path, before, grab, cursor }) {
  return (
    <Shape
      x={x} y={y} grab={grab} cursor={cursor} preventDefault={false}
      sceneFunc={(ctx) => {
        before?.(ctx);
        path(ctx, EDGE / 2);
        ctx.setAttr('fillStyle', 'white');
        ctx.fill();
        ctx.setAttr('strokeStyle', SELECTION);
        ctx.setAttr('lineWidth', EDGE * px);
        ctx.stroke();
      }}
      hitFunc={(ctx, shape) => { path(ctx, 0); ctx.fillShape(shape); }}
    />
  );
}

/**
 * The selection's resize handles and rotate knob, as useSlideGestures' `frame` gives them, the same size on the screen
 * at any zoom (`scale` screen px per slide px). Without `onRotate` there is no knob.
 */
export function Handles({ frame: { x, y, w, h, rot, onResize, onRotate }, scale }) {
  const px = 1 / scale;
  const square = (ctx, inset) => {
    const half = (HANDLE_PX / 2 - inset) * px;
    ctx.beginPath();
    ctx.rect(-half, -half, 2 * half, 2 * half);
  };
  const round = (ctx, inset) => {
    ctx.beginPath();
    ctx.arc(0, 0, (KNOB_PX / 2 - inset) * px, 0, 2 * Math.PI);
  };
  const stem = (ctx) => {
    ctx.setAttr('fillStyle', SELECTION);
    ctx.fillRect(-px / 2, 0, px, (KNOB_STEM_PX - HANDLE_PX / 2) * px);
  };
  return (
    <Group x={x + w / 2} y={y + h / 2} rotation={rot || 0}>
      {HANDLES.map(({ id, at: [fx, fy], cursor }) => (
        <Grip key={id} x={(fx - 0.5) * w} y={(fy - 0.5) * h} px={px} path={square} cursor={cursor} grab={(e) => onResize(e, id)} />
      ))}
      {onRotate && <Grip x={0} y={-h / 2 - KNOB_STEM_PX * px} px={px} path={round} before={stem} cursor="grab" grab={onRotate} />}
    </Group>
  );
}
