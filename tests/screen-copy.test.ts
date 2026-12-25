import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { f04Message } from '../src/features/f04/f04.presentation';

const root = fileURLToPath(new URL('../src/', import.meta.url));
const files = readdirSync(root, { recursive: true, encoding: 'utf8' }).filter(file => /\.tsx?$/.test(file));

// People do not know our feature numbers: screens name the feature ("Recommendations"), not "F06".
test('screens show no internal feature code', () => {
  const found: string[] = [];
  for (const file of files) {
    const source = readFileSync(join(root, file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    source.split(/\r?\n/).forEach(raw => {
      const line = raw.replace(/(^|\s)\/\/.*$/, '');
      if (/^\s*(import|export) .* from /.test(line)) return;
      if (/\bF(0[1-9]|1[0-2])\b/.test(line) && !line.includes('approved F04 template')) found.push(`${file}: ${line.trim().slice(0, 160)}`);
    });
  }
  assert.deepEqual(found, []);
});

test('the stored import error about the file template loses its feature code', () => {
  assert.equal(f04Message('CSV header must match the approved F04 template'), 'CSV header must match the approved template');
});
