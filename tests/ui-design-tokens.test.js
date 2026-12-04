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

/** name → the Stagecraft tokens its value reads (usually one, none for a literal). The shared block only. */
const declared = new Map();
const readTokens = new Map();
postcss.parse(tokens).walkRules(rule => {
  const isPresentationOnly =
    rule.selector.includes('.stagecraft-presentation') && !rule.selector.includes('.stagecraft-editor');
  if (isPresentationOnly) return;
  for (const decl of rule.nodes ?? []) {
    if (decl.type !== 'decl' || !decl.prop.startsWith('--sc-')) continue;
    const tokens = [...decl.value.matchAll(/var\((--[a-z0-9-]+)/g)].map(match => match[1]);
    declared.set(decl.prop, tokens[0] ?? null);
    readTokens.set(decl.prop, tokens);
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
    // One alias per token, or one token shared by the whole row. Anything in between means a row was edited by
    // hand into a shape the pairing cannot describe, and pairing positionally would silently mis-attribute it.
    if (targets.length !== 1 && targets.length !== aliases.length) {
      throw new Error(`design.md: row for ${aliases.join(', ')} has ${aliases.length} aliases but ${targets.length} tokens`);
    }
    return aliases.map((alias, index) => [alias, targets.length === 1 ? targets[0] : targets[index]]);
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
      // A literal-valued alias has no token; any other must name exactly the one it resolves — and if a
      // declaration reads more than one, the row has to name all of them.
      const reads = [...readTokens.get(alias) ?? []];
      if (target === LITERAL) {
        expect(reads, `${alias} is documented as literal but reads a token`).toEqual([]);
      } else {
        expect(reads, alias).toEqual([target]);
      }
    }
  });
});
