#!/usr/bin/env node
/**
 * Cross-platform Docker Compose wrapper.
 * Tries `docker compose` (v2 plugin) first, then `docker-compose` (v1).
 * Works on Windows, macOS, and Linux.
 */
import { spawnSync } from 'node:child_process';

const args = process.argv.slice(2);
const shell = process.platform === 'win32';

function run(command, commandArgs) {
  return spawnSync(command, commandArgs, { stdio: 'inherit', shell });
}

function available(command, commandArgs) {
  const result = spawnSync(command, commandArgs, { shell, stdio: 'ignore' });
  return result.status === 0;
}

if (available('docker', ['compose', 'version'])) {
  const result = run('docker', ['compose', ...args]);
  process.exit(result.status ?? 1);
}

if (available('docker-compose', ['version'])) {
  const result = run('docker-compose', args);
  process.exit(result.status ?? 1);
}

console.error(`
Docker Compose is not available.

Install Docker for your platform:
  • Windows: Docker Desktop — https://docs.docker.com/desktop/install/windows-install/
  • macOS:   Docker Desktop — https://docs.docker.com/desktop/install/mac-install/
  • Linux:   Docker Engine + Compose plugin — https://docs.docker.com/engine/install/

After install, verify with: docker compose version
`);
process.exit(1);
