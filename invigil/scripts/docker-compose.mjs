#!/usr/bin/env node
/**
 * Cross-platform Docker Compose wrapper.
 * Tries docker compose v2, docker-compose v1, and sudo variants.
 */
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';

const args = process.argv.slice(2);
const shell = process.platform === 'win32';
const composeFile = existsSync('docker-compose.yml') ? ['-f', 'docker-compose.yml'] : [];

function run(command, commandArgs) {
  return spawnSync(command, commandArgs, { stdio: 'inherit', shell });
}

function available(command, commandArgs) {
  const result = spawnSync(command, commandArgs, { shell, stdio: 'ignore' });
  return result.status === 0;
}

const candidates = [
  ['docker', ['compose', ...composeFile, ...args]],
  ['docker-compose', [...composeFile, ...args]],
  ['sudo', ['docker', 'compose', ...composeFile, ...args]],
  ['sudo', ['docker-compose', ...composeFile, ...args]],
];

for (const [command, commandArgs] of candidates) {
  const probe = commandArgs[0] === 'compose' || commandArgs[0] === 'docker-compose'
    ? (command === 'sudo' ? ['docker', 'compose', 'version'] : [commandArgs[0] === 'compose' ? 'compose' : 'docker-compose', 'version'])
    : null;
  const checkCmd = command === 'sudo' ? 'sudo' : command;
  const checkArgs = probe || (command === 'sudo' ? ['docker', 'compose', 'version'] : ['compose', 'version']);
  if (!available(checkCmd, checkArgs)) continue;
  const result = run(command, commandArgs);
  process.exit(result.status ?? 1);
}

console.error(`
Docker Compose is not available.

Install Docker for your platform:
  • Windows: Docker Desktop — https://docs.docker.com/desktop/install/windows-install/
  • macOS:   Docker Desktop — https://docs.docker.com/desktop/install/mac-install/
  • Linux:   Docker Engine + Compose plugin — https://docs.docker.com/engine/install/

After install, verify with: docker compose version
Or ensure your user can run: sudo docker ps
`);
process.exit(1);
