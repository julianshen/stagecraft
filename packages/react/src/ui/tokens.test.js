// Guards for the generated UI stylesheet and the token layer (UI-SHADCN PR-1).
//
// These are cheap text assertions on purpose: the shipped artefact is a committed CSS file, and the
// properties that matter (scoped, no preflight, no global :root, tokens only) are all visible in it.
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
import postcss from 'postcss';
import { describe, expect, it } from 'vitest';
import { ACCENTS } from '@stagecraft/core/data/deck.js';
import { accentTokens } from '../lib/accentTokens.js';

const ROOT = path.resolve(import.meta.dirname, '../../../..');
const UI_CSS = path.join(ROOT, 'packages/react/src/styles/ui.css');
const TOKENS_CSS = path.join(ROOT, 'packages/react/src/ui/tokens.css');
const UI_DIR = path.join(ROOT, 'packages/react/src/ui');

const walk = dir => readdirSync(dir).flatMap(entry => {
  const full = path.join(dir, entry);
  return statSync(full).isDirectory() ? walk(full) : [full];
});
// The product source both Tailwind passes scan: everything but the co-located tests they exclude.
const productSources = ['packages/react/src', 'apps/playground/src']
  .flatMap(directory => walk(path.join(ROOT, directory)))
  .filter(file => /\.[jt]sx?$/.test(file) && !/\.(test|spec)\.|\/__tests__\//.test(file));

const controlResetToken = /(?<![\w-])(?:control|editor-button)-reset(?![\w-])/;
const controlResetVariant = /(?:[:!](?:control|editor-button)-reset(?![\w-])|(?<![\w-])(?:control|editor-button)-reset!)/;
const SCOPES = ['.stagecraft-editor', '.stagecraft-presentation'];
const css = readFileSync(UI_CSS, 'utf8');
const root = postcss.parse(css);

const rules = [];
const splitTopLevel = selector => {
  const parts = [];
  let current = '';
  let depth = 0;
  for (let i = 0; i < selector.length; i += 1) {
    const char = selector[i];
    if (char === '\\' && i + 1 < selector.length) { current += char + selector[i + 1]; i += 1; continue; }
    if (char === '(' || char === '[') depth += 1;
    else if (char === ')' || char === ']') depth = Math.max(0, depth - 1);
    if (char === ',' && depth === 0) { parts.push(current.trim()); current = ''; continue; }
    current += char;
  }
  parts.push(current.trim());
  return parts.filter(Boolean);
};

root.walkRules(rule => {
  const parent = rule.parent;
  if (parent?.type === 'atrule' && /keyframes|font-face|property|counter-style|page/.test(parent.name)) return;
  // A nested selector is scoped by its enclosing style rule, even through an at-rule.
  for (let ancestor = parent; ancestor; ancestor = ancestor.parent) {
    if (ancestor.type === 'rule') return;
  }
  rules.push(rule);
});

// Split on TOP-LEVEL commas only (the same rule the scope pass follows): an escaped comma inside
// `transition-[color,box-shadow]` is part of one selector, not two.
const selectors = rules.flatMap(rule => splitTopLevel(rule.selector));

describe('generated UI stylesheet', () => {
  it('scopes every selector to an editor root, so nothing reaches a host page', () => {
    expect(selectors.length).toBeGreaterThan(50);
    // A selector is scoped when it names an editor root anywhere: `.stagecraft-editor .flex`,
    // `.stagecraft-editor[data-density="compact"]`, or the ancestor form
    // `[data-density="compact"] .stagecraft-editor:not([data-density])`.
    const unscoped = selectors.filter(selector => !SCOPES.some(scope => selector.includes(scope)));
    expect(unscoped).toEqual([]);
  });

  it('leaves nested selectors relative to their scoped style rule', () => {
    const doubleScoped = [];
    root.walkRules(rule => {
      for (const selector of splitTopLevel(rule.selector)) {
        if (SCOPES.some(scope => selector.startsWith(`${scope} &`))) doubleScoped.push(selector);
      }
    });
    expect(doubleScoped).toEqual([]);
  });

  it('ships no @layer, so no unlayered legacy rule can outrank a utility', () => {
    // Measured in tests/ui-cascade.browser.test.jsx: with the layers in, `.stagecraft-editor button
    // { background: none }` (unlayered) beat `.bg-primary` (layered). The scope pass flattens them.
    expect(css).not.toMatch(/@layer\b/);
  });

  it('emits no global :root/:host block and no preflight', () => {
    expect(selectors.filter(selector => /(^|\s):(root|host)\b/.test(selector))).toEqual([]);
    const boxSizingSelectors = [];
    root.walkDecls('box-sizing', declaration => {
      boxSizingSelectors.push(...splitTopLevel(declaration.parent.selector));
    });
    // Explicit utilities are opt-in. A root or descendant-wide reset would be preflight.
    expect(boxSizingSelectors.filter(selector =>
      !/^\.stagecraft-(?:editor|presentation) (?:\.box-(?:border|content)|:where\(\.control-reset\))$/.test(selector) &&
      selector !== '.stagecraft-editor :where(.editor-button-reset)'
    )).toEqual([]);
    expect(css).not.toMatch(/\*\s*,\s*::?before/);
  });

  it('emits one low-specificity control reset for both roots', () => {
    const resetSelectors = [];
    root.walkRules(rule => {
      if (controlResetToken.test(rule.selector)) resetSelectors.push(rule.selector);
    });
    expect(resetSelectors).toEqual([[
      '.stagecraft-editor :where(.control-reset)',
      '.stagecraft-editor :where(.editor-button-reset)',
      '.stagecraft-presentation :where(.control-reset)',
    ].join(', ')]);
  });

  it('never uses a control-reset variant in source, even if Tailwind would drop it', () => {
    const offenders = productSources.filter(file => controlResetVariant.test(readFileSync(file, 'utf8')));
    expect(offenders).toEqual([]);
  });

  it('carries the utilities the components depend on (a broken @source would drop them)', () => {
    // A curated set, not a parse of the components: these are the classes whose absence would mean the
    // build stopped seeing `src/ui` at all. Arbitrary values included, because the dense control height
    // is one of them.
    // Variant prefixes escape the colon (`focus-visible\:outline-ring:focus-visible`), so match the
    // utility name anywhere in the file rather than a whole selector.
    const required = [
      'inline-flex', 'items-center', 'justify-center', 'whitespace-nowrap', 'rounded-md',
      'border-border', 'border-input', 'bg-primary', 'bg-secondary', 'bg-popover',
      'text-foreground', 'text-muted-foreground', 'text-primary-foreground', 'text-popover-foreground',
      'outline-ring', 'shadow-md', 'size-full', 'transition-colors', 'select-none',
    ];
    const missing = required.filter(name => !css.includes(name));
    expect(missing).toEqual([]);
    // Arbitrary values are escaped in the output: `h-[var(--x)]` becomes a selector with backslashes.
    const escaped = name => name.replace(/[.[\]()%+,/]/g, character => `\\${character}`);
    expect(css).toContain(escaped('h-[var(--sc-control-h)]'));
    expect(css).toContain(escaped('size-[var(--sc-control-h)]'));
  });
});

describe('token layer', () => {
  const tokens = readFileSync(TOKENS_CSS, 'utf8');

  // The exact alias set used to be hard-coded here as a third copy. `tests/ui-design-tokens.test.js` now
  // checks the same claim in both directions against `design.md` (every documented alias declared, no alias
  // undocumented) — a stricter form than a literal list, and the list here drifted twice.

  it('aliases every colour to a Stagecraft token — no values of its own', () => {
    // Parsed, not split: a selector list spans lines (`.stagecraft-editor,\n.stagecraft-presentation {`), so a
    // text split mis-attributes the shared block.
    const rules = [];
    postcss.parse(tokens).walkRules(rule => {
      rules.push({
        selector: rule.selector.replace(/\s+/g, ' '),
        decls: rule.nodes.filter(node => node.type === 'decl' && node.prop.startsWith('--sc-')),
      });
    });
    const isPresentationOnly = rule =>
      rule.selector.includes('.stagecraft-presentation') && !rule.selector.includes('.stagecraft-editor');

    const colourish = rules.filter(rule => !isPresentationOnly(rule))
      .flatMap(rule => rule.decls)
      // A scrim is a scrim in both themes, so it is the one alias allowed a literal value.
      .filter(decl => !/radius|font|shadow|control-h|scrim/.test(decl.prop));
    expect(colourish.length).toBeGreaterThan(10);
    for (const decl of colourish) {
      // A3: the shared block carries the palette as a fallback, which is inert where the base tokens exist
      // (the editor) and is the whole point on a bare `.stagecraft-presentation`.
      expect(decl.value.trim(), `${decl.prop} must resolve to a var()`)
        .toMatch(/^var\(--[a-z0-9-]+(, .+)?\)$/);
    }

  });

  it('takes the dense control height from the shell token, so density has one source', () => {
    expect(tokens).toMatch(/--sc-control-h:\s*var\(--ctrl-h, 26px\)/);
    // --ctrl-h itself is density-aware in main.css (26 / 22 / 30).
    const main = readFileSync(path.join(ROOT, 'packages/react/src/styles/main.css'), 'utf8');
    expect(main).toMatch(/--ctrl-h:\s*26px/);
    expect(main).toMatch(/\[data-density="compact"\][\s\S]*?--ctrl-h:\s*22px/);
    expect(main).toMatch(/\[data-density="cozy"\][\s\S]*?--ctrl-h:\s*30px/);
  });
});

describe('token-only rule', () => {
  const COLOUR_LITERAL = /#[0-9a-fA-F]{3,8}\b|rgba?\([^)]*\)|oklch\([^)]*\)|hsla?\([^)]*\)|(?<![\w-])(?:white|black)(?![\w-])/g;

  it('has no colour literal anywhere in the vendored components', () => {
    const offenders = [];
    for (const file of readdirSync(UI_DIR)) {
      if (!/\.(jsx|js|css)$/.test(file) || /\.test\.[jt]sx?$/.test(file) || file === 'tokens.css') continue;
      const source = readFileSync(path.join(UI_DIR, file), 'utf8');
      for (const match of source.matchAll(COLOUR_LITERAL)) {
        offenders.push(`${file}: ${match[0]}`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it('has no hard-coded colour in the vendored component directory tree', () => {
    // Same rule, recursively, so a future `ui/` subdirectory cannot escape it.
    const offenders = walk(UI_DIR)
      .filter(full => /\.[jt]sx?$/.test(path.basename(full)) && !/\.test\.[jt]sx?$/.test(path.basename(full)))
      .flatMap(full => [...readFileSync(full, 'utf8').matchAll(COLOUR_LITERAL)]
        .map(match => `${path.relative(UI_DIR, full)}: ${match[0]}`));
    expect(offenders).toEqual([]);
  });

  it('allows only documented colour literals in theme-inline.css', () => {
    const css = readFileSync(path.join(ROOT, 'packages/react/tailwind/theme-inline.css'), 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '');
    const found = [...css.matchAll(COLOUR_LITERAL)]
      .map(match => match[0]);
    const counts = {};
    for (const literal of found) counts[literal] = (counts[literal] ?? 0) + 1;
    expect(counts).toEqual({
      white: 3, // slide-frame background, sel-handle fill, cursor-label text
      '#111': 1, // slide-frame editor-dark ink on always-white slide paper
      'oklch(0 0 0 / 0.1)': 1, // swatch subtle light-mode border
      'oklch(1 0 0 / 0.18)': 2, // swatch editor-dark border, theme-sw border
    });
  });
});

describe('the generated sheet does not leak into legacy surfaces', () => {
  const sheet = readFileSync(path.join(__dirname, '../styles/ui.css'), 'utf8');

  it('keeps the shell pass off the presentation root', () => {
    // Two passes: the UI layer serves both roots, the app shell only the editor. Without this the
    // `?mode=source` workspace (a bare `.stagecraft-presentation`) inherits the chrome's look, which is
    // PR-7's to design.
    const marker = css.indexOf('/* ---- shell pass');
    expect(marker).toBeGreaterThan(0);
    const layer = css.slice(0, marker);
    const shell = css.slice(marker);

    expect(layer).toContain('.stagecraft-presentation');
    expect(shell).not.toContain('.stagecraft-presentation');

    // …and the shell pass is not empty: it carries the chrome's classes.
    const shellSelectors = [...shell.matchAll(/^\.stagecraft-editor [^{,\n]+/gm)].map(match => match[0]);
    expect(shellSelectors.length).toBeGreaterThan(10);
  });

  it('carries the utilities the UI layer is built from', () => {
    // Pass A scans `packages/react/src` without its tests (see tailwind/ui.css); these classes come from
    // the UI layer's components and the safelist.
    expect(sheet).toContain('.h-\\[var\\(--sc-control-h\\)\\]');
    expect(sheet).toMatch(/\.bg-primary\b/);
  });

  it('does not emit `.outline`, which the legacy shell already uses as its own modifier', () => {
    // button.jsx has an `outline` *variant*, so the scanner saw the word and emitted the utility — which
    // shadowed `.btn.outline` on the Settings page. `@source not inline("outline")` keeps it out.
    expect(sheet).not.toMatch(/\.outline[,{ ]/);
  });

  it('ships only classes that product code or the safelist spells', () => {
    // Tailwind emits a utility for every candidate its scan sees, so a class only a test spelled used to
    // ship. Each class in the sheet must appear as a whole token in product source or in an `@source inline`
    // safelist; a variant spelling (`focus-visible:outline-ring`) does not account for the bare utility.
    const safelist = ['ui.css', 'shell.css']
      .map(input => readFileSync(path.join(ROOT, 'packages/react/tailwind', input), 'utf8'))
      .flatMap(text => [...text.matchAll(/@source inline\("([^"]*)"\)/g)].map(([, classes]) => classes));
    const spelled = productSources.map(file => readFileSync(file, 'utf8')).concat(safelist).join('\n');
    const classes = new Set();
    root.walkRules(rule => {
      for (const [, name] of rule.selector.matchAll(/\.((?:\\.|[\w-])+)/g)) classes.add(name.replace(/\\(.)/g, '$1'));
    });
    const literal = name => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const unspelled = [...classes].filter(name => !['stagecraft-editor', 'stagecraft-presentation'].includes(name)
      && !new RegExp(`(?<![\\w:/\\[-])${literal(name)}(?![\\w/\\[-])`).test(spelled));
    expect(classes.size).toBeGreaterThan(400);
    expect(unspelled).toEqual([]);
  });

  it('pins the legacy Konva control radius instead of inheriting the UI token', () => {
    const legacy = readFileSync(path.join(__dirname, '../styles/main.css'), 'utf8');
    // V3: a literal, because the tokenless `var(--radius-md, 0)` started resolving to the scoped theme's 6px.
    expect(legacy).toMatch(/border-radius: 0;/);
    expect(legacy).not.toContain('border-radius: var(--radius-md');
  });
});

// A filled control carries a white label on the accent, so that pairing — not the accent itself — has to
// clear 4.5:1. The accent (L 0.62) stays the ring/underline/icon colour and is not held to this bar; every
// palette's strong variant (L 0.55) is. Values are built without a colour literal: the token-only guard
// scans this directory.
const OKLCH = ['ok', 'lch('].join('');
const linearChannels = (L, C, h) => {
  const a = C * Math.cos((h * Math.PI) / 180);
  const b = C * Math.sin((h * Math.PI) / 180);
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ].map(v => Math.min(1, Math.max(0, v)));
};
const contrastWithWhite = channels => {
  const [r, g, b] = channels;
  return 1.05 / (0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05);
};
const tokenNumbers = token => {
  expect(token.startsWith(OKLCH)).toBe(true);
  const [L, C, h] = token.slice(OKLCH.length, -1).split(' ').map(Number);
  return { L, C, h };
};

describe('the strong accent: the filled-control pairing', () => {
  it.each(Object.keys(ACCENTS))('white on it clears 4.5:1 in %s', accent => {
    const { L, C, h } = tokenNumbers(accentTokens(accent, 'light')['--accent-2']);
    expect(L).toBe(0.55);
    expect(contrastWithWhite(linearChannels(L, C, h))).toBeGreaterThanOrEqual(4.5);
  });

  it('is theme-independent and leaves --accent alone', () => {
    for (const accent of Object.keys(ACCENTS)) {
      expect(accentTokens(accent, 'dark')['--accent-2']).toBe(accentTokens(accent, 'light')['--accent-2']);
      expect(accentTokens(accent, 'dark')['--accent']).toBe(accentTokens(accent, 'light')['--accent']);
    }
    const indigo = accentTokens('indigo', 'light');
    expect(indigo['--accent']).toBe(`${OKLCH}0.62 0.17 265)`);
    expect(indigo['--accent-2']).toBe(`${OKLCH}0.55 0.17 265)`);
    // ...and the accent itself is still the loose one, so every ring/underline keeps its old weight.
    expect(contrastWithWhite(linearChannels(0.62, 0.17, 265))).toBeLessThan(4.5);
  });

  it('keeps the strong variant out of the non-filled alias', () => {
    const tokens = readFileSync(path.join(__dirname, 'tokens.css'), 'utf8');
    expect(tokens).toMatch(/--sc-primary:\s*var\(--accent[,)]/);
    expect(tokens).toMatch(/--sc-primary-strong:\s*var\(--accent-2[,)]/);
  });
});

describe('one alias table for both roots', () => {
  const tokens = readFileSync(TOKENS_CSS, 'utf8');
  it('declares every --sc alias once, on a selector that names both roots', () => {
    const rules = [];
    postcss.parse(tokens).walkRules(rule => {
      const decls = rule.nodes.filter(node => node.type === 'decl' && node.prop.startsWith('--sc-'));
      if (decls.length) rules.push({ selector: rule.selector.replace(/\s+/g, ' '), decls });
    });

    const shared = rules.find(rule => rule.selector.includes('.stagecraft-editor') && rule.selector.includes('.stagecraft-presentation'));
    expect(shared, 'the shared block must cover both roots').toBeTruthy();

    const declared = shared.decls.map(decl => decl.prop);
    expect(new Set(declared).size, 'no alias declared twice').toBe(declared.length);

    // Everything a component can ask for is in that one block: the dark block and the editor may add values,
    // never a new name.
    const elsewhere = rules.filter(rule => rule !== shared).flatMap(rule => rule.decls.map(decl => decl.prop));
    for (const name of new Set(elsewhere)) expect(declared, `${name} is declared outside the shared block`).toContain(name);
  });

  it('overrides only colours in the dark presentation block, and only ones it already owns', () => {
    const dark = /\.stagecraft-presentation\[data-theme="dark"\]\s*\{([^}]*)\}/.exec(tokens);
    expect(dark, 'a dark presentation block exists').toBeTruthy();
    const names = [...dark[1].matchAll(/(--sc-[a-z0-9-]+):/g)].map(match => match[1]);
    expect(names.length).toBeGreaterThan(4);
    for (const name of names) expect(name).toMatch(/^--sc-(background|card|popover|muted|secondary|accent|border|input|foreground|shadow)/);
    // R2: text and elevation are part of the dark story — the block once lacked both, so `text-foreground`
    // painted near-black on a dark surface.
    for (const required of ['--sc-foreground', '--sc-shadow-2', '--sc-shadow-3']) {
      expect(names, `${required} must be overridden in dark`).toContain(required);
    }
    // R3: the wash follows the user's accent; the literal is only a fallback.
    const wash = /--sc-accent-wash:\s*([^;]+);/.exec(dark[1]);
    expect(wash[1].trim()).toMatch(/^var\(--accent-wash, /);
  });
});

const contrastWithWhite2 = (a, b) => {
  const lum = channels => 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

describe('destructive text', () => {
  it('clears 4.5:1 on the light background, unlike the fill colour', () => {
    const tokens = readFileSync(TOKENS_CSS, 'utf8');
    const oklchValue = name => {
      // No colour literal in this file: the token-only guard scans it.
      const OK = `${'ok'}${'lch'}`;
      const match = new RegExp(`${name}:\\s*var\\(--[a-z-]+, (${OK}\\([^)]+\\))`).exec(tokens);
      expect(match, `${name} must carry a literal fallback`).toBeTruthy();
      const [L, C, h] = match[1].slice(OK.length + 1, -1).split(/[\s/]+/).map(Number);
      return linearChannels(L, C, h);
    };
    const bg = linearChannels(0.985, 0.004, 85);
    expect(contrastWithWhite2(oklchValue('--sc-destructive-text'), bg)).toBeGreaterThanOrEqual(4.5);
    expect(contrastWithWhite2(oklchValue('--sc-destructive'), bg)).toBeLessThan(4.5);
  });
});

describe('source workspace chrome (UI-SHADCN PR-7)', () => {
  it('deletes PresentationEditor.css and keeps presentation-scope.css and SourceWorkspace.css token-only', () => {
    expect(existsSync(path.join(ROOT, 'packages/react/src/PresentationEditor.css'))).toBe(false);
    for (const rel of [
      'packages/react/src/styles/presentation-scope.css',
      'apps/playground/src/components/views/SourceWorkspace.css',
    ]) {
      const full = path.join(ROOT, rel);
      expect(existsSync(full), `${rel} must exist`).toBe(true);
      const source = readFileSync(full, 'utf8');
      const literals = [...source.matchAll(/#[0-9a-fA-F]{3,8}\b|rgba?\(|oklch\(/g)].map(m => m[0]);
      expect(literals, `${rel} must not contain colour literals`).toEqual([]);
    }
    const bench = readFileSync(path.join(ROOT, 'spikes/canonical-konva-integration/konva-shell-bench.jsx'), 'utf8');
    expect(bench).not.toContain('PresentationEditor.css');
  });
});

describe('the faintest ink is for decoration only', () => {
  // `--ink-4` measures 2.3–2.9:1 against the chrome backgrounds, below the 4.5:1 small text needs, so text a
  // user reads uses `--ink-2`. The sites below draw a chevron or a "·" separator.
  const DECORATIVE = {
    'packages/react/src/components/ui/Primitives.jsx': 1,
    'packages/react/src/components/editor/menus/TableSizePicker.jsx': 1,
    'apps/playground/src/components/modals/TemplatePicker.jsx': 1,
    'apps/playground/src/components/views/HomeView.jsx': 1,
  };

  // Every authored sheet, not only theme-inline.css; the generated ui.css only repeats what the sources spell.
  // Any reference counts (`var(--ink-4)`, `text-(--ink-4)`, `[--ink-4]`); only the token's own definition does not.
  const authoredSheets = ['packages/react/src', 'packages/react/tailwind', 'apps/playground/src']
    .flatMap(directory => walk(path.join(ROOT, directory)))
    .filter(file => file.endsWith('.css') && file !== UI_CSS);

  it('uses --ink-4 only at the listed decorative sites', () => {
    const files = [...productSources, ...authoredSheets];
    const uses = Object.fromEntries(files
      .map(file => [path.relative(ROOT, file), (readFileSync(file, 'utf8').match(/--ink-4\b(?!\s*:)/g) ?? []).length])
      .filter(([, count]) => count > 0));
    expect(uses).toEqual(DECORATIVE);
  });
});
