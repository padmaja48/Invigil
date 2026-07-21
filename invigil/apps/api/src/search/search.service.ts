import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { MeiliSearch } from 'meilisearch';
import { QuestionBankItem } from '@prisma/client';

const INDEX = process.env.MEILI_INDEX_QUESTIONS || 'question_bank';

@Injectable()
export class SearchService implements OnModuleInit {
  private readonly logger = new Logger(SearchService.name);
  private client: MeiliSearch | null = null;

  async onModuleInit() {
    const host = process.env.MEILI_HOST;
    if (!host) {
      this.logger.log('Meilisearch disabled (MEILI_HOST not set)');
      return;
    }
    try {
      this.client = new MeiliSearch({
        host,
        apiKey: process.env.MEILI_MASTER_KEY || undefined,
      });
      const index = this.client.index(INDEX);
      await index.updateSettings({
        searchableAttributes: ['prompt', 'skill', 'topic', 'tags'],
        filterableAttributes: ['organizationId', 'type', 'difficulty', 'skill', 'topic'],
        sortableAttributes: ['updatedAt', 'points'],
      });
      this.logger.log(`Meilisearch index "${INDEX}" ready`);
    } catch (e) {
      this.logger.warn(`Meilisearch unavailable: ${e instanceof Error ? e.message : e}`);
      this.client = null;
    }
  }

  /** Call after DB seed or bulk import */
  async bootstrapFromDatabase(prisma: { questionBankItem: { findMany: () => Promise<QuestionBankItem[]> } }) {
    if (!this.client) return;
    const items = await prisma.questionBankItem.findMany();
    await this.reindexAll(items);
    this.logger.log(`Meilisearch reindexed ${items.length} question(s)`);
  }

  get enabled() {
    return !!this.client;
  }

  private index() {
    if (!this.client) return null;
    return this.client.index(INDEX);
  }

  async indexQuestion(item: QuestionBankItem) {
    const idx = this.index();
    if (!idx) return;
    await idx.addDocuments([
      {
        id: item.id,
        organizationId: item.organizationId,
        type: item.type,
        prompt: item.prompt,
        difficulty: item.difficulty,
        skill: item.skill,
        topic: item.topic,
        tags: item.tags,
        points: item.points,
        updatedAt: item.updatedAt.getTime(),
      },
    ]);
  }

  async removeQuestion(id: string) {
    const idx = this.index();
    if (!idx) return;
    await idx.deleteDocument(id);
  }

  async search(orgId: string, q: string, filters?: { type?: string; tags?: string[] }) {
    const idx = this.index();
    if (!idx || !q.trim()) return null;
    const filterParts = [`organizationId = "${orgId}"`];
    if (filters?.type) filterParts.push(`type = "${filters.type}"`);
    if (filters?.tags?.length) filterParts.push(`tags IN [${filters.tags.map((t) => `"${t}"`).join(', ')}]`);
    const result = await idx.search(q.trim(), {
      filter: filterParts.join(' AND '),
      limit: 50,
    });
    return result.hits.map((h) => h.id as string);
  }

  async reindexAll(items: QuestionBankItem[]) {
    const idx = this.index();
    if (!idx) return;
    await idx.deleteAllDocuments();
    if (!items.length) return;
    await idx.addDocuments(
      items.map((item) => ({
        id: item.id,
        organizationId: item.organizationId,
        type: item.type,
        prompt: item.prompt,
        difficulty: item.difficulty,
        skill: item.skill,
        topic: item.topic,
        tags: item.tags,
        points: item.points,
        updatedAt: item.updatedAt.getTime(),
      })),
    );
  }
}
