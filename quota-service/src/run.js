import { spawn } from 'node:child_process';

/**
 * Run a command, feed optional stdin, and collect stdout.
 * Rejects on timeout or non-zero exit. `until(stdout)` may resolve early (the child is then killed).
 */
export function runCommand(cmd, args, { input, timeoutMs = 20000, until, cwd, env } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { cwd, env: env ?? process.env, stdio: ['pipe', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    let settled = false;

    const finish = (err, value) => {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(timer);
      if (child.exitCode === null) {
        child.kill('SIGTERM');
      }
      if (err) {
        reject(err);
        return;
      }
      resolve(value);
    };

    const timer = setTimeout(() => finish(new Error(`${cmd} timed out after ${timeoutMs} ms`)), timeoutMs);

    child.on('error', (err) => finish(new Error(`${cmd} could not start: ${err.message}`, { cause: err })));
    child.stdin.on('error', (err) => {
      // An older CLI may exit before reading stdin. The close handler reports its actual error.
      if (err.code !== 'EPIPE') {
        finish(err);
      }
    });
    child.stdout.on('data', (chunk) => {
      stdout += chunk;
      if (!until) {
        return;
      }
      const result = until(stdout);
      if (result !== undefined) {
        finish(null, result);
      }
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk;
    });
    child.on('close', (code) => {
      if (code === 0) {
        finish(null, stdout);
        return;
      }
      const context = until === undefined ? '' : ' before producing a result';
      finish(new Error(`${cmd} exited with ${code}${context}: ${stderr.trim().slice(0, 300)}`));
    });

    if (input !== undefined) {
      child.stdin.write(input);
    }
    // Keep stdin open for long-running servers (codex app-server); close it for one-shot commands.
    if (!until) {
      child.stdin.end();
    }
  });
}
