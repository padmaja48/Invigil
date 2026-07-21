import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { QuestionType, Difficulty, Prisma } from '@prisma/client';
import * as XLSX from 'xlsx';
import { RedisCacheService } from '../redis-cache/redis-cache.service';
import { SearchService } from '../search/search.service';
import { SearchIndexQueueService } from '../queues/search-index.processor';

export type BankItemInput = {
  type: QuestionType;
  prompt: string;
  options?: Prisma.InputJsonValue;
  correctAnswer?: Prisma.InputJsonValue;
  points?: number;
  negativeMarks?: number;
  difficulty?: Difficulty;
  skill?: string;
  topic?: string;
  tags?: string[];
  codeTemplate?: string;
  testCases?: Prisma.InputJsonValue;
  sqlSchema?: string;
};

export type AssessmentInput = Partial<{
  title: string;
  description: string | null;
  durationMins: number;
  passingScore: number | null;
  shuffleQuestions: boolean;
  shuffleOptions: boolean;
  negativeMarking: number;
  practiceMode: boolean;
  maxAttempts: number;
  proctoringLevel: string;
  lockdownRules: Prisma.InputJsonValue | null;
  languages: string[];
  published: boolean;
}>;

type ImportFormat = 'csv' | 'json' | 'xlsx';
type ImportPayload = { format: ImportFormat; content: string; filename?: string };
type ImportRow = Record<string, unknown>;
type ImportReportRow = { row: number; success: boolean; id?: string; prompt?: string; type?: string; error?: string };

const IMPORT_TYPES = new Set<QuestionType>(['MCQ', 'TRUE_FALSE', 'ESSAY', 'CODING'] as QuestionType[]);
const IMPORT_DIFFICULTIES = new Set<Difficulty>(['EASY', 'MEDIUM', 'HARD', 'EXPERT'] as Difficulty[]);

@Injectable()
export class AssessmentsService {
  constructor(
    private prisma: PrismaService,
    private redisCache: RedisCacheService,
    private search: SearchService,
    private searchIndex: SearchIndexQueueService,
  ) {}

  list(orgId: string) {
    return this.prisma.assessment.findMany({
      where: { organizationId: orgId },
      include: {
        _count: { select: { questions: true, sections: true, sessions: true } },
      },
      orderBy: { updatedAt: 'desc' },
    });
  }

  get(id: string) {
    return this.prisma.assessment.findUnique({
      where: { id },
      include: {
        sections: { orderBy: { orderIndex: 'asc' }, include: { _count: { select: { questions: true } } } },
        questions: {
          orderBy: { orderIndex: 'asc' },
          include: { bankItem: { select: { difficulty: true, skill: true, topic: true, tags: true } } },
        },
        pools: {
          include: {
            items: { include: { bankItem: { select: { id: true, type: true, prompt: true, skill: true, difficulty: true } } } },
          },
        },
        sessions: { orderBy: { startsAt: 'desc' }, take: 5 },
      },
    });
  }

  create(orgId: string, userId: string, data: AssessmentInput & { title: string }) {
    const assessmentData = this.normalizeAssessmentData(data, true);
    return this.prisma.assessment.create({
      data: {
        ...(assessmentData as Omit<Prisma.AssessmentUncheckedCreateInput, 'organizationId' | 'createdById'>),
        organizationId: orgId,
        createdById: userId,
      },
    });
  }

  async update(id: string, orgId: string, data: AssessmentInput) {
    const a = await this.prisma.assessment.findFirst({ where: { id, organizationId: orgId } });
    if (!a) throw new NotFoundException('Assessment not found');
    return this.prisma.assessment.update({
      where: { id },
      data: this.normalizeAssessmentData(data, false) as Prisma.AssessmentUncheckedUpdateInput,
    });
  }

  async remove(id: string, orgId: string) {
    const a = await this.prisma.assessment.findFirst({ where: { id, organizationId: orgId } });
    if (!a) throw new NotFoundException('Assessment not found');
    const sessionCount = await this.prisma.assessmentSession.count({ where: { assessmentId: id } });
    if (sessionCount > 0) {
      throw new ConflictException('Cannot delete an assessment that has scheduled sessions. Remove sessions first.');
    }
    await this.prisma.assessment.delete({ where: { id } });
    return { deleted: true };
  }

