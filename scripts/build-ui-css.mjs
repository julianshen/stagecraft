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
const INPUT = path.join(ROOT, 'packages/react/tailwind/ui.css');
const TOKENS = path.join(ROOT, 'packages/react/src/ui/tokens.css');
const OUTPUT = path.join(ROOT, 'packages/react/src/styles/ui.css');

const HEADER = `/* GENERATED — do not edit.
 * Built by \`npm run build:ui-css\` from packages/react/tailwind/ui.css and packages/react/src/ui/tokens.css.
 * Every selector is scoped to .stagecraft-editor / .stagecraft-presentation; no preflight, no :root.
 */
`;

export async function buildUiCss() {
  const work = mkdtempSync(path.join(tmpdir(), 'stagecraft-ui-css-'));
  const raw = path.join(work, 'tailwind.css');
  try {
    execFileSync(process.execPath, [path.join(ROOT, 'node_modules/@tailwindcss/cli/dist/index.mjs'), '-i', INPUT, '-o', raw], { stdio: 'inherit' });
    const compiled = readFileSync(raw, 'utf8');
    const scoped = await postcss([scopePlugin()]).process(compiled, { from: undefined });
    return HEADER + readFileSync(TOKENS, 'utf8').trimEnd() + '\n\n' + scoped.css;
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const css = await buildUiCss();
  writeFileSync(OUTPUT, css);
  console.log(`wrote ${path.relative(ROOT, OUTPUT)} (${css.length} bytes)`);
}
