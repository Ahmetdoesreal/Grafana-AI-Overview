import React from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { TaskRecord, TaskRequest } from '../tasks';
import { TaskRunner } from './TaskRunner';

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
});

test('starts separate model tasks and displays both in the same activity list', async () => {
  const tasks: TaskRecord[] = [];
  const sent: TaskRequest[] = [];
  globalThis.fetch = jest.fn(async (_url, request?: RequestInit) => {
    if (request?.method !== 'POST') {
      return { ok: true, json: async () => ({ backends: ['codex', 'ollama'], tasks: [...tasks] }) };
    }
    const payload = JSON.parse(String(request.body)) as TaskRequest;
    sent.push(payload);
    const task: TaskRecord = {
      id: payload.backend,
      backend: payload.backend,
      source: 'panel',
      title: payload.prompt,
      status: 'running',
      stage: 'Modelden yanıt bekleniyor',
      createdAt: '2026-12-13T09:00:00Z',
      updatedAt: '2026-12-13T09:00:00Z',
      finishedAt: null,
      error: null,
      result: null,
    };
    tasks.push(task);
    return { ok: true, json: async () => task };
  }) as unknown as typeof fetch;

  render(<TaskRunner defaultBackend="codex" serviceUrl="http://localhost:8787/" />);
  fireEvent.click(screen.getByText('Prompt yaz'));
  fireEvent.change(screen.getByLabelText('Prompt'), { target: { value: 'Kod özeti yaz.' } });
  fireEvent.click(screen.getByRole('button', { name: 'Promptu gönder' }));
  expect(await screen.findByTestId('task-codex')).toHaveTextContent('Çalışıyor');

  fireEvent.click(screen.getByLabelText('Ollama (yerel)'));
  fireEvent.change(screen.getByLabelText('Prompt'), { target: { value: 'Üç öneri yaz.' } });
  fireEvent.click(screen.getByLabelText('JSON çıktısını doğrula'));
  fireEvent.click(screen.getByRole('button', { name: 'Promptu gönder' }));
  expect(await screen.findByTestId('task-ollama')).toHaveTextContent('Çalışıyor');
  expect(within(screen.getByTestId('task-activity')).getByTestId('task-codex')).toHaveTextContent('Çalışıyor');
  expect(sent).toEqual([
    { backend: 'codex', prompt: 'Kod özeti yaz.' },
    { backend: 'ollama', prompt: 'Üç öneri yaz.', verification: { arrayField: 'oneriler', itemCount: 3 } },
  ]);
});
