const LEAVES = { n: 'number', t: 'title', d: 'description', lbl: 'label', val: 'value' };

/** What a screen reader is told a template's field is: 'Title', 'Items 2 description', 'Row 1, column 2'. */
export function fieldName([root, index, leaf]) {
  if (root === 'rows') return `Row ${index + 1}, column ${leaf + 1}`;
  if (root === 'columns') return `Column ${index + 1} heading`;
  return [root[0].toUpperCase() + root.slice(1), index != null && index + 1, LEAVES[leaf] ?? leaf].filter(Boolean).join(' ');
}
