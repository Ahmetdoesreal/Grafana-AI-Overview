import { AI_BACKEND_LABELS, AiBackend } from './ai';

export type TaskBackend = AiBackend | 'claude' | 'antigravity';

export const TASK_BACKEND_LABELS: Record<TaskBackend, string> = {
  ...AI_BACKEND_LABELS,
  claude: 'Claude Code',
  antigravity: 'Antigravity',
};

export type TaskStatus = 'running' | 'waiting' | 'completed' | 'failed' | 'interrupted';

export interface TaskRequest {
  prompt: string;
  backend: TaskBackend;
  verification?: { arrayField: string; itemCount: number };
}

export interface TaskRecord {
  id: string;
  backend: TaskBackend;
  source: 'panel' | 'client';
  title: string;
  status: TaskStatus;
  stage: string;
  createdAt: string;
  updatedAt: string;
  finishedAt: string | null;
  error: string | null;
  result: {
    model: string;
    text: string;
    durationMs: number;
    verification: { validJson: boolean; itemCountMatches: boolean } | null;
  } | null;
}

export interface TaskList {
  backends: TaskBackend[];
  tasks: TaskRecord[];
}

async function taskApi<T>(serviceUrl: string, options: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${serviceUrl.replace(/\/+$/, '')}/api/tasks`, options);
  } catch {
    throw new Error(`Kota servisine ulaşılamadı (${serviceUrl}).`);
  }
  const body = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(body?.error ?? `Görev servisi ${response.status} durum kodunu döndürdü.`);
  }
  if (!body) {
    throw new Error('Görev servisi geçersiz bir yanıt döndürdü.');
  }
  return body as T;
}

export function listTasks(serviceUrl: string, signal: AbortSignal): Promise<TaskList> {
  return taskApi(serviceUrl, { signal });
}

export function startTask(serviceUrl: string, request: TaskRequest): Promise<TaskRecord> {
  return taskApi(serviceUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(request),
  });
}
