// `design.md`'s alias table and `ui/tokens.css` must agree (UI-SHADCN PR-8).
//
// The table is the documentation of the single source; the sheet is what ships. Both are hand-authored, so the
// only thing that keeps them honest is a test that reads both and compares them in each direction.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = path.resolve(__dirname, '..');
const design = readFileSync(path.join(ROOT, 'design.md'), 'utf8');
const tokens = readFileSync(path.join(ROOT, 'packages/react/src/ui/tokens.css'), 'utf8');

// The shared block only: the dark presentation block overrides values, it does not declare new names.
const shared = tokens.split('.stagecraft-presentation[data-theme="dark"]')[0];
// Every `--sc-*` the shared block declares, value-agnostic: an alias with a literal value (the scrim) is still
// an alias, and collecting only the `var(--x)` ones made it invisible to the "no undocumented alias" direction.
const declaredNames = [...shared.matchAll(/^\s*(--sc-[a-z0-9-]+)\s*:/gm)].map(m => m[1]);
// The token each alias resolves to, where it has one.
const declared = new Map(
  [...shared.matchAll(/^\s*(--sc-[a-z0-9-]+):\s*[^;]*?var\((--[a-z0-9-]+)/gm)].map(m => [m[1], m[2]]),
);

// Rows look like `| `--sc-card` / `--sc-popover` | `--panel` | cards |` — one or more aliases, one or more
// tokens, positionally paired. `--sc-radius-xl` is a calc() over `--radius-l`; the table says so in prose, so it
// is the one row whose token is not a plain `var(--x)`.
const LITERAL = 'literal';
// A Token cell is either backticked tokens (`a / b`) or the word `literal` followed by prose.
const rows = [...design.matchAll(/^\| ((?:`--sc-[a-z0-9-]+`(?: \/ )?)+) \| (.+?) \|/gm)]
  .map(m => ({
    aliases: [...m[1].matchAll(/`(--sc-[a-z0-9-]+)`/g)].map(a => a[1]),
    tokens: [...m[2].matchAll(/`(--[a-z0-9-]+)`/g)].map(t => t[1]).length
      ? [...m[2].matchAll(/`(--[a-z0-9-]+)`/g)].map(t => t[1])
      : (m[2].startsWith('literal') ? [LITERAL] : []),
  }));

describe('design.md ↔ tokens.css', () => {
  it('parses the table (a broken table would silently pass)', () => {
    expect(rows.length).toBeGreaterThanOrEqual(15);
    expect(rows.reduce((n, r) => n + r.aliases.length, 0)).toBeGreaterThanOrEqual(28);
  });

  it('declares every alias the table documents, against the token it documents', () => {
    for (const row of rows) {
      row.aliases.forEach((alias, index) => {
        const token = row.tokens[index] ?? row.tokens[0];
        if (token === LITERAL) {
          expect(declaredNames, `${alias} is documented as a literal but not declared`).toContain(alias);
          return;
        }
        expect(declared.get(alias), `${alias} is documented but not declared in tokens.css`).toBe(token);
      });
    }
  });

  it('documents every alias the sheet declares', () => {
    const documented = new Set(rows.flatMap(row => row.aliases));
    const undocumented = declaredNames.filter(alias => !documented.has(alias));
    expect(undocumented, 'aliases in tokens.css with no row in design.md').toEqual([]);
  });

  it('only names a Stagecraft token where the alias actually reads one', () => {
    // The other direction of the same honesty: a row may not claim `--some-token` for an alias that carries a
    // literal. Those rows say so in the Token cell instead ("literal — no Stagecraft token").
    for (const row of rows) {
      row.aliases.forEach((alias, index) => {
        const token = row.tokens[index] ?? row.tokens[0];
        if (token === LITERAL) {
          expect(declaredNames, `${alias} is declared`).toContain(alias);
          expect(declared.has(alias), `${alias} is documented as literal but resolves a token`).toBe(false);
        }
      });
    }
  });
});
