// Source-hygiene guards for the UI layer (VERIFY V8).
//
// These are cheap text rules on purpose: each one has already been broken once, and none of them can be
// caught by rendering. They are deliberately narrow — a guard that fires on legitimate code gets disabled,
// which is worse than no guard.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = path.resolve(__dirname, '..');
// The chrome this stack owns. `packages/react/src/components` is deliberately absent: that tree also holds the
// slide renderer and the inspector, which draw *deck* colours (`#0a0a0b` slide ink, canvas selection rings) —
// not chrome tokens — so a mechanical literal scan there would fire on legitimate code. Those files are
// PR-7's to judge.
const SOURCE_DIRS = ['packages/react/src/ui', 'apps/playground/src/components'];

// Files allowed to keep colour literals for now, each with the reason it is not this stack's to change.
const COLOUR_ALLOWLIST = new Map();

const walk = dir => readdirSync(dir).flatMap(entry => {
  const full = path.join(dir, entry);
  if (statSync(full).isDirectory()) return entry === 'vendor' || entry === 'node_modules' ? [] : walk(full);
  return /\.(js|jsx|ts|tsx)$/.test(full) && !/\.test\.(js|jsx|ts|tsx)$/.test(full) ? [full] : [];
});

const files = SOURCE_DIRS.flatMap(dir => walk(path.join(ROOT, dir)));
// The JSX-text rule covers every component the app renders, not just the chrome trees the other rules scope to.
const jsxFiles = ['packages/react/src', 'apps/playground/src'].flatMap(dir => walk(path.join(ROOT, dir)));
const relative = file => path.relative(ROOT, file);

describe('icons', () => {
  it('come through Icon.jsx, not from lucide directly', () => {
    // One wrapper means one stroke width, one size scale, one place to swap the set. `ui/dialog.jsx` is the
    // single exception: it draws the close glyph inside the primitive, where importing the wrapper would be a
    // circular dependency.
    const offenders = files
      .filter(file => /from 'lucide-react'/.test(readFileSync(file, 'utf8')))
      .map(relative)
      .filter(file => file !== 'packages/react/src/ui/dialog.jsx');
    expect(offenders).toEqual([]);
  });
});

describe('namespace imports', () => {
  it('are allowed only for Radix primitives', () => {
    // Ruling (coordinator): `import * as X from '@radix-ui/react-*'` is ALLOWED — Radix's packages are small,
    // tree-shaken per primitive, and their namespace is how the compound components are assembled. A namespace
    // import of anything else is how a whole library lands in the bundle.
    const offenders = [];
    for (const file of files) {
      for (const match of readFileSync(file, 'utf8').matchAll(/import \* as \w+ from '([^']+)'/g)) {
        if (!match[1].startsWith('@radix-ui/')) offenders.push(`${relative(file)}: ${match[1]}`);
      }
    }
    expect(offenders).toEqual([]);
  });
});

describe('colours', () => {
  it('are never literals in the UI layer', () => {
    // The primitives read tokens; literals live in the token layer. The app's own components are excluded on
    // purpose: a template thumbnail and the accent preview in the tweaks panel are *content* — they must show
    // real colours — so a mechanical scan there fires on legitimate code. `packages/react/src/components` is
    // excluded for the same reason (the slide renderer draws deck colours).
    const pattern = /(?<![\w-])(#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(|oklch\()/;
    const offenders = [];
    for (const file of files.filter(f => relative(f).startsWith('packages/react/src/ui/'))) {
      const text = readFileSync(file, 'utf8');
      for (const [index, line] of text.split('\n').entries()) {
        if (pattern.test(line) && !line.trim().startsWith('//') && !line.trim().startsWith('*')) {
          offenders.push(`${relative(file)}:${index + 1}: ${line.trim().slice(0, 60)}`);
        }
      }
    }
    expect(offenders).toEqual([]);
  });
});

describe('logging', () => {
  it('does not ship console logging from source', () => {
    // A `console.log('FOCUS-DBG', …)` reached the stack-in-progress branch; nothing caught it.
    const offenders = [];
    for (const file of files) {
      const text = readFileSync(file, 'utf8');
      for (const [index, line] of text.split('\n').entries()) {
        if (/console\.(log|debug)\s*\(/.test(line) && !line.trim().startsWith('//')) {
          offenders.push(`${relative(file)}:${index + 1}`);
        }
      }
    }
    expect(offenders).toEqual([]);
  });
});

describe('JSX text', () => {
  it('never starts with a one-line block comment', () => {
    // A `/* … */` written straight into JSX is *text*: the command palette shipped with its own source comment
    // printed across the top of the panel. This catches the shape that leaked — a single-line block comment
    // opening at the start of a line outside braces. A module's `/** … */` doc block opens with two stars and
    // closes on a later line, so it is not this shape; produced comments in a JS block (`/* … */` in code) are
    // legitimate and rare enough to allowlist if they ever appear.
    const offenders = [];
    for (const file of jsxFiles.filter(f => /\.(jsx|tsx)$/.test(f))) {
      const text = readFileSync(file, 'utf8');
      for (const [index, line] of text.split('\n').entries()) {
        const trimmed = line.trim();
        if (!trimmed.startsWith('/*') || trimmed.startsWith('/**') || trimmed.startsWith('{/*')) continue;
        if (!trimmed.includes('*/')) continue;
        offenders.push(`${relative(file)}:${index + 1}: ${trimmed.slice(0, 60)}`);
      }
    }
    expect(offenders).toEqual([]);
  });
});
