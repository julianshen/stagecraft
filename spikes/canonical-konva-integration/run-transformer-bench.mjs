import { build, preview } from 'vite';
import react from '@vitejs/plugin-react';
import { chromium } from 'playwright';
import { mkdtempSync, rmSync } from 'node:fs';
import { execSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const spikeDir = path.dirname(fileURLToPath(import.meta.url));
const loadAverage = () => os.loadavg().map(value => Number(value.toFixed(2)));
const outDir = mkdtempSync(path.join(os.tmpdir(), 'stagecraft-konva-transformer-bench-'));

try {
  await build({
    configFile: false,
    logLevel: 'silent',
    root: spikeDir,
    plugins: [react()],
    build: {
      outDir,
      emptyOutDir: true,
      minify: 'oxc',
      rollupOptions: {
        input: path.join(spikeDir, 'transformer-bench.html'),
      },
    },
  });

  const server = await preview({
    configFile: false,
    root: spikeDir,
    preview: { port: 4197, strictPort: true },
    build: { outDir },
  });

  try {
    const launchOpts = process.env.CHROMIUM_PATH
      ? { executablePath: process.env.CHROMIUM_PATH }
      : {};
    const browser = await chromium.launch(launchOpts);
    try {
      const results = [];
      const loadAverageBefore = loadAverage();
      for (const dpr of [1, 2]) {
        const context = await browser.newContext({
          viewport: { width: 1600, height: 900 },
          deviceScaleFactor: dpr,
        });
        const page = await context.newPage();
        await page.goto(`${server.resolvedUrls.local[0]}transformer-bench.html`);
        await page.waitForFunction(() => typeof window.__runKonvaTransformerBench === 'function');
        const res = await page.evaluate(() => window.__runKonvaTransformerBench());
        results.push(res);
        await context.close();
      }

      console.log(JSON.stringify({
        headSha: execSync('git rev-parse HEAD', { cwd: spikeDir }).toString().trim(),
        adrBudgetMapping: {
          'results[].warmRepaintMs.p95': 'ADR 0001 Repaint of a laid-out slide (<= 4 ms)',
          'results[].pointerDownFrameMs.p95': 'ADR 0001 Gesture start: pointerdown capture frame (<= 16 ms)',
          'results[].firstMoveFrameMs.p95': 'ADR 0001 Gesture start: first move frame after pointerdown (<= 16 ms)',
          'results[].drag.flushedFrameMs.p95': 'ADR 0001 Drag / transform frame (<= 8 ms)',
          'results[].resize.flushedFrameMs.p95': 'ADR 0001 Drag / transform frame (<= 8 ms)',
          'results[].selectionRenderTaskMs.p95': 'ADR 0001 Editor selection render task (<= 16 ms)',
          'results[].selectionLatencyMs.p95': 'ADR 0001 Click-to-selection visible latency (report only)',
          'results[].memory.totalBackingWithCacheMB': 'ADR 0001 Editor stage backing store (<= 90 MiB at DPR 2)',
          'results[].memory.gestureCacheBytes': 'ADR 0001 Gesture static-slice cache (<= 30 MiB)',
          'results[].imagePreparation.decodedMemoryMiB': 'KONVA-IMAGES per-source decoded image cap (256 MiB)',
          'results[].imagePreparation.sourceByteCount': 'KONVA-IMAGES per-source image bytes cap (32 MiB)',
        },
        // Identifies the exact source measured even when only that file is swapped for an A/B run.
        konvaStageBlob: execSync('git hash-object packages/react/src/konva/KonvaStage.jsx', { cwd: path.resolve(spikeDir, '../..') }).toString().trim(),
        workingTreeDirty: execSync('git status --porcelain', { cwd: spikeDir }).toString().trim().length > 0,
        loadAverageBefore,
        loadAverageAfter: loadAverage(),
        platform: process.platform,
        arch: process.arch,
        cpus: os.cpus()[0]?.model,
        cpuCount: os.cpus().length,
        node: process.version,
        results,
      }, null, 2));
    } finally {
      await browser.close();
    }
  } finally {
    server.httpServer.close();
  }
} finally {
  rmSync(outDir, { recursive: true, force: true });
}
