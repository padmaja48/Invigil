import { Module } from '@nestjs/common';
import { JudgeController } from './judge.controller';
import { JudgeService } from './judge.service';
import { DockerSandboxService } from './docker-sandbox.service';

@Module({
  controllers: [JudgeController],
  providers: [JudgeService, DockerSandboxService],
  exports: [JudgeService],
})
export class JudgeModule {}
