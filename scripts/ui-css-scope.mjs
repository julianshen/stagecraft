// Scope pass for the generated UI CSS (UI-SHADCN §2.1.1).
//
// Tailwind v4 emits global selectors (`.flex`, `:root, :host`). A library cannot ship those: they
// would restyle the host page of every consumer, and Tailwind v4 has no utility prefix to avoid it.
// This pass wraps every selector in the Stagecraft scopes, so the generated CSS can only match inside
// an editor root, and rewrites Tailwind's `:root, :host` block to the same scopes so no global custom
// property is emitted at all.

export const SCOPE_SELECTORS = ['.stagecraft-editor', '.stagecraft-presentation'];

// The control reset supplies defaults regardless of Tailwind's utility sort order.
const LOW_SPECIFICITY_SELECTORS = new Map([
  ['.control-reset', ':where(.control-reset)'],
]);

// The vendor prefix is stripped before the lookup, so only the unprefixed names belong here.
const AT_RULES_WITHOUT_SELECTORS = new Set(['keyframes', 'font-face', 'property', 'counter-style', 'page']);

/**
 * Split a selector list on **top-level** commas only. A naive `split(',')` breaks three shapes Tailwind
 * really emits: an escaped comma inside an arbitrary value (`transition-[color,box-shadow]`), a comma
 * inside `:is(...)`/`:where(...)`/`:not(...)`, and one inside an attribute string. Quote, bracket, paren
 * and escape awareness is enough for selectors; no new dependency.
 */
export const splitSelectors = selector => {
  const parts = [];
  let current = '';
  let depth = 0;
  let quote = null;
  for (let i = 0; i < selector.length; i += 1) {
    const char = selector[i];
    if (quote) {
      current += char;
      if (char === '\\' && i + 1 < selector.length) { current += selector[i + 1]; i += 1; }
      else if (char === quote) quote = null;
      continue;
    }
    if (char === '\\' && i + 1 < selector.length) { current += char + selector[i + 1]; i += 1; continue; }
    if (char === '"' || char === "'") { quote = char; current += char; continue; }
    if (char === '(' || char === '[') depth += 1;
    else if (char === ')' || char === ']') depth = Math.max(0, depth - 1);
    if (char === ',' && depth === 0) { parts.push(current.trim()); current = ''; continue; }
    current += char;
  }
  parts.push(current.trim());
  return parts.filter(Boolean);
};

/**
 * Prefix one selector with every scope, deduped. `:root`/`:host` become the scopes themselves: the
 * theme block Tailwind emits for its defaults then lives on our roots instead of the document.
 */
export function scopeSelector(selector, scopes = SCOPE_SELECTORS) {
  const parts = splitSelectors(selector);
  const out = [];
  for (const part of parts) {
    // `splitSelectors` has already separated a `:root, :host` list into its parts.
    if (part === ':root' || part === ':host') {
      for (const scope of scopes) if (!out.includes(scope)) out.push(scope);
      continue;
    }
    const scopedPart = LOW_SPECIFICITY_SELECTORS.get(part) ?? part;
    for (const scope of scopes) {
      const scoped = `${scope} ${scopedPart}`;
      if (!out.includes(scoped)) out.push(scoped);
      // Shared Button also renders on presentation surfaces with their own defaults.
      if (part === '.control-reset' && scope === '.stagecraft-editor') {
        const editorButton = `${scope} :where(.editor-button-reset)`;
        if (!out.includes(editorButton)) out.push(editorButton);
      }
    }
  }
  return out.join(', ');
}

/** The PostCSS plugin. `once` is enough: Tailwind output is flat apart from @layer blocks. */
export const scopePlugin = (scopes = SCOPE_SELECTORS) => ({
  postcssPlugin: 'stagecraft-ui-scope',
  Once(root) {
    // 1. Flatten Tailwind's `@layer` wrappers. A layered rule loses to any unlayered rule regardless of
    //    specificity, and main.css (the legacy chrome) is unlayered — so leaving the layers in would let
    //    `.stagecraft-editor button { background: none }` beat `.stagecraft-editor .bg-primary`.
    //    `tests/ui-cascade.browser.test.jsx` proves the resulting utility actually wins.
    root.walkAtRules('layer', atRule => {
      if (atRule.nodes) atRule.replaceWith(...atRule.nodes);
      else atRule.remove(); // the `@layer theme, base, components, utilities;` declaration
    });
    // 2. Scope every selector to the editor roots.
    root.walkRules(rule => {
      const parent = rule.parent;
      if (parent?.type === 'atrule' && AT_RULES_WITHOUT_SELECTORS.has(parent.name.replace(/^-\w+-/, ''))) return;
      // A nested rule (`&:focus-visible`, from an `@utility`) inherits the scope from its parent: prefixing it
      // again produces `.scope .x { .scope &:focus-visible }`, which is not valid nesting.
      if (parent?.type === 'rule') return;
      // At-rule preludes (@media, @supports) are not selectors; walkRules only yields style rules.
      rule.selector = scopeSelector(rule.selector, scopes);
    });
  },
});
scopePlugin.postcss = true;
