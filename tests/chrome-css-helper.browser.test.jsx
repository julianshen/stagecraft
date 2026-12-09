import { describe, expect, it } from 'vitest';
import { injectChromeSheets } from './helpers/chromeCss.js';
import { editorChromeCss } from './helpers/editorChromeCss.js';
import uiCss from '../packages/react/src/styles/ui.css?raw';

describe('injectChromeSheets', () => {
  it('appends ui, editor chrome, and extras in order, removes only its own nodes, and rejects non-strings', () => {
    const bystander = document.createElement('style');
    bystander.textContent = '/* bystander */';
    document.head.append(bystander);
    const beforeCount = document.head.querySelectorAll('style').length;

    const cleanup = injectChromeSheets('/* extra-a */', '/* extra-b */');
    const styles = [...document.head.querySelectorAll('style')];
    expect(styles).toHaveLength(beforeCount + 4);
    expect(styles.slice(-4).map(el => el.textContent)).toEqual([
      uiCss,
      editorChromeCss,
      '/* extra-a */',
      '/* extra-b */',
    ]);

    cleanup();
    const afterStyles = [...document.head.querySelectorAll('style')];
    expect(afterStyles).toHaveLength(beforeCount);
    expect(afterStyles).toContain(bystander);
    bystander.remove();

    expect(() => injectChromeSheets({})).toThrow(TypeError);
  });
});
