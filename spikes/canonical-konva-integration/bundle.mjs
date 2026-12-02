import { build, preview } from 'vite';
import react from '@vitejs/plugin-react';
import { chromium } from 'playwright';
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(fileURLToPath(new URL('../..', import.meta.url)));
const konvaBudgetBytes = 100 * 1024;
const painterGrowthBudgetBytes = 85 * 1024;

function chunkInventory(chunks) {
  return chunks.map(c => {
    const mods = (c.moduleIds ?? []).map(m => m.replace(/\\/g, '/'));
    const konvaNodeMods = mods.filter(m => /node_modules\/(?:react-konva|konva)\//.test(m));
    const konvaSrcMods = mods.filter(m => /\/packages\/react\/src\/konva\//.test(m));
    return {
      fileName: c.fileName,
      isEntry: Boolean(c.isEntry),
      bytes: Buffer.byteLength(c.code),
      gzipBytes: gzipSync(c.code).length,
      konvaNodeMods: konvaNodeMods.length,
      konvaSrcMods: konvaSrcMods.length,
      konvaNodePaths: konvaNodeMods.map(m => m.match(/node_modules\/(.+)$/)?.[1] ?? m),
    };
  });
}

// 1. Measure standalone KonvaSurfaceShell (externals: react, react-dom, @stagecraft/*)
const konvaShellBuild = await build({
  configFile: false,
  logLevel: 'silent',
  define: { 'process.env.NODE_ENV': '"production"' },
  build: {
    write: false,
    minify: 'oxc',
    lib: {
      entry: path.join(repoRoot, 'packages/react/src/konva/KonvaSurfaceShell.jsx'),
      formats: ['es'],
      fileName: 'konva-surface-shell',
    },
    rolldownOptions: {
      external: [/^react($|\/)/, /^react-dom($|\/)/, /^@stagecraft\/renderer/, /^@stagecraft\/core/],
    },
  },
});
const konvaShellChunks = konvaShellBuild[0].output.filter(c => c.type === 'chunk');
const konvaShellCode = konvaShellChunks.map(c => c.code).join('');
const konvaShellGzip = gzipSync(konvaShellCode).length;
if (konvaShellGzip > konvaBudgetBytes) {
  throw new Error(`Lazy Konva chunk exceeded 100 kB gzip: ${konvaShellGzip}`);
}

// 2. Measure painter main-chunk growth in tests/consumer
const consumerReal = await build({
  configFile: false,
  logLevel: 'silent',
  root: path.join(repoRoot, 'tests/consumer'),
  plugins: [react()],
  build: { write: false },
});
const consumerStub = await build({
  configFile: false,
  logLevel: 'silent',
  root: path.join(repoRoot, 'tests/consumer'),
  plugins: [
    {
      name: 'stub-canonical',
      enforce: 'pre',
      resolveId(id) {
        if (id === '@stagecraft/renderer/canonical') return '\0stub-canonical';
      },
      load(id) {
        if (id === '\0stub-canonical') {
          return 'export const buildCanonicalScene = () => null; export const canonicalTextBodyFontFamilies = () => []; export const canonicalInlineTextFontFamily = () => "sans-serif"; export const canonicalInlineTextMetrics = () => null; export const layoutCanonicalTextBody = () => null; export const resolveCanonicalTextFamily = () => "sans-serif"; export const waitForCanonicalFonts = async () => ({}); export const createCanonicalPaintEnvironment = () => ({}); export const paintCanonicalImage = () => {}; export const paintCanonicalNode = () => {};';
        }
      },
    },
    react(),
  ],
  build: { write: false },
});
const realChunks = chunkInventory(consumerReal.output.filter(c => c.type === 'chunk'));
const realEntry = realChunks.find(c => c.isEntry);
const stubEntry = consumerStub.output.find(c => c.type === 'chunk' && c.isEntry);
const painterGrowthBytes = realEntry.gzipBytes - gzipSync(stubEntry.code).length;
if (painterGrowthBytes > painterGrowthBudgetBytes) {
  throw new Error(`Painter main-chunk growth exceeded 85 kB gzip: ${painterGrowthBytes}`);
}

// 3. Isolated clone (no parent node_modules) for default-SVG and opt-in @stagecraft/react/konva consumers
const tmpBase = mkdtempSync(path.join(os.tmpdir(), 'stagecraft-k2c-isolated-'));
const cloneDir = path.join(tmpBase, 'repo');
try {
  execFileSync('git', ['clone', '--quiet', '--shared', repoRoot, cloneDir], { stdio: 'inherit' });
  // Ensure uncommitted worktree files are not required; clone uses committed HEAD,
  // or if running pre-commit, npm ci installs from lockfile cleanly without parent node_modules.
  execFileSync('npm', ['ci', '--offline', '--ignore-scripts', '--no-audit', '--no-fund'], {
    cwd: cloneDir,
    stdio: 'pipe',
  });

  // 3a. Default-SVG consumer (no Konva anywhere in built graph)
  const defaultAppDir = path.join(cloneDir, 'tests/consumer-default-svg');
  mkdirSync(defaultAppDir, { recursive: true });
  writeFileSync(path.join(defaultAppDir, 'index.html'), '<!doctype html><html><body><div id="root"></div><script type="module" src="/main.jsx"></script></body></html>');
  writeFileSync(path.join(defaultAppDir, 'main.jsx'), `
import React from 'react';
import { createRoot } from 'react-dom/client';
import { StagecraftEditor, DeckList, NotesPanel } from '@stagecraft/react';
import { EditorProvider } from '@stagecraft/react/editor';
import { CanonicalEditorSurface } from '@stagecraft/react/canonical';
import { SAMPLE_DECK, createDocument, createEditor, documentPlugin, presentationPlugin } from '@stagecraft/core';
import '@stagecraft/react/styles.css';

const editor = createEditor({
  document: createDocument({ slides: [{ id: 's1', objects: [], extensions: { stagecraftAuthored: true } }] }),
  plugins: [documentPlugin, presentationPlugin],
});
createRoot(document.getElementById('root')).render(
  <EditorProvider editor={editor}>
    <DeckList items={[{ id: '1', title: 'Demo' }]} onSelect={() => {}} />
    <CanonicalEditorSurface />
    <StagecraftEditor defaultDeck={SAMPLE_DECK} style={{ height: 720 }} />
  </EditorProvider>
);
`);
  const defaultOutDir = path.join(cloneDir, 'dist-default-svg');
  const defaultBuilt = await build({
    configFile: false,
    logLevel: 'silent',
    root: defaultAppDir,
    plugins: [react()],
    build: { outDir: defaultOutDir, emptyOutDir: true },
  });
  const defaultChunks = chunkInventory(defaultBuilt.output.filter(c => c.type === 'chunk'));
  const defaultKonvaLeak = defaultChunks.some(c => c.konvaNodeMods > 0 || c.konvaSrcMods > 0);
  if (defaultKonvaLeak) {
    throw new Error(`Default-SVG consumer graph contained konva modules: ${JSON.stringify(defaultChunks)}`);
  }

  // Runtime check for default-SVG PresentationEditor (surface unset):
  // confirm no Konva chunk request is made and globalThis.Konva === undefined.
  const defaultPresDir = path.join(cloneDir, 'tests/consumer-default-presentation');
  const defaultPresOutDir = path.join(cloneDir, 'dist-default-pres');
  mkdirSync(defaultPresDir, { recursive: true });
  writeFileSync(path.join(defaultPresDir, 'index.html'), '<!doctype html><html><body><div id="root"></div><script type="module" src="/main.jsx"></script></body></html>');
  writeFileSync(path.join(defaultPresDir, 'main.jsx'), `
import React from 'react';
import { createRoot } from 'react-dom/client';
import { createDocument, createEditor, documentPlugin, presentationPlugin } from '@stagecraft/core';
import { EditorProvider } from '@stagecraft/react/editor';
import { PresentationEditor } from '@stagecraft/react/presentation';
import '@stagecraft/react/styles.css';

const editor = createEditor({
  document: createDocument({ slides: [{ id: 's1', objects: [], extensions: { stagecraftAuthored: true } }] }),
  plugins: [documentPlugin, presentationPlugin],
});
createRoot(document.getElementById('root')).render(
  <EditorProvider editor={editor}>
    <PresentationEditor />
  </EditorProvider>
);
`);
  await build({
    configFile: false,
    logLevel: 'silent',
    root: defaultPresDir,
    plugins: [react()],
    build: { outDir: defaultPresOutDir, emptyOutDir: true },
  });

  let runtimeCheck;
  const previewServer = await preview({
    configFile: false,
    root: defaultPresDir,
    preview: { port: 4198, strictPort: true },
    build: { outDir: defaultPresOutDir },
  });
  const launchOpts = process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {};
  const browser = await chromium.launch(launchOpts);
  try {
    const page = await browser.newPage();
    const requestedUrls = [];
    page.on('request', req => requestedUrls.push(req.url()));
    await page.goto(previewServer.resolvedUrls.local[0]);
    await page.waitForSelector('[aria-label="Slide canvas"] svg');
    const globalKonva = await page.evaluate(() => globalThis.Konva);
    const konvaRequests = requestedUrls.filter(u => /konva/i.test(u));
    if (konvaRequests.length > 0 || globalKonva !== undefined) {
      throw new Error(`Runtime default-SVG leaked Konva: requests=${JSON.stringify(konvaRequests)}, globalKonva=${String(globalKonva)}`);
    }
    runtimeCheck = {
      totalRequests: requestedUrls.length,
      konvaRequests: konvaRequests.length,
      globalKonvaDefined: globalKonva !== undefined,
    };
  } finally {
    await browser.close();
    previewServer.httpServer.close();
  }

  // 3b. Opt-in @stagecraft/react/konva consumer in isolated clone + runtime smoke
  const optInAppDir = path.join(cloneDir, 'tests/consumer-optin-konva');
  const optInOutDir = path.join(cloneDir, 'dist-optin-konva');
  mkdirSync(optInAppDir, { recursive: true });
  writeFileSync(path.join(optInAppDir, 'index.html'), '<!doctype html><html><body><div id="root"></div><script type="module" src="/main.jsx"></script></body></html>');
  writeFileSync(path.join(optInAppDir, 'main.jsx'), `
import React from 'react';
import { createRoot } from 'react-dom/client';
import { createDocument, createEditor, documentPlugin, presentationPlugin } from '@stagecraft/core';
import { EditorProvider } from '@stagecraft/react/editor';
import { PresentationEditorProvider } from '@stagecraft/react/presentation';
import { KonvaPresentationCanvas } from '@stagecraft/react/konva';
import '@stagecraft/react/styles.css';

const editor = createEditor({
  document: createDocument({
    slides: [{
      id: 's1',
      background: { type: 'solid', color: '#ffffff' },
      objects: [{
        id: 'r1',
        type: 'shape',
        shape: 'rect',
        fill: '#2563eb',
        geometry: { x: 914400, y: 914400, width: 1828800, height: 914400, rotation: 0 },
        extensions: { stagecraftAuthored: true },
      }],
      extensions: { stagecraftAuthored: true },
    }],
  }),
  plugins: [documentPlugin, presentationPlugin],
});
createRoot(document.getElementById('root')).render(
  <EditorProvider editor={editor}>
    <PresentationEditorProvider>
      <KonvaPresentationCanvas onSurfaceChange={() => {}} style={{ height: 720 }} />
    </PresentationEditorProvider>
  </EditorProvider>
);
`);
  const optInBuilt = await build({
    configFile: false,
    logLevel: 'silent',
    root: optInAppDir,
    plugins: [react()],
    build: { outDir: optInOutDir, emptyOutDir: true },
  });
  const optInChunks = chunkInventory(optInBuilt.output.filter(c => c.type === 'chunk'));
  const optInEntry = optInChunks.find(c => c.isEntry);
  const optInLazyKonva = optInChunks.find(c => !c.isEntry && c.konvaNodeMods > 0);
  if (!optInEntry || optInEntry.konvaNodeMods > 0) {
    throw new Error(`Opt-in entry chunk eagerly bundled konva: ${JSON.stringify(optInEntry)}`);
  }
  if (!optInLazyKonva || optInLazyKonva.gzipBytes > konvaBudgetBytes) {
    throw new Error(`Opt-in lazy Konva chunk missing or over budget: ${JSON.stringify(optInLazyKonva)}`);
  }

  let optInRuntimeCheck;
  const optInPreview = await preview({
    configFile: false,
    root: optInAppDir,
    preview: { port: 4197, strictPort: true },
    build: { outDir: optInOutDir },
  });
  const optInBrowser = await chromium.launch(launchOpts);
  try {
    const page = await optInBrowser.newPage();
    const pageErrors = [];
    const requestedUrls = [];
    page.on('pageerror', err => pageErrors.push(String(err)));
    page.on('request', req => requestedUrls.push(req.url()));
    await page.goto(optInPreview.resolvedUrls.local[0]);
    await page.waitForSelector('.stagecraft-konva-stage-viewport canvas');
    const konvaChunkRequests = requestedUrls.filter(u => /KonvaSurfaceShell/i.test(u));
    if (konvaChunkRequests.length === 0 || pageErrors.length > 0) {
      throw new Error(`Opt-in runtime smoke failed: chunkReqs=${JSON.stringify(konvaChunkRequests)}, pageErrors=${JSON.stringify(pageErrors)}`);
    }
    optInRuntimeCheck = {
      konvaChunkRequests: konvaChunkRequests.length,
      canvasMounted: true,
      pageErrors: pageErrors.length,
    };
  } finally {
    await optInBrowser.close();
    optInPreview.httpServer.close();
  }

  console.log(JSON.stringify({
    konvaShellStandalone: { bytes: Buffer.byteLength(konvaShellCode), gzipBytes: konvaShellGzip, budgetBytes: konvaBudgetBytes },
    consumerRealChunks: realChunks,
    painterMainChunkGrowth: {
      withCanonicalGzip: realEntry.gzipBytes,
      withoutCanonicalGzip: gzipSync(stubEntry.code).length,
      growthGzipBytes: painterGrowthBytes,
      budgetBytes: painterGrowthBudgetBytes,
    },
    isolatedDefaultSvgConsumer: { chunks: defaultChunks },
    isolatedDefaultPresentationRuntime: runtimeCheck,
    isolatedOptInKonvaConsumer: { chunks: optInChunks },
    isolatedOptInKonvaRuntime: optInRuntimeCheck,
  }, null, 2));
} finally {
  rmSync(tmpBase, { recursive: true, force: true });
}
