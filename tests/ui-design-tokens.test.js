// `design.md`'s alias table and `ui/tokens.css` must agree (UI-SHADCN PR-8).
//
// The table documents the single source; the sheet is what ships. Both are hand-authored, so the only thing
// that keeps them honest is a comparison in **both** directions: no documented alias missing from the sheet, no
// alias in the sheet missing from the table.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import postcss from 'postcss';
import { describe, expect, it } from 'vitest';

const ROOT = path.resolve(__dirname, '..');
const design = readFileSync(path.join(ROOT, 'design.md'), 'utf8');
const tokens = readFileSync(path.join(ROOT, 'packages/react/src/ui/tokens.css'), 'utf8');

/** name → the Stagecraft token it reads, or null for a literal-valued alias. The shared block only. */
const declared = new Map();
postcss.parse(tokens).walkRules(rule => {
  const isPresentationOnly =
    rule.selector.includes('.stagecraft-presentation') && !rule.selector.includes('.stagecraft-editor');
  if (isPresentationOnly) return;
  for (const decl of rule.nodes ?? []) {
    if (decl.type !== 'decl' || !decl.prop.startsWith('--sc-')) continue;
    const token = /var\((--[a-z0-9-]+)/.exec(decl.value);
    declared.set(decl.prop, token ? token[1] : null);
  }
});

const LITERAL = 'literal';
// A row is `| `--sc-a` / `--sc-b` | `--token-a` / `--token-b` | role |`; the Token cell may also be
// `literal — no Stagecraft token`, and `--sc-radius-xl` reads `--radius-l` through a calc().
const rows = [...design.matchAll(/^\| ((?:`--sc-[a-z0-9-]+`(?: \/ )?)+) \| (.+?) \|/gm)]
  .flatMap(match => {
    const aliases = [...match[1].matchAll(/`(--sc-[a-z0-9-]+)`/g)].map(a => a[1]);
    const cell = match[2];
    const tokensInCell = [...cell.matchAll(/`(--[a-z0-9-]+)`/g)].map(t => t[1]);
    const targets = tokensInCell.length ? tokensInCell : cell.startsWith(LITERAL) ? [LITERAL] : [];
    return aliases.map((alias, index) => [alias, targets[index] ?? targets[0]]);
  });

describe('design.md ↔ tokens.css', () => {
  it('parses the table (a broken table would silently pass)', () => {
    expect(rows.length).toBeGreaterThanOrEqual(28);
  });

  it('documents every alias the sheet declares', () => {
    const documented = new Set(rows.map(([alias]) => alias));
    expect([...declared.keys()].filter(alias => !documented.has(alias))).toEqual([]);
  });

  it('documents each alias against the token it actually reads', () => {
    for (const [alias, target] of rows) {
      expect(declared.has(alias), `${alias} is documented but the sheet does not declare it`).toBe(true);
      // A literal-valued alias has no token; any other must name exactly the one it resolves.
      expect(declared.get(alias), alias).toBe(target === LITERAL ? null : target);
    }
  });
});
