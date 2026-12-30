import { describe, it, expect } from 'vitest';
import { relabelMilestone, renameLane, renameMonth } from './roadmapSpec.js';
import { fmtKey, fmtStyle, isFormattablePath, isFormattableKey, remapCollectionFmt, remapTableFmt, isFmtRecord, fmtRuns, withFmtRuns, setFieldFmt, retypeFmt, retireRuns, openField, fieldSlide, typedFieldPatch } from './slideFmt.js';

// The formattable vocabulary, validated as both a render path (array, indices
// are numbers — used by the renderer's E()) and a stored key (string, indices
// are digits — used by the patch gate). Both must agree on exactly the fields
// the renderer formats: top-level fields + per-item index paths.
describe('isFormattablePath / isFormattableKey', () => {
  const both = (path, key, expected) => {
    expect(isFormattablePath(path)).toBe(expected);
    expect(isFormattableKey(key)).toBe(expected);
  };

  it('accepts the fixed top-level fields', () => {
    both(['title'], 'title', true);
    both(['note'], 'note', true);
  });

  it('accepts per-item paths the renderer emits', () => {
    both(['items', 2], 'items.2', true);                 // list item (primitive)
    both(['items', 0, 't'], 'items.0.t', true);          // agenda item sub-field
    both(['items', 5, 'n'], 'items.5.n', true);
    both(['kpis', 1, 'label'], 'kpis.1.label', true);
    both(['kpis', 3, 'val'], 'kpis.3.val', true);
    both(['stats', 0, 'lbl'], 'stats.0.lbl', true);
    both(['columns', 2], 'columns.2', true);             // table header
    both(['rows', 1, 4], 'rows.1.4', true);              // table cell (row.col)
  });

  it('rejects unknown roots, unknown leaves, and non-index segments', () => {
    both(['headline'], 'headline', false);               // not a formattable field
    both(['items', 0, 'x'], 'items.0.x', false);         // unknown agenda sub-field
    both(['kpis', 0, 'lbl'], 'kpis.0.lbl', false);       // lbl is a stat leaf, not kpi
    both(['bogus', 0, 't'], 'bogus.0.t', false);         // unknown collection
    both(['stats', 0], 'stats.0', false);                // stats items aren't primitives — need a leaf
    expect(isFormattableKey('items.x.t')).toBe(false);   // non-numeric index
    expect(isFormattableKey('rows.1.x')).toBe(false);    // non-numeric column (key side)
    expect(isFormattablePath(['rows', 1, 'x'])).toBe(false); // and the path side: a cell's column must be a real number
    expect(isFormattablePath(['items', '2'])).toBe(false); // a path index must be a number, not a string
    expect(isFormattablePath(['items', 0, 't', 'x'])).toBe(false); // too deep — no field that deep
    expect(isFormattableKey('items.0.t.x')).toBe(false);
  });

  it('rejects prototype-chain collection names without throwing', () => {
    // A stored fmt key is untrusted (JSON.parse makes "__proto__.0.t" an own
    // enumerable key the gate iterates). Collection names that resolve up
    // ITEM_FIELDS' prototype chain (`__proto__`→Object.prototype,
    // `constructor`→Object, `toString`/`hasOwnProperty`→functions) are not
    // arrays, so an unguarded `ITEM_FIELDS[coll].includes` THROWS instead of
    // rejecting — silently passing the gate's try/catch boundary as "applied".
    for (const proto of ['__proto__', 'constructor', 'toString', 'hasOwnProperty']) {
      both([proto, 0, 't'], `${proto}.0.t`, false);
    }
  });
});

describe('isFmtRecord', () => {
  it('accepts a valid record (bold/italic/underline/colour + positive fontSize)', () => {
    expect(isFmtRecord({ bold: true, italic: false, underline: true, fontSize: 32, color: '#08f' })).toBe(true);
  });
  it('rejects a non-positive fontSize — ≤0 renders invisibly on the canvas and breaks the export (negative/zero pt)', () => {
    expect(isFmtRecord({ fontSize: 0 })).toBe(false);
    expect(isFmtRecord({ fontSize: -12 })).toBe(false);
    expect(isFmtRecord({ fontSize: NaN })).toBe(false);
  });
  it('rejects an unknown key or a mistyped value', () => {
    expect(isFmtRecord({ weight: 700 })).toBe(false);
    expect(isFmtRecord({ bold: 'yes' })).toBe(false);
  });
});

