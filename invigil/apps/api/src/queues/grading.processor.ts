import { Injectable, Logger } from '@nestjs/common';
import { InjectQueue, Processor, WorkerHost } from '@nestjs/bullmq';
import { Job, Queue } from 'bullmq';
import { JudgeService, TestCase } from '../judge/judge.service';
import { PrismaService } from '../prisma/prisma.service';
import { GRADING_QUEUE } from './queue.constants';

export type GradingJob = {
  answerId: string;
  attemptId: string;
  questionId: string;
  code: string;
  language?: string;
};

@Injectable()
export class GradingQueueService {
  constructor(@InjectQueue(GRADING_QUEUE) private queue: Queue<GradingJob>) {}

  enqueueCodingGrade(payload: GradingJob) {
    return this.queue.add('coding', payload, { removeOnComplete: 200, attempts: 2 });
  }
}

@Processor(GRADING_QUEUE)
export class GradingProcessor extends WorkerHost {
  private readonly logger = new Logger(GradingProcessor.name);

  constructor(private prisma: PrismaService, private judge: JudgeService) {
    super();
  }

  async process(job: Job<GradingJob>) {
    const { answerId, code, language, questionId } = job.data;
    const answer = await this.prisma.answer.findUnique({ where: { id: answerId } });
    const question = await this.prisma.question.findUnique({
      where: { id: questionId },
      include: { bankItem: { select: { testCases: true } } },
    });
    if (!answer || !question) return { skipped: true };

    const rawCases = (question.bankItem?.testCases as { input: unknown; expectedOutput?: unknown; expected?: unknown; public?: boolean }[]) || [];
    const testCases: TestCase[] = rawCases.map((tc) => ({
      input: tc.input,
      expected: tc.expected ?? tc.expectedOutput,
      public: tc.public,
    }));
    const result = await this.judge.runCoding(code, testCases, true, language);
    const maxPoints = question.points || 1;
    const score = result.total > 0 ? (result.passed / result.total) * maxPoints : 0;

    await this.prisma.answer.update({
      where: { id: answerId },
      data: { score, gradedAt: new Date() },
    });

    this.logger.log(`Auto-graded answer ${answerId}: ${score}/${maxPoints}`);
    return { answerId, score, passed: result.passed, total: result.total };
  }
}
