#!/usr/bin/env node
// Copies the shared logic in core/ into the Claude Code plugin, and the plugin's version into it.
// Run after changing core/ or the version in plugin.json:
//   node core/build.mjs
// The copies are committed so the plugin installs without a build step.

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(root, p), 'utf8').replace(/\r\n/g, '\n');
const LIB = 'adapters/claude-code/hooks/lib';

export function outputs() {
  const out = {};
  for (const f of ['tracker.mjs', 'tracker.d.mts', 'rules.mjs', 'rules.d.mts']) out[`${LIB}/${f}`] = read(`core/${f}`);
  // The pane's tab shows the plugin's version, taken from its manifest so the two never differ.
  const { version } = JSON.parse(read('adapters/claude-code/.claude-plugin/plugin.json'));
  out[`${LIB}/version.mjs`] = `// Written by core/build.mjs from .claude-plugin/plugin.json: do not edit.\nexport const VERSION = ${JSON.stringify(version)};\n`;
  out[`${LIB}/version.d.mts`] = 'export declare const VERSION: string\n';
  return out;
}

if (process.argv[1] && /build\.mjs$/.test(process.argv[1])) {
  for (const [rel, content] of Object.entries(outputs())) {
    const file = join(root, rel);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, content);
    console.log(`wrote ${rel}`);
  }
}
