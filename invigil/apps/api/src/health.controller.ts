import { Controller, Get } from '@nestjs/common';

@Controller('health')
export class HealthController {
  @Get()
  check() {
    return { ok: true, service: 'invigil-enterprise-api', version: '1.0.0' };
  }
}
