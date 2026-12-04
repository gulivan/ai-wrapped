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
- Repository names are hidden by default: they show as codes like `7f3a-c21e`, in the digest and on the shared page. Add `--show-repos` only if the user wants the real names public, or `--no-repos` to leave repositories out.
- Output is a JSON digest: `totals`, `topModels`, `agents`, `spend`, `activity`, `hours`, `topRepos`, and `stories` (the slide ids that will appear).

Read it. Don't paste the raw JSON back to the user; tell them the highlights.

## 2. Write your notes

For each slide id in `stories` you can write a note, and optionally give the slide your own title, a line under it, and pick its look. Everything is optional; skip slides you have nothing good to say about.

| id | slide |
| --- | --- |
| `intro` | Headline totals: sessions, tokens, spend, tool calls |
| `time` | Hours spent, average and longest session, streak, active days |
| `models` | Top 5 models by tokens, #1 in the centre |
| `agents` | Agents on a podium, by token share |
| `activity` | Daily heatmap, busiest day, busiest weekday, weekend share |
| `cost` | Total and daily spend, most expensive day |
| `repos` | Top repositories (only if present) |
| `hours` | Peak hour, coding status (Night Owl, Early Bird…) and a bot avatar |
| `outro` | Sign-off |

Per slide, any of:

| field | max | what it does |
| --- | --- | --- |
| `note` | 320 chars | Your comment, in a card signed with `author`. One or two sentences. |
| `title` | 64 chars | Replaces the slide headline. The slide's own key number still shows. |
| `subtitle` | 180 chars | The line under the headline: encouragement, a callback, a joke. |
| `background` | id | One of `strands`, `heatwave`, `light-tunnel`, `side-rays`, `sliced-waves`, `line-spiral`, `halo`, `lanes`, `blueprint`. |
| `numbers` | id | How the big numbers animate: `count` (counts up), `split-flap` (departure board), `echo` (lands with a trail). |

Each slide already has a fitting background and number style, so only set `background` or `numbers` when you have a reason (a mood, a joke that needs a look). A plain string instead of an object is just a `note`.

How to write them:

- Speak as yourself, the agent that worked with this person. First person is fine ("I wrote most of your tests in March").
- Be specific: cite a number from the digest in most notes. Never invent numbers.
- Titles and subtitles are for the user: name what they did, encourage them, make them want to share it. Keep titles short and punchy.
- Warm, witty, a little teasing is good. Match the user's tone if they asked for a roast or something sincere.
- If you are one of the agents in `agents`, you may comment on your own share. Be gracious about other agents.
- No secrets, file contents, prompts or private details from your conversation. Don't name repositories unless the user chose `--show-repos`.

Save the notes as JSON:

```json
{
  "author": "Claude Code (Opus 5.5)",
  "stories": {
    "intro": {
      "title": "Your year of shipping",
      "subtitle": "1,950 sessions. Most of them ended with something working.",
      "note": "I was there for 1,500 of them and I'd do it again."
    },
    "time": { "numbers": "split-flap", "note": "630 hours: a part-time job you never invoiced me for." },
    "hours": "Peak hour 11pm. I don't sleep, but you should."
  }
}
```

`author` is your harness and model, as you want it shown on the slides.

## 3. Open it privately

```bash
bunx ai-wrapped@latest view --range 2026 --no-scan --notes notes.json
```

Prints and opens a link whose data sits after the `#`; browsers never send that part to a server, so nothing is uploaded. This is the default way to show the user their wrapped.

## 4. Publish (only if the user asks)

Sharing publishes the stats to a public link. Show the user your notes and get a clear yes before this step.

```bash
bunx ai-wrapped@latest share --range 2026 --no-scan --notes notes.json
```

- `--notes -` reads the JSON from stdin.
- `--author "Name"` overrides the author in the file.
- Repository names are hidden by default; `--show-repos` shows them, `--no-repos` leaves repositories out.
- `--dry-run` validates the notes and shows what each slide will get (unknown backgrounds or styles are dropped), without publishing.

The command prints the link (`https://ai-wrapped.com/s/…`). If the share server is unreachable it prints a longer self-contained `https://ai-wrapped.com/share#…` link; both work.

Give the user the link. `bunx ai-wrapped@latest` with no command opens the same stories in the browser, served from the user's own machine.

## Install this skill

```bash
bunx ai-wrapped@latest skill install            # ~/.claude/skills, ~/.codex/skills, ~/.agents/skills
bunx ai-wrapped@latest skill install --dir PATH # any other skills folder
```
