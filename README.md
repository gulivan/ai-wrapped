<p align="center">
  <img src="icon.png" width="128" height="128" alt="AI Wrapped icon" />
</p>

<h1 align="center">AI Wrapped</h1>

<p align="center">
  Your year in AI coding, wrapped: Spotify Wrapped-style stories from your coding agents, in your browser.
  <br />
  <a href="https://ai-wrapped.com">ai-wrapped.com</a> · <a href="https://www.npmjs.com/package/ai-wrapped"><img src="https://img.shields.io/npm/v/ai-wrapped" alt="npm" /></a>
</p>

No desktop app to install: `npx ai-wrapped@latest` reads the session logs on your machine, serves the stories from `127.0.0.1` and opens them in your browser. Nothing is uploaded unless you press Share.

<p align="center">
  <a href="https://ai-wrapped.com/demo"><img src="https://raw.githubusercontent.com/gulivan/ai-wrapped/main/docs/media/ai-wrapped-demo.webp" width="760" alt="AI Wrapped stories playing through" /></a>
  <br />
  <sub><a href="https://ai-wrapped.com/demo">Open the live demo</a> · <a href="https://raw.githubusercontent.com/gulivan/ai-wrapped/main/docs/media/ai-wrapped-demo.mp4">Watch the video (MP4)</a></sub>
</p>

<table>
  <tr>
    <td><img src="https://raw.githubusercontent.com/gulivan/ai-wrapped/main/docs/media/desktop-00.webp" alt="Intro: sessions, tokens, spend and tool calls" /></td>
    <td><img src="https://raw.githubusercontent.com/gulivan/ai-wrapped/main/docs/media/desktop-02.webp" alt="Prompts: how many prompts and words you wrote" /></td>
  </tr>
  <tr>
    <td><img src="https://raw.githubusercontent.com/gulivan/ai-wrapped/main/docs/media/desktop-04.webp" alt="Your agents, ranked on a podium" /></td>
    <td><img src="https://raw.githubusercontent.com/gulivan/ai-wrapped/main/docs/media/desktop-06.webp" alt="Token cost with a spend chart" /></td>
  </tr>
  <tr>
    <td><img src="https://raw.githubusercontent.com/gulivan/ai-wrapped/main/docs/media/desktop-08.webp" alt="Your coding persona and peak hours" /></td>
    <td><img src="https://raw.githubusercontent.com/gulivan/ai-wrapped/main/docs/media/desktop-09.webp" alt="Summary card to share" /></td>
  </tr>
</table>

<p align="center">
  <img src="https://raw.githubusercontent.com/gulivan/ai-wrapped/main/docs/media/mobile-01.webp" width="150" alt="Time on a phone" />
  <img src="https://raw.githubusercontent.com/gulivan/ai-wrapped/main/docs/media/mobile-02.webp" width="150" alt="Prompts on a phone" />
  <img src="https://raw.githubusercontent.com/gulivan/ai-wrapped/main/docs/media/mobile-04.webp" width="150" alt="Agents on a phone" />
  <img src="https://raw.githubusercontent.com/gulivan/ai-wrapped/main/docs/media/mobile-05.webp" width="150" alt="Activity on a phone" />
  <img src="https://raw.githubusercontent.com/gulivan/ai-wrapped/main/docs/media/mobile-08.webp" width="150" alt="Peak hours on a phone" />
</p>

