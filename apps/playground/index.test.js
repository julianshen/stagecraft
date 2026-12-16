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

describe('the page as a Home Screen app', () => {
  it('links a manifest that opens the app on the whole screen, and lets iOS do the same', () => {
    expect(html).toMatch(/<link rel="manifest" href="\.\/manifest\.webmanifest"/);
    expect(html).toMatch(/<meta name="apple-mobile-web-app-capable" content="yes"/);
    expect(html).toMatch(/<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent"/);
    expect(html).toMatch(/<link rel="apple-touch-icon" href="\.\/icon-180\.png"/);
    const manifest = JSON.parse(readFileSync(new URL('./public/manifest.webmanifest', import.meta.url), 'utf8'));
    expect(manifest).toMatchObject({ name: 'Stagecraft', display: 'fullscreen', start_url: './' });
    expect(manifest.icons.map((icon) => icon.sizes)).toEqual(['192x192', '512x512']);
  });
});
