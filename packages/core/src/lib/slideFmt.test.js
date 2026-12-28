import { describe, it, expect } from 'vitest';
import { fmtKey, fmtStyle, isFormattablePath, isFormattableKey, remapCollectionFmt, remapTableFmt, isFmtRecord, fmtRuns, withFmtRuns, setFieldFmt, retypeFmt } from './slideFmt.js';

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
});
