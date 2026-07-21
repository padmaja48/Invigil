import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import Redis from 'ioredis';

@Injectable()
export class RedisCacheService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RedisCacheService.name);
  private readonly client: Redis;
  private connected = false;

  constructor() {
    this.client = new Redis(process.env.REDIS_URL || 'redis://localhost:6379', {
      enableOfflineQueue: false,
      lazyConnect: true,
      maxRetriesPerRequest: 1,
    });
    this.client.on('ready', () => { this.connected = true; });
    this.client.on('close', () => { this.connected = false; });
    this.client.on('end', () => { this.connected = false; });
    this.client.on('error', () => { this.connected = false; });
  }

  async onModuleInit() {
    try {
      await this.client.connect();
      this.connected = true;
      this.logger.log('Redis cache connected');
    } catch (error) {
      this.connected = false;
      this.logger.warn(`Redis cache unavailable; falling back to database paths: ${this.message(error)}`);
    }
  }

  async onModuleDestroy() {
    this.client.disconnect();
  }

  async getJson<T>(key: string, label = 'redis'): Promise<T | null> {
    try {
      const value = await this.client.get(key);
      if (!value) {
        this.logger.log(`${label} cache miss: ${key}`);
        return null;
      }
      this.logger.log(`${label} cache hit: ${key}`);
      return JSON.parse(value) as T;
    } catch (error) {
      this.logger.warn(`${label} cache read failed for ${key}: ${this.message(error)}`);
      return null;
    }
  }

  async setJson(key: string, value: unknown, ttlSeconds: number, label = 'redis') {
    try {
      await this.client.set(key, JSON.stringify(value), 'EX', ttlSeconds);
    } catch (error) {
      this.logger.warn(`${label} cache write failed for ${key}: ${this.message(error)}`);
    }
  }

  async deleteByPattern(pattern: string, label = 'redis') {
    try {
      const keys = await this.scanKeys(pattern);
      if (keys.length === 0) return 0;
      await this.client.unlink(...keys);
      this.logger.log(`${label} cache invalidated ${keys.length} key(s): ${pattern}`);
      return keys.length;
    } catch (error) {
      this.logger.warn(`${label} cache invalidation failed for ${pattern}: ${this.message(error)}`);
      return 0;
    }
  }

  async bufferAttemptAnswers(attemptId: string, answers: Record<string, unknown>, ttlSeconds: number) {
    const entries = Object.entries(answers);
    if (entries.length === 0) return true;
    if (!this.connected) return false;
    const key = this.autosaveKey(attemptId);
    try {
      const pipeline = this.client.pipeline();
      for (const [questionId, value] of entries) {
        pipeline.hset(key, questionId, JSON.stringify(value));
      }
      pipeline.expire(key, ttlSeconds);
      await pipeline.exec();
      this.logger.log(`autosave buffered ${entries.length} answer(s): ${attemptId}`);
      return true;
    } catch (error) {
      this.logger.warn(`autosave buffer write failed for ${attemptId}: ${this.message(error)}`);
      return false;
    }
  }

  async getBufferedAttemptAnswers(attemptId: string) {
    try {
      return this.decodeAnswerRows(await this.getBufferedAttemptAnswerRows(attemptId));
    } catch (error) {
      this.logger.warn(`autosave buffer read failed for ${attemptId}: ${this.message(error)}`);
      return {};
    }
  }

  async getBufferedAttemptAnswerRows(attemptId: string) {
    try {
      return await this.client.hgetall(this.autosaveKey(attemptId));
    } catch (error) {
      this.logger.warn(`autosave buffer read failed for ${attemptId}: ${this.message(error)}`);
      return {};
    }
  }

  decodeAnswerRows(rows: Record<string, string>) {
    const answers: Record<string, unknown> = {};
    for (const [questionId, value] of Object.entries(rows)) {
      try {
        answers[questionId] = JSON.parse(value);
      } catch {
        answers[questionId] = value;
      }
    }
    return answers;
  }

  async clearBufferedAttemptAnswerRows(attemptId: string, expectedRows: Record<string, string>) {
    const entries = Object.entries(expectedRows);
    if (entries.length === 0) return 0;
    const script = `
      local deleted = 0
      for index = 1, #ARGV, 2 do
        if redis.call("HGET", KEYS[1], ARGV[index]) == ARGV[index + 1] then
          deleted = deleted + redis.call("HDEL", KEYS[1], ARGV[index])
        end
      end
      if redis.call("HLEN", KEYS[1]) == 0 then
        redis.call("DEL", KEYS[1])
      end
      return deleted
    `;
    try {
      const args = entries.flatMap(([questionId, value]) => [questionId, value]);
      return Number(await this.client.eval(script, 1, this.autosaveKey(attemptId), ...args));
    } catch (error) {
      this.logger.warn(`autosave buffer clear failed for ${attemptId}: ${this.message(error)}`);
      return 0;
    }
  }

  async clearBufferedAttemptAnswers(attemptId: string) {
    try {
      await this.client.unlink(this.autosaveKey(attemptId));
    } catch (error) {
      this.logger.warn(`autosave buffer clear failed for ${attemptId}: ${this.message(error)}`);
    }
  }

  async listBufferedAttemptIds() {
    try {
      const keys = await this.scanKeys('autosave:attempt:*');
      return keys.map((key) => key.replace('autosave:attempt:', ''));
    } catch (error) {
      this.logger.warn(`autosave scan failed: ${this.message(error)}`);
      return [];
    }
  }

  private async scanKeys(pattern: string) {
    const keys: string[] = [];
    let cursor = '0';
    do {
      const [nextCursor, batch] = await this.client.scan(cursor, 'MATCH', pattern, 'COUNT', 100);
      cursor = nextCursor;
      keys.push(...batch);
    } while (cursor !== '0');
    return keys;
  }

  private autosaveKey(attemptId: string) {
    return `autosave:attempt:${attemptId}`;
  }

  private message(error: unknown) {
    return error instanceof Error ? error.message : String(error);
  }

  async ping(): Promise<boolean> {
    if (!this.connected) return false;
    try {
      const res = await this.client.ping();
      return res === 'PONG';
    } catch {
      return false;
    }
  }

  isConnected() {
    return this.connected;
  }
}
