#!/usr/bin/env node
/**
 * Cross-platform environment file bootstrap (no cp/copy commands).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const files = [
  { example: 'apps/api/.env.example', target: 'apps/api/.env' },
  { example: 'apps/web/.env.example', target: 'apps/web/.env.local' },
];

let created = 0;

for (const { example, target } of files) {
  const examplePath = path.join(root, example);
  const targetPath = path.join(root, target);

  if (!fs.existsSync(examplePath)) {
    console.warn(`[setup] Skipping ${target}: ${example} not found`);
    continue;
  }

  if (fs.existsSync(targetPath)) {
    console.log(`[setup] Exists: ${target}`);
    continue;
  }

  fs.mkdirSync(path.dirname(targetPath), { recursive: true });
  fs.copyFileSync(examplePath, targetPath);
  console.log(`[setup] Created: ${target}`);
  created++;
}

if (created === 0) {
  console.log('[setup] Environment files already configured.');
} else {
  console.log(`[setup] Created ${created} environment file(s).`);
}
