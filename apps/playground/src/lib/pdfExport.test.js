import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';

// --- Mock the heavy, dynamically-imported deps at the module boundary (jsdom
// can't rasterize; per CLAUDE.md we never invoke real jsPDF/rasterizer output). ---
const addPage = vi.fn();
const addImage = vi.fn();
const save = vi.fn();
const jsPDFCtor = vi.fn(function () { return { addPage, addImage, save }; });
vi.mock('jspdf', () => ({ jsPDF: jsPDFCtor }));

// The raster has its own tests; here it only stands for a slide's picture.
const raster = vi.fn(async ({ slide }) => new TextEncoder().encode(`jpeg of ${slide.id}`));
vi.mock('@stagecraft/react/lib/slideRaster.js', () => ({ slideRasterizer: () => raster }));

const { exportToPDF } = await import('./pdfExport.js');

const deck = (n, title = 'My Deck') => {
  const ids = Array.from({ length: n }, (_, i) => `s${i}`);
  return {
    title,
    slides: ids.map((id) => ({ id, layout: 'text', title: id, body: 'x' })),
    sections: [{ id: 'sec', name: 'Sec', slides: ids }],
  };
};

describe('exportToPDF', () => {
  beforeEach(() => {
    addPage.mockClear(); addImage.mockClear(); save.mockClear();
    jsPDFCtor.mockClear(); raster.mockClear();
  });

  it('assembles one page per slide in flattenDeck order and saves a .pdf [AC-1.1]', async () => {
    await exportToPDF(deck(3));
    // 3 slides → 1 initial page + 2 addPage calls; one image per slide.
    expect(jsPDFCtor).toHaveBeenCalledTimes(1);
    expect(addPage).toHaveBeenCalledTimes(2);
    expect(addImage).toHaveBeenCalledTimes(3);
    expect(save).toHaveBeenCalledTimes(1);
    expect(save.mock.calls[0][0]).toMatch(/\.pdf$/);
    expect(save.mock.calls[0][0]).toContain('My Deck');
    expect(raster.mock.calls.map(([{ slide }]) => slide.id)).toEqual(['s0', 's1', 's2']);
  });

  it('pins page geometry: landscape 1920x1080, full-bleed image, addPage per extra slide [AC-1.1]', async () => {
    await exportToPDF(deck(2));
    expect(jsPDFCtor).toHaveBeenCalledWith(expect.objectContaining({
      orientation: 'landscape', unit: 'px', format: [1920, 1080],
    }));
    expect(addPage).toHaveBeenCalledWith([1920, 1080], 'landscape'); // the 2nd slide's page
    // every image is placed full-bleed at the page origin
    for (const call of addImage.mock.calls) {
      expect(call.slice(1, 6)).toEqual(['JPEG', 0, 0, 1920, 1080]);
    }
  });

  it('a single-slide deck makes no addPage (uses the initial page) [AC-1.1]', async () => {
    await exportToPDF(deck(1));
    expect(addImage).toHaveBeenCalledTimes(1);
    expect(addPage).not.toHaveBeenCalled();
  });

  it('slices to the inclusive 1-indexed range; null range exports all [AC-1.2]', async () => {
    await exportToPDF(deck(5), { range: { from: 2, to: 4 } });
    expect(addImage).toHaveBeenCalledTimes(3);      // slides 2,3,4
    expect(addPage).toHaveBeenCalledTimes(2);
    addImage.mockClear(); addPage.mockClear();
    await exportToPDF(deck(5));                      // null range → all 5
    expect(addImage).toHaveBeenCalledTimes(5);
  });

  it('dynamically imports jspdf (no eager import) [AC-1.4]', () => {
    const src = readFileSync('apps/playground/src/lib/pdfExport.js', 'utf8'); // vitest cwd = project root
    expect(src).toMatch(/import\(\s*['"]jspdf['"]\s*\)/);
    expect(src).not.toMatch(/^\s*import\s+.*from\s+['"]jspdf['"]/m);
  });

  it('exports nothing (no jsPDF, no save) when the range selects zero slides [AC-1.2]', async () => {
    await exportToPDF(deck(3), { range: { from: 5, to: 6 } }); // out of range → empty slice
    expect(jsPDFCtor).not.toHaveBeenCalled();
    expect(save).not.toHaveBeenCalled();
  });

  it('exports nothing for a 0-slide deck, and for a reversed range [AC-1.2]', async () => {
    await exportToPDF(deck(0));                       // genuinely empty deck
    expect(jsPDFCtor).not.toHaveBeenCalled();
    await exportToPDF(deck(3), { range: { from: 4, to: 2 } }); // from>to at the lib boundary
    expect(jsPDFCtor).not.toHaveBeenCalled();
    expect(save).not.toHaveBeenCalled();
  });

  it('sanitises the deck title into a safe filename; empty title → deck.pdf [filename]', async () => {
    await exportToPDF(deck(1, 'Q3/Board\nReview'));   // path sep + control char
    expect(save.mock.calls[0][0]).toBe('Q3-Board Review.pdf');
    save.mockClear();
    await exportToPDF(deck(1, ''));                   // no title → fallback
    expect(save.mock.calls[0][0]).toBe('deck.pdf');
  });

  it('puts the picture of each slide on its page', async () => {
    await exportToPDF(deck(2));
    expect(raster.mock.calls.map(([props]) => [props.slide.id, props.sectionName, props.num, props.total]))
      .toEqual([['s0', 'Sec', 1, 2], ['s1', 'Sec', 2, 2]]);
    expect(addImage.mock.calls.map(([bytes, ...rest]) => [new TextDecoder().decode(bytes), ...rest.slice(0, 5)]))
      .toEqual([['jpeg of s0', 'JPEG', 0, 0, 1920, 1080], ['jpeg of s1', 'JPEG', 0, 0, 1920, 1080]]);
    expect(save).toHaveBeenCalledTimes(1);
  });

  it('numbers the slides of a range by their place in the deck, as the PPTX export does', async () => {
    await exportToPDF(deck(5), { range: { from: 2, to: 3 } });
    expect(raster.mock.calls.map(([props]) => [props.slide.id, props.num, props.total])).toEqual([['s1', 2, 5], ['s2', 3, 5]]);
  });

  it('names each page\'s picture', async () => { // so that jsPDF never takes one for another by its first bytes
    await exportToPDF(deck(3));
    const names = addImage.mock.calls.map((call) => call[6]);
    expect(names.every(Boolean)).toBe(true);
    expect(new Set(names).size).toBe(3);
  });

  it('sizes every page to the deck', async () => {
    await exportToPDF({ ...deck(2), size: { h: 1440 } });
    expect(jsPDFCtor).toHaveBeenCalledWith(expect.objectContaining({ orientation: 'landscape', format: [1920, 1440] }));
    expect(addPage).toHaveBeenCalledWith([1920, 1440], 'landscape');
    expect(addImage.mock.calls[1].slice(1, 6)).toEqual(['JPEG', 0, 0, 1920, 1440]);
  });

  it('stands a page up for a deck taller than it is wide', async () => { // jsPDF would swap the sides of a "landscape" one
    await exportToPDF({ ...deck(2), size: { h: 2560 } });
    expect(jsPDFCtor).toHaveBeenCalledWith(expect.objectContaining({ orientation: 'portrait', format: [1920, 2560] }));
    expect(addPage).toHaveBeenCalledWith([1920, 2560], 'portrait');
  });

  it('scales a page past the longest a PDF can have, slide and all', async () => { // jsPDF would cut the page short instead
    await exportToPDF({ ...deck(2), size: { h: 21600 } });
    expect(jsPDFCtor).toHaveBeenCalledWith(expect.objectContaining({ format: [960, 10800] }));
    expect(addPage).toHaveBeenCalledWith([960, 10800], 'portrait');
    expect(addImage.mock.calls[1].slice(1, 6)).toEqual(['JPEG', 0, 0, 960, 10800]);
  });

  it('rejects and saves nothing when a slide cannot be drawn [AC-1.5]', async () => {
    raster.mockRejectedValueOnce(new Error('canvas boom'));
    await expect(exportToPDF(deck(2))).rejects.toThrow('canvas boom');
    expect(save).not.toHaveBeenCalled();
  });
});