  async addQuestion(assessmentId: string, orgId: string, data: BankItemInput & { sectionId?: string }) {
    const assessment = await this.prisma.assessment.findFirst({ where: { id: assessmentId, organizationId: orgId } });
    if (!assessment) throw new NotFoundException('Assessment not found');
    if (!data.prompt?.trim()) throw new BadRequestException('Question prompt is required');
    if (data.sectionId) await this.assertSection(assessmentId, data.sectionId);
    const count = await this.prisma.question.count({ where: { assessmentId } });
    const options =
      data.type === 'CODING' || data.type === 'SQL'
        ? { ...(data.options as object), testCases: data.testCases, codeTemplate: data.codeTemplate, sqlSchema: data.sqlSchema }
        : data.options;

    const question = await this.prisma.question.create({
      data: {
        assessmentId,
        sectionId: data.sectionId,
        type: data.type,
        prompt: data.prompt,
        options: options as object,
        correctAnswer: data.correctAnswer,
        points: data.points || 1,
        orderIndex: count,
      },
    });
    await this.invalidateQuestionCache(assessmentId);
    return question;
  }

  async addFromBank(assessmentId: string, orgId: string, bankItemId: string, sectionId?: string) {
    const [assessment, bankItem] = await Promise.all([
      this.prisma.assessment.findFirst({ where: { id: assessmentId, organizationId: orgId } }),
      this.prisma.questionBankItem.findFirst({ where: { id: bankItemId, organizationId: orgId } }),
    ]);
    if (!assessment || !bankItem) throw new NotFoundException('Assessment or bank item not found');
    if (sectionId) await this.assertSection(assessmentId, sectionId);

    const count = await this.prisma.question.count({ where: { assessmentId } });
    const question = await this.prisma.question.create({
      data: {
        assessmentId,
        sectionId,
        bankItemId: bankItem.id,
        type: bankItem.type,
        prompt: bankItem.prompt,
        options: bankItem.type === 'CODING' || bankItem.type === 'SQL'
          ? { testCases: bankItem.testCases, codeTemplate: bankItem.codeTemplate, sqlSchema: bankItem.sqlSchema, ...(bankItem.options as object) }
          : bankItem.options ?? undefined,
        correctAnswer: bankItem.correctAnswer ?? undefined,
        points: bankItem.points,
        orderIndex: count,
      },
    });
    await this.invalidateQuestionCache(assessmentId);
    return question;
  }

  async updateQuestion(assessmentId: string, questionId: string, orgId: string, data: { sectionId?: string | null }) {
    const assessment = await this.prisma.assessment.findFirst({ where: { id: assessmentId, organizationId: orgId } });
    if (!assessment) throw new NotFoundException('Assessment not found');
    const question = await this.prisma.question.findFirst({ where: { id: questionId, assessmentId } });
    if (!question) throw new NotFoundException('Question not found');
    if (data.sectionId) await this.assertSection(assessmentId, data.sectionId);
    const updated = await this.prisma.question.update({
      where: { id: questionId },
      data: { sectionId: data.sectionId || null },
    });
    await this.invalidateQuestionCache(assessmentId);
    return updated;
  }

  async removeQuestion(assessmentId: string, questionId: string, orgId: string) {
    const assessment = await this.prisma.assessment.findFirst({ where: { id: assessmentId, organizationId: orgId } });
    if (!assessment) throw new NotFoundException('Assessment not found');
    await this.prisma.question.delete({ where: { id: questionId, assessmentId } });
    await this.invalidateQuestionCache(assessmentId);
    return { deleted: true };
  }

  async listSections(assessmentId: string, orgId: string) {
    const assessment = await this.prisma.assessment.findFirst({ where: { id: assessmentId, organizationId: orgId } });
    if (!assessment) throw new NotFoundException('Assessment not found');
    return this.prisma.assessmentSection.findMany({
      where: { assessmentId },
      include: { _count: { select: { questions: true } } },
      orderBy: { orderIndex: 'asc' },
    });
  }

