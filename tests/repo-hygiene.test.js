// @vitest-environment node
import { execFileSync } from 'node:child_process';
import { lstatSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = path.resolve(__dirname, '..');
const TEXT = /\.(md|js|jsx|mjs|cjs|ts|tsx|json|css|html|svg|xml|toml|ya?ml|sh|txt)$/;
// A home directory at the start of a path, so a URL segment such as `example.com/Users/42/` is not one.
const HOME_PATH = /(?<![\w.:/-])(?:\/(?:Users|home)\/[A-Za-z0-9._-]+\/|\/root\/|[A-Za-z]:\\Users\\[A-Za-z0-9._-]+\\)/;

// Index entries can be deleted on disk mid-refactor, or be symlinks; only regular files carry text.
const trackedTextFiles = () => execFileSync('git', ['ls-files', '-z'], { cwd: ROOT, encoding: 'utf8' })
  .split('\0')
  .filter(file => TEXT.test(file))
  .filter(file => lstatSync(path.join(ROOT, file), { throwIfNoEntry: false })?.isFile());

describe('repository hygiene', () => {
  it('commits no absolute home-directory path, which would publish a local user name', () => {
    const offenders = trackedTextFiles().flatMap(file => {
      const content = readFileSync(path.join(ROOT, file), 'utf8');
      if (!HOME_PATH.test(content)) return [];
      return content.split('\n').flatMap((line, index) => (HOME_PATH.test(line) ? [`${file}:${index + 1}`] : []));
    });
    expect(offenders).toEqual([]);
  });
});
