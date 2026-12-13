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
- `POST /api/ai/task` accepts a text `prompt`, an optional `backend`, and optional
  `verification` such as `{"arrayField":"oneriler","itemCount":3}`. The response includes the model's `text`,
  `durationMs`, and `verification` with `validJson` and `itemCountMatches` (or `null` when verification is off).
  Task requests use the same origin and content type checks as advice.
- `POST /api/tasks` starts a panel task and returns its record immediately (`202`). It accepts the same prompt
  and verification fields, with `codex`, `ollama`, `claude`, or `antigravity` as the backend.
- `GET /api/tasks` lists the latest 50 task records, with active tasks first, and the available backend names.
- `POST /api/tasks/events` accepts a local client update with `backend`, `sessionId`, and `type`. Optional fields
  include `turnId`, `occurredAt` (epoch milliseconds), `title`, and `stage`. Browsers use the other task endpoints.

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

Identical advice questions within 2 minutes are answered from a cache. Each backend handles one active model
request at a time across advice and tasks.

### Task models

- **Codex** uses the existing `codex` login and quota. **Ollama** uses the configured local model.
- **Claude Code** needs the `claude` command on `PATH` and a logged-in account. Panel requests use print mode
  with tools disabled and their own temporary working directory.
- **Antigravity** panel requests use Google's Python SDK with tools disabled. Install `google-antigravity` in a
  Python virtual environment and pass `GEMINI_API_KEY` to the quota service. Set `ANTIGRAVITY_PYTHON` to the
  virtual environment interpreter if needed. `ANTIGRAVITY_MODEL` optionally overrides the SDK's default model.
  SDK requests use the Gemini API quota. The `agy` CLI account still supplies the Antigravity quota card.

Panel tasks continue after you close the dashboard. A service restart marks interrupted panel requests as
stopped. Responses and validation results remain in the task list.

### Track client sessions

Run the corresponding command from the repository root to generate configuration with the local hook script path.
Merge the printed JSON into the project configuration listed below. If the file already has hooks for an event,
append the generated entries to that event's array.

| Client | Generate configuration | Project file |
|---|---|---|
| Codex | `node quota-service/src/task-hooks.js config codex` | `.codex/hooks.json` |
| Claude Code | `node quota-service/src/task-hooks.js config claude` | `.claude/settings.local.json` |
| Antigravity App, IDE or CLI | `node quota-service/src/task-hooks.js config antigravity` | `.agents/hooks.json` |

Load the updated project in the client. Codex asks you to review and trust the project hook definitions through
`/hooks`. Use a recent Claude Code release for interrupt events. The hook command needs Node on the client's `PATH`
and uses `QUOTA_PORT` when set. It forwards the provider, session or turn ID, event time, and a short stage label.
Prompts, assistant responses, tool arguments, and transcript paths from client sessions stay in the client.
When a client emits a completion event, the panel marks its response as ready. Verification results are available
for panel tasks with JSON checks enabled.

[Codex hooks](https://learn.chatgpt.com/docs/hooks) · [Claude Code hooks](https://code.claude.com/docs/en/hooks) ·
[Antigravity hooks](https://antigravity.google/docs/hooks/) · [Antigravity SDK](https://antigravity.google/docs/sdk/quickstart/)

## Configuration (environment variables)

| Variable | Default |
|---|---|
| `QUOTA_PORT` | `8787` (always bound to 127.0.0.1) |
| `QUOTA_ALLOWED_ORIGINS` | `http://localhost:3000,http://127.0.0.1:3000` (CORS) |
| `QUOTA_DB` | `data/quota.sqlite` |
| `CLAUDE_REFRESH_MIN`, `CODEX_REFRESH_MIN`, `ANTIGRAVITY_REFRESH_MIN` | `15`, `5`, `10` |
| `CLAUDE_USAGE_CWD` | repository root (a folder Claude Code already trusts) |
| `AI_BACKEND` | `codex` (used when the request names no backend) |
| `OLLAMA_URL`, `OLLAMA_MODEL` | `http://127.0.0.1:11434`, `qwen2.5:3b` |

The Claude reader parses screen text, so a change to Claude Code's `/usage` layout can break it;
the provider then shows `status: "error"` and the other two keep working.
