import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { Client } from 'minio';
import { mkdir, readFile, writeFile, access } from 'fs/promises';
import { dirname, join } from 'path';

export type StoredObject = { key: string; url: string; backend: 'minio' | 'local' };

@Injectable()
export class StorageService implements OnModuleInit {
  private readonly logger = new Logger(StorageService.name);
  private minio: Client | null = null;
  private bucket = process.env.MINIO_BUCKET || 'invigil';
  private readonly localRoot = join(process.cwd(), 'uploads');
  private readonly useMinio = process.env.STORAGE_BACKEND === 'minio' && !!process.env.MINIO_ENDPOINT;

  async onModuleInit() {
    if (!this.useMinio) {
      this.logger.log('Storage: local filesystem (uploads/)');
      await mkdir(this.localRoot, { recursive: true });
      return;
    }
    const endPoint = process.env.MINIO_ENDPOINT || 'localhost';
    const port = Number(process.env.MINIO_PORT || 9000);
    this.minio = new Client({
      endPoint,
      port,
      useSSL: process.env.MINIO_USE_SSL === 'true',
      accessKey: process.env.MINIO_ACCESS_KEY || 'minioadmin',
      secretKey: process.env.MINIO_SECRET_KEY || 'minioadmin',
    });
    try {
      const exists = await this.minio.bucketExists(this.bucket);
      if (!exists) await this.minio.makeBucket(this.bucket);
      this.logger.log(`Storage: MinIO bucket "${this.bucket}" ready`);
    } catch (e) {
      this.logger.warn(`MinIO unavailable, falling back to local storage: ${e instanceof Error ? e.message : e}`);
      this.minio = null;
    }
  }

  get enabled() {
    return !!this.minio;
  }

  async upload(key: string, data: Buffer, contentType: string): Promise<StoredObject> {
    if (this.minio) {
      await this.minio.putObject(this.bucket, key, data, data.length, { 'Content-Type': contentType });
      return { key, url: this.objectUrl(key), backend: 'minio' };
    }
    const filePath = join(this.localRoot, key);
    await mkdir(dirname(filePath), { recursive: true });
    await writeFile(filePath, data);
    return { key, url: filePath, backend: 'local' };
  }

  async download(key: string): Promise<Buffer> {
    if (this.minio) {
      const stream = await this.minio.getObject(this.bucket, key);
      const chunks: Buffer[] = [];
      for await (const chunk of stream) chunks.push(Buffer.from(chunk));
      return Buffer.concat(chunks);
    }
    return readFile(join(this.localRoot, key));
  }

  async exists(key: string): Promise<boolean> {
    try {
      if (this.minio) {
        await this.minio.statObject(this.bucket, key);
        return true;
      }
      await access(join(this.localRoot, key));
      return true;
    } catch {
      return false;
    }
  }

  async presignedUrl(key: string, expirySec = 3600): Promise<string> {
    if (this.minio) return this.minio.presignedGetObject(this.bucket, key, expirySec);
    return join(this.localRoot, key);
  }

  objectUrl(key: string) {
    const publicBase = process.env.MINIO_PUBLIC_URL;
    if (this.minio && publicBase) return `${publicBase.replace(/\/$/, '')}/${this.bucket}/${key}`;
    return key;
  }

  toStorageKey(stored: string) {
    if (stored.includes('uploads/')) return stored.split('uploads/').pop()!;
    if (stored.includes('uploads\\')) return stored.split('uploads\\').pop()!;
    return stored.replace(/^\/+/, '');
  }

  async toDisplayUrl(stored: string | null | undefined): Promise<string | null> {
    if (!stored) return null;
    if (stored.startsWith('data:') || stored.startsWith('http://') || stored.startsWith('https://')) return stored;
    try {
      const key = this.toStorageKey(stored);
      const buffer = await this.download(key);
      const ext = key.split('.').pop()?.toLowerCase();
      const mime =
        ext === 'png' ? 'image/png'
        : ext === 'webp' ? 'image/webp'
        : ext === 'svg' ? 'image/svg+xml'
        : ext === 'jpg' || ext === 'jpeg' ? 'image/jpeg'
        : 'application/octet-stream';
      return `data:${mime};base64,${buffer.toString('base64')}`;
    } catch {
      return null;
    }
  }

  decodeDataUrl(input: string) {
    const match = /^data:([^;]+);base64,(.+)$/i.exec(input.trim());
    const mime = match?.[1]?.toLowerCase() || 'application/octet-stream';
    const raw = match?.[2] || input.trim();
    const buffer = Buffer.from(raw, 'base64');
    if (!buffer.length || buffer.length > 12 * 1024 * 1024) throw new Error('Invalid or oversized payload');
    const ext =
      mime.includes('png') ? '.png'
      : mime.includes('webp') ? '.webp'
      : mime.includes('jpeg') || mime.includes('jpg') ? '.jpg'
      : mime.includes('pdf') ? '.pdf'
      : mime.includes('webm') ? '.webm'
      : '.bin';
    return { buffer, mime, ext };
  }

  async ping(): Promise<boolean> {
    if (this.minio) {
      try {
        await this.minio.bucketExists(this.bucket);
        return true;
      } catch {
        return false;
      }
    }
    try {
      await access(this.localRoot);
      return true;
    } catch {
      return false;
    }
  }
}
