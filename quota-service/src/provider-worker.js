import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { checkCli } from './cli-version.js';
import { readAntigravity } from './providers/antigravity.js';
import { readClaude } from './providers/claude.js';
import { readCodex } from './providers/codex.js';

const readers = new Map([
  ['antigravity', { command: 'agy', minimum: '1.5.22', read: readAntigravity }],
  ['claude', { command: 'claude', read: readClaude }],
  ['codex', { command: 'codex', read: readCodex }],
]);

if (!isMainThread) {
  const { provider, options } = workerData;
  const reader = readers.get(provider);
  if (!reader) {
    throw new Error(`Unknown provider: ${provider}`);
  }
  const { command, minimum, read } = reader;
  const cliVersion = await checkCli(command, { minimum });
  if (provider === 'claude') {
    await checkCli('python3');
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
    worker.once('exit', (code) => reject(new Error(`${provider} worker exited before returning a reading (${code})`)));
  });
}
