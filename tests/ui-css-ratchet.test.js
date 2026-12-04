// The next dead-rule sweep should fail this test, not need a human (UI-SHADCN PR-8, S2).
//
// What this catches: class selectors that are **hyphenated or otherwise distinctive** in name and that no
// non-test source under `packages/` or `apps/` mentions at all. That is the shape a dead rule takes when a
// component is deleted or renamed — `slide-scale`, `conn-row`, `usage-fill`.
//
// What it does NOT catch, by design of its matcher: a single common word (`comment`, `pill`, `name`, `at`,
// `more`, `active`). The match is a whole-word search in the raw text, so English prose in a comment — "done",
// "current", "dark" — satisfies it. Those rules still need a human to look, and a stricter matcher (className
// strings, template literals and `cn()` arguments only) is a recorded follow-up, not something this test
// pretends to do.
//
// Dynamic names are the one honest exception, listed by prefix and reviewed when that list grows.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import postcss from 'postcss';
import { describe, expect, it } from 'vitest';

const ROOT = path.resolve(__dirname, '..');
const SHEETS = ['packages/react/src/styles/main.css', 'packages/react/src/styles/slides.css'];
// Classes the app is scoped by, not styled by: they identify a root, so no className needs to say them.
const SCOPE = new Set(['stagecraft-editor', 'stagecraft-presentation', 'app']);
// Prefixes assembled at runtime. Exactly one is needed today: `Toaster` builds `toast-${tone}`, so the four
// toast rules are the only classes with no literal in any source. A second case below fails if a prefix here
// stops exempting anything, so this list cannot quietly become a place to hide dead classes — `slide-` alone
// would have let `slide-mini-scale` and `slide-scale` through.
const DYNAMIC_PREFIXES = ['toast-'];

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

const literal = name => new RegExp(`(^|[^\\w-])${name}([^\\w-]|$)`).test(haystack);
const referenced = name => literal(name) || DYNAMIC_PREFIXES.some(prefix => name.startsWith(prefix));

const selectorsOf = file => {
  const classes = new Set();
  postcss.parse(readFileSync(path.join(ROOT, file), 'utf8')).walkRules(rule => {
    for (const match of rule.selector.matchAll(/\.([a-zA-Z_][\w-]*)/g)) if (!SCOPE.has(match[1])) classes.add(match[1]);
  });
  return [...classes];
};

describe('the dynamic-prefix allowlist', () => {
  it.each(DYNAMIC_PREFIXES)('%s still exempts a class that needs it', prefix => {
    const exempted = SHEETS.flatMap(selectorsOf).filter(name => name.startsWith(prefix) && !literal(name));
    expect(exempted, `${prefix} no longer exempts anything — remove it from DYNAMIC_PREFIXES`).not.toEqual([]);
  });
});

describe('class selectors in the shipped sheets', () => {
  it.each(SHEETS)('%s: every class is referenced by a source file', file => {
    const orphans = selectorsOf(file).filter(name => !referenced(name));
    expect(orphans, `unreferenced classes in ${file} — delete the rule or add the source that uses it`).toEqual([]);
  });
});
