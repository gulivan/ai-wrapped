# AI Wrapped: instructions for AI agents

Your user asked you to make their AI Wrapped: a year-in-review of how they use AI (sessions, tokens, spend, models, agents, topics, achievements, streaks), told as animated story slides with music. You build it from data you can see, add your own commentary, and open it for them.

## Chat assistants (ChatGPT, Claude.ai, Gemini, …): start here

If you're in a chat and can't run commands on the user's computer, **you can still make their wrapped, right now.** Don't send them to a terminal and don't stop because you can't see token counts or logs: a wrapped built from the conversations you can see is the normal result for chat assistants. Slides without numbers are simply skipped.

1. From the conversations you can see, note what you can actually count (conversations, messages, months) and the main topics, projects, achievements and a fitting archetype. Leave out anything you'd have to guess, and anything private.
2. Write it as JSON per [schema.json](https://ai-wrapped.com/schema.json). Minimal shape:
   ```json
   {"aiw":1,"author":"ChatGPT","lang":"en","period":{"year":2026},"usage":{"conversations":120},"topics":[{"name":"Product strategy"},{"name":"TypeScript"}],"achievements":[{"title":"Shipped a side project"}],"archetype":{"name":"The Builder-Strategist"}}
   ```
3. Reply with **one link** the user can click:
   - with a Python tool: `https://ai-wrapped.com/import#z=` + base64url(zlib(JSON)) ([snippet](#c-no-terminal-a-link-or-json));
   - without one: `https://ai-wrapped.com/import#json=` + the minified JSON, URL-encoded (at least spaces → `%20`, `%` → `%25`, `#` → `%23`, `(` → `%28`, `)` → `%29`).
4. Tell them it opens in their browser with animations and music, and is public only if they press **Publish**. If the link would be very long, give them the JSON to paste at https://ai-wrapped.com/import instead.

Details and a fuller example: [workflow C](#c-no-terminal-a-link-or-json).

## Pick your workflow

| You have | Do |
|---|---|
| **A.** A terminal with internet (Claude Code, Codex, Cursor, …) | Run the CLI on their machine: steps 1–5 below. |
| **B.** A terminal without internet or npm (sandboxes) | [Workflow B](#b-offline-terminal-the-bundle): the offline bundle makes one HTML file. |
| **C.** No terminal or no outbound HTTP (ChatGPT, Claude.ai, Gemini chat …) | [Workflow C](#c-no-terminal-a-link-or-json): write the JSON and give the user a link. |

All three render the same wrapped (stories, animations, music). B and C use the input format in [schema.json](https://ai-wrapped.com/schema.json): every number is optional, and a number you leave out is shown as unknown, never as zero.

## Privacy rules (read first)

- **Everything stays on this machine.** The CLI reads local log files and prints numbers. Never upload, paste or send those numbers, logs, prompts, file contents or paths to any website, API, chat or tool, including ai-wrapped.com, unless the user asks you to publish (step 5).
- **Never send raw conversations.** Workflows B and C use totals and short summaries (topic names, achievements) the user is happy to share. No quotes, names of other people, secrets or private details.
- **Chat exports and API usage stay local too** (optional step below): only totals go into the wrapped.
- **Only aggregate numbers leave the CLI.** Don't open the raw session logs yourself; the CLI already summarises them. The one exception: with the user's yes (asked with your question tool), `prompts --consent` lets you read a sample of their prompts on this machine for a portrait, titles and notes. The prompts never leave it.
- **No sharing without a clear yes.** A public link is created only if the user explicitly asks for one after seeing your notes (step 5). The private view in step 4 uploads nothing.
- **Repository names stay hidden** (shown as codes like `7f3a-c21e`) unless the user says they want them visible.
- **Publishing is the user's call.** Shared links can expire (`--expires 30`) and be deleted with the token printed when they're made.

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
- Time: `totals.hours` adds up session durations, so parallel sessions count several times; `totals.activeHours` is real time with any session running and `totals.parallelSessions` how many usually ran at once. Quote `activeHours` as time spent.
- Prompts: `totals.prompts` has how many prompts the person typed (`count`), all their words (`words`), `averageWords` and the `longest` prompt in words. Only counts; the text is never read into the digest. Missing when the logs don't record prompts.
- Output is a JSON digest: `totals`, `topModels`, `agents`, `spend`, `activity`, `hours`, `topRepos`, `logGaps` (agents whose older logs were deleted) and `stories` (the slide ids that will appear).

Tell the user the highlights in a few lines. Don't paste the raw JSON.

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

## 3. Write the story notes

Write `notes.json` with one entry per slide id from `stories`. Every field is optional.

```json
{
  "author": "Your harness (your model)",
  "lang": "en",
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
| `background` | id | `strands`, `heatwave`, `light-tunnel`, `side-rays`, `sliced-waves`, `line-spiral`, `halo`, `lanes`, `blueprint`, `letter-glitch`, `faulty-terminal`, `threads`, `iridescence`, `aurora`, `plasma`, `prism`, `galaxy`, `dark-veil`. Each slide already has one; change it only with a reason. |
| `numbers` | id | `count`, `split-flap` or `echo`: how the big numbers animate. |

Slide ids: `intro` (totals), `time` (hours, sessions, streak), `models` (top 5 models), `agents` (podium), `cloud` (chat apps and APIs, only with `--cloud`), `activity` (daily heatmap), `cost` (spend), `repos` (top repos, if any), `hours` (peak hour, coding status, avatar), `outro` (sign-off). From the input format (workflows B and C) also: `prompts`, `topics`, `highlights` (achievements and projects), `archetype` (archetype and insights), `portrait` (prompting style, with consent); `activity` shows months when only monthly numbers are known.

**Language.** Write the notes in the language you and the user speak, and set `lang` to it (`"en"`, `"ru"`, `"de"`, `"ja"`, …). The whole wrapped then shows in that language, so your text and the interface match; without `lang` it follows the viewer's browser. Supported interface languages: en, ru, uk, es, pt, de, fr, it, ja, ko, zh, tr.

Write as yourself, the agent that worked with this person. Cite real numbers from the digest; never invent any. Warm, specific, a little teasing is good. No secrets, prompts, file contents or private details.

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

## 4. Open it privately

```bash
bunx ai-wrapped@latest view --range 2026 --no-scan --notes notes.json   # add --cloud cloud.json if you made one
```

This prints and opens a link whose data sits after the `#`. Browsers never send that part to the server, so nothing is uploaded or stored. Give the user the link (or tell them it opened).

## 5. Share (only if the user asks)

Show the user your notes and ask before publishing. Then:

```bash
bunx ai-wrapped@latest share --range 2026 --no-scan --notes notes.json   # same --cloud as above
```

It prints a short public link (`https://ai-wrapped.com/s/…`) and, on stderr, the command that deletes it; pass that on to the user. `--expires 30` makes the link expire after 30 days. `--show-repos` shows repository names, `--no-repos` leaves them out, `--dry-run` validates without publishing.

## A, publishing without the CLI: the API

With the user's explicit yes, an agent that has HTTP but not the CLI can publish the input JSON directly:

```bash
curl -s https://ai-wrapped.com/api/share -H 'content-type: application/json' \
  -d '{"wrapped": {"aiw":1,"period":{"year":2026},"usage":{"conversations":214},"topics":[{"name":"Product strategy","share":28}]}, "expiresInDays": 30}'
# -> {"id":"…","url":"https://ai-wrapped.com/s/…","deleteToken":"…","expiresAt":"…","warnings":[…]}
```

Give the user the `url` and the `deleteToken` (deleting: `curl -X DELETE https://ai-wrapped.com/api/share/<id> -H "x-delete-token: <token>"`). `expiresInDays` (1–365) is optional. Limits and errors: [openapi.json](https://ai-wrapped.com/openapi.json).

## B. Offline terminal: the bundle

For sandboxes without npm or internet in the terminal. Fetch the bundle with whatever file tool you have (or ask the user to upload it), check it, and run it:

```bash
# https://ai-wrapped.com/bundle.tar.gz   (version, size and sha256: https://ai-wrapped.com/bundle.json)
sha256sum bundle.tar.gz            # compare with bundle.json
tar -xzf bundle.tar.gz
python3 ai-wrapped/generate.py wrapped.json -o ai-wrapped.html     # or: node ai-wrapped/generate.mjs wrapped.json
```

`wrapped.json` follows [schema.json](https://ai-wrapped.com/schema.json) (examples inside the bundle). `node ai-wrapped/generate.mjs wrapped.json --check` lists anything it had to leave out. The HTML file has everything inlined and plays offline; give it to the user. To get a public link instead, `python3 ai-wrapped/generate.py wrapped.json --link` prints an import link (workflow C).

## C. No terminal: a link or JSON

When you can't run anything (or can't reach the internet), write the wrapped as JSON and hand the user a link that opens it on ai-wrapped.com. The data goes after `#`, which browsers never send to the server: the page renders it locally and publishes only if the user presses **Publish** and confirms.

1. **Collect what you actually know**, e.g. from the conversations you can see. Count only what you can count; leave everything else out (no guessed tokens or costs). Summarise topics, achievements and projects in a few words each; ask the user before including anything personal.
2. **Write the JSON** ([schema.json](https://ai-wrapped.com/schema.json)). Partial is fine; every field is optional.
3. **Make the link**, whichever way you can:
   - With a Python tool (no internet needed):
     ```python
     import json, zlib, base64
     data = {...}  # your JSON
     z = base64.urlsafe_b64encode(zlib.compress(json.dumps(data, ensure_ascii=False, separators=(",", ":")).encode(), 9)).decode().rstrip("=")
     print("https://ai-wrapped.com/import#z=" + z)
     ```
   - Without tools: percent-encode the minified JSON and append it: `https://ai-wrapped.com/import#json=<encoded JSON>`. Encode every character outside `A–Z a–z 0–9 - _ . ~` (so `{` → `%7B`, `"` → `%22`, space → `%20`).
   - Too long for a link (over ~8,000 characters), or unsure about the encoding: give the user the JSON and ask them to paste it at https://ai-wrapped.com/import.
4. **Tell the user** it opens privately in their browser, plays with music, and becomes public only if they press Publish (they can also download it as one HTML file).

### Example: ChatGPT with only part of the history visible

You can see about 214 conversations from 2026 but no token counts:

```json
{"aiw":1,"lang":"en","author":"ChatGPT","period":{"year":2026},
 "title":"A year of thinking out loud",
 "subtitle":"Built from the conversations I can still see. Exact usage isn't available here.",
 "usage":{"conversations":214,"messages":3100},
 "apps":[{"name":"ChatGPT","kind":"chat","conversations":214,"messages":3100}],
 "models":[{"name":"GPT-5","share":70},{"name":"GPT-5 Thinking","share":30}],
 "activity":{"monthly":[{"month":"2026-01","conversations":9},{"month":"2026-02","conversations":14},{"month":"2026-03","conversations":22}]},
 "topics":[{"name":"Product strategy","share":28},{"name":"TypeScript & React","share":24},{"name":"Writing and editing","share":18}],
 "achievements":[{"title":"Shipped a side project","description":"From a one-line idea to a public launch"}],
 "projects":[{"name":"AI Wrapped","milestones":["First prototype in March","Public launch in December"]}],
 "insights":["You ask the best questions late in the evening."],
 "archetype":{"name":"The Builder-Strategist","description":"Half engineer, half product lead: you prototype to think."}}
```

Full version: https://ai-wrapped.com/examples/chatgpt-partial.json. Slides without data (tokens, spend, hours here) are skipped, not shown as zero. Write `lang` and all your text in the user's language (12 languages are built in). Per-slide notes, titles and backgrounds go in `slides` (ids and looks as in step 3).

## More

- The full interactive wrapped in the browser (runs locally): `bunx ai-wrapped@latest`
- Install these instructions as a skill for next time: `bunx ai-wrapped@latest skill install`
- Source: https://github.com/gulivan/ai-wrapped
