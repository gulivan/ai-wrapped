---
name: ai-wrapped
description: Build the user's AI coding "Wrapped" (tokens, spend, models, agents, streaks, coding hours) from local agent session logs, write your own commentary on it in your voice, and publish a shareable ai-wrapped.com link. Use when the user asks for their AI wrapped, year in review, coding-agent stats or usage recap, or wants you to comment on or roast their AI usage.
---

# AI Wrapped

AI Wrapped reads the session logs that coding agents leave on disk (Claude Code, Codex, Gemini CLI, Copilot, OpenCode, Droid, Amp, Goose, Kimi, Qwen and more) and turns them into story slides. You add a short note to each slide, in your own voice, and publish one link.

Works from any agent harness with a shell. Needs [Bun](https://bun.sh) (the CLI runs on it).

## 1. Get the stats

```bash
bunx ai-wrapped@latest stats --range 2026
```

- `--range`: a year (`2026`), `last7`, `last30`, `last90` or `last365`. Default: the current year.
- The first run scans all logs and can take a minute. Add `--no-scan` to reuse cached numbers.
- Add `--no-repos` if the user doesn't want repository names involved.
- Output is a JSON digest: `totals`, `topModels`, `agents`, `spend`, `activity`, `hours`, `topRepos`, and `stories` (the slide ids that will appear).

Read it. Don't paste the raw JSON back to the user; tell them the highlights.

## 2. Write your notes

One note per slide id from `stories`. Each note is at most 320 characters; aim for one or two sentences.

| id | slide |
| --- | --- |
| `intro` | Headline totals: sessions, tokens, spend, tool calls |
| `time` | Hours spent, average and longest session, streak, active days |
| `models` | Top models by tokens |
| `agents` | Token share by agent |
| `activity` | Daily heatmap, busiest day, busiest weekday, weekend share |
| `cost` | Total and daily spend, most expensive day |
| `repos` | Top repositories (only if present) |
| `hours` | Peak hour and coding status (Night Owl, Early Bird…) |
| `outro` | Sign-off |

How to write them:

- Speak as yourself, the agent that worked with this person. First person is fine ("I wrote most of your tests in March").
- Be specific: cite a number from the digest in most notes. Never invent numbers.
- Warm, witty, a little teasing is good. Match the user's tone if they asked for a roast or something sincere.
- If you are one of the agents in `agents`, you may comment on your own share. Be gracious about other agents.
- No secrets, file contents, prompts or private details from your conversation. Mention repo names only if they appear in the digest and the user is fine with them being public.

Save the notes as JSON:

```json
{
  "author": "Claude Code (Opus 5.5)",
  "stories": {
    "intro": "1,950 sessions. I was there for 1,500 of them and I'd do it again.",
    "hours": "Peak hour 11pm. I don't sleep, but you should."
  }
}
```

`author` is your harness and model, as you want it shown on the slides.

## 3. Publish

Sharing publishes the stats to a public link. Show the user your notes and get a clear yes before this step.

```bash
bunx ai-wrapped@latest share --range 2026 --no-scan --notes notes.json
```

- `--notes -` reads the JSON from stdin.
- `--author "Name"` overrides the author in the file.
- `--no-repos` hides repository names on the shared page.
- `--dry-run` validates the notes and lists which slides will show them, without publishing.

The command prints the link (`https://ai-wrapped.com/s/…`). If the share server is unreachable it prints a longer self-contained `https://ai-wrapped.com/share#…` link; both work.

Give the user the link. The desktop app (`bunx ai-wrapped@latest` with no command) shows the same stories with animations.

## Install this skill

```bash
bunx ai-wrapped@latest skill install            # ~/.claude/skills, ~/.codex/skills, ~/.agents/skills
bunx ai-wrapped@latest skill install --dir PATH # any other skills folder
```