describe('fmtKey', () => {
  it('joins a single-segment path', () => {
    expect(fmtKey(['title'])).toBe('title');
  });
  it('joins a nested path with dots', () => {
    expect(fmtKey(['items', 2, 't'])).toBe('items.2.t');
  });
});

describe('fmtStyle', () => {
  it('returns an empty object for no formatting', () => {
    expect(fmtStyle(undefined)).toEqual({});
    expect(fmtStyle({})).toEqual({});
  });
  it('maps bold to fontWeight 700, and omits it when false', () => {
    expect(fmtStyle({ bold: true })).toEqual({ fontWeight: 700 });
    expect(fmtStyle({ bold: false })).toEqual({}); // false ⇒ no override, keep template baseline
  });
  it('maps italic and underline only when set', () => {
    expect(fmtStyle({ italic: true })).toEqual({ fontStyle: 'italic' });
    expect(fmtStyle({ underline: true })).toEqual({ textDecoration: 'underline' });
  });
  it('passes fontSize and color through', () => {
    expect(fmtStyle({ fontSize: 64 })).toEqual({ fontSize: 64 });
    expect(fmtStyle({ color: '#ff0000' })).toEqual({ color: '#ff0000' });
  });
  it('merges every set property', () => {
    expect(fmtStyle({ bold: true, italic: true, underline: true, fontSize: 32, color: '#08f' }))
      .toEqual({ fontWeight: 700, fontStyle: 'italic', textDecoration: 'underline', fontSize: 32, color: '#08f' });
  });
});

// When a per-item collection is reordered or an item is deleted, the index-keyed
// fmt must follow its item. `newOrder[newIndex] = oldIndex`; an old index missing
// from newOrder was deleted (its fmt is dropped). Keeps formatting aligned without
// stable item ids — the slide-patch merge replaces `fmt` wholesale, so the editor
// sends the remapped map alongside the reordered collection.
describe('remapCollectionFmt', () => {
  it('returns a falsy fmt unchanged (nothing to remap)', () => {
    expect(remapCollectionFmt(undefined, 'items', [0])).toBeUndefined();
    expect(remapCollectionFmt(null, 'items', [])).toBeNull();
  });

  it('drops a deleted item’s keys and shifts later items down', () => {
    // 3 agenda items, delete index 1 → old 0 and 2 survive (new positions 0 and 1)
    const fmt = {
      'items.0.t': { bold: true },
      'items.1.t': { italic: true },   // deleted
      'items.2.n': { underline: true },
      title: { bold: true },           // top-level — untouched
    };
    expect(remapCollectionFmt(fmt, 'items', [0, 2])).toEqual({
      'items.0.t': { bold: true },
      'items.1.n': { underline: true }, // old 2 → new 1
      title: { bold: true },
    });
  });

  it('remaps an arbitrary reorder for both object-leaf and primitive item keys', () => {
    const fmt = { 'items.0.t': { bold: true }, 'items.1': { italic: true } };
    expect(remapCollectionFmt(fmt, 'items', [1, 0])).toEqual({
      'items.1.t': { bold: true },  // old 0 → new 1
      'items.0': { italic: true },  // old 1 → new 0 (list primitive, no leaf)
    });
  });

  it('only rewrites the named collection — other collections and fields are preserved', () => {
    const fmt = { 'items.0.t': { bold: true }, 'kpis.0.val': { color: '#08f' }, subtitle: { italic: true } };
    // remap kpis with a swap; items.* and subtitle must be left exactly as-is
    expect(remapCollectionFmt(fmt, 'kpis', [0])).toEqual(fmt);
  });

  it('drops entries with a malformed value or an unformattable key (keeps the output gate-valid)', () => {
    // The gate rejects the WHOLE fmt map if any entry has an unformattable key or
    // a non-record value, so a hand-edited deck's junk must not ride along in the
    // remap — else a later item delete/reorder silently drops all formatting.
    const fmt = {
      'items.0.t': { bold: true },        // valid surviving item → remapped
      'items.2.t': 'oops',                // malformed value on a survivor → dropped
      'items.0.bogus': { italic: true },  // unformattable leaf → dropped
      'items.2.n': { fontSize: 12 },      // valid survivor → remapped
    };
    expect(remapCollectionFmt(fmt, 'items', [0, 2])).toEqual({
      'items.0.t': { bold: true },  // old 0 → new 0
      'items.1.n': { fontSize: 12 }, // old 2 → new 1
    });
  });
});