  async createSection(assessmentId: string, orgId: string, data: { title: string; durationMins?: number | null; instructions?: string | null; orderIndex?: number }) {
    const assessment = await this.prisma.assessment.findFirst({ where: { id: assessmentId, organizationId: orgId } });
    if (!assessment) throw new NotFoundException('Assessment not found');
    const title = data.title?.trim();
    if (!title) throw new BadRequestException('Section title is required');
    const count = await this.prisma.assessmentSection.count({ where: { assessmentId } });
    return this.prisma.assessmentSection.create({
      data: {
        assessmentId,
        title,
        durationMins: data.durationMins ?? null,
        instructions: data.instructions?.trim() || null,
        orderIndex: data.orderIndex ?? count,
      },
      include: { _count: { select: { questions: true } } },
    });
  }

  async updateSection(assessmentId: string, sectionId: string, orgId: string, data: Partial<{ title: string; durationMins: number | null; instructions: string | null; orderIndex: number }>) {
    const section = await this.prisma.assessmentSection.findFirst({
      where: { id: sectionId, assessmentId, assessment: { organizationId: orgId } },
    });
    if (!section) throw new NotFoundException('Section not found');
    if (data.title !== undefined && !data.title.trim()) throw new BadRequestException('Section title is required');
    return this.prisma.assessmentSection.update({
      where: { id: sectionId },
      data: {
        ...(data.title !== undefined ? { title: data.title.trim() } : {}),
        ...(data.durationMins !== undefined ? { durationMins: data.durationMins } : {}),
        ...(data.instructions !== undefined ? { instructions: data.instructions?.trim() || null } : {}),
        ...(data.orderIndex !== undefined ? { orderIndex: data.orderIndex } : {}),
      },
      include: { _count: { select: { questions: true } } },
    });
  }

  async deleteSection(assessmentId: string, sectionId: string, orgId: string) {
    const section = await this.prisma.assessmentSection.findFirst({
      where: { id: sectionId, assessmentId, assessment: { organizationId: orgId } },
    });
    if (!section) throw new NotFoundException('Section not found');
    await this.prisma.$transaction([
      this.prisma.question.updateMany({ where: { assessmentId, sectionId }, data: { sectionId: null } }),
      this.prisma.assessmentSection.delete({ where: { id: sectionId } }),
    ]);
    await this.invalidateQuestionCache(assessmentId);
    return { deleted: true };
  }

