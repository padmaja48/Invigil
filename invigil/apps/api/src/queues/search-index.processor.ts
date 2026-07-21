import { Injectable, Logger } from '@nestjs/common';
import { InjectQueue, Processor, WorkerHost } from '@nestjs/bullmq';
import { Job, Queue } from 'bullmq';
import { SearchService } from '../search/search.service';
import { PrismaService } from '../prisma/prisma.service';
import { SEARCH_INDEX_QUEUE } from './queue.constants';

export type SearchIndexJob =
  | { action: 'index'; questionId: string }
  | { action: 'remove'; questionId: string }
  | { action: 'reindex'; organizationId: string };

@Injectable()
export class SearchIndexQueueService {
  constructor(@InjectQueue(SEARCH_INDEX_QUEUE) private queue: Queue<SearchIndexJob>) {}

  indexQuestion(questionId: string) {
    return this.queue.add('index', { action: 'index', questionId }, { removeOnComplete: 100 });
  }

  removeQuestion(questionId: string) {
    return this.queue.add('remove', { action: 'remove', questionId }, { removeOnComplete: 100 });
  }

  reindexOrg(organizationId: string) {
    return this.queue.add('reindex', { action: 'reindex', organizationId }, { removeOnComplete: 10 });
  }
}

@Processor(SEARCH_INDEX_QUEUE)
export class SearchIndexProcessor extends WorkerHost {
  private readonly logger = new Logger(SearchIndexProcessor.name);

  constructor(private prisma: PrismaService, private search: SearchService) {
    super();
  }

  async process(job: Job<SearchIndexJob>) {
    const data = job.data;
    if (data.action === 'index') {
      const item = await this.prisma.questionBankItem.findUnique({ where: { id: data.questionId } });
      if (item) await this.search.indexQuestion(item);
      return { indexed: !!item };
    }
    if (data.action === 'remove') {
      await this.search.removeQuestion(data.questionId);
      return { removed: true };
    }
    if (data.action === 'reindex') {
      const items = await this.prisma.questionBankItem.findMany({ where: { organizationId: data.organizationId } });
      await this.search.reindexAll(items);
      return { count: items.length };
    }
    return { skipped: true };
  }
}
