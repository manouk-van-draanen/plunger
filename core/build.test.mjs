// The plugin's copies must match core/. Fix with: node core/build.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { outputs } from './build.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

for (const [rel, expected] of Object.entries(outputs())) {
  test(`${rel} is up to date with core/`, () => {
    assert.equal(readFileSync(join(root, rel), 'utf8').replace(/\r\n/g, '\n'), expected, 'run: node core/build.mjs');
  });
}
