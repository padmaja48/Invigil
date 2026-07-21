#!/usr/bin/env node
/**
 * Verify Node.js and optional Docker availability on any OS.
 */
import { spawnSync } from 'node:child_process';

const shell = process.platform === 'win32';
const platform = `${process.platform} (${process.arch})`;

function check(command, args, label) {
  const result = spawnSync(command, args, { shell, encoding: 'utf8' });
  if (result.status === 0) {
    const version = (result.stdout || result.stderr || '').trim().split('\n')[0];
    console.log(`✓ ${label}: ${version}`);
    return true;
  }
  console.log(`✗ ${label}: not found`);
  return false;
}

console.log(`Invigil prerequisites check — ${platform}\n`);

const nodeOk = check('node', ['--version'], 'Node.js');
const npmOk = check('npm', ['--version'], 'npm');

const dockerOk = check('docker', ['--version'], 'Docker');
const composeOk =
  check('docker', ['compose', 'version'], 'Docker Compose v2') ||
  check('docker-compose', ['--version'], 'docker-compose v1');

console.log('');
if (!nodeOk || !npmOk) {
  console.error('Install Node.js 20+ from https://nodejs.org/');
  process.exit(1);
}

if (!dockerOk || !composeOk) {
  console.warn('Docker is optional for local dev if you run PostgreSQL/Redis another way.');
  console.warn('Recommended: Docker Desktop on Windows/macOS, Docker Engine on Linux.');
} else {
  console.log('All recommended tools are available.');
}

process.exit(0);
