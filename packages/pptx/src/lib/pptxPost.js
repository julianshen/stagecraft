// The export post-processor (F-EXP-1). pptxgenjs has no API for some of what
// the deck can hold, so its output is patched afterwards: the package is
// unzipped and each slide's XML gets pure DOM patches, keyed by the
// `p:cNvPr name` the export sets on every element. Unique ids keep their
// encoded id; duplicate ids receive a deterministic suffix so every patch target
// remains distinct without renaming ordinary objects in PowerPoint's Selection Pane.
//
//  - gradients: a shape's solid fill → its real two-stop linear `a:gradFill`
//    (pptxgenjs only writes `a:solidFill`);
//  - groups: a `groupId`'s members → one `p:grpSp`, so the group survives in
//    PowerPoint;
//  - formatted text: a text box's paragraphs of its plain words → its own, with
//    their runs, bullets and indents (pptxgenjs has one indent for them all, and
//    starts a paragraph at a line break);
//  - a layout's formatted text: written as runs, before each of which pptxgenjs
//    repeats the paragraph's properties, which only its start may have.
//
// A slide's plan is `{ gradients: { [name]: { from, to, angle } }, groups:
// [[name, …], …], texts: { [name]: element }, runs: whether it has a layout's }`; plans line up with the slides in export order
// (pptxgenjs writes them as ppt/slides/slideN.xml).
import JSZip from 'jszip';
import { throwIfAborted } from '@stagecraft/io';
import { parseXml, kid, path, xfrmBox, node, A, P } from './ooxml.js';
import { writeParagraphs } from './pptxText.js';
import { isRichText } from '@stagecraft/core/lib/richText.js';
import { isRenderableGradient, linAngle } from '@stagecraft/core/lib/elements.js';
import { isFillableShape } from '@stagecraft/core/lib/shapes.js';
import { pptxHex } from '@stagecraft/core/lib/color.js';

const patched = ({ gradients, groups, texts = {} }) => [gradients, groups, texts].some((work) => Object.keys(work).length > 0);
const hasWork = (plan) => Boolean(plan.runs) || patched(plan);
// The properties of a paragraph after a run in it. As text, so that it needs no XML runtime.
const REPEATED = /(<\/a:r>)<a:pPr\b(?:[^>]*\/>|[^]*?<\/a:pPr>)/g;

/**
 * The object name an element exports under, which the patches key on: its id,
 * percent-encoded so it holds nothing XML escapes (pptxgenjs escapes a text
 * box's name twice, so `&` or `"` in an id would otherwise never match).
 * Only duplicate ids are disambiguated, against every name already allocated.
 * A lone UTF-16 surrogate (which encodeURIComponent rejects) becomes `%uXXXX`,
 * a form percent-encoding never produces; the empty id (a valid id, whose
 * empty name pptxgenjs would ignore) becomes a bare `%`, likewise unique.
 */
