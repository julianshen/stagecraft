// "Unlock layout": a layout slide becomes a Blank slide whose content is ordinary elements, so every part of it can be
// moved, resized and restyled, as with PowerPoint's placeholders. They are the elements its layout compiles to
// (lib/slideLayouts.js), which is what the canvas draws, so the slide looks the same.
//
// The Table layout's grid becomes one table element holding its cells and their formatting, so it is still a table to
// type in and to add rows and columns to; the element draws it in its own table style. A grid that a table element
// cannot hold stays as a text box per cell.
import { COMPILED_LAYOUTS, GRAPHIC_LAYOUTS, layoutBackground, layoutElements } from './slideLayouts.js';
import { isTableData } from './tableData.js';
import { cellsFmt } from './tableText.js';

/**
 * Whether Unlock layout is offered on `slide`: its layout is made of text and shapes (Blank has nothing to unlock), and one
 * this version knows, or what it does not know of the slide would be lost.
 */
export const canUnlock = (slide) => COMPILED_LAYOUTS.has(slide?.layout) && !GRAPHIC_LAYOUTS.has(slide.layout);

// What a slide keeps through the change; the layout's own content becomes elements.
const SLIDE_KEEPS = ['id', 'title', 'notes', 'transition', 'builds'];

// The Table layout's own cells, as a table element holds them, or null when it cannot hold them.
function tableData(slide) {
  const columns = Array.isArray(slide.columns) ? slide.columns.map(String) : [];
  const rows = (Array.isArray(slide.rows) ? slide.rows : []).map((row) => {
    const cells = Array.isArray(row) ? row.map(String) : [];
    return [...cells, ...Array(Math.max(0, columns.length - cells.length)).fill('')];
  });
  const data = { columns, rows };
  return isTableData(data) ? { ...data, ...cellsFmt({ ...data, fmt: slide.fmt }) } : null;
}

/** `slide` as a Blank slide of elements, its own on top. `context` and `metrics` are layoutElements'. */
export function unlockSlide(slide, context, metrics) {
  const table = slide.layout === 'table' ? tableData(slide) : null;
  const elements = layoutElements(slide, { ...context, marks: true, grid: Boolean(table) }, metrics);
  const kept = Array.isArray(slide.elements) ? slide.elements : [];
  // Ids already on the slide (a slide unlocked before, then given a layout again) are never handed out twice.
  const taken = new Set(kept.map((el) => el?.id));
  let serial = 0;
  const unlocked = elements.map(({ nowrap, open, ...el }) => {
    do serial += 1; while (taken.has(`${slide.id}-u${serial}`));
    const id = `${slide.id}-u${serial}`;
    if (el.type === 'grid') return { id, type: 'table', x: el.x, y: el.y, w: el.w, h: el.h, ...table };
    // A pixel of slack, so that a line measured to fit does not wrap where type runs a hair wider. A box with no edge
    // of its own is made to fit its line too, or it would reach across the slide, with no room to move it in.
    const w = nowrap ? el.w + 1 : open && metrics.lines(el) === 1 ? Math.min(el.w, Math.ceil(metrics.lastLineWidth(el)) + 1) : el.w;
    return { ...el, id, w, ...(el.align === 'right' && { x: el.x + el.w - w }) };
  });
  const keeps = Object.fromEntries(SLIDE_KEEPS.filter((k) => slide[k] !== undefined).map((k) => [k, slide[k]]));
  return { ...keeps, layout: 'blank', bgColor: layoutBackground(slide), elements: [...unlocked, ...kept] };
}
