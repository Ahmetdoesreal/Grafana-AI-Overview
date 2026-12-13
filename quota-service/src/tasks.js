import { randomUUID } from 'node:crypto';

const externalBackends = new Set(['codex', 'claude', 'antigravity']);
const eventStates = {
  start: 'running',
  progress: 'running',
  waiting: 'waiting',
  completed: 'completed',
  failed: 'failed',
  interrupted: 'interrupted',
};
const defaultStages = {
  running: 'Modelden yanıt bekleniyor',
  waiting: 'Kullanıcı onayı bekleniyor',
  completed: 'Yanıt hazır',
  failed: 'Görev tamamlanamadı',
  interrupted: 'Görev durduruldu',
};
const isFinished = (status) => status === 'completed' || status === 'failed' || status === 'interrupted';
const marker = /^[A-Za-z0-9_.:/-]{1,160}$/;

const publicColumns = `id, backend, source, title, status, stage,
  created_at AS createdAt, updated_at AS updatedAt, finished_at AS finishedAt, result, error`;

function serializeTask(row) {
  return { ...row, result: row.result ? JSON.parse(row.result) : null };
}

function cleanTitle(prompt) {
  return prompt.replace(/\s+/g, ' ').slice(0, 100);
}

function parseExternalEvent({ backend, sessionId, turnId, type, stage, title, occurredAt }, now) {
  if (
    !externalBackends.has(backend) ||
    typeof sessionId !== 'string' || !marker.test(sessionId) ||
    (turnId != null && (typeof turnId !== 'string' || !marker.test(turnId))) ||
    typeof type !== 'string' || !Object.hasOwn(eventStates, type)
  ) {
    throw Object.assign(new Error('Görev bildirimi geçersiz.'), { status: 400 });
  }
  const status = eventStates[type];
  return {
    backend,
    sessionId,
    turnId: turnId ?? null,
    type,
    status,
    stage: typeof stage === 'string' && stage.trim() ? stage.trim().slice(0, 160) : defaultStages[status],
    title: typeof title === 'string' && title.trim() ? cleanTitle(title) : 'İstemci görevi',
    occurredAt: Number.isSafeInteger(occurredAt) ? Math.min(occurredAt, now) : now,
  };
}

/** Persistent activity for tasks started in the panel and events forwarded by local clients. */
export class TaskTracker {
  constructor({ db, advisor, now = () => Date.now(), onError = console.error }) {
    this.advisor = advisor;
    this.now = now;
    this.onError = onError;
    db.exec(`
      CREATE TABLE IF NOT EXISTS tasks (
        id TEXT PRIMARY KEY,
        backend TEXT NOT NULL,
        source TEXT NOT NULL,
        title TEXT NOT NULL,
        status TEXT NOT NULL,
        stage TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        finished_at TEXT,
        result TEXT,
        error TEXT,
        external_session TEXT,
        external_turn TEXT,
        event_at INTEGER
      );
      CREATE INDEX IF NOT EXISTS tasks_recent ON tasks (updated_at DESC);
      CREATE INDEX IF NOT EXISTS tasks_session ON tasks (backend, external_session, external_turn);
    `);
    this.insert = db.prepare(`INSERT INTO tasks (
      id, backend, source, title, status, stage, created_at, updated_at, finished_at,
      external_session, external_turn, event_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
    this.update = db.prepare(`UPDATE tasks
      SET status = ?, stage = ?, updated_at = ?, finished_at = ?, result = ?, error = ?, event_at = ? WHERE id = ?`);
    this.read = db.prepare(`SELECT ${publicColumns} FROM tasks WHERE id = ?`);
    this.readRecent = db.prepare(`SELECT ${publicColumns} FROM tasks
      ORDER BY CASE WHEN finished_at IS NULL THEN 0 ELSE 1 END, updated_at DESC, rowid DESC LIMIT 50`);
    this.findExternalTurn = db.prepare(`SELECT id, status, event_at FROM tasks
      WHERE backend = ? AND external_session = ? AND external_turn = ? ORDER BY rowid DESC LIMIT 1`);
    this.findExternalSession = db.prepare(`SELECT id, status, event_at FROM tasks
      WHERE backend = ? AND external_session = ? AND external_turn IS NULL ORDER BY rowid DESC LIMIT 1`);
    this.interruptPanelTasks = db.prepare(`UPDATE tasks
      SET status = 'interrupted', stage = 'Kota servisi yeniden başlatıldı', updated_at = ?, finished_at = ?
      WHERE source = 'panel' AND finished_at IS NULL`);
  }

  recover() {
    const time = new Date(this.now()).toISOString();
    this.interruptPanelTasks.run(time, time);
  }

  list() {
    return { backends: this.advisor.taskNames(), tasks: this.readRecent.all().map(serializeTask) };
  }

  start(request) {
    const task = this.advisor.prepareTask(request);
    if (this.advisor.isBusy(task.backend)) {
      throw Object.assign(new Error('Bu model başka bir isteği yanıtlıyor.'), { status: 429 });
    }
    const id = randomUUID();
    const time = new Date(this.now()).toISOString();
    this.insert.run(id, task.backend, 'panel', cleanTitle(task.prompt), 'running', defaultStages.running,
      time, time, null, null, null, null);
    void task.run().then(
      (result) => this.finish(id, 'completed', result, null),
      (error) => this.finish(id, 'failed', null, error.message)
    ).catch(this.onError);
    return serializeTask(this.read.get(id));
  }

  finish(id, status, result, error) {
    const time = new Date(this.now()).toISOString();
    this.update.run(status, defaultStages[status], time, time, result ? JSON.stringify(result) : null, error, null, id);
  }

  recordEvent(input) {
    const now = this.now();
    const event = parseExternalEvent(input, now);
    const active = event.turnId
      ? this.findExternalTurn.get(event.backend, event.sessionId, event.turnId)
      : this.findExternalSession.get(event.backend, event.sessionId);
    const previousFinished = active && isFinished(active.status);
    const newTurn = previousFinished && !event.turnId && event.type === 'start' && event.occurredAt > active.event_at;
    if (active && (event.occurredAt < active.event_at || (previousFinished && !newTurn))) {
      return serializeTask(this.read.get(active.id));
    }

    const id = active && !newTurn ? active.id : randomUUID();
    const time = new Date(now).toISOString();
    const finishedAt = isFinished(event.status) ? time : null;
    if (!active || newTurn) {
      this.insert.run(id, event.backend, 'client', event.title, event.status, event.stage, time, time,
        finishedAt, event.sessionId, event.turnId, event.occurredAt);
    } else {
      this.update.run(event.status, event.stage, time, finishedAt, null, null, event.occurredAt, id);
    }
    return serializeTask(this.read.get(id));
  }
}
