import { Controller, Get, Res } from '@nestjs/common';
import { Response } from 'express';
import { SkipThrottle } from '@nestjs/throttler';
import { Public } from './common/decorators/public.decorator';
import { PrismaService } from './prisma/prisma.service';
import { RedisCacheService } from './redis-cache/redis-cache.service';
import { StorageService } from './storage/storage.service';
import { collectDefaultMetrics, register } from 'prom-client';

let metricsInitialized = false;

function initMetrics() {
  if (metricsInitialized) return;
  collectDefaultMetrics({ prefix: 'invigil_' });
  metricsInitialized = true;
}

@SkipThrottle()
@Controller()
export class HealthController {
  constructor(
    private prisma: PrismaService,
    private redis: RedisCacheService,
    private storage: StorageService,
  ) {}

  @Public()
  @Get('health')
  check() {
    return { ok: true, service: 'invigil-enterprise-api', version: '1.0.0' };
  }

  @Public()
  @Get('health/live')
  live() {
    return { ok: true };
  }

  @Public()
  @Get('health/ready')
  async ready() {
    const checks: Record<string, boolean> = {
      postgres: false,
      redis: false,
      storage: false,
    };
    try {
      await this.prisma.$queryRaw`SELECT 1`;
      checks.postgres = true;
    } catch {
      /* postgres down */
    }
    checks.redis = await this.redis.ping();
    checks.storage = await this.storage.ping();
    const ok = checks.postgres && checks.redis;
    return { ok, checks };
  }

  @Public()
  @Get('metrics')
  async metrics(@Res() res: Response) {
    initMetrics();
    res.setHeader('Content-Type', register.contentType);
    res.end(await register.metrics());
  }
}