const isLoneSurrogate = (c) => c.length === 1 && c >= '\ud800' && c <= '\udfff';
export const objectNameOf = (id, usedNames = new Set()) => {
  const base = String(id) === '' ? '%' : String(id)
    .replace(/[\ud800-\udbff][\udc00-\udfff]|[^]/g, (c) => (isLoneSurrogate(c) ? `%u${c.charCodeAt(0).toString(16).toUpperCase()}` : encodeURIComponent(c)))
    .replace(/'/g, '%27');
  let name = base, suffix = 2;
  while (usedNames.has(name)) name = `${base} (${suffix++})`;
  usedNames.add(name);
  return name;
};

/** Allocate every slide element name once so export and patch planning cannot diverge. */
export function slideObjectNames(slide) {
  const names = new Map(), usedNames = new Set();
  const elements = Array.isArray(slide?.elements) ? slide.elements : [];
  elements.forEach((element, index) => {
    if (!element || element.id == null) return;
    names.set(index, objectNameOf(element.id, usedNames));
  });
  return names;
}

/**
 * A slide's plan, read from its elements (each exported under its id): every
 * shape's valid gradient, each formatted text, and each groupId's members in z-order. Members that
 * weren't drawn (an image without a src) and one-member groups need no
 * special case here — the patcher skips names it can't find and groups under
 * two members.
 */
export function planFor(slide, objectNames = slideObjectNames(slide)) {
  const gradients = Object.create(null), texts = Object.create(null); // keyed by arbitrary ids: no inherited __proto__ setter
  const groups = new Map();
  const elements = Array.isArray(slide?.elements) ? slide.elements : [];
  for (const [index, el] of elements.entries()) {
    if (!el || el.id == null) continue; // '' is a valid id
    const name = objectNames.get(index);
    if (isFillableShape(el.type) && isRenderableGradient(el.gradient)) {
      gradients[name] = { from: pptxHex(el.gradient.from), to: pptxHex(el.gradient.to), angle: el.gradient.angle };
    }
    if (isRichText(el)) texts[name] = el;
    // A table stays out: PowerPoint cannot group a table (its frame is locked `noGrp`).
    if (el.groupId && el.type !== 'table') {
      if (!groups.has(el.groupId)) groups.set(el.groupId, []);
      groups.get(el.groupId).push(name);
    }
  }
  return { gradients, groups: [...groups.values()], texts };
}

/** The pptxgenjs package `data` with each slide's plan applied; `data` itself when there is nothing to do. */
export async function postProcess(data, plans, { xml, signal } = {}) {
  throwIfAborted(signal);
  if (!plans.some(hasWork)) return data;
  const zip = await JSZip.loadAsync(data);
  for (const [i, plan] of plans.entries()) {
    throwIfAborted(signal);
    if (!hasWork(plan)) continue;
    const name = `ppt/slides/slide${i + 1}.xml`;
    const part = zip.file(name);
    if (!part) continue; // no such slide: nothing to patch
    const written = await part.async('string'), tidy = plan.runs ? written.replace(REPEATED, '$1') : written;
    zip.file(name, patched(plan) ? patchSlideXml(tidy, plan, xml) : tidy);
  }
  // Each part keeps the compression pptxgenjs gave it (images aren't re-deflated).
  return zip.generateAsync({ type: 'arraybuffer' });
}

/** One slide's XML with its gradients, formatted texts and groups applied. */
export function patchSlideXml(xml, { gradients = {}, groups = [], texts = {} } = {}, runtime) {
  const doc = parseXml(xml, runtime);
  const cNvPrs = [...doc.getElementsByTagNameNS(P, 'cNvPr')];
  // Generated names are unique per slide; keep the guard for malformed external plans.
  const count = new Map();
  for (const n of cNvPrs) count.set(n.getAttribute('name'), (count.get(n.getAttribute('name')) || 0) + 1);
  const named = new Map(cNvPrs.filter((n) => count.get(n.getAttribute('name')) === 1).map((n) => [n.getAttribute('name'), n]));
  for (const [name, gradient] of Object.entries(gradients)) {
    const spPr = kid(drawableOf(named.get(name)), 'spPr');
    if (spPr) applyGradient(doc, spPr, gradient);
  }
  for (const [name, el] of Object.entries(texts)) {
    const txBody = kid(drawableOf(named.get(name)), 'txBody');
    if (txBody) writeParagraphs(doc, txBody, el);
  }
  let nextId = 1 + Math.max(0, ...cNvPrs.map((n) => Number(n.getAttribute('id')) || 0));
  for (const names of groups) {
    if (applyGroup(doc, names.map((n) => drawableOf(named.get(n))).filter(Boolean), nextId)) nextId += 1;
  }
  // XMLSerializer drops the XML declaration; PowerPoint's own parts carry one.
  const decl = /^<\?xml[^>]*\?>/.exec(xml)?.[0] ?? '';
  return decl + (runtime?.serialize ? runtime.serialize(doc) : new XMLSerializer().serializeToString(doc)).replace(/^<\?xml[^>]*\?>/, '');
}

// The drawing object (p:sp / p:pic / p:graphicFrame / p:cxnSp / p:grpSp) a
// cNvPr names: its nearest such ancestor.
const DRAWABLE = new Set(['sp', 'pic', 'graphicFrame', 'cxnSp', 'grpSp']);
function drawableOf(cNvPr) {
  let n = cNvPr?.parentNode;
  while (n && !DRAWABLE.has(n.localName)) n = n.parentNode;
  return n || null;
}

// Swap the shape's own fill (spPr's solidFill — not the outline's) for a
// two-stop linear gradient. The solid fill's colour modifiers (its alpha, i.e.
// the element opacity) carry onto both stops.
function applyGradient(doc, spPr, { from, to, angle }) {
  const solid = kid(spPr, 'solidFill');
  if (!solid) return;
  const mods = [...(solid.firstElementChild?.children || [])];
  const stop = (pos, hex) => node(doc, A, 'a:gs', { pos }, [node(doc, A, 'a:srgbClr', { val: hex }, mods.map((m) => m.cloneNode(true)))]);
  spPr.replaceChild(node(doc, A, 'a:gradFill', { rotWithShape: 1 }, [
    node(doc, A, 'a:gsLst', {}, [stop(0, from), stop(100000, to)]),
    node(doc, A, 'a:lin', { ang: linAngle(angle), scaled: 0 }),
  ]), solid);
}

// The bounds (EMU) a drawing object covers: its own frame — spPr/xfrm, a
// group's grpSpPr/xfrm or a graphic frame's p:xfrm — turned by its rotation
// about its centre.
function boundsOf(shape) {
  const b = xfrmBox(path(shape, 'spPr', 'xfrm') ?? path(shape, 'grpSpPr', 'xfrm') ?? kid(shape, 'xfrm')) ?? { x: 0, y: 0, w: 0, h: 0, rot: 0 };
  const t = (b.rot * Math.PI) / 180, c = Math.abs(Math.cos(t)), s = Math.abs(Math.sin(t));
  const hw = (b.w * c + b.h * s) / 2, hh = (b.w * s + b.h * c) / 2;
  const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
  return { x: Math.round(cx - hw), y: Math.round(cy - hh), r: Math.round(cx + hw), b: Math.round(cy + hh) };
}

// Are the (document-ordered) members adjacent in z-order — siblings with no
// other drawing object between them?
function adjacent(members) {
  const siblings = [...members[0].parentNode.children].filter((c) => DRAWABLE.has(c.localName));
  const at = siblings.indexOf(members[0]);
  return members.every((m, i) => siblings[at + i] === m);
}

// Wrap the members in a p:grpSp (shape id `id`) whose child frame is the
// identity (chOff/chExt = off/ext = their bounds), so every member keeps its
// absolute geometry. A PowerPoint group is contiguous in z-order, so members
// with another object between them stay ungrouped: gathering them would
// restack the slide (the editor's ⌘G gathers them first, as PowerPoint does).
// Returns whether a group was made (it needs two adjacent members).
function applyGroup(doc, members, id) {
  if (members.length < 2) return false;
  members.sort((a, b) => (a.compareDocumentPosition(b) & 4 /* DOCUMENT_POSITION_FOLLOWING */ ? -1 : 1));
  if (!adjacent(members)) return false;
  const boxes = members.map(boundsOf);
  const x = Math.min(...boxes.map((b) => b.x)), y = Math.min(...boxes.map((b) => b.y));
  const cx = Math.max(...boxes.map((b) => b.r)) - x, cy = Math.max(...boxes.map((b) => b.b)) - y;
  const frame = [node(doc, A, 'a:off', { x, y }), node(doc, A, 'a:ext', { cx, cy }), node(doc, A, 'a:chOff', { x, y }), node(doc, A, 'a:chExt', { cx, cy })];
  const grp = node(doc, P, 'p:grpSp', {}, [
    node(doc, P, 'p:nvGrpSpPr', {}, [node(doc, P, 'p:cNvPr', { id, name: `Group ${id}` }), node(doc, P, 'p:cNvGrpSpPr'), node(doc, P, 'p:nvPr')]),
    node(doc, P, 'p:grpSpPr', {}, [node(doc, A, 'a:xfrm', {}, frame)]),
  ]);
  members[0].parentNode.insertBefore(grp, members[0]);
  for (const m of members) grp.appendChild(m);
  return true;
}