// Table fmt is 2D — `columns.C` (header) and `rows.R.C` (cell). A row op remaps R
// (identity colOrder), a column op remaps C and `columns.C` (identity rowOrder).
// `rowOrder[newRow] = oldRow`, `colOrder[newCol] = oldCol`; an index absent from
// its order was deleted (its keys drop).
describe('remapTableFmt', () => {
  it('returns a falsy fmt unchanged, and leaves non-table keys alone', () => {
    expect(remapTableFmt(undefined, [], [])).toBeUndefined();
    expect(remapTableFmt({ title: { bold: true } }, [0], [0])).toEqual({ title: { bold: true } });
  });

  it('remaps row indices on a row delete (columns untouched)', () => {
    const fmt = { 'rows.0.1': { bold: true }, 'rows.1.0': { italic: true }, 'rows.2.1': { underline: true }, 'columns.0': { bold: true } };
    // delete row 1 of 3 (2 columns): rowOrder keeps 0 and 2, colOrder is identity
    expect(remapTableFmt(fmt, [0, 2], [0, 1])).toEqual({
      'rows.0.1': { bold: true },      // row 0 stays
      'rows.1.1': { underline: true }, // old row 2 → row 1
      'columns.0': { bold: true },     // a row delete doesn't touch columns
    });
  });

  it('remaps cell + header column indices on a column delete', () => {
    const fmt = { 'columns.1': { bold: true }, 'columns.2': { italic: true }, 'rows.0.1': { bold: true }, 'rows.0.2': { underline: true }, 'rows.1.0': { italic: true } };
    // delete column 1 of 3 (2 rows): colOrder keeps 0 and 2, rowOrder is identity
    expect(remapTableFmt(fmt, [0, 1], [0, 2])).toEqual({
      'columns.1': { italic: true },   // old columns.2 → columns.1
      'rows.0.1': { underline: true }, // old rows.0.2 → rows.0.1
      'rows.1.0': { italic: true },    // column 0 stays
    });
  });

  it('drops a malformed table key (neither "repairs" it nor lets it poison the gate)', () => {
    // A pre-existing invalid key (extra segment, or a non-index part) does not
    // render. It must NOT be stripped to a valid columns.0 / rows.0.1 (that would
    // resurrect stale formatting), and it must NOT ride along in the output either:
    // the gate's isFmtMap rejects the WHOLE fmt field if any key is unformattable,
    // which would drop the valid remap with it. So drop the malformed keys; keep
    // valid table keys remapped and valid non-table keys (e.g. a top-level field).
    const fmt = {
      'columns.0.extra': { bold: true }, 'rows.0.1.extra': { italic: true }, 'columns.x': { underline: true },
      title: { italic: true }, 'columns.1': { color: '#f00' },
    };
    expect(remapTableFmt(fmt, [0], [0, 1])).toEqual({ title: { italic: true }, 'columns.1': { color: '#f00' } });
  });

  it('drops a fmt entry whose value is not a valid formatting record', () => {
    // A valid key can still hold a malformed value (a non-object, a wrong-typed or
    // unknown prop) in a hand-edited deck. The gate's isFmtMap rejects the whole
    // map on any such value, so the remap must drop these entries too — otherwise
    // a row/column delete drops all the valid (remapped) formatting with them.
    const fmt = {
      'rows.0.1': 'bad',              // not an object
      'rows.1.0': { fontSize: 'big' }, // known prop, wrong type
      'columns.1': { weird: 1 },       // unknown prop
      'columns.0': { bold: true },     // valid → survives
    };
    expect(remapTableFmt(fmt, [0, 1], [0, 1])).toEqual({ 'columns.0': { bold: true } });
  });
});

it('fmtStyle ignores a format that is not an object (a string has a `bold` method)', () => {
  expect(fmtStyle('bold')).toEqual({});
});

