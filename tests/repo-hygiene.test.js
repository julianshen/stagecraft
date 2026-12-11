// @vitest-environment node
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = path.resolve(__dirname, '..');
const tracked = execFileSync('git', ['ls-files', '-z'], { cwd: ROOT, encoding: 'utf8' }).split('\0').filter(Boolean);
const TEXT = /\.(md|js|jsx|mjs|cjs|ts|tsx|json|css|html|ya?ml|sh|txt)$/;
const HOME_PATH = /(?:\/Users|\/home)\/[A-Za-z0-9._-]+\//;

describe('repository hygiene', () => {
  it('commits no absolute home-directory path, which would publish a local user name', () => {
    const offenders = tracked
      .filter(file => TEXT.test(file))
      .flatMap(file => readFileSync(path.join(ROOT, file), 'utf8').split('\n')
        .map((line, index) => (HOME_PATH.test(line) ? `${file}:${index + 1}` : null))
        .filter(Boolean));
    expect(offenders).toEqual([]);
  });
});
