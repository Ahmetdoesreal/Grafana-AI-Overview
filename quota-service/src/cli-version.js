import { runCommand } from './run.js';

function isBelowMinimum(version, minimum) {
  const parts = version.split('-')[0].split('.').map(Number);
  const required = minimum.split('.').map(Number);
  for (const [index, part] of parts.entries()) {
    if (part !== required[index]) {
      return part < required[index];
    }
  }
  // A prerelease sorts below the stable version with the same numbers.
  return version.includes('-');
}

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

  const version = output.match(/\bv?(\d+\.\d+\.\d+(?:-[\w.-]+)?)\b/)?.[1];
  if (!version) {
    throw new Error(`${command} --version çıktısından sürüm okunamadı.`);
  }
  if (minimum && isBelowMinimum(version, minimum)) {
    throw new Error(`${command} ${version} bu kota komutunu desteklemiyor. ${minimum} veya daha yeni bir sürüm gerekiyor.`);
  }
  return version;
}