describe('formatting part of a field (runs)', () => {
  const runs = [{ text: 'Big ' }, { text: 'news', color: '#ff0000' }];

  it('is part of a formatting record, with the field\'s own five properties', () => {
    expect(isFmtRecord({ bold: true, runs })).toBe(true);
    expect(isFmtRecord({ runs: [{ text: 'a', bold: false, italic: true, underline: true, fontSize: 12, color: '#fff' }] })).toBe(true);
    for (const bad of [[], 'x', [{}], [{ text: 1 }], [{ text: 'a', highlight: '#ff0000' }], [{ text: 'a', color: 'red' }], [{ text: 'a', fontSize: 0 }], [null]]) {
      expect(isFmtRecord({ runs: bad })).toBe(false);
    }
  });

  it('counts only while it spells the words the field shows', () => {
    expect(fmtRuns({ runs }, 'Big news')).toBe(runs);
    expect(fmtRuns({ runs: [{ text: '42', bold: true }] }, 42)).toEqual([{ text: '42', bold: true }]);
    expect(fmtRuns({ runs }, 'Other news')).toBeUndefined();
    for (const record of [undefined, 'bold', { bold: true }, { runs: 'x' }, { runs: [{ text: 'Big news', size: 3 }] }]) expect(fmtRuns(record, 'Big news')).toBeUndefined();
    expect(fmtRuns({ runs: [{ text: '' }] }, undefined)).toEqual([{ text: '' }]);
  });

  it('is kept joined up, and not at all when nothing in it is formatted', () => {
    expect(withFmtRuns({ bold: true, runs }, [{ text: 'a' }, { text: 'b' }])).toEqual({ bold: true });
    expect(withFmtRuns(undefined, [{ text: 'a', bold: true }, { text: 'b', bold: true }])).toEqual({ runs: [{ text: 'ab', bold: true }] });
  });

  it('gives way to what is set for the whole field', () => {
    const fmt = { title: { bold: true, runs }, body: { italic: true } };
    expect(setFieldFmt(fmt, 'title', 'italic', true)).toEqual({ title: { bold: true, italic: true, runs }, body: { italic: true } });
    expect(setFieldFmt(fmt, 'title', 'color', '#00ff00')).toEqual({ title: { bold: true, color: '#00ff00' }, body: { italic: true } });
    expect(setFieldFmt(undefined, 'title', 'bold', true)).toEqual({ title: { bold: true } });
  });

  it('follows an edit of the words it formats', () => {
    const slide = { title: 'Big news', items: [{ t: 'One two' }], fmt: { title: { runs }, 'items.0.t': { runs: [{ text: 'One ' }, { text: 'two', bold: true }] } } };
    expect(retypeFmt(slide, { title: 'Big good news' }).fmt.title.runs).toEqual([{ text: 'Big good ' }, { text: 'news', color: '#ff0000' }]);
    const items = retypeFmt(slide, { items: [{ t: 'One twos' }] });
    expect(items.fmt['items.0.t'].runs.at(-1)).toEqual({ text: 'twos', bold: true });
    expect(items.fmt.title).toBe(slide.fmt.title);
    // A line typed in a field is part of its words.
    const lines = retypeFmt(slide, { title: 'Big\nold news' });
    expect(fmtRuns(lines.fmt.title, 'Big\nold news').at(-1)).toEqual({ text: 'news', color: '#ff0000' });
    // A number is words too, 0 as well.
    const cell = { rows: [['x', 0]], fmt: { 'rows.0.1': { runs: [{ text: '0', bold: true }] } } };
    expect(retypeFmt(cell, { rows: [['x', '05']] }).fmt['rows.0.1'].runs).toEqual([{ text: '05', bold: true }]);
    // The gate refuses a whole map for one bad entry, so none goes back to it.
    const junk = retypeFmt({ ...slide, fmt: { ...slide.fmt, body: { align: 'left' }, nowhere: { bold: true } } }, { title: 'Big good news' });
    expect(Object.keys(junk.fmt)).toEqual(['title', 'items.0.t']);
    // Words that take the formatted ones away take the formatting with them.
    expect(retypeFmt(slide, { title: 'Big ' })).toEqual({ title: 'Big ', fmt: { 'items.0.t': slide.fmt['items.0.t'] } });
  });

  it('is left alone by a patch that does not touch it, brings its own, or finds it stale', () => {
    const slide = { title: 'Big news', fmt: { title: { runs } } };
    for (const patch of [{ body: 'x' }, { title: 'Big news' }, { title: 'New', fmt: {} }, { title: 7 }, null]) expect(retypeFmt(slide, patch)).toBe(patch);
    const stale = { title: 'Else', fmt: { title: { runs } } }, patch = { title: 'Elsewhere' };
    expect(retypeFmt(stale, patch)).toBe(patch);
    expect(retypeFmt({ title: 'x' }, patch)).toBe(patch);
    // A field that shows a word of the deck's or the layout's in place of none of its own.
    expect(retypeFmt({ fmt: { title: { runs } } }, { title: 'Big news!' }, 'Big news').fmt.title.runs.at(-1).text).toBe('news!');
    const emptied = { title: 'Fresh' };
    expect(retypeFmt({ title: '', fmt: { title: { runs } } }, emptied, '')).toBe(emptied);
  });

  it('spells what the field shows: nothing for true or false, as the page has it', () => {
    expect(fmtRuns({ runs: [{ text: 'false', bold: true }] }, false)).toBeUndefined();
    expect(fmtRuns({ runs: [{ text: '0', bold: true }] }, 0)).toEqual([{ text: '0', bold: true }]);
  });

  it('follows the edits made in the field one by one, where it is given the runs they left', () => {
    const slide = { title: 'A B C', fmt: { title: { runs: [{ text: 'A', color: '#ff0000' }, { text: ' B ' }, { text: 'C', color: '#0000ff' }] } } };
    const typed = [{ text: 'A!', color: '#ff0000' }, { text: ' B ' }, { text: 'C!', color: '#0000ff' }];
    expect(retypeFmt(slide, { title: 'A! B C!' }, 'A B C', typed).fmt.title.runs).toEqual(typed);
    // Runs that spell something else are not its.
    expect(retypeFmt(slide, { title: 'A! B C' }, 'A B C', typed).fmt.title.runs[0]).toEqual({ text: 'A!', color: '#ff0000' });
  });

  it('does not keep the old words once somebody writes others without knowing of the runs', () => {
    const before = { title: 'Secret plan', items: [{ t: 'One' }, { t: 'Two' }], fmt: { title: { italic: true, runs: [{ text: 'Secret ' }, { text: 'plan', bold: true }] }, 'items.1.t': { runs: [{ text: 'Two', bold: true }] } } };
    expect(retireRuns(before, { ...before, title: 'Plan' }).fmt).toEqual({ title: { italic: true }, 'items.1.t': before.fmt['items.1.t'] });
    expect(retireRuns(before, { ...before, items: [{ t: 'One' }] }).fmt).toEqual({ title: before.fmt.title });
    // The same words, runs that spell the new ones, and a field that shows the layout's words in place of none: as they are.
    for (const after of [{ ...before, body: 'x' }, { ...before, title: 'New', fmt: { title: { runs: [{ text: 'New', bold: true }] } } }]) expect(retireRuns(before, after)).toBe(after);
    const shows = { fmt: { title: { runs: [{ text: 'Untitled', bold: true }] } } };
    expect(retireRuns(shows, { ...shows, body: 'x' }).fmt).toBe(shows.fmt);
    // An undo brings back runs of the words shown in place of none; one who empties a field without knowing of its runs does not.
    const back = { fmt: { title: { runs: [{ text: 'De', bold: true }, { text: 'ck' }] } } };
    expect(retireRuns({ title: 'Decks', fmt: { title: { runs: [{ text: 'De', bold: true }, { text: 'cks' }] } } }, back)).toBe(back);
    expect(retireRuns(before, { ...before, title: '' }).fmt.title).toEqual({ italic: true });
    expect(retireRuns({}, { title: 'x', fmt: 'junk' }).fmt).toBe('junk');
    expect(retireRuns({}, { title: 'x', fmt: { title: null } }).fmt).toEqual({ title: null });
  });
});

