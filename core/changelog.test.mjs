// Every release has a changelog entry: the version in plugin.json heads the top entry of CHANGELOG.md.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const root = new URL('../', import.meta.url);
const { version } = JSON.parse(fs.readFileSync(new URL('adapters/claude-code/.claude-plugin/plugin.json', root), 'utf8'));
const changelog = fs.readFileSync(new URL('CHANGELOG.md', root), 'utf8');

test('CHANGELOG.md opens with the version in plugin.json', () => {
  const top = changelog.match(/^## (\S+)/m)?.[1];
  assert.equal(top, version, `add a "## ${version} (date)" entry at the top of CHANGELOG.md`);
});
