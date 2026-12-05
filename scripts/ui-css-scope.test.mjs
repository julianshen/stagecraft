import { describe, expect, it } from 'vitest';
import postcss from 'postcss';

import { buildUiCss } from './build-ui-css.mjs';
import { scopePlugin, scopeSelector, splitSelectors } from './ui-css-scope.mjs';

describe('splitSelectors', () => {
  it('splits a plain list', () => {
    expect(splitSelectors('.a, .b ,.c')).toEqual(['.a', '.b', '.c']);
  });

  it('keeps an escaped comma inside an arbitrary value together', () => {
    // Tailwind emits `transition-[color,box-shadow]` verbatim; splitting it produced two broken selectors.
    expect(splitSelectors('.transition-\\[color\\,box-shadow\\] .b')).toEqual(['.transition-\\[color\\,box-shadow\\] .b']);
    expect(splitSelectors('.a, .transition-\\[color\\,box-shadow\\]')).toEqual(['.a', '.transition-\\[color\\,box-shadow\\]']);
  });

  it('keeps :is()/:where()/:not() lists intact', () => {
    expect(splitSelectors(':is(.a, .b), .c')).toEqual([':is(.a, .b)', '.c']);
    expect(splitSelectors('.x:where(.a, .b) .y, .z')).toEqual(['.x:where(.a, .b) .y', '.z']);
  });

  it('keeps an attribute value with a comma intact', () => {
    expect(splitSelectors('[data-x="a,b"], .c')).toEqual(['[data-x="a,b"]', '.c']);
  });
});

describe('scopeSelector', () => {
  it('prefixes every selector with every scope', () => {
    expect(scopeSelector('.flex')).toBe('.stagecraft-editor .flex, .stagecraft-presentation .flex');
  });

  it('lowers only the standalone control reset within each scope', () => {
    expect(scopeSelector('.control-reset, .seg-btn, .control-reset:focus')).toBe(
      '.stagecraft-editor :where(.control-reset), .stagecraft-presentation :where(.control-reset), ' +
      '.stagecraft-editor .seg-btn, .stagecraft-presentation .seg-btn, ' +
      '.stagecraft-editor .control-reset:focus, .stagecraft-presentation .control-reset:focus',
    );
  });

  it('rewrites :root and :host to the scopes', () => {
    expect(scopeSelector(':root, :host')).toBe('.stagecraft-editor, .stagecraft-presentation');
  });

  it('scopes a complex selector without breaking its :is() list', () => {
    expect(scopeSelector(':is(.a, .b) .c')).toBe(
      '.stagecraft-editor :is(.a, .b) .c, .stagecraft-presentation :is(.a, .b) .c',
    );
  });
});

describe('scopePlugin', () => {
  const run = async css => (await postcss([scopePlugin()]).process(css, { from: undefined })).css;

  it('flattens @layer wrappers', async () => {
    const out = await run('@layer utilities { .flex { display: flex } }');
    expect(out).not.toContain('@layer');
    expect(out).toContain('.stagecraft-editor .flex');
  });

  it('leaves keyframes selectors alone', async () => {
    const out = await run('@keyframes spin { from { opacity: 0 } to { opacity: 1 } }');
    expect(out).toContain('from { opacity: 0 }');
    expect(out).not.toContain('.stagecraft-editor from');
  });

  it('scopes rules inside @media', async () => {
    const out = await run('@media (min-width: 40em) { .flex { display: flex } }');
    expect(out).toContain('.stagecraft-editor .flex');
  });
});

it('emits one reset rule across the two Tailwind passes', async () => {
  const selectors = [];
  postcss.parse(await buildUiCss()).walkRules(rule => {
    if (rule.selector.includes('.control-reset')) selectors.push(rule.selector);
  });
  expect(selectors).toEqual([
    '.stagecraft-editor :where(.control-reset), .stagecraft-presentation :where(.control-reset)',
  ]);
});
