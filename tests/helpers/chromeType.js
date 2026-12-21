// Every font size the editor chrome ships, for the type-ramp ratchet (tests/type-ramp.test.js).
//
// Two sources: the stylesheets as shipped (generated Tailwind utilities included), and the chrome components:
// their inline `fontSize` literals, which no stylesheet carries, and each use of an arbitrary `text-[Npx]`
// utility, which the generated sheet holds once however many components use it. A size computed from data
// (a slide's text, a size picked in a menu) is document type, not chrome, and is not a literal, so it is not
// collected.
// Slide content has its own scale and is left out: slides.css, presentation-slides.css, the slide and Konva
// renderers, the vendored engine, the canonical document surface's sheet, and the template cover art.
import fs from 'node:fs';
import path from 'node:path';
import postcss from 'postcss';

export const CHROME_SHEETS = [
  'packages/react/src/styles/ui.css',
  'packages/react/src/styles/editor-base.css',
  'packages/react/src/styles/main.css',
  'packages/react/src/styles/presentation-scope.css',
  'apps/playground/src/host.css',
];
const SOURCE_ROOTS = ['packages/react/src', 'apps/playground/src'];
const NOT_CHROME = [/\/components\/slides\//, /\/konva\//, /\/vendor\//, /\/TemplatePreview\.jsx$/, /\.test\.jsx?$/];

const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true })
  .flatMap((entry) => (entry.isDirectory() ? walk(path.join(dir, entry.name)) : [path.join(dir, entry.name)]));

// A CSS size as written ('12px', '0.75rem', 'calc(...)'), or null where the size is inherited.
function cssSize(prop, value) {
  if (prop === 'font-size') return /^(inherit|initial|unset|revert|var\()/.test(value) ? null : value;
  const size = value.match(/(?:^|\s)([\d.]+(?:px|r?em|%))(?:\/|\s|$)/);
  return size ? size[1] : null;
}

// A rule's selector with its nesting parents', on one line.
function selectorOf(rule) {
  const chain = [];
  for (let node = rule; node && node.type !== 'root'; node = node.parent) chain.unshift(node.selector ?? `@${node.name} ${node.params}`);
  return chain.join(' ').replace(/\s+/g, ' ');
}

// [{ where, size }], one per declaration or literal. `where` is a sheet and selector, or a source file.
export function chromeFontSizes(root) {
  const found = [];
  for (const sheet of CHROME_SHEETS) {
    postcss.parse(fs.readFileSync(path.join(root, sheet), 'utf8')).walkDecls(/^font(-size)?$/, (decl) => {
      const size = cssSize(decl.prop, decl.value);
      if (size) found.push({ where: `${sheet} ${selectorOf(decl.parent)}`, size });
    });
  }
  for (const file of SOURCE_ROOTS.flatMap((dir) => walk(path.join(root, dir)))) {
    const rel = path.relative(root, file);
    if (!/\.jsx?$/.test(rel) || NOT_CHROME.some((pattern) => pattern.test(`/${rel}`))) continue;
    const source = fs.readFileSync(file, 'utf8');
    for (const [, utility] of source.matchAll(/\btext-\[([\d.]+px)\]/g)) found.push({ where: rel, size: utility });
    for (const [, literal] of source.matchAll(/fontSize:\s*(['"]?[\d.]+(?:px)?['"]?)\s*[,}]/g)) {
      const value = literal.replace(/['"]/g, '');
      found.push({ where: rel, size: value.endsWith('px') ? value : `${value}px` });
    }
  }
  return found;
}
