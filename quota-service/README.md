# quota-service

Local HTTP service for the Grafana AI quota monitor. It reads the 5-hour and weekly quota of
Claude, ChatGPT/Codex and Google Antigravity from their own CLIs, keeps every reading in SQLite
and adds a burn-rate forecast. Requires Node.js 24 LTS and Python 3 for the Claude reader.

```bash
nvm use     # runs with the Node.js version selected in the repository's .nvmrc
npm start   # http://127.0.0.1:8787
npm test
```

## Sources

| Provider | Command | Default interval |
|---|---|---|
| Claude | Claude Code `/usage` screen, read in a pseudo-terminal (`src/providers/claude_usage_pty.py`) | 15 min |
| Codex | `codex app-server` → JSON-RPC `account/rateLimits/read` | 5 min |
| Antigravity | `agy usage --json` (agy ≥ 1.5.22) | 10 min |

Reading quota uses no model tokens. Each CLI must be logged in (`claude auth login`, `codex login`, `agy`).
Each worker checks the commands on its PATH and reads their versions before fetching quota.
Antigravity requires at least 1.5.22. For Claude and Codex, compatibility also depends on the quota screen or RPC response.

## How refreshing works

When a request arrives, a provider whose refresh interval has elapsed runs in a dedicated Node.js
worker thread. Concurrent requests for the same provider share one run. The worker exits after the read.
Grafana requests providers separately and renders each result as it arrives. Refreshes stop when the panel closes.
After a failure the last good reading is kept (`status: "stale"`) and the CLI is retried after 1 minute.

## API

- `GET /api/health`
- `GET /api/usage[?provider=claude,codex,antigravity]` — per provider: `status` (`ok`, `stale`, `error`),
  `lastSuccessAt`, `groups[].windows[]` with `usedPercent`, `resetsAt`, `availability`
  (`ok`, `not_in_plan`, `unknown`) and `forecast`. For a single provider, `refreshMinutes` can set
  that request's refresh interval to a whole number from 1 to 60. Without it, the service setting applies.
- `GET /api/history?hours=24[&provider=...]` — stored readings.
- `POST /api/ai/advise` `{"prompt": "...", "backend": "codex" | "ollama"}` — AI comment on the quota
  (see below). Only from an allowed Origin (or no Origin), JSON body only.

### Forecast

From one reading: the window opened `windowMinutes − time to reset` ago, so
`averageRatePerHour = usedPercent / elapsed hours`. With an earlier reading of the same window in the
last fifth of the window (at least a twentieth of the window apart, since providers report whole percents),
`recentRatePerHour` uses the change between them. The projection uses the recent rate when
there is one and reports `willExhaustBeforeReset` and `exhaustsAt`.

### AI advice

The Grafana panel writes the question itself from the data it received (used %, time to reset, pace,
forecast) and posts it here; the service adds the instructions and asks:

- **codex** (default): `codex exec` in a read-only sandbox, in an empty temporary folder, nothing saved
  (`--ephemeral`). It spends a little of the Codex quota the panel is showing.
- **ollama**: a local model through Ollama's `/api/generate`; spends no quota.
  The data source settings can send optional `ollama.url` and `ollama.model` overrides. Use a local IP address
  or the configured `OLLAMA_URL`. Blank fields inherit the respective service defaults.

`POST /api/ai/ollama/test` accepts the same `{ "ollama": { "url": "...", "model": "..." } }` settings.
It checks `/api/tags` for the model without running it and returns the effective URL and model on success.

Identical questions within 2 minutes are answered from a cache, and each backend answers one question at a time.

## Configuration (environment variables)

| Variable | Default |
|---|---|
| `QUOTA_PORT` | `8787` |
| `QUOTA_HOST` | `127.0.0.1`. Only the Docker image sets `0.0.0.0`, and publishes the port on the host's 127.0.0.1 only. |
| `QUOTA_ALLOWED_ORIGINS` | `http://localhost:3000,http://127.0.0.1:3000` (CORS) |
| `QUOTA_DB` | `data/quota.sqlite` |
| `CLAUDE_REFRESH_MIN`, `CODEX_REFRESH_MIN`, `ANTIGRAVITY_REFRESH_MIN` | `15`, `5`, `10` |
| `CLAUDE_USAGE_CWD` | repository root (a folder Claude Code already trusts) |
| `AI_BACKEND` | `codex` (used when the request names no backend) |
| `OLLAMA_URL`, `OLLAMA_MODEL` | `http://127.0.0.1:11434`, `qwen2.5:3b` |

The Claude reader parses screen text, so a change to Claude Code's `/usage` layout can break it;
the provider then shows `status: "error"` and the other two keep working.
