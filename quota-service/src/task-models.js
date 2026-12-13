import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runCommand } from './run.js';

const antigravityScript = fileURLToPath(new URL('./providers/antigravity_task.py', import.meta.url));
const TASK_TIMEOUT_MS = 90000;

async function inScratchDirectory(run) {
  const cwd = await mkdtemp(join(tmpdir(), 'quota-task-'));
  try {
    return await run(cwd);
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
}

export async function askClaudeTask(prompt, { run = runCommand } = {}) {
  return inScratchDirectory(async (cwd) => {
    const output = await run('claude', [
      '-p', '--safe-mode', '--tools', '', '--disallowedTools', 'mcp__*', '--strict-mcp-config',
      '--mcp-config', '{"mcpServers":{}}', '--no-chrome', '--disable-slash-commands',
      '--no-session-persistence', '--output-format', 'json',
    ], { cwd, input: prompt, timeoutMs: TASK_TIMEOUT_MS });
    const answer = JSON.parse(output);
    if (answer.is_error || typeof answer.result !== 'string' || !answer.result.trim()) {
      throw new Error('Claude Code görev için bir yanıt döndürmedi.');
    }
    return { text: answer.result.trim(), model: Object.keys(answer.modelUsage ?? {})[0] ?? 'Claude Code' };
  });
}

export async function askAntigravityTask(prompt, { run = runCommand, env = process.env } = {}) {
  if (!env.GEMINI_API_KEY?.trim()) {
    throw new Error('Panelden Antigravity görevi göndermek için kota servisine GEMINI_API_KEY ekleyin.');
  }
  const python = env.ANTIGRAVITY_PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
  return inScratchDirectory(async (cwd) => {
    const output = await run(python, [antigravityScript], { cwd, env, input: prompt, timeoutMs: TASK_TIMEOUT_MS });
    const answer = JSON.parse(output);
    if (typeof answer.text !== 'string' || !answer.text.trim()) {
      throw new Error('Antigravity görev için bir yanıt döndürmedi.');
    }
    return { text: answer.text.trim(), model: answer.model ?? 'Antigravity' };
  });
}