  async listBank(orgId: string, type?: QuestionType, q?: string) {
    if (q?.trim() && this.search.enabled) {
      const ids = await this.search.search(orgId, q, { type });
      if (ids?.length) {
        const items = await this.prisma.questionBankItem.findMany({
          where: { id: { in: ids }, organizationId: orgId },
        });
        const order = new Map(ids.map((id, i) => [id, i]));
        return items.sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));
      }
      if (ids) return [];
    }
    return this.prisma.questionBankItem.findMany({
      where: { organizationId: orgId, ...(type ? { type } : {}) },
      orderBy: { updatedAt: 'desc' },
    });
  }

  getBankItem(id: string, orgId: string) {
    return this.prisma.questionBankItem.findFirst({ where: { id, organizationId: orgId } });
  }

  addToBank(orgId: string, userId: string, data: BankItemInput) {
    if (!data.prompt?.trim()) throw new BadRequestException('Question prompt is required');
    return this.prisma.questionBankItem.create({
      data: {
        organizationId: orgId,
        createdById: userId,
        type: data.type,
        prompt: data.prompt,
        options: data.options,
        correctAnswer: data.correctAnswer,
        points: data.points ?? 1,
        negativeMarks: data.negativeMarks ?? 0,
        difficulty: data.difficulty ?? 'MEDIUM',
        skill: data.skill,
        topic: data.topic,
        tags: data.tags ?? [],
        codeTemplate: data.codeTemplate,
        testCases: data.testCases,
        sqlSchema: data.sqlSchema,
      },
    }).then((item) => {
      void this.searchIndex.indexQuestion(item.id);
      return item;
    });
  }

  async importBankItems(orgId: string, userId: string, payload: ImportPayload) {
    const rows = this.parseImportRows(payload);
    if (rows.length === 0) throw new BadRequestException('Import file is empty');
    if (rows.length > 1000) throw new BadRequestException('Import limit is 1000 rows');

    const report: ImportReportRow[] = [];
    for (const [index, row] of rows.entries()) {
      const rowNumber = index + 1;
      try {
        const input = this.normalizeImportRow(row);
        const created = await this.addToBank(orgId, userId, input);
        report.push({ row: rowNumber, success: true, id: created.id, prompt: created.prompt, type: created.type });
      } catch (e) {
        report.push({
          row: rowNumber,
          success: false,
          prompt: this.value(row.prompt),
          type: this.value(row.type),
          error: e instanceof Error ? e.message : 'Import failed',
        });
      }
    }

    return {
      total: report.length,
      created: report.filter((row) => row.success).length,
      failed: report.filter((row) => !row.success).length,
      rows: report,
    };
  }

  async updateBankItem(id: string, orgId: string, data: Partial<BankItemInput>) {
    const item = await this.prisma.questionBankItem.findFirst({ where: { id, organizationId: orgId } });
    if (!item) throw new NotFoundException('Question not found');
    const updated = await this.prisma.questionBankItem.update({ where: { id }, data });
    void this.searchIndex.indexQuestion(id);
    return updated;
  }

  async deleteBankItem(id: string, orgId: string) {
    const item = await this.prisma.questionBankItem.findFirst({ where: { id, organizationId: orgId } });
    if (!item) throw new NotFoundException('Question not found');
    await this.prisma.questionBankItem.delete({ where: { id } });
    void this.searchIndex.removeQuestion(id);
    return { deleted: true };
  }

  private normalizeAssessmentData(data: AssessmentInput, requireTitle: boolean) {
    const normalized: Record<string, unknown> = {};
    if (data.title !== undefined) {
      const title = data.title.trim();
      if (!title) throw new BadRequestException('Assessment title is required');
      normalized.title = title;
    } else if (requireTitle) {
      throw new BadRequestException('Assessment title is required');
    }

    if (data.description !== undefined) normalized.description = data.description?.trim() || null;
    if (data.durationMins !== undefined) {
      const durationMins = Number(data.durationMins);
      if (!Number.isInteger(durationMins) || durationMins < 1 || durationMins > 1440) {
        throw new BadRequestException('Duration must be between 1 and 1440 minutes');
      }
      normalized.durationMins = durationMins;
    } else if (requireTitle) {
      normalized.durationMins = 60;
    }

    if (data.passingScore !== undefined) {
      if (data.passingScore === null) {
        normalized.passingScore = null;
      } else {
        const passingScore = Number(data.passingScore);
        if (!Number.isFinite(passingScore) || passingScore < 0 || passingScore > 100) {
          throw new BadRequestException('Pass mark must be between 0 and 100');
        }
        normalized.passingScore = passingScore;
      }
    }

    if (data.maxAttempts !== undefined) {
      const maxAttempts = Number(data.maxAttempts);
      if (!Number.isInteger(maxAttempts) || maxAttempts < 1 || maxAttempts > 20) {
        throw new BadRequestException('Max attempts must be between 1 and 20');
      }
      normalized.maxAttempts = maxAttempts;
    }

    if (data.negativeMarking !== undefined) {
      const negativeMarking = Number(data.negativeMarking);
      if (!Number.isFinite(negativeMarking) || negativeMarking < 0 || negativeMarking > 100) {
        throw new BadRequestException('Negative marking must be between 0 and 100');
      }
      normalized.negativeMarking = negativeMarking;
    }

    if (data.proctoringLevel !== undefined) {
      const level = data.proctoringLevel.trim().toLowerCase();
      if (!['low', 'medium', 'high', 'strict'].includes(level)) throw new BadRequestException('Invalid proctoring level');
      normalized.proctoringLevel = level;
    }

    if (data.languages !== undefined) {
      const languages = Array.isArray(data.languages)
        ? data.languages.map((language) => String(language).trim()).filter(Boolean)
        : [];
      normalized.languages = languages.length ? languages : ['en'];
    }

    if (data.lockdownRules !== undefined) normalized.lockdownRules = data.lockdownRules;
    if (data.shuffleQuestions !== undefined) normalized.shuffleQuestions = Boolean(data.shuffleQuestions);
    if (data.shuffleOptions !== undefined) normalized.shuffleOptions = Boolean(data.shuffleOptions);
    if (data.practiceMode !== undefined) normalized.practiceMode = Boolean(data.practiceMode);
    if (data.published !== undefined) normalized.published = Boolean(data.published);

    return normalized;
  }

  private parseImportRows(payload: ImportPayload): ImportRow[] {
    const format = String(payload.format || '').toLowerCase() as ImportFormat;
    if (!payload.content) throw new BadRequestException('Import content is required');
    if (format === 'json') {
      const parsed = JSON.parse(payload.content);
      const rows = Array.isArray(parsed) ? parsed : parsed?.questions;
      if (!Array.isArray(rows)) throw new BadRequestException('JSON import must be an array or { questions: [] }');
      return rows as ImportRow[];
    }
    if (format === 'csv') return this.parseCsv(payload.content);
    if (format === 'xlsx') {
      const workbook = XLSX.read(Buffer.from(payload.content, 'base64'), { type: 'buffer' });
      const sheet = workbook.Sheets[workbook.SheetNames[0]];
      if (!sheet) return [];
      return XLSX.utils.sheet_to_json<ImportRow>(sheet, { defval: '' });
    }
    throw new BadRequestException('Unsupported import format');
  }

  private parseCsv(content: string): ImportRow[] {
    const lines = content.replace(/^\uFEFF/, '').split(/\r?\n/).filter((line) => line.trim().length > 0);
    if (lines.length <= 1) return [];
    const headers = this.parseCsvLine(lines[0]).map((header) => header.trim());
    return lines.slice(1).map((line) => {
      const values = this.parseCsvLine(line);
      return Object.fromEntries(headers.map((header, index) => [header, values[index] ?? '']));
    });
  }

  private parseCsvLine(line: string) {
    const values: string[] = [];
    let current = '';
    let quoted = false;
    for (let index = 0; index < line.length; index++) {
      const char = line[index];
      const next = line[index + 1];
      if (char === '"' && quoted && next === '"') {
        current += '"';
        index++;
      } else if (char === '"') {
        quoted = !quoted;
      } else if (char === ',' && !quoted) {
        values.push(current);
        current = '';
      } else {
        current += char;
      }
    }
    values.push(current);
    return values.map((value) => value.trim());
  }

  private normalizeImportRow(row: ImportRow): BankItemInput {
    const type = this.value(row.type).toUpperCase() as QuestionType;
    if (!IMPORT_TYPES.has(type)) throw new BadRequestException('Type must be one of MCQ, TRUE_FALSE, ESSAY, CODING');
    const prompt = this.value(row.prompt);
    if (!prompt) throw new BadRequestException('Prompt is required');

    const difficulty = (this.value(row.difficulty) || 'MEDIUM').toUpperCase() as Difficulty;
    if (!IMPORT_DIFFICULTIES.has(difficulty)) throw new BadRequestException('Invalid difficulty');

    const base: BankItemInput = {
      type,
      prompt,
      points: this.numberValue(row.points, 1),
      negativeMarks: this.numberValue(row.negativeMarks, 0),
      difficulty,
      skill: this.optional(row.skill),
      topic: this.optional(row.topic),
      tags: this.listValue(row.tags),
    };

    if (type === 'MCQ') {
      const options = this.listValue(row.options);
      if (options.length < 2) throw new BadRequestException('MCQ requires at least two options');
      const answer = this.mcqAnswer(row.correctAnswer, options);
      return { ...base, options, correctAnswer: answer };
    }

    if (type === 'TRUE_FALSE') {
      const answer = this.booleanAnswer(row.correctAnswer);
      return { ...base, options: ['True', 'False'], correctAnswer: answer };
    }

    if (type === 'CODING') {
      const codeTemplate = this.value(row.codeTemplate);
      const testCases = this.jsonValue(row.testCases || row.options);
      if (!Array.isArray(testCases) || testCases.length === 0) throw new BadRequestException('CODING requires testCases JSON array');
      return {
        ...base,
        codeTemplate: codeTemplate || 'function solution(input) {\n  return input;\n}',
        testCases,
        options: { language: this.value(row.language) || 'javascript' },
      };
    }

    return base;
  }

  private value(input: unknown) {
    return String(input ?? '').trim();
  }

  private optional(input: unknown) {
    const value = this.value(input);
    return value || undefined;
  }

  private numberValue(input: unknown, fallback: number) {
    const raw = this.value(input);
    if (!raw) return fallback;
    const parsed = Number(raw);
    if (!Number.isFinite(parsed)) throw new BadRequestException('Invalid number value');
    return parsed;
  }

  private listValue(input: unknown) {
    if (Array.isArray(input)) return input.map((value) => this.value(value)).filter(Boolean);
    const value = this.value(input);
    if (!value) return [];
    if (value.startsWith('[')) {
      const parsed = JSON.parse(value);
      if (!Array.isArray(parsed)) throw new BadRequestException('Expected array value');
      return parsed.map((item) => this.value(item)).filter(Boolean);
    }
    return value.split('|').map((item) => item.trim()).filter(Boolean);
  }

  private jsonValue(input: unknown) {
    if (typeof input === 'object' && input !== null) return input;
    const value = this.value(input);
    if (!value) return undefined;
    return JSON.parse(value);
  }

  private mcqAnswer(input: unknown, options: string[]) {
    const answer = this.value(input);
    if (!answer) throw new BadRequestException('MCQ correctAnswer is required');
    const numeric = Number(answer);
    if (Number.isInteger(numeric) && numeric >= 0 && numeric < options.length) return numeric;
    const optionIndex = options.findIndex((option) => option.toLowerCase() === answer.toLowerCase());
    if (optionIndex >= 0) return optionIndex;
    throw new BadRequestException('MCQ correctAnswer must be an option index or exact option text');
  }

  private booleanAnswer(input: unknown) {
    const answer = this.value(input).toLowerCase();
    if (['true', 't', 'yes', '1'].includes(answer)) return true;
    if (['false', 'f', 'no', '0'].includes(answer)) return false;
    throw new BadRequestException('TRUE_FALSE correctAnswer must be true or false');
  }

  listPools(assessmentId: string, orgId: string) {
    return this.prisma.questionPool.findMany({
      where: { assessment: { id: assessmentId, organizationId: orgId } },
      include: {
        items: { include: { bankItem: { select: { id: true, type: true, prompt: true, skill: true, difficulty: true } } } },
      },
      orderBy: { name: 'asc' },
    });
  }

  async createPool(assessmentId: string, orgId: string, data: { name: string; pickCount?: number }) {
    const assessment = await this.prisma.assessment.findFirst({ where: { id: assessmentId, organizationId: orgId } });
    if (!assessment) throw new NotFoundException('Assessment not found');
    return this.prisma.questionPool.create({
      data: { assessmentId, name: data.name, pickCount: data.pickCount ?? 5 },
      include: { items: true },
    });
  }

  async addPoolItem(poolId: string, orgId: string, bankItemId: string) {
    const pool = await this.prisma.questionPool.findFirst({
      where: { id: poolId, assessment: { organizationId: orgId } },
    });
    if (!pool) throw new NotFoundException('Pool not found');
    const bankItem = await this.prisma.questionBankItem.findFirst({ where: { id: bankItemId, organizationId: orgId } });
    if (!bankItem) throw new NotFoundException('Bank item not found');
    return this.prisma.questionPoolItem.create({
      data: { poolId, bankItemId },
      include: { bankItem: { select: { id: true, type: true, prompt: true, skill: true } } },
    });
  }

  async removePoolItem(itemId: string, orgId: string) {
    const item = await this.prisma.questionPoolItem.findFirst({
      where: { id: itemId, pool: { assessment: { organizationId: orgId } } },
    });
    if (!item) throw new NotFoundException('Pool item not found');
    await this.prisma.questionPoolItem.delete({ where: { id: itemId } });
    return { deleted: true };
  }

  async deletePool(poolId: string, orgId: string) {
    const pool = await this.prisma.questionPool.findFirst({
      where: { id: poolId, assessment: { organizationId: orgId } },
    });
    if (!pool) throw new NotFoundException('Pool not found');
    await this.prisma.questionPool.delete({ where: { id: poolId } });
    return { deleted: true };
  }

  private async assertSection(assessmentId: string, sectionId: string) {
    const section = await this.prisma.assessmentSection.findFirst({ where: { id: sectionId, assessmentId } });
    if (!section) throw new BadRequestException('Invalid section');
  }

  private async invalidateQuestionCache(assessmentId: string) {
    await this.redisCache.deleteByPattern(`questions:assessment:${assessmentId}:*`, 'question');
  }
}