describe('typing in a field as it is drawn', () => {
  const red = { color: '#ff0000' };
  const slide = { id: 's', title: 'Big  news', items: [{ t: 'One' }, { t: 'Two' }], fmt: { title: { italic: true, runs: [{ text: 'Big  ' }, { text: 'news', ...red }] }, body: { bold: true } } };
  const typed = (s, open, runs, formatted = false) => typedFieldPatch(s, { ...open, typed: [{ runs }], formatted });

  it('opens with the words as they are shown, formatted as they are', () => {
    expect(openField(slide, { path: ['title'], words: 'Big news' })).toMatchObject({ path: ['title'], initial: 'Big news', record: { italic: true }, paragraphs: [{ runs: [{ text: 'Big ' }, { text: 'news', ...red }] }] });
    expect(openField(slide, { path: ['items', 0, 't'], words: 'One' })).toMatchObject({ initial: 'One', record: {}, paragraphs: [{ runs: [{ text: 'One' }] }] });
    expect(openField(slide, { path: ['subtitle'], words: '' }).paragraphs).toEqual([{ runs: [{ text: '' }] }]);
    // A field with words of the template's after it has all of its formatting in its runs.
    expect(openField(slide, { path: ['title'], words: 'Big news', closed: true })).toMatchObject({ record: {}, paragraphs: [{ runs: [{ text: 'Big ', italic: true }, { text: 'news', italic: true, ...red }] }] });
  });

  it('shows the slide with what is typed in it', () => {
    const open = openField(slide, { path: ['items', 1, 't'], words: 'Two' });
    const shown = fieldSlide(slide, open, [{ runs: [{ text: 'Two' }, { text: '!', bold: true }] }]);
    expect(shown.items).toEqual([{ t: 'One' }, { t: 'Two!' }]);
    expect(shown.fmt).toEqual({ ...slide.fmt, 'items.1.t': { runs: [{ text: 'Two' }, { text: '!', bold: true }] } });
    expect(fieldSlide(slide, open, [{ runs: [{ text: 'Plain' }] }]).fmt).toEqual(slide.fmt);
  });

  it('writes the words and the formatting that changed, and nothing where neither did', () => {
    const open = openField(slide, { path: ['title'], words: 'Big news' });
    expect(typed(slide, open, open.paragraphs[0].runs)).toBeNull();
    expect(typed(slide, open, [{ text: 'Big ' }, { text: 'news!', ...red }])).toEqual({ title: 'Big news!', fmt: { title: { italic: true, runs: [{ text: 'Big ' }, { text: 'news!', ...red }] }, body: { bold: true } } });
    const item = openField(slide, { path: ['items', 0, 't'], words: 'One' });
    expect(typed(slide, item, [{ text: 'Uno' }])).toEqual({ items: [{ t: 'Uno' }, { t: 'Two' }] });
  });

  it('writes the words of runs that were only formatted, unless the field has none of its own', () => {
    const open = openField(slide, { path: ['title'], words: 'Big news' });
    expect(typed(slide, open, [{ text: 'Big ', bold: true }, { text: 'news', ...red }], true)).toMatchObject({ title: 'Big news' });
    const none = openField({ id: 's' }, { path: ['title'], words: 'Untitled' });
    expect(typed({ id: 's' }, none, [{ text: 'Un', bold: true }, { text: 'titled' }], true)).toEqual({ fmt: { title: { runs: [{ text: 'Un', bold: true }, { text: 'titled' }] } } });
  });

  it('has formatting that all of the words have as the field\'s own', () => {
    const open = openField(slide, { path: ['title'], words: 'Big news' });
    expect(typed(slide, open, [{ text: 'Big ', bold: true, fontSize: 40 }, { text: 'news', bold: true, ...red }], true).fmt.title)
      .toEqual({ italic: true, bold: true, runs: [{ text: 'Big ', fontSize: 40 }, { text: 'news', ...red }] });
    expect(typed(slide, open, [{ text: 'Big news', italic: false, ...red }], true).fmt.title).toEqual(red);
    // Bold taken off is said by the runs: the layout itself may set the field bold.
    expect(typed(slide, open, [{ text: 'Big news', bold: false }], true).fmt.title).toEqual({ italic: true, runs: [{ text: 'Big news', bold: false }] });
  });

  it('leaves no runs in an emptied field', () => {
    const open = openField(slide, { path: ['title'], words: 'Big news' });
    expect(typed(slide, open, [{ text: '', ...red }])).toEqual({ title: '', fmt: { title: { italic: true }, body: { bold: true } } });
    const only = { title: 'x', fmt: { title: { runs: [{ text: 'x', ...red }] } } };
    expect(typed(only, openField(only, { path: ['title'], words: 'x' }), [{ text: '', ...red }])).toEqual({ title: '', fmt: {} });
  });

  it('keeps formatting that changed meanwhile, unless it was changed here too', () => {
    const open = openField(slide, { path: ['title'], words: 'Big news' });
    const now = { ...slide, title: 'Big news', fmt: { title: { runs: [{ text: 'Big', bold: true }, { text: ' news' }] } } };
    expect(typed(now, open, [{ text: 'Big ' }, { text: 'news!', ...red }]).fmt.title.runs).toEqual([{ text: 'Big', bold: true }, { text: ' news!' }]);
    expect(typed(now, open, [{ text: 'Big ' }, { text: 'news!', ...red }], true).fmt.title).toEqual({ italic: true, runs: [{ text: 'Big ' }, { text: 'news!', ...red }] });
  });

  it('writes nothing to a slide whose field is not where it was', () => {
    const open = openField(slide, { path: ['items', 1, 't'], words: 'Two' });
    for (const now of [{ ...slide, items: [{ t: 'New' }, ...slide.items] }, { ...slide, items: undefined }, { ...slide, layout: 'list' }]) {
      expect(typed(now, open, [{ text: 'Two!' }])).toBeNull();
    }
  });

  describe('in a chart\'s or a roadmap\'s label', () => {
    const typeIn = (s, path, words, text, now = s) => typed(now, openField(s, { path, words }), [{ text }]);

    it('writes all of what is drawn, the defaults of a slide with none too', () => {
      expect(typeIn({ id: 's', layout: 'chart' }, ['chart', 'categories', 1], 'Q2', 'Spring')).toEqual({ chart: { categories: ['Q1', 'Spring', 'Q3', 'Q4'], series: [{ name: 'Coverage', values: [112, 131, 149, 184] }] } });
      const chart = { categories: ['a'], series: [{ name: 'A', values: [1] }] };
      expect(typeIn({ layout: 'chart', chart }, ['chart', 'series', 0, 'name'], 'A', 'B')).toEqual({ chart: { ...chart, series: [{ name: 'B', values: [1] }] } });
      const slide = { layout: 'roadmap' }, patch = typeIn(slide, ['lanes', 1, 'name'], 'Growth', 'Sales');
      expect(patch).toEqual(renameLane(slide, 1, 'Sales'));
      expect(typeIn(slide, ['months', 0], 'Jul', 'July')).toEqual(renameMonth(slide, 0, 'July'));
      expect(typeIn(slide, ['lanes', 0, 'items', 1, 'lbl'], 'Audit v2', 'Audit')).toEqual(relabelMilestone(slide, 0, 1, 'Audit'));
      expect(typeIn(slide, ['months', 0], 'Jul', 'Jul')).toBeNull();
    });

    it('writes no formatting, which a label has none of', () => {
      const slide = { layout: 'roadmap', fmt: { title: { bold: true } } }, open = openField(slide, { path: ['months', 0], words: 'Jul' });
      expect(open.plain).toBe(true);
      expect(openField(slide, { path: ['title'], words: 'T' }).plain).toBe(false);
      expect(typed(slide, open, [{ text: 'July', bold: true }], true)).not.toHaveProperty('fmt');
      expect(fieldSlide(slide, open, [{ runs: [{ text: 'July', bold: true }] }]).fmt).toEqual(slide.fmt);
    });

    it('shows the label as it is typed, among the others', () => {
      const slide = { layout: 'roadmap' }, open = openField(slide, { path: ['months', 0], words: 'Jul' });
      const drawn = fieldSlide(slide, open, [{ runs: [{ text: 'July' }] }]);
      expect(drawn.months.slice(0, 2)).toEqual(['July', 'Aug']);
      expect(drawn.lanes).toHaveLength(4);
      expect(drawn.todayIndex).toBe(3.5);
    });

    it('is dropped when another lane has taken the place of its own', () => {
      const lane = (name, lbl) => ({ name, items: [{ t: 0, d: 2, lbl, state: 'done' }] }), path = ['lanes', 0, 'items', 0, 'lbl'];
      const roadmap = (...lanes) => ({ layout: 'roadmap', lanes }), was = roadmap(lane('A', 'One'), lane('B', 'Two'));
      expect(typeIn(was, path, 'One', 'x', roadmap(lane('B', 'Two'), lane('A', 'One')))).toBeNull();
      // Its own lane may have changed.
      expect(typeIn(was, path, 'One', 'x', roadmap(lane('A2', 'One'), lane('B', 'Two'))).lanes[0]).toEqual(lane('A2', 'x'));
      const bare = roadmap(lane('', 'One')), later = roadmap({ name: '', items: [{ ...lane('', 'One').items[0], d: 3 }] });
      expect(typeIn(bare, path, 'One', 'x', later).lanes[0].items[0]).toMatchObject({ d: 3, lbl: 'x' });
    });
    it('writes nothing once another one is in its place', () => {
      const chart = (...categories) => ({ layout: 'chart', chart: { categories, series: [{ name: 'A', values: [1, 2] }] } });
      expect(typeIn(chart('a', 'b'), ['chart', 'categories', 0], 'a', 'x', chart('b', 'a'))).toBeNull();
      expect(typeIn(chart('a', 'b'), ['chart', 'categories', 0], 'a', 'x', chart('a', 'b', 'c'))).toBeNull();
      expect(typeIn(chart('a', 'b'), ['chart', 'categories', 0], 'a', 'x', chart('a', 'z')).chart.categories).toEqual(['x', 'z']);
      const lane = (...items) => ({ layout: 'roadmap', lanes: [{ name: 'L', items }] });
      const [one, two] = [{ t: 0, d: 2, lbl: 'One', state: 'done' }, { t: 4, d: 1, lbl: 'Two', state: 'planned' }], path = ['lanes', 0, 'items', 0, 'lbl'];
      expect(typeIn(lane(one, two), path, 'One', 'x', lane(two, one))).toBeNull();
      expect(typeIn(lane(one, two), path, 'One', 'x', lane({ ...one, t: 1 }, two)).lanes[0].items[0]).toEqual({ ...one, t: 1, lbl: 'x' });
      expect(typeIn(lane(one, two), path, 'One', 'x', { layout: 'chart' })).toBeNull();
    });
  });

  it('tells an item from another with the same words in the field', () => {
    const [one, two] = [{ n: '1', t: 'First', d: 'same' }, { n: '2', t: 'Second', d: 'same' }], agenda = { layout: 'agenda', items: [one, two] };
    const open = openField(agenda, { path: ['items', 0, 'd'], words: 'same' });
    const into = (...items) => typed({ ...agenda, items }, open, [{ text: 'mine' }])?.items ?? null;
    expect(into(two, one)).toBeNull();
    expect(into(two, { n: '3', t: 'Third', d: 'new' })).toBeNull(); // the first deleted, one added
    expect(into({ ...one, t: 'Uno' }, two)).toEqual([{ n: '1', t: 'Uno', d: 'mine' }, two]);
    expect(into({ n: '01', t: 'Uno', d: 'same' }, two)).toEqual([{ n: '01', t: 'Uno', d: 'mine' }, two]);
    expect(into({ ...one, d: 'other' }, { ...two, t: 'Dos' })).toEqual([{ ...one, d: 'mine' }, { ...two, t: 'Dos' }]);
    // Which of two that are alike it is makes no difference.
    const twins = { layout: 'agenda', items: [one, { ...one }] };
    expect(typed({ ...twins, items: [{ ...one, t: 'Uno' }, { ...one, n: '2' }] }, openField(twins, { path: ['items', 0, 'd'], words: 'same' }), [{ text: 'mine' }]).items[0]).toEqual({ n: '1', t: 'Uno', d: 'mine' });
    // An empty field is filled in, whatever is beside it now.
    const blank = { layout: 'agenda', items: [{ n: '1', t: '' }] };
    expect(typed({ ...blank, items: [{ n: '01', t: '' }] }, openField(blank, { path: ['items', 0, 't'], words: '' }), [{ text: 'mine' }]).items[0]).toEqual({ n: '01', t: 'mine' });
  });

  it('leaves a colour that is not drawn out of the runs of a closed field', () => {
    const thanks = { layout: 'thanks', title: 'Thanks all', fmt: { title: { color: 'red', bold: true } } };
    const open = openField(thanks, { path: ['title'], words: 'Thanks all', closed: true });
    expect(open.paragraphs[0].runs).toEqual([{ text: 'Thanks all', bold: true }]);
    const { fmt } = typed(thanks, open, [{ text: 'Thanks ', bold: true }, { text: 'all', bold: true, color: '#0000ff' }], true);
    expect(isFmtRecord(fmt.title)).toBe(true);
  });

  it('writes nothing where another item has taken the place, and to the same one that was changed beside it', () => {
    const open = openField(slide, { path: ['items', 0, 't'], words: 'One' });
    expect(typed({ ...slide, items: [slide.items[1], slide.items[0]] }, open, [{ text: 'One!' }])).toBeNull();
    const agenda = { ...slide, items: [{ n: '1', t: 'One' }, { n: '2', t: 'Two' }] }, item = openField(agenda, { path: ['items', 0, 't'], words: 'One' });
    expect(typed({ ...agenda, items: [{ n: '1', t: 'Uno' }, agenda.items[1]] }, item, [{ text: 'One!' }]).items[0]).toEqual({ n: '1', t: 'One!' });
    expect(typed({ ...agenda, items: [{ n: '01', t: 'One' }, agenda.items[1]] }, item, [{ text: 'One!' }]).items[0]).toEqual({ n: '01', t: 'One!' });
    const table = { rows: [['a', 'b'], ['c', 'd']] }, cell = openField(table, { path: ['rows', 0, 1], words: 'b' });
    expect(typed({ rows: [table.rows[1], table.rows[0]] }, cell, [{ text: 'x' }])).toBeNull();
    expect(typed({ rows: [['a', 'z'], ['c', 'd']] }, cell, [{ text: 'x' }]).rows[0]).toEqual(['a', 'x']);
    const list = { layout: 'list', items: ['a', 'b'] };
    expect(typed({ ...list, items: ['b', 'a'] }, openField(list, { path: ['items', 0], words: 'a' }), [{ text: 'x' }])).toBeNull();
  });
});
