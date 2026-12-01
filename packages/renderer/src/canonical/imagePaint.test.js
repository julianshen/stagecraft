import { describe, expect, it, vi } from 'vitest';
import { paintCanonicalImage } from './imagePaint.js';

const node = (overrides = {}) => ({ frame: { width: 320, height: 180 }, flipH: false, flipV: false, alpha: 1, ...overrides });
const bitmap = (width, height) => ({ width, height });

describe('canonical image paint guards', () => {
  it('paints nothing, and says so, when there is nothing to paint', () => {
    const context = { save: vi.fn(), restore: vi.fn(), drawImage: vi.fn(), translate: vi.fn(), scale: vi.fn(), globalAlpha: 1 };
    expect(paintCanonicalImage(context, null, bitmap(1, 1))).toBe(false);
    expect(paintCanonicalImage(context, node(), null)).toBe(false);
    expect(paintCanonicalImage(context, node(), bitmap(0, 10))).toBe(false);
    expect(paintCanonicalImage(context, node(), bitmap(10, 0))).toBe(false);
    expect(paintCanonicalImage(context, node({ frame: { width: 0, height: 180 } }), bitmap(10, 10))).toBe(false);
    expect(paintCanonicalImage(context, node({ frame: null }), bitmap(10, 10))).toBe(false);
    expect(context.drawImage).not.toHaveBeenCalled();
    expect(context.save).not.toHaveBeenCalled();
  });

  it('mirrors and fades when asked', () => {
    const context = { save: vi.fn(), restore: vi.fn(), drawImage: vi.fn(), translate: vi.fn(), scale: vi.fn(), globalAlpha: 1 };
    expect(paintCanonicalImage(context, node({ flipH: true, flipV: true, alpha: 0.5 }), bitmap(10, 10))).toBe(true);
    expect(context.translate).toHaveBeenCalledWith(320, 180);
    expect(context.scale).toHaveBeenCalledWith(-1, -1);
    expect(context.globalAlpha).toBe(0.5);
    expect(context.drawImage).toHaveBeenCalledWith(expect.anything(), 0, 0, 10, 10, 0, 0, 320, 180);
    // A single-direction flip still scales both axes.
    const single = { save: vi.fn(), restore: vi.fn(), drawImage: vi.fn(), translate: vi.fn(), scale: vi.fn(), globalAlpha: 1 };
    paintCanonicalImage(single, node({ flipH: true }), bitmap(10, 10));
    expect(single.scale).toHaveBeenCalledWith(-1, 1);
    expect(single.globalAlpha).toBe(1);
  });
});
