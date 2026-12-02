// Build the shipped UI stylesheet (UI-SHADCN PR-1).
//
//   packages/react/tailwind/ui.css  +  packages/react/src/ui/tokens.css   →   packages/react/src/styles/ui.css
//
// The output is committed: library consumers import `@stagecraft/react/styles.css` and need no
// Tailwind, no PostCSS and no build step of their own. `check-ui-css.mjs` fails CI when it is stale.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import postcss from 'postcss';
import { scopePlugin } from './ui-css-scope.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const INPUT = path.join(ROOT, 'packages/react/tailwind/ui.css');      // pass A: UI layer, both roots
const SHELL_INPUT = path.join(ROOT, 'packages/react/tailwind/shell.css'); // pass B: the app shell, editor only
const ROOTS = ['.stagecraft-editor', '.stagecraft-presentation'];
const EDITOR_ONLY = ['.stagecraft-editor'];
const TOKENS = path.join(ROOT, 'packages/react/src/ui/tokens.css');
const OUTPUT = path.join(ROOT, 'packages/react/src/styles/ui.css');

const HEADER = `/* GENERATED — do not edit.
 * Built by \`npm run build:ui-css\` from packages/react/tailwind/ui.css and packages/react/src/ui/tokens.css.
 * Every selector is scoped to .stagecraft-editor / .stagecraft-presentation; no preflight, no :root.
 */
`;

const tailwind = (work, input, name) => {
  const raw = path.join(work, `${name}.css`);
  execFileSync(process.execPath, [path.join(ROOT, 'node_modules/@tailwindcss/cli/dist/index.mjs'), '-i', input, '-o', raw], { stdio: 'inherit' });
  return readFileSync(raw, 'utf8');
};

/** Identity of a rule before scoping: the selector plus its declarations. */
const ruleKey = rule => `${rule.selector.replace(/\s+/g, ' ')}|${rule.nodes.map(node => node.toString()).join(';')}`;

/**
 * Drop the rules pass B repeats from pass A, so the bigger sheet costs nothing twice. Compared before
 * scoping: pass A's copy is the wider one (both roots), so it must win.
 */
const dedupeAgainst = () => {
  const seen = new Set();
  const atRules = new Set();
  const atKey = atRule => `${atRule.name}|${atRule.params}|${atRule.nodes ? atRule.nodes.map(node => node.toString()).join(';') : atRule.toString()}`;
  return {
    postcssPlugin: 'stagecraft-ui-dedupe',
    Once(root) {
      root.walkRules(rule => {
        const key = ruleKey(rule);
        if (seen.has(key)) rule.remove();
      });
      // `@property` declarations are emitted by both passes; the later copy is not just redundant, it is a
      // second registration of the same custom property, which some engines treat as an error.
      root.walkAtRules(atRule => {
        if (atRules.has(atKey(atRule))) atRule.remove();
      });
      // An at-rule whose rules all went away is noise.
      root.walkAtRules(atRule => { if (atRule.nodes && atRule.nodes.length === 0) atRule.remove(); });
    },
    remember(roots) {
      for (const root of roots) {
        root.walkRules(rule => seen.add(ruleKey(rule)));
        root.walkAtRules(atRule => atRules.add(atKey(atRule)));
      }
    },
  };
};

export async function buildUiCss() {
  const work = mkdtempSync(path.join(tmpdir(), 'stagecraft-ui-css-'));
  try {
    const layerCss = tailwind(work, INPUT, 'pass-a');
    const shellCss = tailwind(work, SHELL_INPUT, 'pass-b');

    // Parse each pass once: the same tree feeds the dedupe index and the scoped output.
    const aRoot = postcss.parse(layerCss);
    const bRoot = postcss.parse(shellCss);
    const dedupe = dedupeAgainst();
    dedupe.remember([aRoot]);

    const a = await postcss([scopePlugin(ROOTS)]).process(aRoot, { from: undefined });
    const b = await postcss([dedupe, scopePlugin(EDITOR_ONLY)]).process(bRoot, { from: undefined });

    return HEADER + readFileSync(TOKENS, 'utf8').trimEnd() + '\n\n' + a.css
      + '\n\n/* ---- shell pass: scoped to .stagecraft-editor only (the app chrome, never the source workspace) ---- */\n'
      + b.css;
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const css = await buildUiCss();
  writeFileSync(OUTPUT, css);
  console.log(`wrote ${path.relative(ROOT, OUTPUT)} (${css.length} bytes)`);
}
