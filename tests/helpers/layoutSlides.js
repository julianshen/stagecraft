// Slides of every template layout, with what bends each: long and missing words, formatted fields, odd data.
import { SAMPLE_DECK } from '../../packages/core/src/data/deck.js';

const sample = (layout) => SAMPLE_DECK.slides.find((s) => s.layout === layout);
const LONG = 'A title long enough that it has to wrap onto a second line at this size';
export const LAYOUT_SLIDES = [
  ...SAMPLE_DECK.slides.filter((s) => s.layout !== 'blank'),
  { ...sample('cover'), id: 'cover-accent', bg: 'accent', eyebrow: 'Board review', title: LONG },
  { ...sample('cover'), id: 'cover-cream', bg: 'cream', kicker: undefined, subtitle: '' },
  // The top row is a flex row: a long label takes what the short one leaves, past the middle.
  { ...sample('cover'), id: 'cover-long-kicker', kicker: 'A kicker long enough to run well past the middle of the row, as the short title leaves room' },
  { ...sample('divider'), id: 'divider-long', title: LONG, bg: 'dark' },
  { ...sample('text'), id: 'text-long', title: LONG, body: `${LONG}. ${LONG}.\nA second paragraph.` },
  { ...sample('agenda'), id: 'agenda-fmt', fmt: { title: { color: '#ff0000' }, 'items.0.t': { fontSize: 48, italic: true }, 'items.1.d': { bold: true } } },
  { ...sample('list'), id: 'list-odd', items: ['One', { not: 'text' }, null, 'A list item long enough that it has to wrap onto a second line when it is set at this size'] },
  { ...sample('thanks'), id: 'thanks-plain', subtitle: undefined, eyebrow: '' },
  { ...sample('thanks'), id: 'thanks-fmt', title: 'Hi', fmt: { title: { fontSize: 58, color: '#ff0000' } } },
  // A formatted title of only spaces shows just the full stop; a long one wraps, and the stop follows its last line.
  { ...sample('thanks'), id: 'thanks-fmt-blank', title: '   ', fmt: { title: { color: '#ff0000' } } },
  { ...sample('thanks'), id: 'thanks-fmt-wrap', title: 'Thank you all so much', fmt: { title: { color: '#ff0000' } } },
  // A formatted size moves what depends on it: a smaller item meets its number's baseline, a bigger body its margin.
  { ...sample('list'), id: 'list-small-item', fmt: { 'items.0': { fontSize: 18 } } },
  { ...sample('text'), id: 'text-big-body', fmt: { body: { fontSize: 72 } } },
  // Fields formatted in part: larger and smaller words, on a line that wraps, in capitals, in a row and in a cell.
  { ...sample('text'), id: 'text-runs', title: LONG, body: `${LONG}. ${LONG}.`, fmt: {
    title: { underline: true, runs: [{ text: LONG.slice(0, 8) }, { text: LONG.slice(8, 20), color: '#ff0000', fontSize: 120, underline: false }, { text: LONG.slice(20) }] },
    body: { runs: [{ text: LONG.slice(0, 30), italic: true }, { text: `${LONG.slice(30)}. ` }, { text: `${LONG}.`, fontSize: 20 }] } } },
  { ...sample('list'), id: 'list-runs', eyebrow: 'Out  look', items: ['One two'], fmt: { eyebrow: { runs: [{ text: 'Out ' }, { text: ' look', color: '#ff0000' }] }, 'items.0': { runs: [{ text: 'One ', fontSize: 20 }, { text: 'two', fontSize: 60 }] } } },
  { ...sample('list'), id: 'list-runs-end', items: ['Big small', 'Plain'], fmt: { 'items.0': { runs: [{ text: 'Big ' }, { text: 'small', fontSize: 20 }] } } },
  { ...sample('kpi'), id: 'kpi-runs', kpis: [{ label: 'Bad', val: '-3 pt', delta: 'down', good: false }], fmt: { 'kpis.0.val': { runs: [{ text: '-3' }, { text: ' pt', fontSize: 24 }] } } },
  { ...sample('table'), id: 'table-runs', columns: ['One', 'Two'], rows: [['a b', 'c d']], fmt: { 'columns.0': { runs: [{ text: 'O', color: '#ff0000' }, { text: 'ne' }] }, 'rows.0.1': { runs: [{ text: 'c ' }, { text: 'd', fontSize: 40 }] } } },
  { ...sample('thanks'), id: 'thanks-runs', title: 'Thank you', fmt: { title: { runs: [{ text: 'Thank ' }, { text: 'you', color: '#ff0000', fontSize: 120 }] } } },
  // An empty title is an empty heading, whose margins collapse with the eyebrow's.
  { ...sample('list'), id: 'list-no-title', title: '' },
  { ...sample('text'), id: 'text-no-title', title: '' },
  // The boxed layouts (K3.2).
  { ...sample('kpi'), id: 'kpi-odd', title: LONG, note: 'a note', kpis: [{ label: 'Bad', val: '-3', delta: 'down', good: false }, null, { label: 'Plain', val: '7', delta: '', target: 'no colour' }, { label: 'A label long enough to share the row', val: '12', delta: 'a long delta too' }] },
  { ...sample('kpi'), id: 'kpi-fmt', note: '', fmt: { 'kpis.0.val': { fontSize: 90, color: '#ff0000' }, 'kpis.1.label': { bold: true } } },
  { ...sample('split'), id: 'split-odd', title: LONG, body: `${LONG}. ${LONG}.`, stats: [{ lbl: 'Down', val: '-12%' }, null, { lbl: 'A label long enough to wrap beside its value', val: '1.2k' }] },
  { ...sample('split'), id: 'split-fmt', fmt: { body: { fontSize: 40 }, 'stats.0.val': { fontSize: 40 } } },
  { ...sample('risks'), id: 'risks-odd', items: [{ sev: 'high', t: LONG, d: `${LONG}. ${LONG}.` }, null, { sev: 'med', t: 'No description' }, { t: 'No severity', d: 'd' }, { sev: 'odd', t: 'Unknown severity', d: 'd' }] },
  { ...sample('table'), id: 'table-six', columns: ['Segment', 'Revenue', 'Growth', 'Share', 'Margin', 'Status'], rows: [['Enterprise', '$4.2M', '+18%', '42%', '31%', 'On track'], ['SMB', '$1.1M', '-4%', '11%', '12%', 'At risk']] },
  { ...sample('table'), id: 'table-fmt', fmt: { 'rows.0.1': { fontSize: 40 }, 'rows.1.2': { fontSize: 14, bold: true }, 'columns.0': { color: '#ff0000' } } },
  // The chart and roadmap (K3.3): their graphic is held to an SVG by tests/graphic-paint; here, what is round it.
  { ...sample('chart'), id: 'chart-donut', chartType: 'donut', title: LONG, sub: 'A subtitle of its own' },
  { ...sample('chart'), id: 'chart-bar-fmt', chartType: 'bar', eyebrow: 'Mine', fmt: { sub: { fontSize: 40, color: '#ff0000' }, title: { bold: true } } },
  { ...sample('chart'), id: 'chart-untitled', title: '', chartType: 'area' },
  { ...sample('roadmap'), id: 'roadmap-long', title: LONG, months: ['W1', 'W2'], lanes: [{ name: 'Lane', items: [{ t: 0, d: 1, lbl: 'x', state: 'done' }] }] },
  { ...sample('table'), id: 'table-odd', title: '', columns: ['One', 'Two'], rows: [['a', 'b', 'an extra cell'], [], ['A cell long enough that it has to wrap onto a second line, and then onto a third, in a column half the table wide', '+1']] },
];
