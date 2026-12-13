import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { checkCli } from './cli-version.js';
import { readAntigravity } from './providers/antigravity.js';
import { readClaude } from './providers/claude.js';
import { readCodex } from './providers/codex.js';

// `requires` lists other commands the reader runs (Claude's /usage screen is read through a Python PTY helper).
const readers = new Map([
  ['antigravity', { command: 'agy', minimum: '1.5.22', read: readAntigravity }],
  ['claude', { command: 'claude', requires: ['python3'], read: readClaude }],
  ['codex', { command: 'codex', read: readCodex }],
]);

// This file is both the module server.js imports (readInWorker below) and the worker's entry point:
// readInWorker starts a Worker on this same URL, and this block runs only inside that worker.
if (!isMainThread) {
  const { provider, options } = workerData;
  const reader = readers.get(provider);
  if (!reader) {
    throw new Error(`Bilinmeyen sağlayıcı: ${provider}`);
  }
  const { command, minimum, requires = [], read } = reader;
  const cliVersion = await checkCli(command, { minimum });
  for (const dependency of requires) {
    await checkCli(dependency);
  }
  try {
    const reading = await read(options);
    parentPort.postMessage({ ...reading, cliVersion });
  } catch (error) {
    throw new Error(`${command} ${cliVersion}: kota okunamadı. ${error.message}`, { cause: error });
  }
}

/** Run one quota read on a dedicated thread. The cache owns scheduling and deduplication. */
export function readInWorker(provider, options) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL(import.meta.url), {
      name: `quota-${provider}`,
      workerData: { provider, options },
    });
    worker.once('message', resolve);
    worker.once('messageerror', reject);
    worker.once('error', reject);
    worker.once('exit', (code) => reject(new Error(`${provider} worker'ı ölçüm döndürmeden kapandı (çıkış kodu ${code}).`)));
  });
}
