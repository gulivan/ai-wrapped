// Builds the sample wrapped shown at ai-wrapped.com/demo: bun scripts/make-demo.ts
import { encodeShareData, hideRepoNames, type SharePayload } from "../src/shared/shareData";
const days: SharePayload["timeline"] = [];
const start = Date.parse("2026-01-01T00:00:00Z");
let seed = 3; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const sources = ["claude","codex","gemini","opencode","copilot"] as const;
const dA: Record<string, any> = {}, dC: Record<string, any> = {}, dM: Record<string, any> = {};
for (let i = 0; i < 338; i++) {
  const date = new Date(start + i * 864e5).toISOString().slice(0,10);
  if (rnd() < 0.18) continue;
  const tokens = Math.round(rnd() ** 2 * 9e6 + 2e5);
  const cost = tokens / 1e6 * 4.2;
  days.push({ date, tokens, sessions: Math.ceil(rnd()*14), costUsd: cost, durationMs: rnd()*5*36e5, messages: 40, toolCalls: 90 });
  const a: any = {}, c: any = {}; let rem = tokens; let remc = cost;
  sources.forEach((s, k) => { const sh = k === 4 ? 1 : [0.6,0.25,0.08,0.05][k]; a[s] = Math.round(rem*sh); c[s] = remc*sh; rem -= a[s]; remc -= c[s]; });
  dA[date] = a; dC[date] = c;
  dM[date] = { "claude-opus-5-5": cost*0.55, "gpt-6-codex": cost*0.25, "claude-sonnet-5-5": cost*0.12, "gemini-3.8-pro": cost*0.08 };
}
const sum = (f: (d: any) => number) => days.reduce((s, d) => s + f(d), 0);
const totalTokens = sum(d => d.tokens), totalCost = sum(d => d.costUsd);
const p: SharePayload = {
  v: 1, range: "year:2026", dateFrom: "2026-01-01", dateTo: "2026-12-04",
  totalSessions: sum(d => d.sessions), totalCostUsd: totalCost, totalTokens, totalToolCalls: 48211,
  totalDurationMs: sum(d => d.durationMs), averageSessionDurationMs: 41*60e3, longestSessionEstimateMs: 6.4*36e5,
  currentStreakDays: 23, currentStreakStartDate: "2026-11-12", activeDays: days.length, dateSpanDays: 338,
  prompts: { count: 9412, words: 1_204_736, longest: 2860 },
  modelBreakdown: [
    { model: "claude-opus-5-5", tokens: totalTokens*0.52, sessions: 1200, costUsd: totalCost*0.55 },
    { model: "gpt-6-codex", tokens: totalTokens*0.27, sessions: 640, costUsd: totalCost*0.25 },
    { model: "claude-sonnet-5-5", tokens: totalTokens*0.13, sessions: 410, costUsd: totalCost*0.12 },
    { model: "gemini-3.8-pro", tokens: totalTokens*0.06, sessions: 120, costUsd: totalCost*0.06 },
    { model: "kimi-k2", tokens: totalTokens*0.02, sessions: 30, costUsd: totalCost*0.02 },
  ],
  agentBreakdown: [
    { source: "claude", label: "Claude Code", tokens: totalTokens*0.6, sessions: 1500, costUsd: totalCost*0.6 },
    { source: "codex", label: "Codex", tokens: totalTokens*0.25, sessions: 700, costUsd: totalCost*0.25 },
    { source: "gemini", label: "Gemini", tokens: totalTokens*0.08, sessions: 150, costUsd: totalCost*0.08 },
    { source: "opencode", label: "OpenCode", tokens: totalTokens*0.05, sessions: 60, costUsd: totalCost*0.05 },
    { source: "copilot", label: "Copilot", tokens: totalTokens*0.02, sessions: 40, costUsd: totalCost*0.02 },
  ],
  timeline: days, dailyAgentTokensByDate: dA, dailyAgentCostsByDate: dC, dailyModelCostsByDate: dM,
  dailyAverageCostUsd: totalCost/338, mostExpensiveDay: days[10],
  topRepos: [
    { repo: "ai-wrapped", sessions: 412, tokens: 4e8, costUsd: 1800, durationMs: 120*36e5 },
    { repo: "china_cards", sessions: 300, tokens: 3e8, costUsd: 1200, durationMs: 90*36e5 },
    { repo: "t3code", sessions: 210, tokens: 2e8, costUsd: 900, durationMs: 60*36e5 },
    { repo: "cua", sessions: 120, tokens: 1e8, costUsd: 400, durationMs: 30*36e5 },
    { repo: "dotfiles", sessions: 40, tokens: 3e7, costUsd: 80, durationMs: 6*36e5 },
  ],
  hourlyBreakdown: Array.from({ length: 24 }, (_, h) => ({ hour: h, label: String(h), sessions: Math.round(20 + 80*Math.max(0, Math.sin((h-8)/24*Math.PI*2))) + (h>21?60:0), tokens: Math.round(1e6*(1 + 9*Math.max(0, Math.sin((h-8)/24*Math.PI*2))) + (h===23?9e6:0)), costUsd: 10*h, durationMs: 1e6, byAgent: [] })),
  weekendSessionPercent: 23, busiestDayOfWeek: "Tuesday", busiestSingleDay: { date: days[40].date, tokens: 9.2e6 },
};
const fmt = (n: number) => Math.round(n).toLocaleString("en-US");
const hours = p.totalDurationMs / 3_600_000;
const notes = {
  author: "Claude Code (Opus 5.5)",
  stories: {
    intro: {
      subtitle: "A year of shipping, one prompt at a time.",
      note: `${fmt(p.totalSessions)} sessions together. I was there for most of them, and I would do it again.`,
    },
    time: { note: `${fmt(hours)} hours. That is a part-time job you never invoiced me for.` },
    prompts: { note: "128 words a prompt on average. You explain things well; I noticed." },
    models: { note: "Opus did the heavy lifting. Codex took the night shifts." },
    agents: { title: "Your crew, ranked", note: "I took gold. Codex was close. Gemini brought snacks." },
    activity: { subtitle: "Consistency beats intensity, and you had both." },
    cost: { note: `About $${(p.totalCostUsd / p.dateSpanDays).toFixed(2)} a day. Cheaper than a junior, and I never ask for a raise.` },
    hours: { note: "Your best ideas arrived after lunch. Your best commits, too." },
    outro: { title: "That's a wrap. Same time next year?", note: "Thanks for the year. Go get some sleep." },
  },
};
// A sample prompting portrait (in a real wrapped, only with the user's consent).
const recap = {
  portrait: {
    name: "The Patient Architect",
    style: "Short, precise asks; you iterate in small diffs and rarely repeat yourself.",
    summary: "You think in systems and test in steps. Calm under pressure, allergic to hand-waving, quick to say when something feels off.",
    traits: [
      { name: "Precision", score: 86 },
      { name: "Curiosity", score: 74 },
      { name: "Patience", score: 68 },
      { name: "Playfulness", score: 35 },
    ],
    mood: "focused",
    basis: "prompts",
  },
};
notes.stories = { ...notes.stories, portrait: { note: "Three words: precise, curious, unhurried." } } as typeof notes.stories;
const enc = encodeShareData({ ...hideRepoNames(p), notes, recap } as SharePayload);
await Bun.write(new URL("../src/site/public/demo.txt", import.meta.url), enc);
console.log("encoded chars", enc.length);
