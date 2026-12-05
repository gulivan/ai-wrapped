---
name: ai-wrapped
description: Build the user's AI coding "Wrapped" (tokens, spend, models, agents, streaks, coding hours) from local agent session logs, write your own commentary on it in your voice, and publish a shareable ai-wrapped.com link. Use when the user asks for their AI wrapped, year in review, coding-agent stats or usage recap, or wants you to comment on or roast their AI usage.
---

# AI Wrapped

AI Wrapped reads the session logs that coding agents leave on disk (Claude Code, Codex, Gemini CLI, agy, DeepSeek Harness, Grok, ZCode, Cursor, Copilot, OpenCode, Droid, Amp, Goose, Kimi, Qwen and more) and turns them into story slides. You add a short note to each slide, in your own voice, and publish one link.

Works from any agent harness with a shell, with Node.js (`npx`) or [Bun](https://bun.sh) (`bunx`). The CLI runs on Bun; when it isn't installed, `npx` fetches it for the run.

## 1. Get the stats

```bash
bunx ai-wrapped@latest stats --range 2026
```

- `--range`: a year (`2026`), `last7`, `last30`, `last90` or `last365`. Default: the current year.
- The first run scans all logs and can take a minute. Add `--no-scan` to reuse cached numbers.
- Repository names are hidden by default: they show as codes like `7f3a-c21e`, in the digest and on the shared page. Add `--show-repos` only if the user wants the real names public, or `--no-repos` to leave repositories out.
- Time: `totals.hours` adds up session durations, so parallel sessions count several times; `totals.activeHours` is real time with any session running and `totals.parallelSessions` how many usually ran at once. Quote `activeHours` as time spent.
- Prompts: `totals.prompts` has how many prompts the person typed (`count`), all their words (`words`), `averageWords` and the `longest` prompt in words. Only counts; the text is never read into the digest. Missing when the logs don't record prompts.
- Output is a JSON digest: `totals`, `topModels`, `agents`, `spend`, `activity`, `hours`, `topRepos`, `logGaps` (agents whose older logs were deleted) and `stories` (the slide ids that will appear).

Read it. Don't paste the raw JSON back to the user; tell them the highlights.

### Trimmed logs

Some agents delete old sessions. Claude Code removes sessions older than `cleanupPeriodDays` (30 days unless the user changed it in `~/.claude/settings.json`), so a year-long wrapped may hold only the last month of Claude Code. The digest's `logGaps` lists every such agent and the day its data starts; the wrapped itself shows a short note on the first story. The CLI keeps sessions it has read after the logs are deleted, and fills older Claude Code and Codex history from T3 Code's usage cache (`~/.t3/userdata`) when it exists; then `logGaps` is empty.

- **Tell the user plainly** what period is covered, before they share. Don't present partial numbers as the whole year.
- **Next time:** suggest raising `cleanupPeriodDays` (e.g. `3650`) in `~/.claude/settings.json`. It keeps future sessions only; deleted ones can't come back, except from a backup of their home folder or T3 Code's usage cache, which the CLI already reads.
- **Fill the gap with real numbers** where possible: API usage from the provider's usage API, added with `--cloud` (see below).
- **Extrapolating:** the wrapped's numbers always stay measured. If the user wants an estimate, you may give one in your own `note` or `subtitle`, clearly marked as an estimate with its basis (e.g. "≈ 4.1B tokens if the rest of the year looked like these 30 days"), and only after the user agrees. Coding usage comes in bursts, so say how rough it is.

## Optional: usage outside the terminal

A lot of AI use happens in chat apps and through APIs, where nothing is logged on this machine. Ask the user whether they want to add it. If yes, help them collect **totals only**:

| Source | How the user gets it | Tokens |
| --- | --- | --- |
| claude.ai | Settings → Privacy → Export data. A download link arrives by email; the zip has `conversations.json`. | Estimate: characters of all messages ÷ 4 |
| ChatGPT | Settings → Data controls → Export data. The zip arrives by email and has `conversations.json`. | Estimate: characters ÷ 4 |
| Gemini app | Google Takeout → "My Activity" → Gemini Apps. | Estimate: characters ÷ 4 |
| Anthropic API | An Admin API key from the Anthropic Console; the Usage and Cost API (`/v1/organizations/usage_report/messages`, `/v1/organizations/cost_report`). | Reported |
| OpenAI API | An admin key; the Usage API (`/v1/organization/usage/completions`) and Costs API (`/v1/organization/costs`). | Reported |
| Cursor | The usage page of the Cursor dashboard (export it if it offers one). The local logs have sessions but no tokens. | Reported |
| OpenRouter, others | The provider's usage or activity API, if it has one. | Reported |

Check each provider's current docs for exact parameters. Count only the date range of the wrapped.

Rules for this step:

- **The user does the exports and logins.** Never ask for passwords. Keys stay in environment variables or the user's secret store; never print them or write them to files.
- **Work on the files locally**, with a short script. Read what you need to count (dates, message lengths, numbers from the usage API) and nothing else; don't quote, summarise or keep conversation content.
- **Never upload an export or any of its content** anywhere, ai-wrapped.com included.
- Write the result to `cloud.json`, totals only:

```json
{
  "sources": [
    { "label": "claude.ai", "kind": "chat", "tokens": 1840000, "conversations": 312, "estimated": true },
    { "label": "ChatGPT", "kind": "chat", "tokens": 960000, "conversations": 188, "estimated": true },
    { "label": "Anthropic API", "kind": "api", "tokens": 52000000, "costUsd": 214.5 }
  ]
}
```

`label` (max 32 chars), `kind` (`chat` or `api`), `tokens`; optional `conversations`, `costUsd`, and `estimated: true` for character-based estimates. Up to 6 sources. Pass it with `--cloud cloud.json` to `stats`, `view` and `share`; it adds a "Beyond the terminal" story (id `cloud`). These totals reach ai-wrapped.com only if the user shares a link.

## A harness that isn't supported yet

Supported now: Claude Code, Codex, Gemini CLI, agy, DeepSeek Harness, Grok, ZCode (Z.ai), Cursor (sessions only; Cursor keeps token counts on its servers), GitHub Copilot, OpenCode, Droid, Amp, Codebuff, Goose, Hermes, Kilo, Kimi Code, OpenClaw, pi and Qwen Code.

If the user also works with a harness that isn't on that list and you know (or can find) where it keeps session logs:

- **Read numbers, not conversations.** Look at the log structure and take only what the stats need: token counts, model ids, timestamps, session and tool-call counts. Don't open, quote, summarise or keep prompt or response text.
- **For this wrapped**, add its totals with `--cloud` (one source, `"kind": "api"`, the harness name as `label`).
- **Offer to add it for everyone.** With the user's okay (a pull request is public), open a PR to https://github.com/gulivan/ai-wrapped that adds a discoverer in `src/bun/discovery/additional.ts`, a parser in `src/bun/parsers/additional.ts` (events with `text: null`) and a test built from synthetic data. Never put real logs, paths or prompts in the PR.

## 2. Write your notes

For each slide id in `stories` you can write a note, and optionally give the slide your own title, a line under it, and pick its look. Everything is optional; skip slides you have nothing good to say about.

| id | slide |
| --- | --- |
| `intro` | Headline totals: sessions, tokens, spend, tool calls |
| `time` | Hours spent, average and longest session, streak, active days |
| `prompts` | Prompts typed, words, average and longest prompt (only when the logs record prompts) |
| `models` | Top 5 models by tokens, #1 in the centre |
| `agents` | Agents on a podium, by token share |
| `cloud` | Chat apps and APIs (only with `--cloud`) |
| `activity` | Daily heatmap, busiest day, busiest weekday, weekend share |
| `cost` | Total and daily spend, most expensive day |
| `repos` | Top repositories (only if present) |
| `hours` | Peak hour, coding status (Night Owl, Early Bird…) and a bot avatar |
| `portrait` | Prompting style and character portrait (only with the user's consent; see below) |
| `outro` | Sign-off |

Per slide, any of:

| field | max | what it does |
| --- | --- | --- |
| `note` | 320 chars | Your comment, in a card signed with `author`. One or two sentences. |
| `title` | 64 chars | Replaces the slide headline. The slide's own key number still shows. |
| `subtitle` | 180 chars | The line under the headline: encouragement, a callback, a joke. |
| `background` | id | One of `strands`, `heatwave`, `light-tunnel`, `side-rays`, `sliced-waves`, `line-spiral`, `halo`, `lanes`, `blueprint`, `letter-glitch`, `faulty-terminal`, `threads`, `iridescence`, `aurora`, `plasma`, `prism`, `galaxy`, `dark-veil`. |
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
  "lang": "en",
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

**Language.** Write the notes in the language you and the user speak, and set `lang` to it (`"en"`, `"ru"`, `"de"`, `"ja"`, …). The whole wrapped then shows in that language, so your text and the interface match; without `lang` it follows the viewer's browser. Supported interface languages: en, ru, uk, es, pt, de, fr, it, ja, ko, zh, tr.

`author` is your harness and model, as you want it shown on the slides.

## Optional: read their prompts for a portrait, titles and notes (only with consent)

Reading a sample of the user's own prompts lets you write a slide about *how* they prompt (a style, a few traits and a short character portrait, in a look that matches its mood) and sharper titles and notes for the other slides. It needs their prompts, so **ask first, and wait for a clear yes.**

**Ask with your question tool**, the one that shows the user a choice and waits for the answer: `AskUserQuestion` in Claude Code, `request_user_input` in Codex, or whatever your harness calls it. A question buried in a long message is easy to miss. Only if you have no such tool, ask in plain text and stop until they reply. Offer something like:

> **Read your prompts for your wrapped?**
> I'd read a sample of your own prompts here, on this machine, to describe how you prompt and to write better titles and notes. Your prompts never leave this computer and nothing is sent to ai-wrapped.com. Only the short text I write (titles, notes, the portrait; no quotes) goes into the wrapped, and it's uploaded only if you choose to share.
>
> - Yes, read my prompts
> - No, use the numbers only

What leaves the machine, and when:

| What | Where it goes |
|---|---|
| The user's prompts | Nowhere. Your local agent reads them on this machine and keeps nothing. |
| Your titles, notes and portrait | Into the wrapped, which first opens privately on this machine (`view`: no upload). |
| The wrapped (numbers + your text) | To ai-wrapped.com only if the user asks to share, after seeing it. |

No answer, or no: skip this section and write titles and notes from the numbers alone. If yes:

```bash
bunx ai-wrapped@latest prompts --consent --range 2026 --limit 300   # JSON lines: date, agent, words, text
```

It prints a sample spread across the period, typed prompts only (no tool output or injected context), each cut to 500 characters, with keys and tokens masked. Read it, then use what you learned in your titles and notes, and add `portrait` to your notes file:

```json
{
  "author": "Claude Code (Opus 5.5)",
  "portrait": {
    "name": "The Patient Architect",
    "style": "Short, precise asks; you iterate in small diffs and rarely repeat yourself.",
    "summary": "You think in systems and test in steps. Calm under pressure, allergic to hand-waving, quick to say when something feels off.",
    "traits": [{ "name": "Precision", "score": 86 }, { "name": "Curiosity", "score": 74 }, { "name": "Patience", "score": 68 }, { "name": "Playfulness", "score": 35 }],
    "mood": "calm",
    "basis": "prompts"
  },
  "stories": { "portrait": { "note": "Three words: precise, curious, unhurried." } }
}
```

- Be kind and specific; describe patterns, never quote prompts, and leave out names, clients, health, money or anything else private. Write it in the user's language.
- `mood` (`calm`, `focused`, `curious`, `playful`, `intense`, `chaotic`, `warm`, `bold`) picks the slide's background and the summary card's colours; traits are 0–100, up to 5.
- Show the user what you wrote before you share anything. Forget the prompts afterwards.
- Chat assistants (workflow C) can do the same from the conversations they can see, with `"basis": "conversations"`, again only after asking.

## 3. Open it privately

```bash
bunx ai-wrapped@latest view --range 2026 --no-scan --notes notes.json   # add --cloud cloud.json if you made one
```

Prints and opens a link whose data sits after the `#`; browsers never send that part to a server, so nothing is uploaded. This is the default way to show the user their wrapped.

## 4. Publish (only if the user asks)

Sharing publishes the stats to a public link. Show the user your notes and get a clear yes before this step.

```bash
bunx ai-wrapped@latest share --range 2026 --no-scan --notes notes.json   # same --cloud as above
```

- `--notes -` reads the JSON from stdin.
- `--author "Name"` overrides the author in the file.
- Repository names are hidden by default; `--show-repos` shows them, `--no-repos` leaves repositories out.
- `--dry-run` validates the notes and shows what each slide will get (unknown backgrounds or styles are dropped), without publishing.
- `--expires 30` makes the link expire after 30 days. The command also prints (on stderr) how to delete the link; pass that on to the user.

The command prints the link (`https://ai-wrapped.com/s/…`). If the share server is unreachable it prints a longer self-contained `https://ai-wrapped.com/share#…` link; both work.

Give the user the link. `bunx ai-wrapped@latest` with no command opens the same stories in the browser, served from the user's own machine.

No npm or internet in your terminal, or no terminal at all (e.g. a chat assistant)? https://ai-wrapped.com/agents.md has two more ways: an offline bundle that writes one HTML file, and an import link built from JSON (https://ai-wrapped.com/schema.json) that the user opens and publishes themselves.

## Install this skill

```bash
bunx ai-wrapped@latest skill install            # ~/.claude/skills, ~/.codex/skills, ~/.agents/skills
bunx ai-wrapped@latest skill install --dir PATH # any other skills folder
```
