import { Injectable } from '@nestjs/common';
import { runInNewContext } from 'vm';
import { CodeLanguage, DockerSandboxService, SandboxRunResult } from './docker-sandbox.service';

export type TestCase = { input: unknown; expected: unknown; public?: boolean };

export type CaseResult = {
  passed: boolean;
  input: unknown;
  expected: unknown;
  output?: unknown;
  error?: string;
  stdout?: string;
  stderr?: string;
  exitCode?: number | null;
  language?: CodeLanguage;
};

@Injectable()
export class JudgeService {
  constructor(private dockerSandbox: DockerSandboxService) {}

  async runCoding(code: string, testCases: TestCase[], publicOnly = false, language?: string) {
    if ((process.env.SANDBOX_MODE || 'vm').toLowerCase() === 'docker') {
      return this.runCodingDocker(code, testCases, publicOnly, language);
    }
    return this.runCodingVm(code, testCases, publicOnly);
  }

  private runCodingVm(code: string, testCases: TestCase[], publicOnly = false) {
    const cases = testCases.filter((tc) => (publicOnly ? tc.public !== false : true));
    const results: CaseResult[] = [];

    for (const tc of cases) {
      try {
        const wrapped = `
          ${code}
          if (typeof solution !== 'function') throw new Error('Define a solution(input) function');
          solution(__input__);
        `;
        const output = runInNewContext(wrapped, { __input__: tc.input }, { timeout: 2000 });
        const passed = JSON.stringify(output) === JSON.stringify(tc.expected);
        results.push({ passed, input: tc.input, expected: tc.expected, output });
      } catch (e) {
        results.push({
          passed: false,
          input: tc.input,
          expected: tc.expected,
          error: e instanceof Error ? e.message : 'Execution failed',
        });
      }
    }

    const passed = results.filter((r) => r.passed).length;
    return { mode: 'vm' as const, passed, total: results.length, cases: results, score: results.length ? passed / results.length : 0 };
  }

  private async runCodingDocker(code: string, testCases: TestCase[], publicOnly = false, language?: string) {
    const cases = testCases.filter((tc) => (publicOnly ? tc.public !== false : true));
    const selectedLanguage = this.dockerSandbox.normalizeLanguage(language);
    const results: CaseResult[] = [];

    for (const tc of cases) {
      try {
        const execution = await this.dockerSandbox.run(code, selectedLanguage, tc.input);
        results.push(this.toCaseResult(tc, execution, selectedLanguage));
      } catch (e) {
        results.push({
          passed: false,
          input: tc.input,
          expected: tc.expected,
          language: selectedLanguage,
          error: e instanceof Error ? e.message : 'Sandbox execution failed',
        });
      }
    }

    const passed = results.filter((r) => r.passed).length;
    return { mode: 'docker' as const, language: selectedLanguage, passed, total: results.length, cases: results, score: results.length ? passed / results.length : 0 };
  }

  private toCaseResult(tc: TestCase, execution: SandboxRunResult, language: CodeLanguage): CaseResult {
    const stdout = execution.stdout.trim();
    const stderr = execution.stderr.trim();
    if (execution.timedOut) {
      return { passed: false, input: tc.input, expected: tc.expected, stdout, stderr, exitCode: execution.exitCode, language, error: 'Execution timed out' };
    }
    if (execution.exitCode !== 0) {
      return { passed: false, input: tc.input, expected: tc.expected, stdout, stderr, exitCode: execution.exitCode, language, error: stderr || 'Execution failed' };
    }

    const output = this.parseOutput(stdout);
    const passed = JSON.stringify(output) === JSON.stringify(tc.expected);
    return { passed, input: tc.input, expected: tc.expected, output, stdout, stderr, exitCode: execution.exitCode, language };
  }

  private parseOutput(stdout: string) {
    if (!stdout) return '';
    try {
      return JSON.parse(stdout);
    } catch {
      return stdout;
    }
  }

  runSql(answer: string, expected: string) {
    const norm = (s: string) => s.replace(/\s+/g, ' ').trim().toLowerCase();
    const passed = norm(answer) === norm(expected);
    return {
      passed: passed ? 1 : 0,
      total: 1,
      cases: [{ passed, input: answer, expected, output: answer }],
      score: passed ? 1 : 0,
    };
  }

  extractTestCases(options: unknown): TestCase[] {
    if (!options || typeof options !== 'object') return [];
    const o = options as { testCases?: TestCase[] };
    return Array.isArray(o.testCases) ? o.testCases : [];
  }

  extractSqlExpected(correctAnswer: unknown): string {
    if (typeof correctAnswer === 'string') return correctAnswer;
    if (correctAnswer && typeof correctAnswer === 'object' && 'expected' in correctAnswer) {
      return String((correctAnswer as { expected: unknown }).expected);
    }
    return '';
  }
}
