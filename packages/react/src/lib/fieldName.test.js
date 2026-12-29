import { expect, it } from 'vitest';
import { fieldName } from './fieldName.js';

it.each([
  [['title'], 'Title'], [['items', 1], 'Items 2'], [['items', 0, 'd'], 'Items 1 description'], [['kpis', 2, 'delta'], 'Kpis 3 delta'],
  [['rows', 0, 1], 'Row 1, column 2'], [['columns', 0], 'Column 1 heading'],
  [['chart', 'categories', 1], 'Category 2'], [['chart', 'series', 0, 'name'], 'Series 1 name'],
  [['months', 0], 'Month 1'], [['lanes', 1, 'name'], 'Lane 2 name'], [['lanes', 1, 'items', 0, 'lbl'], 'Lane 2, item 1'],
])('names %j', (path, name) => { expect(fieldName(path)).toBe(name); });
