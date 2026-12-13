import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { TaskRunner } from './TaskRunner';

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
});

test('runs a prompted task from the panel and shows the verification result', async () => {
  const fetchTask = jest.fn().mockResolvedValue({
    ok: true,
    json: async () => ({
      model: 'local-model',
      text: '{"oneriler":["a","b","c"]}',
      durationMs: 1200,
      verification: { validJson: true, itemCountMatches: true },
    }),
  });
  globalThis.fetch = fetchTask;

  render(<TaskRunner defaultBackend="ollama" serviceUrl="http://localhost:8787/" />);
  fireEvent.click(screen.getByText('AI görev çalıştır'));
  fireEvent.change(screen.getByLabelText('Görev'), { target: { value: 'Üç öneri yaz.' } });
  fireEvent.click(screen.getByLabelText('JSON çıktısını doğrula'));
  fireEvent.click(screen.getByRole('button', { name: 'Görevi çalıştır' }));

  expect(screen.getByRole('button', { name: 'Çalışıyor…' })).toBeDisabled();
  expect(await screen.findByText('Yanıt alındı')).toBeVisible();
  expect(screen.getByText(/2\/2 koşul sağlandı/)).toBeVisible();
  expect(fetchTask).toHaveBeenCalledTimes(1);
  const [url, request] = fetchTask.mock.calls[0];
  expect(url).toBe('http://localhost:8787/api/ai/task');
  expect(request.method).toBe('POST');
  expect(JSON.parse(request.body)).toEqual({
    prompt: 'Üç öneri yaz.',
    backend: 'ollama',
    verification: { arrayField: 'oneriler', itemCount: 3 },
  });
});
