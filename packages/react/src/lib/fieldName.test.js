import { expect, it } from 'vitest';
import { fieldName } from './fieldName.js';

it.each([
  [['title'], 'Title'], [['items', 1], 'Items 2'], [['items', 0, 'd'], 'Items 1 description'], [['kpis', 2, 'delta'], 'Kpis 3 delta'],
  [['rows', 0, 1], 'Row 1, column 2'], [['columns', 0], 'Column 1 heading'],
])('names %j', (path, name) => { expect(fieldName(path)).toBe(name); });
