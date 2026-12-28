// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { JSDOM } from 'jsdom';
import JSZip from 'jszip';
import { pptxAdapter, importPptx, writePptx } from './index.js';
import { importDocument, exportDocument } from '@stagecraft/io';
const deck = { title: 'Headless', sections: [{ id: 'section', name: 'One', slides: ['slide'] }], slides: [
  { id: 'slide', layout: 'blank', elements: [
    { id: 'one', type: 'rect', x: 10, y: 10, w: 100, h: 100, fill: '#ff0000', groupId: 'g', gradient: { from: '#ff0000', to: '#0000ff', angle: 45 } },
    { id: 'two', type: 'rect', x: 120, y: 10, w: 100, h: 100, fill: '#0000ff', groupId: 'g' },
  ] },
] };
describe('Node PPTX adapter', () => {
  it('writes bytes, patches groups/gradients and imports using an explicit local XML runtime', async () => {
    expect(typeof document).toBe('undefined');
    expect(typeof DOMParser).toBe('undefined');
    const window = new JSDOM('').window;
    const xml = { parse: text => new window.DOMParser().parseFromString(text, 'application/xml'), serialize: doc => new window.XMLSerializer().serializeToString(doc) };
    try {
      const { bytes, metadata, diagnostics } = await exportDocument(deck, { adapter: pptxAdapter, xml });
      expect(bytes).toBeInstanceOf(Uint8Array);
      expect(metadata.format).toBe('pptx');
      expect(metadata.fileName).toBe('Headless.pptx');
      expect(diagnostics).toContainEqual(expect.objectContaining({ code: 'source-not-preserved', severity: 'warning' }));
      const zip = await JSZip.loadAsync(bytes);
      const slide = await zip.file('ppt/slides/slide1.xml').async('string');
      expect(slide).toContain('<p:grpSp>');
      expect(slide).toContain('<a:gradFill');
      const result = await importDocument(bytes, { adapter: pptxAdapter, xml });
      expect(result.document.title).toBe('Headless');
      expect(result.diagnostics).toContainEqual(expect.objectContaining({ code: 'conversion-subset', severity: 'warning' }));
      expect(result.document.slides).toHaveLength(1);
      expect(result.document.slides[0].elements).toHaveLength(2);
      expect(typeof document).toBe('undefined');
    } finally { window.close(); }
  });
  it('enforces ZIP input limits at the public PPTX import boundary', async () => {
    const window = new JSDOM('').window;
    const xml = { parse: text => new window.DOMParser().parseFromString(text, 'application/xml'), serialize: doc => new window.XMLSerializer().serializeToString(doc) };
    try {
      const bytes = await writePptx(deck, { xml });
      for (const limits of [{ maxBytes: 1 }, { maxEntries: 0 }, { maxEntryBytes: 0 }, { maxExpandedBytes: 0 }]) {
        await expect(importPptx(bytes, { xml, ...limits })).rejects.toThrow();
      }
    } finally { window.close(); }
  });
  it('uses the filename stem as the import title only when the core title is absent', async () => {
    const window = new JSDOM('').window;
    const xml = { parse: text => new window.DOMParser().parseFromString(text, 'application/xml'), serialize: doc => new window.XMLSerializer().serializeToString(doc) };
    try {
      const bytes = await writePptx(deck, { xml });
      expect((await importPptx(bytes, { xml, fileName: 'Board.pptx' })).deck.title).toBe('Headless');

      const zip = await JSZip.loadAsync(bytes);
      const core = xml.parse(await zip.file('docProps/core.xml').async('string'));
      const title = core.getElementsByTagNameNS('http://purl.org/dc/elements/1.1/', 'title')[0];
      expect(title).toBeTruthy();
      title.remove();
      zip.file('docProps/core.xml', xml.serialize(core));
      const untitled = await zip.generateAsync({ type: 'uint8array' });
      expect((await importPptx(untitled, { xml, fileName: 'Board.pptx' })).deck.title).toBe('Board');
    } finally { window.close(); }
  });
  it('needs none for a template field formatted in part, in text or in a table', async () => {
    const runs = [{ text: 'H' }, { text: 'i', color: '#ff0000' }];
    const slides = [{ id: 'a', layout: 'thanks', title: 'Hi', fmt: { title: { runs } } }, { id: 'b', layout: 'table', title: 'T', columns: ['Hi'], rows: [['x']], fmt: { 'columns.0': { runs } } }];
    const zip = await JSZip.loadAsync(await writePptx({ title: 'D', theme: 'indigo', sections: [{ id: 's', name: 'S', slides: ['a', 'b'] }], slides }));
    for (const n of [1, 2]) {
      const part = await zip.file(`ppt/slides/slide${n}.xml`).async('string');
      expect(part).toContain('FF0000');
      expect(part).not.toMatch(/<\/a:r><a:pPr/);
    }
  });
  it('reports a missing XML runtime instead of silently dropping postprocessing', async () => {
    await expect(writePptx(deck)).rejects.toThrow('XML runtime');
  });
  it('rejects malicious XML before calling the injected parser', async () => {
    const zip = new JSZip(); zip.file('ppt/presentation.xml', '<!DOCTYPE p [<!ENTITY x "x">]><p/>');
    const bytes = await zip.generateAsync({ type: 'uint8array' });
    let calls = 0;
    await expect(pptxAdapter.import(bytes, { xml: { parse: () => { calls++; } } })).rejects.toThrow('DTD');
    expect(calls).toBe(0);
  });
});
