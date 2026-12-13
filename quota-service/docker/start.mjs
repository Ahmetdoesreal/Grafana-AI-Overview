// Container entry point: prepare Claude Code's settings, then start the quota service.
//
// Claude Code shows a theme picker on its first start and asks whether to trust a folder it has not
// seen. The /usage reader drives Claude's screen and cannot answer either, so mark both as done for
// the folder the reader uses (CLAUDE_USAGE_CWD).
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { main } from '../src/server.js';

function prepareClaude(folder) {
  const file = join(homedir(), '.claude.json');
  let config = {};
  if (existsSync(file)) {
    try {
      config = JSON.parse(readFileSync(file, 'utf8'));
    } catch {
      console.error(`${file} okunamadı; Claude ayarlarına dokunulmadı.`);
      return;
    }
  }
  config.hasCompletedOnboarding = true;
  config.projects ??= {};
  config.projects[folder] = { ...config.projects[folder], hasTrustDialogAccepted: true };
  writeFileSync(file, JSON.stringify(config, null, 2));
}

prepareClaude(process.env.CLAUDE_USAGE_CWD || process.cwd());
main();
