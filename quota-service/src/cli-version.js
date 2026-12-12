import { runCommand } from './run.js';

/** Check the CLI on the worker's PATH before using it to read quota. */
export async function checkCli(command, { minimum, run = runCommand } = {}) {
  let output;
  try {
    output = await run(command, ['--version'], { timeoutMs: 5000 });
  } catch (error) {
    if (error.cause?.code === 'ENOENT') {
      throw new Error(`${command} bulunamadı. Kurup kota servisinin PATH ayarına ekleyin.`, { cause: error });
    }
    throw new Error(`${command} sürümü kontrol edilemedi: ${error.message}`, { cause: error });
  }

  const version = output.match(/\bv?(\d+\.\d+\.\d+)(?:-[\w.-]+)?\b/)?.[0]?.replace(/^v/, '');
  if (!version) {
    throw new Error(`${command} --version çıktısından sürüm okunamadı.`);
  }
  if (minimum) {
    const parts = version.split('-')[0].split('.').map(Number);
    const minimumParts = minimum.split('.').map(Number);
    const difference = parts.findIndex((part, index) => part !== minimumParts[index]);
    if (difference >= 0 ? parts[difference] < minimumParts[difference] : version.includes('-')) {
      throw new Error(`${command} ${version} bu kota komutunu desteklemiyor. ${minimum} veya daha yeni bir sürüm gerekiyor.`);
    }
  }
  return version;
}
