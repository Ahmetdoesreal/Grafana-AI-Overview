import { runCommand } from './run.js';

/** "1.5.20" is below "1.5.22". A prerelease such as "1.5.22-beta" is also below "1.5.22". */
function isBelowMinimum(version, minimum) {
  const [numbers, prerelease] = version.split('-');
  const parts = numbers.split('.').map(Number);
  const required = minimum.split('.').map(Number);
  for (let i = 0; i < required.length; i++) {
    if (parts[i] < required[i]) {
      return true;
    }
    if (parts[i] > required[i]) {
      return false;
    }
  }
  return prerelease !== undefined;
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

  // Finds "0.176.0" in "codex-cli 0.176.0", or "1.5.22-beta.1" in "v1.5.22-beta.1".
  const versionMatch = output.match(/\bv?(\d+\.\d+\.\d+(?:-[\w.-]+)?)\b/);
  if (!versionMatch) {
    throw new Error(`${command} --version çıktısından sürüm okunamadı.`);
  }
  const version = versionMatch[1];
  if (minimum && isBelowMinimum(version, minimum)) {
    throw new Error(`${command} ${version} bu kota komutunu desteklemiyor. ${minimum} veya daha yeni bir sürüm gerekiyor.`);
  }
  return version;
}