Built on top of [agent-sessions](https://github.com/jazzyalex/agent-sessions) session format discovery — reads JSONL/JSON session logs that AI coding agents write to disk.

## Supported Agents

- **Claude Code** — `~/.claude/projects/` (also `~/.config/claude` and `$CLAUDE_CONFIG_DIR`) JSONL sessions + subagent logs
- **OpenAI Codex** — Codex CLI session files (`~/.codex/sessions` and `archived_sessions`, or `$CODEX_HOME`)
- **Google Gemini CLI** — Gemini session logs
- **OpenCode** — OpenCode session data
- **Droid** — Droid session files
- **GitHub Copilot** — Copilot session logs
- **Amp** — Amp thread usage ledgers
- **Codebuff** — Codebuff agent chats
- **Goose** — Goose session database
- **Hermes** — Hermes state database
- **Kilo** — Kilo message database
- **Kimi Code** — Kimi wire session logs
- **OpenClaw** — OpenClaw session logs
- **pi** — pi-agent session logs
- **Qwen Code** — Qwen chat logs
- **agy (Antigravity CLI)** — `~/.gemini/antigravity-cli/brain` transcripts
- **DeepSeek Harness** — `~/.dsh/sessions` logs (plain or zstd)
- **Grok CLI** — `~/.grok/sessions/*/*/updates.jsonl`
- **ZCode (Z.ai)** — `~/.zcode/cli/db/db.sqlite` (`model_usage` rows)
- **Cursor CLI** — `~/.cursor/projects/*/agent-transcripts` (sessions, messages and tool calls; Cursor keeps token counts on its servers)
- **T3 Code history** — `~/.t3/userdata/usage-scan-cache-v*.json`: if you use [T3 Code](https://t3.codes), its usage cache still holds Claude Code and Codex sessions whose logs were deleted. Those come back as tokens, models and times (no prompts or tool calls), and each message counts once next to the logs still on disk.

The newer readers (agy, DeepSeek Harness, Grok, ZCode, Cursor) take numbers only: tokens, models, times and counts, never message text.

Usage from chat apps and provider APIs (claude.ai, ChatGPT, Anthropic/OpenAI usage APIs, Cursor's dashboard) can be added as totals with `--cloud`; see [agents.md](https://ai-wrapped.com/agents.md). Missing a harness? Open an issue or a PR with a discoverer and parser in `src/bun/discovery/additional.ts` and `src/bun/parsers/additional.ts`.

> **Older sessions may be gone.** Some agents delete old logs; Claude Code keeps 30 days unless you raise `cleanupPeriodDays` in `~/.claude/settings.json` (e.g. `3650`). AI Wrapped keeps what it has already read after the logs are deleted, and fills older Claude Code and Codex history from T3 Code's usage cache when it's there. Otherwise the wrapped notes which agents are affected and from which day their numbers start.

## What It Shows

- Total sessions, messages, tool calls, tokens, and estimated cost
- Daily activity timeline with per-agent and per-model breakdown
- Cost breakdown by model (Claude Opus, Sonnet, GPT-4o, Gemini Pro, etc.)
- Agent podium and top-5 models, with their logos
- Time spent — total hours, average session duration, longest session, current streak, active day coverage ring
- Top repositories with sessions, tokens, cost, and duration (names hidden as codes unless you choose to show them)
- Coding hours — 24-hour activity breakdown by agent
- Short share links (`ai-wrapped.com/s/…`) with a rich link preview, plus image export
- A soundtrack generated in the browser (a different genre per story), 12 interface languages, and a "Calm motion" option

## Quick start

```bash
npx ai-wrapped@latest
# or
bunx ai-wrapped@latest
```

Works with Node.js or Bun. The app runs on [Bun](https://bun.sh); if it isn't installed, `npx` fetches it for the run.

Repository names show locally; when you share a link or image, it asks whether to hide them (as codes like `7f3a-c21e`). Flags: `--hide-repos` (codes locally too), `--no-open` (only print the link), `--no-scan`, `--version`, `--uninstall`

## For agents: the AI Wrapped skill

Any coding agent with a shell (Claude Code, Codex, agy, DeepSeek Harness, Grok, ZCode, Cursor, OpenCode, …) can build your wrapped, add its own commentary to every story, and publish a link. The skill is plain Markdown in [`skills/ai-wrapped/SKILL.md`](skills/ai-wrapped/SKILL.md).

```bash
bunx ai-wrapped@latest skill install      # copies SKILL.md into ~/.claude/skills, ~/.codex/skills, ~/.agents/skills
```

Then ask your agent for "my AI wrapped". The agent can comment on each story, give it its own title and subtitle, and pick its background and number animation from a fixed catalog. Under the hood it uses:

```bash
ai-wrapped stats --range 2026                       # JSON digest for the agent to read
ai-wrapped view --range 2026 --notes notes.json     # private link (data stays in the #fragment)
ai-wrapped share --range 2026 --notes notes.json    # publish with the agent's notes
```

Notes are `{ "author": "Codex (gpt-6)", "lang": "en", "stories": { "intro": { "title": "…", "subtitle": "…", "note": "…" }, "hours": "…" } }`. Repository names are shared as codes unless you add `--show-repos`.

## Without a terminal: ChatGPT and other chat assistants

Assistants that can't run `npx` (ChatGPT, Claude.ai, sandboxes without internet) can still make the full wrapped, with music and animations:

- **A link.** The assistant writes JSON per [schema.json](https://ai-wrapped.com/schema.json) from what it knows (every number is optional; unknown numbers are hidden, never shown as zero) and gives you `https://ai-wrapped.com/import#z=…` or `#json=…`. The data after `#` stays in your browser. It's published only if you press **Publish** and confirm, and published links can expire and be deleted.
- **Paste or upload** the JSON at [ai-wrapped.com/import](https://ai-wrapped.com/import), then preview, publish or download it as one HTML file.
- **Offline bundle.** [bundle.tar.gz](https://ai-wrapped.com/bundle.tar.gz) ([version, size, sha256](https://ai-wrapped.com/bundle.json)) turns the JSON into one HTML file with no install or network: `python3 ai-wrapped/generate.py wrapped.json` (or `node ai-wrapped/generate.mjs`). It's rebuilt with every deploy and attached to every GitHub release.
- **API.** `POST /api/share` with `{"wrapped": {…}}` returns a link and a delete token ([OpenAPI](https://ai-wrapped.com/openapi.json)).

Beyond the numbers, this input can carry topics, achievements, projects with milestones, insights and an "AI archetype", each with its own story. Example: a [partial ChatGPT history](https://ai-wrapped.com/examples/chatgpt-partial.json). Agent instructions: [agents.md](https://ai-wrapped.com/agents.md).

## Stack

- **Runtime**: [Bun](https://bun.sh)
- **Local app**: a small Bun server on `127.0.0.1` (loopback only, per-run key in the opened link, Host header check) that serves the web app and the stats.
- **Frontend**: React + Tailwind CSS, hand-rolled SVG charts, and per-story WebGL backgrounds and text effects from [React Bits](https://reactbits.dev) (`src/wrapped/rb/`, used under the React Bits license), shared by the app, share page and landing page. Avatars from [Open Bot Avatar](https://github.com/dominikscholz/open-bot-avatar).
- **Build**: Vite (`dist/` for the local app, `dist-site/` for the website)
- **Storage**: JSON files in `~/.ai-wrapped/`

## Layout

| Path | What |
| --- | --- |
| `src/bun/` | Session discovery, parsing, aggregation, the local server (`local.ts`), share upload |
| `src/mainview/` | The local web app (stories + share controls) |
| `src/wrapped/` | Design system: shader, palettes, stories, charts, share image |
| `src/site/` | Landing page (`/`) and share page (`/share`, `/s/:id`) |
| `server/` | Bun server for the site and short share links (SQLite) |

## Getting Started

```bash
bun install
```

### Development

```bash
bun run dev        # builds the web app, then runs the CLI (opens your browser)
bun run build      # builds dist/ only
```

### Website and share server

```bash
bun run build:site          # builds dist-site/
bun run server              # serves dist-site and the share API on :3000
```

Environment: `PORT`, `HOST`, `STATIC_DIR`, `DATA_DIR` (SQLite location), `PUBLIC_ORIGIN` (e.g. `https://ai-wrapped.com`), `RATE_LIMIT_PER_HOUR`.
A `Dockerfile` builds the site and runs the server; mount a volume at `/data`.

The local app posts shares to `https://ai-wrapped.com/api/share` (override with `AI_WRAPPED_SHARE_ORIGIN`). If the server can't be reached it falls back to a self-contained `/share#…` link.

## How It Works

1. On launch, the CLI scans known session directories for each agent
2. New or changed session files are parsed into a normalized format with token counts, tool calls, and cost estimates
3. Aggregated daily stats are written to `~/.ai-wrapped/daily.json`
4. The local server builds the wrapped for the chosen range and the browser renders the stories
