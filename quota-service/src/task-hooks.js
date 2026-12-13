import { fileURLToPath } from 'node:url';

const hookTypes = {
  codex: {
    UserPromptSubmit: 'start', PreToolUse: 'progress', PostToolUse: 'progress',
    PermissionRequest: 'waiting', Stop: 'completed', Interrupt: 'interrupted',
  },
  claude: {
    UserPromptSubmit: 'start', PreToolUse: 'progress', PostToolUse: 'progress',
    PermissionRequest: 'waiting', Stop: 'completed', StopFailure: 'failed', Interrupt: 'interrupted', SessionEnd: 'interrupted',
  },
  antigravity: {
    PreInvocation: 'start', PreToolUse: 'progress', PostToolUse: 'progress',
    PostInvocation: 'progress', Stop: 'completed',
  },
};

const toolStages = {
  bash: ['Komut çalıştırılıyor', 'Komut adımı tamamlandı'],
  exec_command: ['Komut çalıştırılıyor', 'Komut adımı tamamlandı'],
  run_command: ['Komut çalıştırılıyor', 'Komut adımı tamamlandı'],
  read: ['Dosyalar okunuyor', 'Dosya okuma adımı tamamlandı'],
  read_file: ['Dosyalar okunuyor', 'Dosya okuma adımı tamamlandı'],
  edit: ['Dosyalar düzenleniyor', 'Düzenleme adımı tamamlandı'],
  write: ['Dosyalar düzenleniyor', 'Düzenleme adımı tamamlandı'],
  write_file: ['Dosyalar düzenleniyor', 'Düzenleme adımı tamamlandı'],
  apply_patch: ['Dosyalar düzenleniyor', 'Düzenleme adımı tamamlandı'],
};
const antigravityFailures = new Set(['ERROR', 'MAX_INVOCATIONS', 'MAX_FORCED_INVOCATIONS', 'MAX_TOKEN_BUDGET_EXCEEDED']);

function getToolStage(name, finished) {
  const key = typeof name === 'string' ? name.toLowerCase() : '';
  const labels = Object.hasOwn(toolStages, key) ? toolStages[key] : ['Araç kullanılıyor', 'Araç adımı tamamlandı'];
  return labels[Number(finished)];
}

/** Forward lifecycle metadata only. Prompt, argument, transcript and tool-output fields stay in the client. */
export function toTaskEvent(backend, payload, occurredAt = Date.now()) {
  if (!Object.hasOwn(hookTypes, backend) || !payload || typeof payload !== 'object') {
    return null;
  }
  const name = payload.hook_event_name ?? payload.hookEventName;
  const sessionId = payload.session_id ?? payload.conversationId;
  const events = hookTypes[backend];
  if (typeof sessionId !== 'string' || !Object.hasOwn(events, name)) {
    return null;
  }
  let type = events[name];
  let stage;
  if (name === 'PreToolUse' || name === 'PostToolUse') {
    stage = getToolStage(payload.tool_name ?? payload.toolCall?.name, name === 'PostToolUse');
  }
  if (backend === 'antigravity' && name === 'Stop') {
    if (antigravityFailures.has(payload.terminationReason)) {
      type = 'failed';
    } else if (payload.terminationReason === 'USER_CANCELED') {
      type = 'interrupted';
    } else if (payload.fullyIdle === false) {
      type = 'progress';
      stage = 'Arka plan adımları sürüyor';
    }
  }
  const turn = backend === 'codex' && typeof payload.turn_id === 'string' ? { turnId: payload.turn_id } : {};
  return { backend, sessionId, ...turn, type, occurredAt, stage };
}

export function hookConfig(backend, command) {
  if (!Object.hasOwn(hookTypes, backend)) {
    throw new Error('İstemci adı codex, claude veya antigravity olmalı.');
  }
  const handler = { type: 'command', command, timeout: 3 };
  const antigravity = backend === 'antigravity';
  const hooks = Object.fromEntries(Object.keys(hookTypes[backend]).map((event) => {
    const toolEvent = event === 'PreToolUse' || event === 'PostToolUse';
    const group = toolEvent ? { matcher: '.*', hooks: [handler] } : { hooks: [handler] };
    return [event, antigravity && !toolEvent ? [handler] : [group]];
  }));
  return antigravity ? { 'quota-task-tracking': hooks } : { hooks };
}

async function forward(backend) {
  const occurredAt = Date.now();
  const chunks = [];
  for await (const chunk of process.stdin) {
    chunks.push(chunk);
  }
  const payload = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  const event = toTaskEvent(backend, payload, occurredAt);
  // Antigravity's neutral PreToolUse decision delegates to its normal permission checks.
  const neutralReply = backend === 'antigravity' && payload.hookEventName === 'PreToolUse' ? { decision: 'allow' } : {};
  process.stdout.write(`${JSON.stringify(neutralReply)}\n`);
  if (!event) {
    return;
  }
  const port = Number(process.env.QUOTA_PORT) || 8787;
  await fetch(`http://127.0.0.1:${port}/api/tasks/events`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(event),
    signal: AbortSignal.timeout(2000),
  });
}

function printConfig(backend) {
  const path = fileURLToPath(import.meta.url);
  const argument = process.platform === 'win32' ? `"${path.replaceAll('\\', '/')}"` : `'${path.replaceAll("'", "'\\''")}'`;
  console.log(JSON.stringify(hookConfig(backend, `node ${argument} ${backend}`), null, 2));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [mode, backend] = process.argv.slice(2);
  if (mode === 'config') {
    printConfig(backend);
  } else {
    // Tracking is optional and never changes how the calling client handles its own task.
    await forward(mode).catch(() => {});
  }
}
