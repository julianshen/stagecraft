// @vitest-environment node
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const html = readFileSync(new URL('./index.html', import.meta.url), 'utf8');
const viewport = html.match(/<meta\s+name="viewport"\s+content="([^"]*)"/)?.[1];

describe('the page viewport', () => {
  it('is the device width, so a phone lays the app out at its own size', () => {
    const fields = Object.fromEntries(viewport.split(',').map((part) => part.trim().split('=')));
    expect(fields).toEqual({ width: 'device-width', 'initial-scale': '1', 'viewport-fit': 'cover' });
  });

  it('leaves page zoom to the user', () => {
    expect(viewport).not.toMatch(/user-scalable|maximum-scale/);
  });
});
