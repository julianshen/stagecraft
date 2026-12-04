// The next dead-rule sweep should fail this test, not need a human (UI-SHADCN PR-8, S2).
//
// Every class selector in the shipped chrome sheets must be mentioned by a non-test source under `packages/` or
// `apps/` — as a className string, a template literal, or a `cn()` argument. Dynamic names are the one honest
// exception, so they are listed here by their prefix and reviewed when that list grows.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import postcss from 'postcss';
import { describe, expect, it } from 'vitest';

const ROOT = path.resolve(__dirname, '..');
const SHEETS = ['packages/react/src/styles/main.css', 'packages/react/src/styles/slides.css'];
// Classes the app is scoped by, not styled by: they identify a root, so no className needs to say them.
const SCOPE = new Set(['stagecraft-editor', 'stagecraft-presentation', 'app']);
// Prefixes assembled at runtime (`toast-${tone}`, `deck-${id}`); each one is a review item, not a free pass.
const DYNAMIC_PREFIXES = ['toast-', 'deck-', 'slide-', 'sec-', 'el-', 'grp-', 'present-', 'ai-', 'section-', 'list-', 'text-', 'r-'];

const walk = dir => {
  const out = [];
  for (const entry of readdirSync(dir)) {
    if (['node_modules', 'dist', 'coverage', 'vendor', '.git'].includes(entry)) continue;
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) out.push(...walk(full));
    else if (/\.(js|jsx|ts|tsx|mjs|html)$/.test(entry) && !/\.(test|spec)\./.test(entry)) out.push(full);
  }
  return out;
};
const sources = ['packages', 'apps'].flatMap(dir => walk(path.join(ROOT, dir)));
const haystack = sources.map(file => readFileSync(file, 'utf8')).join('\n');

const referenced = name =>
  new RegExp(`(^|[^\\w-])${name}([^\\w-]|$)`).test(haystack) || DYNAMIC_PREFIXES.some(prefix => name.startsWith(prefix));

const selectorsOf = file => {
  const classes = new Set();
  postcss.parse(readFileSync(path.join(ROOT, file), 'utf8')).walkRules(rule => {
    for (const match of rule.selector.matchAll(/\.([a-zA-Z_][\w-]*)/g)) if (!SCOPE.has(match[1])) classes.add(match[1]);
  });
  return [...classes];
};

describe('class selectors in the shipped sheets', () => {
  it.each(SHEETS)('%s: every class is referenced by a source file', file => {
    const orphans = selectorsOf(file).filter(name => !referenced(name));
    expect(orphans, `unreferenced classes in ${file} — delete the rule or add the source that uses it`).toEqual([]);
  });
});
