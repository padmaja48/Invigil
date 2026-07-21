import { Injectable } from '@nestjs/common';
import { execFile } from 'child_process';
import { randomUUID } from 'crypto';
import { chmod, mkdir, rm, writeFile } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';

export type CodeLanguage = 'javascript' | 'python' | 'java' | 'cpp';

export type SandboxRunResult = {
  stdout: string;
  stderr: string;
  exitCode: number | null;
  timedOut: boolean;
};

type SandboxFiles = {
  command: string;
  files: Record<string, string>;
};

const LANGUAGE_ALIASES: Record<string, CodeLanguage> = {
  js: 'javascript',
  javascript: 'javascript',
  node: 'javascript',
  py: 'python',
  python: 'python',
  java: 'java',
  cpp: 'cpp',
  'c++': 'cpp',
};

@Injectable()
export class DockerSandboxService {
  normalizeLanguage(language?: string): CodeLanguage {
    return LANGUAGE_ALIASES[String(language || 'javascript').toLowerCase()] || 'javascript';
  }

  async run(code: string, language: CodeLanguage, input: unknown): Promise<SandboxRunResult> {
    const id = `invigil-sandbox-${randomUUID()}`;
    const workspace = join(tmpdir(), id);
    const timeoutMs = Number(process.env.SANDBOX_DOCKER_TIMEOUT_MS || 5000);

    await mkdir(workspace, { recursive: true });
    await chmod(workspace, 0o777).catch(() => undefined);
    try {
      const spec = this.buildFiles(code, language, input);
      await Promise.all(Object.entries(spec.files).map(async ([name, content]) => {
        const filePath = join(workspace, name);
        await writeFile(filePath, content);
        await chmod(filePath, 0o666).catch(() => undefined);
      }));
      return await this.runContainer(id, workspace, this.imageFor(language), spec.command, timeoutMs);
    } finally {
      await rm(workspace, { recursive: true, force: true }).catch(() => undefined);
    }
  }

  private buildFiles(code: string, language: CodeLanguage, input: unknown): SandboxFiles {
    const encodedInput = JSON.stringify(input);
    if (language === 'python') {
      return {
        command: 'python runner.py',
        files: {
          'runner.py': [
            code,
            '',
            'import json, sys',
            'if "solution" not in globals():',
            '    raise Exception("Define a solution(input) function")',
            `__input__ = json.loads(${JSON.stringify(encodedInput)})`,
            '__output__ = solution(__input__)',
            'print(json.dumps(__output__))',
          ].join('\n'),
        },
      };
    }

    if (language === 'java') {
      return {
        command: 'javac Main.java && java Main < input.json',
        files: {
          'Main.java': code,
          'input.json': encodedInput,
        },
      };
    }

    if (language === 'cpp') {
      return {
        command: 'g++ -std=c++17 -O2 -pipe -static -s main.cpp -o main && ./main < input.json',
        files: {
          'main.cpp': code,
          'input.json': encodedInput,
        },
      };
    }

    return {
      command: 'node runner.cjs',
      files: {
        'runner.cjs': [
          code,
          '',
          'if (typeof solution !== "function") throw new Error("Define a solution(input) function");',
          `const input = JSON.parse(${JSON.stringify(encodedInput)});`,
          'Promise.resolve(solution(input)).then((output) => {',
          '  process.stdout.write(JSON.stringify(output));',
          '}).catch((err) => {',
          '  console.error(err && err.message ? err.message : String(err));',
          '  process.exit(1);',
          '});',
        ].join('\n'),
      },
    };
  }

  private imageFor(language: CodeLanguage) {
    const envName = {
      javascript: 'SANDBOX_DOCKER_NODE_IMAGE',
      python: 'SANDBOX_DOCKER_PYTHON_IMAGE',
      java: 'SANDBOX_DOCKER_JAVA_IMAGE',
      cpp: 'SANDBOX_DOCKER_CPP_IMAGE',
    }[language];
    const fallback = {
      javascript: 'node:20-alpine',
      python: 'python:3.12-alpine',
      java: 'eclipse-temurin:21-jdk-alpine',
      cpp: 'gcc:14',
    }[language];
    return process.env[envName] || fallback;
  }

  private runContainer(name: string, workspace: string, image: string, command: string, timeoutMs: number): Promise<SandboxRunResult> {
    const dockerArgs = [
      'run',
      '--rm',
      '--name',
      name,
      '--network',
      'none',
      '--cpus',
      process.env.SANDBOX_DOCKER_CPUS || '0.5',
      '--memory',
      process.env.SANDBOX_DOCKER_MEMORY || '128m',
      '--memory-swap',
      process.env.SANDBOX_DOCKER_MEMORY_SWAP || process.env.SANDBOX_DOCKER_MEMORY || '128m',
      '--pids-limit',
      process.env.SANDBOX_DOCKER_PIDS_LIMIT || '64',
      '--cap-drop',
      'ALL',
      '--security-opt',
      'no-new-privileges',
      '--read-only',
      '--tmpfs',
      '/tmp:rw,noexec,nosuid,size=64m',
      '-v',
      `${workspace}:/workspace:rw`,
      '-w',
      '/workspace',
    ];

    const user = process.env.SANDBOX_DOCKER_USER || '65534:65534';
    if (user) dockerArgs.push('--user', user);
    dockerArgs.push(image, 'sh', '-lc', command);

    return new Promise((resolve) => {
      execFile(process.env.SANDBOX_DOCKER_BIN || 'docker', dockerArgs, { timeout: timeoutMs, maxBuffer: 1024 * 1024 }, (error, stdout, stderr) => {
        const timedOut = !!error && 'signal' in error && error.signal === 'SIGTERM';
        if (timedOut) {
          execFile(process.env.SANDBOX_DOCKER_BIN || 'docker', ['rm', '-f', name], () => undefined);
        }
        resolve({
          stdout: String(stdout || ''),
          stderr: String(stderr || ''),
          exitCode: error && 'code' in error && typeof error.code === 'number' ? error.code : error ? 1 : 0,
          timedOut,
        });
      });
    });
  }
}
