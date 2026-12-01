// Fail when the committed UI stylesheet is stale (UI-SHADCN PR-1).
//
// The generated file is a shipped artefact: a consumer never runs Tailwind. So the build is
// deterministic, and CI re-runs it and compares.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { buildUiCss } from './build-ui-css.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const OUTPUT = path.join(ROOT, 'packages/react/src/styles/ui.css');

const expected = await buildUiCss();
const actual = readFileSync(OUTPUT, 'utf8');
if (actual !== expected) {
  console.error('packages/react/src/styles/ui.css is stale — run `npm run build:ui-css`.');
  process.exitCode = 1;
} else {
  console.log('UI stylesheet is up to date.');
}
