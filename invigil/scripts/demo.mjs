#!/usr/bin/env node
/**
 * One-command demo bootstrap:
 *   env setup → Docker infra → DB push + seed → API + Web
 *
 * Usage: npm run demo
 */
import { spawn, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const shell = true;

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function run(label, command, args, { optional = false } = {}) {
  if (label) console.log(`\n→ ${label}`);
  const result = spawnSync(command, args, { cwd: root, stdio: 'inherit', shell });
  if (result.status !== 0 && !optional) {
    console.error(`\n✗ Failed: ${label || command}`);
    process.exit(result.status ?? 1);
  }
  return result.status === 0;
}

function portOpen(host, port, timeoutMs = 2000) {
  return new Promise((resolve) => {
    const socket = net.createConnection({ host, port });
    const done = (ok) => {
      socket.destroy();
      resolve(ok);
    };
    socket.setTimeout(timeoutMs);
    socket.on('connect', () => done(true));
    socket.on('timeout', () => done(false));
    socket.on('error', () => done(false));
  });
}

async function waitForService(host, port, label, attempts = 30) {
  process.stdout.write(`  Waiting for ${label}`);
  for (let i = 0; i < attempts; i++) {
    if (await portOpen(host, port)) {
      console.log(' — ready');
      return true;
    }
    process.stdout.write('.');
    await sleep(2000);
  }
  console.log(' — timeout');
  return false;
}

function printBanner() {
  console.log(`
╔══════════════════════════════════════════════════════════╗
║           Invigil — Demo bootstrap                       ║
╚══════════════════════════════════════════════════════════╝
`);
}

function printReady() {
  console.log(`
╔══════════════════════════════════════════════════════════╗
║  Demo is ready                                           ║
╠══════════════════════════════════════════════════════════╣
║  Web     http://localhost:3000                           ║
║  API     http://localhost:4000                         ║
╠══════════════════════════════════════════════════════════╣
║  admin@invigil.dev       / admin1234   (Super Admin)    ║
║  invigilator@invigil.dev / admin1234   (Live invigilation)║
║  priya@example.com       / Candidate@123 (Candidate)    ║
║  kabir@example.com       / Candidate@123 (Waiting room)   ║
╚══════════════════════════════════════════════════════════╝
Press Ctrl+C to stop API and Web.
`);
}

async function main() {
  printBanner();

  run('Setting up environment files', 'node', ['scripts/setup-env.mjs']);

  if (!existsSync(path.join(root, 'node_modules'))) {
    run('Installing npm dependencies', 'npm', ['install']);
  }

  console.log('\n[1/4] Infrastructure (Postgres, Redis, MinIO, Meilisearch)');
  const infraOk = run(null, 'node', [
    'scripts/docker-compose.mjs',
    'up',
    '-d',
    'postgres',
    'redis',
    'minio',
    'meilisearch',
  ], { optional: true });

  if (!infraOk) {
    console.warn('\n⚠ Docker Compose failed — checking if services are already running locally…');
    const pgUp = await portOpen('127.0.0.1', 5432);
    const redisUp = await portOpen('127.0.0.1', 6379);
    if (!pgUp) {
      console.error('PostgreSQL is not reachable on :5432. Install Docker or start Postgres manually.');
      process.exit(1);
    }
    if (!redisUp) {
      console.warn('Redis is not reachable on :6379 — rate limits/cache may use fallbacks.');
    }
  }

  console.log('\n[2/4] Waiting for core services');
  await waitForService('127.0.0.1', 5432, 'PostgreSQL');
  await waitForService('127.0.0.1', 6379, 'Redis');

  console.log('\n[3/4] Database schema + demo seed');
  run(null, 'npm', ['run', 'db:generate']);
  run(null, 'npm', ['run', 'db:push']);
  run(null, 'npm', ['run', 'db:seed']);

  run('Initializing MinIO + Meilisearch', 'node', ['scripts/init-infra.mjs'], { optional: true });

  console.log('\n[4/4] Starting API + Web dev servers');
  printReady();

  const dev = spawn('npm', ['run', 'dev'], { cwd: root, stdio: 'inherit', shell });

  const shutdown = () => {
    dev.kill('SIGTERM');
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);

  dev.on('exit', (code) => process.exit(code ?? 0));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
