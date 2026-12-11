// @vitest-environment node
import { execFileSync } from 'node:child_process';
import { lstatSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const ROOT = path.resolve(__dirname, '..');
const TEXT = /\.(md|js|jsx|mjs|cjs|ts|tsx|json|css|html|svg|xml|toml|ya?ml|sh|txt)$/;
// A home directory at the start of a path, bare or in a `file:` URL; a web URL segment such as
// `https://example.com/Users/42/` is not one.
const NAME = '[A-Za-z0-9._-]+';
const HOME_PATH = new RegExp(String.raw`(?:(?<![\w.:/-])|file:(?://[^/\s]*)?)(?:/(?:Users|home)/${NAME}/|/root/)|(?<!\w)[A-Za-z]:[\\/]Users[\\/]${NAME}[\\/]`);

const SELF = path.relative(ROOT, fileURLToPath(import.meta.url));

// Index entries can be deleted on disk mid-refactor, or be symlinks; only regular files carry text. This
// file spells sample home paths on purpose; the cases below pin the pattern instead.
const trackedTextFiles = () => execFileSync('git', ['ls-files', '-z'], { cwd: ROOT, encoding: 'utf8' })
  .split('\0')
  .filter(file => TEXT.test(file) && file !== SELF)
  .filter(file => lstatSync(path.join(ROOT, file), { throwIfNoEntry: false })?.isFile());

describe('repository hygiene', () => {
  it.each([
    ['/Users/alice/notes.md', true], ['/home/bob/notes.md', true], ['/root/notes.md', true],
    ['file:///Users/alice/notes.md', true], ['file:/Users/alice/notes.md', true],
    ['file://localhost/Users/alice/notes.md', true], ['file://localhost/C:/Users/alice/notes.md', true],
    [String.raw`C:\Users\alice\notes.md`, true], ['file:///C:/Users/alice/notes.md', true],
    ['https://example.com/Users/42/profile', false], ['https://example.com/home/x/y', false],
  ])('recognises %s as a home path: %s', (text, leaks) => {
    expect(HOME_PATH.test(text)).toBe(leaks);
  });

  it('commits no absolute home-directory path, which would publish a local user name', () => {
    const offenders = trackedTextFiles().flatMap(file => {
      const content = readFileSync(path.join(ROOT, file), 'utf8');
      if (!HOME_PATH.test(content)) return [];
      return content.split('\n').flatMap((line, index) => (HOME_PATH.test(line) ? [`${file}:${index + 1}`] : []));
    });
    expect(offenders).toEqual([]);
  });
});
