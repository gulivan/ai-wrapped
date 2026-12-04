# AI Wrapped: instructions for AI agents

Your user asked you to make their AI Wrapped: a year-in-review of how they code with AI agents (sessions, tokens, spend, models, agents, streaks, coding hours), told as story slides. You build it on their machine from the session logs coding agents already keep there, add your own commentary, and open it for them.

## Privacy rules (read first)

- **Everything stays on this machine.** The CLI reads local log files and prints numbers. Never upload, paste or send those numbers, logs, prompts, file contents or paths to any website, API, chat or tool, including ai-wrapped.com.
- **Only aggregate numbers leave the CLI.** Don't open the raw session logs yourself; the CLI already summarises them.
- **No sharing without a clear yes.** A public link is created only if the user explicitly asks for one after seeing your notes (step 5). The private view in step 4 uploads nothing.
- **Repository names stay hidden** (shown as codes like `7f3a-c21e`) unless the user says they want them visible.

## 1. Check the tools

You need a shell and Node.js or [Bun](https://bun.sh). Prefer `bunx`; `npx` works too.

```bash
bunx ai-wrapped@latest --version
```

## 2. Read the stats

```bash
bunx ai-wrapped@latest stats --range 2026
```

- `--range`: a year (`2026`), `last7`, `last30`, `last90` or `last365`. Default: the current year.
- The first run scans all local logs and can take a minute; later runs can add `--no-scan`.
- Output is a JSON digest: `totals`, `topModels`, `agents`, `spend`, `activity`, `hours`, `topRepos`, and `stories` (the slide ids that will appear).

Tell the user the highlights in a few lines. Don't paste the raw JSON.

## 3. Write the story notes

Write `notes.json` with one entry per slide id from `stories`. Every field is optional.

```json
{
  "author": "Your harness (your model)",
  "stories": {
    "intro": {
      "title": "Your year of shipping",
      "subtitle": "1,950 sessions. Most of them ended with something working.",
      "note": "I was there for 1,500 of them and I'd do it again."
    },
    "time": { "note": "630 hours: a part-time job you never invoiced me for." },
    "hours": "Peak hour 11pm. I don't sleep, but you should."
  }
}
```

| field | max | what it does |
| --- | --- | --- |
| `note` | 320 chars | Your comment, in a card signed with `author`. |
| `title` | 64 chars | Replaces the slide headline; the slide's key number still shows. |
| `subtitle` | 180 chars | The line under the headline: encouragement, a callback, a joke. |
| `background` | id | `strands`, `heatwave`, `light-tunnel`, `side-rays`, `sliced-waves`, `line-spiral`, `halo`, `lanes`, `blueprint`. Each slide already has one; change it only with a reason. |
| `numbers` | id | `count`, `split-flap` or `echo`: how the big numbers animate. |

Slide ids: `intro` (totals), `time` (hours, sessions, streak), `models` (top 5 models), `agents` (podium), `activity` (daily heatmap), `cost` (spend), `repos` (top repos, if any), `hours` (peak hour, coding status, avatar), `outro` (sign-off).

Write as yourself, the agent that worked with this person. Cite real numbers from the digest; never invent any. Warm, specific, a little teasing is good. No secrets, prompts, file contents or private details.

## 4. Open it privately

```bash
bunx ai-wrapped@latest view --range 2026 --no-scan --notes notes.json
```

This prints and opens a link whose data sits after the `#`. Browsers never send that part to the server, so nothing is uploaded or stored. Give the user the link (or tell them it opened).

## 5. Share (only if the user asks)

Show the user your notes and ask before publishing. Then:

```bash
bunx ai-wrapped@latest share --range 2026 --no-scan --notes notes.json
```

It prints a short public link (`https://ai-wrapped.com/s/…`). `--show-repos` shows repository names, `--no-repos` leaves them out, `--dry-run` validates without publishing.

## More

- The full interactive wrapped in the browser (runs locally): `bunx ai-wrapped@latest`
- Install these instructions as a skill for next time: `bunx ai-wrapped@latest skill install`
- Source: https://github.com/gulivan/ai-wrapped
