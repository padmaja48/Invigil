#!/usr/bin/env node
/**
 * Bootstrap MinIO buckets and Meilisearch index after infra starts.
 */
import { Client } from 'minio';
import { MeiliSearch } from 'meilisearch';

const MINIO_ENDPOINT = process.env.MINIO_ENDPOINT || 'localhost';
const MINIO_PORT = Number(process.env.MINIO_PORT || 9000);
const MINIO_BUCKET = process.env.MINIO_BUCKET || 'invigil';
const MEILI_HOST = process.env.MEILI_HOST || 'http://localhost:7700';
const MEILI_INDEX = process.env.MEILI_INDEX_QUESTIONS || 'question_bank';

async function wait(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function initMinio() {
  const client = new Client({
    endPoint: MINIO_ENDPOINT,
    port: MINIO_PORT,
    useSSL: process.env.MINIO_USE_SSL === 'true',
    accessKey: process.env.MINIO_ACCESS_KEY || 'minioadmin',
    secretKey: process.env.MINIO_SECRET_KEY || 'minioadmin',
  });
  for (let i = 0; i < 15; i++) {
    try {
      const exists = await client.bucketExists(MINIO_BUCKET);
      if (!exists) await client.makeBucket(MINIO_BUCKET);
      console.log(`[init-infra] MinIO bucket "${MINIO_BUCKET}" ready`);
      return true;
    } catch {
      await wait(2000);
    }
  }
  console.warn('[init-infra] MinIO not reachable — app will use local filesystem fallback');
  return false;
}

async function initMeili() {
  const client = new MeiliSearch({ host: MEILI_HOST, apiKey: process.env.MEILI_MASTER_KEY });
  for (let i = 0; i < 15; i++) {
    try {
      await client.health();
      const index = client.index(MEILI_INDEX);
      await index.updateSettings({
        searchableAttributes: ['prompt', 'skill', 'topic', 'tags'],
        filterableAttributes: ['organizationId', 'type', 'difficulty', 'skill', 'topic'],
        sortableAttributes: ['updatedAt', 'points'],
      });
      console.log(`[init-infra] Meilisearch index "${MEILI_INDEX}" ready`);
      return true;
    } catch {
      await wait(2000);
    }
  }
  console.warn('[init-infra] Meilisearch not reachable — search falls back to database');
  return false;
}

async function main() {
  console.log('[init-infra] Bootstrapping infrastructure…');
  await Promise.all([initMinio(), initMeili()]);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
