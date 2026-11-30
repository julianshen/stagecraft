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
