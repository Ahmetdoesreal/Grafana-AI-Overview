import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

/** SQLite log of every successful reading, one row per quota window. */
export class ReadingStore {
  constructor(path) {
    if (path !== ':memory:') {
      mkdirSync(dirname(path), { recursive: true });
    }
    this.db = new DatabaseSync(path);
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS readings (
        id INTEGER PRIMARY KEY,
        provider TEXT NOT NULL,
        group_id TEXT NOT NULL,
        window_id TEXT NOT NULL,
        used_percent REAL NOT NULL,
        window_minutes INTEGER,
        resets_at TEXT,
        fetched_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS readings_lookup ON readings (provider, group_id, window_id, fetched_at);
    `);
    this.insertStmt = this.db.prepare(
      `INSERT INTO readings (provider, group_id, window_id, used_percent, window_minutes, resets_at, fetched_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    );
  }

  /** Save every window that has a value. */
  record(provider, reading, fetchedAt) {
    for (const group of reading.groups) {
      for (const window of group.windows) {
        if (window.availability !== 'ok' || typeof window.usedPercent !== 'number') {
          continue;
        }
        this.insertStmt.run(
          provider,
          group.id,
          window.id,
          window.usedPercent,
          window.windowMinutes ?? null,
          window.resetsAt ?? null,
          fetchedAt
        );
      }
    }
  }

  /** Earlier readings of the same window instance (same reset time), oldest first. */
  previous(provider, groupId, windowId, resetsAt, before) {
    return this.db
      .prepare(
        `SELECT used_percent AS usedPercent, fetched_at AS fetchedAt FROM readings
         WHERE provider = ? AND group_id = ? AND window_id = ? AND resets_at IS ? AND fetched_at < ?
         ORDER BY fetched_at`
      )
      .all(provider, groupId, windowId, resetsAt ?? null, before);
  }

  history({ provider, since }) {
    const where = ['fetched_at >= ?'];
    const args = [since];
    if (provider) {
      where.push('provider = ?');
      args.push(provider);
    }
    return this.db
      .prepare(
        `SELECT provider, group_id AS groupId, window_id AS windowId, used_percent AS usedPercent,
                window_minutes AS windowMinutes, resets_at AS resetsAt, fetched_at AS fetchedAt
         FROM readings WHERE ${where.join(' AND ')} ORDER BY fetched_at`
      )
      .all(...args);
  }
}
