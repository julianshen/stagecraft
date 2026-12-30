const LEAVES = { n: 'number', t: 'title', d: 'description', lbl: 'label', val: 'value' };

// …and the labels of a chart and a roadmap.
const LABELS = {
  chart: ([list, i]) => (list === 'series' ? `Series ${i + 1} name` : `Category ${i + 1}`),
  months: ([i]) => `Month ${i + 1}`,
  lanes: ([lane, , item]) => (item == null ? `Lane ${lane + 1} name` : `Lane ${lane + 1}, item ${item + 1}`),
};

/** What a screen reader is told a template's field is: 'Title', 'Items 2 description', 'Row 1, column 2'. */
export function fieldName([root, ...rest]) {
  if (LABELS[root]) return LABELS[root](rest);
  const [index, leaf] = rest;
  if (root === 'rows') return `Row ${index + 1}, column ${leaf + 1}`;
  if (root === 'columns') return `Column ${index + 1} heading`;
  return [root[0].toUpperCase() + root.slice(1), index != null && index + 1, LEAVES[leaf] ?? leaf].filter(Boolean).join(' ');
}
