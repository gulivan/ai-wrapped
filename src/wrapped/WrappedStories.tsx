import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { SESSION_SOURCES, type SessionSource } from "@shared/schema";
import { knows, rankCloud, type NumberStyle, type PortraitMood, type SceneBackground, type SharePayload, type StoryNoteSpec } from "@shared/shareData";
import { cardStyle } from "@shared/cardStyle";
import { codingStatus } from "@shared/buildPayload";
import { Bars, FloatTip, StackedArea, type AreaPoint, type AreaSeries } from "./charts";
import { CountUp, SplitText, Story, stagger, useStorySeen } from "./primitives";
import { THEMES, type ThemeId } from "./palettes";
import { BRAND_COLORS, BrandLogo, brandForAgent, brandForModel } from "./brandIcons";
import { FancyNumber } from "./numbers";
import type { ScenePalette } from "./scenes";
import { SOURCE_COLORS, SOURCE_LABELS } from "./lib/constants";
import { formatDate, formatDuration, formatNumber, formatTokens, hourLabel, shortDate, usd, weekdayName } from "./lib/formatters";
import { hasHourlyActivity } from "./lib/hourly";
import { intlTag, t, tp, type MessageKey } from "./i18n";

export type CostGroupBy = "none" | "by-agent" | "by-model";
export type CostAgentFilter = "all" | SessionSource;

export interface StoryDef {
  id: string;
  theme: ThemeId;
  label: string;
  background: SceneBackground;
  numbers: NumberStyle;
  /** Title, subtitle and note an agent wrote for this story. */
  spec: StoryNoteSpec;
}

/** Colours a story's background is drawn with. */
export const scenePalette = (theme: ThemeId): ScenePalette => {
  const t = THEMES[theme];
  return { colors: [t.hex[0], t.hex[1], t.hex[2], t.hex[3]], accent: t.accent };
};

interface WrappedStoriesProps {
  data: SharePayload;
  /** Deck mode: which stories have been reached, and refs to each layer. */
  seen?: ReadonlySet<number>;
  layerRef?: (index: number) => (node: HTMLElement | null) => void;
  /** Restrict to these story ids (e.g. summary-only links). */
  only?: string[];
  /** Called with the index of the story in view. */
  onActive?: (index: number) => void;
  /** Content for the final story (share actions or a call to action). */
  outro?: ReactNode;
  instant?: boolean;
  /** Local app only: show/hide repository names. */
  repos?: RepoControls;
}

const ONE_DAY_MS = 86_400_000;

const int = (value: number) => formatNumber(Math.max(0, Math.round(value)));

/** Headline totals that are known for this wrapped, most telling first. */
const knownTotals = (data: SharePayload): Array<{ key: string; label: string; value: number; format: (v: number) => string }> => {
  const rows: Array<{ key: string; label: string; value: number; format: (v: number) => string }> = [];
  if (knows(data, "sessions"))
    rows.push({ key: "sessions", label: t(data.sessionUnit === "conversations" ? "common.conversations" : "common.sessions"), value: data.totalSessions, format: int });
  if (data.totalMessages !== undefined && knows(data, "messages"))
    rows.push({ key: "messages", label: t("common.messages"), value: data.totalMessages, format: int });
  if (knows(data, "tokens")) rows.push({ key: "tokens", label: t("common.tokens"), value: data.totalTokens, format: formatTokens });
  if (knows(data, "cost")) rows.push({ key: "cost", label: t("common.spend"), value: data.totalCostUsd, format: usd });
  if (knows(data, "toolCalls") && (!data.known || data.totalToolCalls > 0))
    rows.push({ key: "toolCalls", label: t("common.toolCalls"), value: data.totalToolCalls, format: int });
  if (knows(data, "activeDays")) rows.push({ key: "activeDays", label: t("common.activeDays"), value: data.activeDays, format: int });
  return rows;
};

export const heroCopy = (range: string): { lines: [string, string] } => {
  if (range.startsWith("year:")) {
    // Word order differs per language ("2026 / Wrapped", "Итоги / 2026").
    const year = range.slice(5);
    return { lines: [t("hero.year.first", { year }), t("hero.year.second", { year })] };
  }
  const key = ["last7", "last30", "last90", "last365"].includes(range) ? range : "other";
  return { lines: [t(`hero.${key}.first` as MessageKey), t(`hero.${key}.second` as MessageKey)] };
};

const outroTitle = (range: string): string => {
  if (range.startsWith("year:")) return t("outro.title.year", { year: range.slice(5) });
  const key = ["last7", "last30", "last90", "last365"].includes(range) ? range : "last365";
  return t(`outro.title.${key}` as MessageKey);
};

/** Story name for the progress bar. */
export const storyLabel = (id: string): string => t(`story.${id}` as MessageKey);

const dateRange = (from: string, to: string, format: (value: string) => string = formatDate) =>
  t("date.range", { from: format(from), to: format(to) });

const MODEL_COLORS = ["#ff6b5e", "#9d8bff", "#39c6c9", "#c6e84b", "#ffb347", "#ff7ac8", "#7fe3df", "#d9d4ff"];

/** Which stories appear, in order. Exported so the app can draw progress bars. */
type BaseDef = Omit<StoryDef, "spec">;

const BASE_DEFS: Record<string, BaseDef> = {
  intro: { id: "intro", theme: "prism", label: "Intro", background: "strands", numbers: "count" },
  time: { id: "time", theme: "lagoon", label: "Time", background: "heatwave", numbers: "split-flap" },
  prompts: { id: "prompts", theme: "ember", label: "Prompts", background: "letter-glitch", numbers: "echo" },
  models: { id: "models", theme: "violet", label: "Models", background: "light-tunnel", numbers: "count" },
  agents: { id: "agents", theme: "coral", label: "Agents", background: "side-rays", numbers: "count" },
  cloud: { id: "cloud", theme: "ice", label: "Beyond", background: "strands", numbers: "count" },
  activity: { id: "activity", theme: "teal", label: "Activity", background: "sliced-waves", numbers: "echo" },
  cost: { id: "cost", theme: "lime", label: "Spend", background: "lanes", numbers: "echo" },
  repos: { id: "repos", theme: "ember", label: "Repos", background: "blueprint", numbers: "count" },
  hours: { id: "hours", theme: "night", label: "Hours", background: "line-spiral", numbers: "count" },
  topics: { id: "topics", theme: "violet", label: "Topics", background: "aurora", numbers: "count" },
  highlights: { id: "highlights", theme: "lime", label: "Highlights", background: "threads", numbers: "count" },
  archetype: { id: "archetype", theme: "night", label: "Archetype", background: "galaxy", numbers: "count" },
  portrait: { id: "portrait", theme: "violet", label: "Portrait", background: "iridescence", numbers: "count" },
  outro: { id: "outro", theme: "spectrum", label: "Summary", background: "halo", numbers: "count" },
};

/** Each portrait mood gets its own background and colours. */
const MOOD_LOOKS: Record<PortraitMood, { theme: ThemeId; background: SceneBackground }> = {
  calm: { theme: "ice", background: "aurora" },
  focused: { theme: "lagoon", background: "threads" },
  curious: { theme: "night", background: "galaxy" },
  playful: { theme: "coral", background: "iridescence" },
  intense: { theme: "ember", background: "plasma" },
  chaotic: { theme: "lime", background: "faulty-terminal" },
  warm: { theme: "coral", background: "heatwave" },
  bold: { theme: "violet", background: "prism" },
};

export const storyDefs = (data: SharePayload, only?: string[]): StoryDef[] => {
  // A story appears only when it has something to show (logs or an
  // assistant's partial recap alike); the intro and the summary always do.
  const recap = data.recap;
  const ids = ["intro"];
  if (knows(data, "time") && data.totalDurationMs > 0) ids.push("time");
  if ((data.prompts?.count ?? 0) > 0) ids.push("prompts");
  if ((recap?.topics?.length ?? 0) > 0) ids.push("topics");
  if (data.modelBreakdown.some((row) => row.tokens > 0)) ids.push("models");
  if (data.agentBreakdown.some((row) => row.tokens > 0 || row.sessions > 0)) ids.push("agents");
  if ((data.cloud?.length ?? 0) > 0) ids.push("cloud");
  if (data.timeline.some((row) => row.tokens > 0 || row.sessions > 0) || (recap?.months?.length ?? 0) > 0) ids.push("activity");
  // Spend needs real per-day costs (logs); a recap's total shows on the intro and the card.
  if (!data.known && data.totalCostUsd > 0) ids.push("cost");
  if (data.topRepos.length > 0) ids.push("repos");
  if ((recap?.achievements?.length ?? 0) > 0 || (recap?.projects?.length ?? 0) > 0) ids.push("highlights");
  if (knows(data, "hours") && hasHourlyActivity(data.hourlyBreakdown)) ids.push("hours");
  if (recap?.archetype || (recap?.insights?.length ?? 0) > 0) ids.push("archetype");
  if (recap?.portrait) ids.push("portrait");
  ids.push("outro");
  const mood = recap?.portrait?.mood;
  const defs = ids.map((id): StoryDef => {
    const spec = data.notes?.stories[id as keyof NonNullable<SharePayload["notes"]>["stories"]] ?? {};
    // The portrait takes its look from its mood (the agent can still pick a background).
    const base = id === "portrait" && mood ? { ...BASE_DEFS.portrait, ...MOOD_LOOKS[mood] } : BASE_DEFS[id];
    return {
      ...base,
      label: storyLabel(id),
      background: spec.background ?? base.background,
      numbers: spec.numbers ?? base.numbers,
      spec,
    };
  });
  return only ? defs.filter((def) => only.includes(def.id)) : defs;
};

/* ======================================================================= */

export interface RepoControls {
  /** Names are visible (otherwise shown as codes). */
  shown: boolean;
  onToggle: () => void;
}

interface BodyProps {
  data: SharePayload;
  def: StoryDef;
  outro?: ReactNode;
  repos?: RepoControls;
}

/** Echo/trail colours for a story's numbers. */
const numberColors = (def: StoryDef): [string, string] => {
  const t = THEMES[def.theme];
  return [t.accent, t.hex[2]];
};

const StatPanel = ({
  label,
  value,
  format,
  note,
  i,
  small,
  def,
  className,
}: {
  label: string;
  value: number;
  format: (v: number) => string;
  note?: ReactNode;
  i: number;
  small?: boolean;
  def?: StoryDef;
  className?: string;
}) => (
  <article className={`w-panel w-panel-hover w-reveal ${className ?? ""}`} style={stagger(i)}>
    <p className="w-label">{label}</p>
    <FancyNumber
      value={value}
      format={format}
      look={def?.numbers}
      colors={def ? numberColors(def) : undefined}
      className={`w-stat-value ${small ? "w-stat-value-sm" : ""}`}
    />
    {note ? <p className="w-stat-note">{note}</p> : null}
  </article>
);

/** The agent's subtitle, or the story's own line. */
const Subtitle = ({ def, children, i = 3, className }: { def: StoryDef; children?: ReactNode; i?: number; className?: string }) => {
  const text = def.spec.subtitle ?? children;
  if (!text) return null;
  return (
    <p className={`w-muted mt-4 w-reveal ${className ?? ""}`} style={stagger(i)}>
      {text}
    </p>
  );
};

/**
 * Headline. When an agent wrote a title it replaces the story's headline, and
 * the story's key number (if any) moves to its own line so it never gets lost.
 */
const Headline = ({
  def,
  children,
  hero,
  className = "w-display w-display-lg mt-3",
}: {
  def: StoryDef;
  children: ReactNode;
  hero?: ReactNode;
  className?: string;
}) =>
  def.spec.title ? (
    <>
      <h2 className={className}>
        <SplitText text={def.spec.title} fill="accent" />
      </h2>
      {hero ? (
        <p className="w-display w-display-md mt-3 w-reveal" style={stagger(2)}>
          <span className="w-fill">{hero}</span>
        </p>
      ) : null}
    </>
  ) : (
    <>{children}</>
  );

const StoryHead = ({ title, aside, def }: { title: string; aside?: ReactNode; def: StoryDef }) => (
  <header className="w-story-head">
    <div>
      <h2 className="w-display w-display-lg mt-3">
        <SplitText text={def.spec.title ?? title} fill="accent" />
      </h2>
      {def.spec.subtitle ? <Subtitle def={def} i={2} /> : null}
    </div>
    {aside ? (
      <div className="w-reveal" style={stagger(3)}>
        {aside}
      </div>
    ) : null}
  </header>
);

const Empty = ({ children }: { children: ReactNode }) => (
  <p className="w-panel w-reveal w-muted" style={stagger(1)}>
    {children}
  </p>
);

/* ---------------- intro ---------------- */

const IntroStory = ({ data, def }: BodyProps) => {
  const copy = heroCopy(data.range);
  return (
    <>
      <h1 className="w-display w-display-xl w-halo mt-4 text-white">
        {def.spec.title ? (
          <SplitText text={def.spec.title} fill="accent" />
        ) : (
          <>
            <SplitText text={copy.lines[0]} fill="pearl" />
            <br />
            <span className="w-italic">
              <SplitText text={copy.lines[1]} delay={2} fill="accent" />
            </span>
          </>
        )}
      </h1>
      <Subtitle def={def} className="text-base">
        {dateRange(data.dateFrom, data.dateTo)}
      </Subtitle>
      {def.spec.subtitle ? (
        <p className="w-label mt-3 w-reveal" style={stagger(3)}>
          {dateRange(data.dateFrom, data.dateTo)}
        </p>
      ) : null}
      {(() => {
        // Logs: sessions, tokens, spend, tool calls. Partial data: whatever is known.
        const totals = data.known
          ? knownTotals(data).slice(0, 4)
          : knownTotals(data).filter((row) => ["sessions", "tokens", "cost", "toolCalls"].includes(row.key));
        if (totals.length === 0) return null;
        return (
          <div className={`w-grid ${totals.length >= 4 ? "w-grid-4" : totals.length === 3 ? "w-grid-3" : "w-grid-2"} mt-10`}>
            {totals.map((row, i) => (
              <StatPanel key={row.key} i={4 + i} def={def} label={row.label} value={row.value} format={row.format} />
            ))}
          </div>
        );
      })()}
      {data.gaps?.map((gap) => (
        <p key={gap.source} className="w-gap-note w-reveal" style={stagger(8)}>
          {tp("gap.note", gap.retentionDays, { agent: SOURCE_LABELS[gap.source], date: formatDate(gap.since) })}
        </p>
      ))}
    </>
  );
};

/* ---------------- time ---------------- */

const Ring = ({ percent }: { percent: number }) => {
  const seen = useStorySeen();
  const r = 70;
  const c = 2 * Math.PI * r;
  return (
    <svg viewBox="0 0 180 180" width="180" height="180" className="w-ring" style={{ transform: "rotate(-90deg)" }}>
      <circle cx="90" cy="90" r={r} fill="none" stroke="rgba(255,255,255,0.1)" strokeWidth="16" />
      <circle
        cx="90"
        cy="90"
        r={r}
        fill="none"
        stroke="var(--w-accent)"
        strokeWidth="16"
        strokeLinecap="round"
        strokeDasharray={c}
        strokeDashoffset={seen ? c - (Math.min(100, percent) / 100) * c : c}
        className="w-draw"
      />
    </svg>
  );
};

const TimeStory = ({ data, def }: BodyProps) => {
  // Parallel sessions add up past the calendar; the headline uses wall-clock
  // time (any session running) when it's known, and says how many ran at once.
  const wallMs = data.activeTimeMs && data.activeTimeMs > 0 ? data.activeTimeMs : data.totalDurationMs;
  const hours = wallMs / 3_600_000;
  const parallel = data.activeTimeMs ? data.totalDurationMs / data.activeTimeMs : 1;
  const coverage = data.dateSpanDays > 0 ? Math.min(100, (data.activeDays / data.dateSpanDays) * 100) : 0;
  const hero = (
    <FancyNumber
      value={hours}
      format={(v) => tp("n.hours", Math.round(v))}
      look={def.numbers}
      colors={numberColors(def)}
    />
  );
  return (
    <>
      <Headline def={def} hero={hero}>
        <h2 className="w-display w-display-lg mt-3 max-w-[18ch]">
          <SplitText fill="pearl" text={t("time.before")} /> <span className="w-fill">{hero}</span>{" "}
          {t("time.after") ? <SplitText fill="pearl" text={t("time.after")} delay={3} /> : null}
        </h2>
      </Headline>
      <Subtitle def={def} i={4}>
        {parallel >= 1.15
          ? t("time.parallel", {
              total: tp("n.hours", Math.round(data.totalDurationMs / 3_600_000)),
              n: new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 }).format(parallel),
            })
          : t("time.fullDays", { n: new Intl.NumberFormat(undefined, { maximumFractionDigits: 1, minimumFractionDigits: 1 }).format(wallMs / ONE_DAY_MS) })}
      </Subtitle>
      {knows(data, "sessionLengths") || knows(data, "streak") || knows(data, "activeDays") ? (
      <div className={`w-grid mt-8 ${knows(data, "activeDays") && (knows(data, "sessionLengths") || knows(data, "streak")) ? "w-grid-2" : ""}`}>
        {knows(data, "sessionLengths") || knows(data, "streak") ? (
        <div className="w-grid grid-cols-2">
          {knows(data, "sessionLengths") ? (
          <>
          <StatPanel
            i={5}
            def={def}
            label={t("time.average")}
            value={data.averageSessionDurationMs}
            format={(v) => formatDuration(Math.round(v))}
            small
          />
          <StatPanel
            i={6}
            def={def}
            label={t("time.longest")}
            value={data.longestSessionEstimateMs}
            format={(v) => formatDuration(Math.round(v))}
            small
          />
          </>
          ) : null}
          {knows(data, "streak") ? (
          <div className="col-span-2">
            <StatPanel
              def={def}
              i={7}
              label={t("time.streak")}
              value={data.currentStreakDays}
              format={(v) => tp("n.days", Math.round(v))}
              note={
                data.currentStreakStartDate ? t("time.since", { date: formatDate(data.currentStreakStartDate) }) : t("time.startNew")
              }
              small
            />
          </div>
          ) : null}
        </div>
        ) : null}
        {knows(data, "activeDays") ? (
        <article className="w-panel w-reveal-scale flex flex-col items-center justify-center text-center" style={stagger(6)}>
          <div className="relative">
            <Ring percent={coverage} />
            <div className="absolute inset-0 flex flex-col items-center justify-center">
              <CountUp value={coverage} format={(v) => `${v.toFixed(0)}%`} className="w-stat-value mt-0" />
            </div>
          </div>
          <p className="w-label mt-4">{t("time.daysWithActivity")}</p>
          <p className="w-stat-note">
            {t("time.daysOf", { a: int(data.activeDays), b: int(data.dateSpanDays) })}
          </p>
        </article>
        ) : null}
      </div>
      ) : null}
    </>
  );
};

/* ---------------- prompts ---------------- */

const WORDS_PER_NOVEL = 90_000;
const WORDS_PER_PAGE = 500;

const PromptsStory = ({ data, def }: BodyProps) => {
  const prompts = data.prompts ?? { count: 0, words: 0, longest: 0 };
  const average = prompts.count > 0 ? prompts.words / prompts.count : 0;
  const novels = prompts.words / WORDS_PER_NOVEL;
  const pages = Math.max(1, Math.round(prompts.words / WORDS_PER_PAGE));
  const hero = (
    <FancyNumber
      value={prompts.count}
      format={(v) => tp("n.prompts", Math.round(v))}
      look={def.numbers}
      colors={numberColors(def)}
    />
  );
  return (
    <>
      <Headline def={def} hero={hero}>
        <h2 className="w-display w-display-lg mt-3 max-w-[18ch]">
          <SplitText fill="pearl" text={t("prompts.before")} /> <span className="w-fill">{hero}</span>{" "}
          {t("prompts.after") ? <SplitText fill="pearl" text={t("prompts.after")} delay={3} /> : null}
        </h2>
      </Headline>
      <Subtitle def={def} i={4}>
        {novels >= 1 ? tp("prompts.novels", Math.round(novels)) : tp("prompts.pages", pages)}
      </Subtitle>
      <div className="w-grid w-grid-3 mt-8">
        <StatPanel
          i={5}
          def={def}
          className="w-span-wide"
          label={t("prompts.words")}
          value={prompts.words}
          format={(v) => int(Math.round(v))}
        />
        <StatPanel
          i={6}
          def={def}
          label={t("prompts.average")}
          value={average}
          format={(v) => tp("n.words", Math.round(v))}
          small
        />
        <StatPanel
          i={7}
          def={def}
          label={t("prompts.longest")}
          value={prompts.longest}
          format={(v) => tp("n.words", Math.round(v))}
          small
        />
      </div>
    </>
  );
};

/* ---------------- models ---------------- */

const ModelsStory = ({ data, def }: BodyProps) => {
  const total = data.modelBreakdown.reduce((sum, row) => sum + row.tokens, 0);
  const rows = [...data.modelBreakdown].sort((a, b) => b.tokens - a.tokens);
  const [top, ...rest] = rows;
  const share = (tokens: number) => (total > 0 ? (tokens / total) * 100 : 0);
  if (!top) {
    return (
      <>
        <StoryHead def={def} title={t("models.title")} />
        <Empty>{t("models.empty")}</Empty>
      </>
    );
  }
  const topBrand = brandForModel(top.model);
  return (
    <div className="w-models">
      <h2 className="w-display w-display-md mt-2">
        <SplitText text={def.spec.title ?? t("models.title")} fill="pearl" />
      </h2>
      {def.spec.subtitle ? <Subtitle def={def} i={1} /> : null}
      {/* #1 sits in the middle of the light tunnel. */}
      <div className="w-models-top w-reveal-scale" style={stagger(2)}>
        <span
          className="w-models-logo"
          data-tunnel-anchor
          style={{ "--w-glow": topBrand ? BRAND_COLORS[topBrand] : "var(--w-accent)" } as CSSProperties}
        >
          <BrandLogo brand={topBrand} name={top.model} size="100%" />
        </span>
        <p className="w-label mt-5">{t("models.first")}</p>
        <p className="w-display w-display-md mt-2 break-words">
          <span className="w-fill">{top.model}</span>
        </p>
        <p className="w-muted mt-2 w-num">
          <FancyNumber value={share(top.tokens)} format={(v) => `${v.toFixed(0)}%`} look={def.numbers} colors={numberColors(def)} />{" "}
          {knows(data, "modelTokens") ? (
            <>
              {t("models.ofTokens")} · {formatTokens(top.tokens)}
              {knows(data, "cost") && top.costUsd > 0 ? ` · ${usd(top.costUsd)}` : ""}
            </>
          ) : null}
        </p>
      </div>
      {rest.length > 0 ? (
        <ol className="w-models-rest">
          {rest.slice(0, 4).map((row, i) => {
            const brand = brandForModel(row.model);
            return (
              <li key={row.model} className="w-panel w-panel-tight w-panel-hover w-reveal" style={stagger(4 + i)}>
                <span className="w-models-rank w-num">{i + 2}</span>
                <span className="w-models-mini" style={{ color: brand ? BRAND_COLORS[brand] : undefined }}>
                  <BrandLogo brand={brand} name={row.model} size="100%" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold" title={row.model}>
                    {row.model}
                  </span>
                  <span className="w-stat-note w-num">
                    {share(row.tokens).toFixed(1)}%{knows(data, "modelTokens") ? ` · ${formatTokens(row.tokens)}` : ""}
                  </span>
                </span>
              </li>
            );
          })}
        </ol>
      ) : null}
      {rows.length > 5 ? (
        <p className="w-label mt-4 w-reveal" style={stagger(9)}>
          {tp("models.count", rows.length)}
        </p>
      ) : null}
    </div>
  );
};

/* ---------------- agents ---------------- */

interface AgentRow {
  key: string;
  source: SessionSource | "other";
  label: string;
  tokens: number;
  sessions: number;
  costUsd: number;
  color: string;
  share: number;
}

const agentRowsFrom = (data: SharePayload): AgentRow[] => {
  const total = data.agentBreakdown.reduce((sum, row) => sum + row.tokens, 0);
  const mapped = [...data.agentBreakdown]
    .sort((a, b) => b.tokens - a.tokens)
    .map<AgentRow>((row) => ({
      key: row.source,
      source: row.source,
      label: row.label || SOURCE_LABELS[row.source],
      tokens: row.tokens,
      sessions: row.sessions,
      costUsd: row.costUsd,
      color: SOURCE_COLORS[row.source] ?? "#d9d4ff",
      share: total > 0 ? row.tokens / total : 0,
    }));
  const major = mapped.filter((row) => row.share >= 0.01);
  const minor = mapped.filter((row) => row.share < 0.01 && (row.tokens > 0 || row.sessions > 0));
  if (minor.length === 0) return major;
  return [
    ...major,
    {
      key: "other",
      source: "other",
      label: t("common.others"),
      tokens: minor.reduce((s, r) => s + r.tokens, 0),
      sessions: minor.reduce((s, r) => s + r.sessions, 0),
      costUsd: minor.reduce((s, r) => s + r.costUsd, 0),
      color: "#8f8a9e",
      share: minor.reduce((s, r) => s + r.share, 0),
    },
  ];
};

const AgentLogo = ({ row, size }: { row: AgentRow; size: string }) => {
  const brand = row.source === "other" ? null : brandForAgent(row.source);
  return <BrandLogo brand={brand} name={row.label} size={size} />;
};

/** Podium order: 2nd, 1st, 3rd. */
const PODIUM = [1, 0, 2];

const AgentsStory = ({ data, def }: BodyProps) => {
  const rows = useMemo(() => agentRowsFrom(data), [data]);
  const total = rows.reduce((sum, row) => sum + row.tokens, 0);
  return (
    <div className="w-agents">
      <StoryHead def={def} title={t("agents.title")} />
      {rows.length === 0 ? (
        <Empty>{t("agents.empty")}</Empty>
      ) : (
        <>
          <div className="w-podium">
            {PODIUM.map((place) => {
              const row = rows[place];
              if (!row) return <div key={`empty-${place}`} className="w-podium-slot" aria-hidden="true" />;
              return (
                <div
                  key={row.key}
                  className="w-podium-slot w-reveal-scale"
                  data-place={place + 1}
                  style={{ ...stagger(place === 0 ? 4 : place + 2), "--w-agent": row.color } as CSSProperties}
                >
                  <span className="w-podium-logo">
                    <AgentLogo row={row} size="100%" />
                  </span>
                  <p className="w-podium-name">{row.label}</p>
                  <FancyNumber
                    value={row.share * 100}
                    format={(v) => `${v.toFixed(0)}%`}
                    look={def.numbers}
                    colors={numberColors(def)}
                    className="w-podium-share"
                  />
                  <div className="w-podium-step">
                    <span className="w-podium-place w-num">{place + 1}</span>
                    <span className="w-podium-meta w-num">
                      {formatTokens(row.tokens)} · {tp("n.sessions", row.sessions)}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
          {rows.length > 3 ? (
            <div className="w-agents-rest">
              {rows.slice(3, 5).map((row, i) => (
                <article
                  key={row.key}
                  className="w-panel w-panel-tight w-reveal flex items-center gap-3"
                  style={{ ...stagger(7 + i), "--w-agent": row.color } as CSSProperties}
                >
                  <span className="w-num w-muted">{i + 4}</span>
                  <span className="w-agents-mini">
                    <AgentLogo row={row} size="100%" />
                  </span>
                  <span className="min-w-0 flex-1 truncate font-semibold">{row.label}</span>
                  <span className="w-num w-muted text-sm">
                    {(row.share * 100).toFixed(1)}% · {formatTokens(row.tokens)}
                  </span>
                </article>
              ))}
            </div>
          ) : null}
          <p className="w-label mt-5 w-reveal" style={stagger(9)}>
            {t("agents.total", { tokens: formatTokens(total), agents: tp("n.agents", rows.length) })}
          </p>
        </>
      )}
    </div>
  );
};

/* ---------------- usage outside the terminal ---------------- */

const CloudStory = ({ data, def }: BodyProps) => {
  // Rows carry tokens, or (chat history) conversations, messages or a share; rank by one they all have.
  const rows = rankCloud(data.cloud ?? []).map(({ row }) => row);
  const total = rows.reduce((sum, row) => sum + row.tokens, 0);
  const estimated = rows.some((row) => row.estimated);
  const alone = data.agentBreakdown.length === 0;
  return (
    <>
      <StoryHead def={def} title={t(alone ? "cloud.titleOnly" : "cloud.title")} />
      <Subtitle def={def} i={1}>
        {total > 0
          ? alone
            ? t("cloud.subtitleOnly", { tokens: `${estimated ? "≈" : ""}${formatTokens(total)}` })
            : t(estimated ? "cloud.subtitleAbout" : "cloud.subtitle", { tokens: formatTokens(total) })
          : null}
      </Subtitle>
      <div className="w-cloud">
        {rows.map((row, i) => {
          const brand = brandForModel(row.label);
          return (
            <article key={row.label} className="w-panel w-panel-tight w-reveal w-cloud-row" style={stagger(3 + i)}>
              <span className="w-models-mini" style={{ color: brand ? BRAND_COLORS[brand] : undefined }}>
                <BrandLogo brand={brand} name={row.label} size="100%" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-semibold">{row.label}</span>
                <span className="w-stat-note">
                  {row.kind === "api" ? t("cloud.api") : t("cloud.chat")}
                  {row.conversations !== undefined && row.tokens > 0 ? ` · ${tp("n.conversations", row.conversations)}` : ""}
                  {row.messages !== undefined && (row.tokens > 0 || row.conversations !== undefined) ? ` · ${tp("n.messages", row.messages)}` : ""}
                  {row.costUsd ? ` · ${usd(row.costUsd)}` : ""}
                </span>
              </span>
              <FancyNumber
                value={row.tokens || row.conversations || row.messages || row.share || 0}
                format={(v) =>
                  row.tokens
                    ? `${row.estimated ? "≈" : ""}${formatTokens(v)}`
                    : row.conversations
                      ? tp("n.conversations", Math.round(v))
                      : row.messages
                        ? tp("n.messages", Math.round(v))
                        : `${v.toFixed(0)}%`
                }
                look={def.numbers}
                colors={numberColors(def)}
                className="w-stat-value w-stat-value-sm"
              />
            </article>
          );
        })}
      </div>
    </>
  );
};

/* ---------------- activity heatmap ---------------- */

interface HeatCell {
  date: string;
  tokens: number;
  sessions: number;
  costUsd: number;
  v: number;
  day: number;
}

const buildCells = (data: SharePayload): Array<HeatCell | null> => {
  const byDate = new Map(data.timeline.map((point) => [point.date, point]));
  const start = Date.parse(`${data.dateFrom}T00:00:00Z`);
  const end = Date.parse(`${data.dateTo}T00:00:00Z`);
  if (Number.isNaN(start) || Number.isNaN(end) || end < start) return [];
  const max = Math.max(1, ...data.timeline.map((point) => point.tokens));
  const cells: Array<HeatCell | null> = [];
  const firstDay = new Date(start).getUTCDay();
  for (let i = 0; i < firstDay; i += 1) cells.push(null);
  for (let t = start, i = 0; t <= end; t += ONE_DAY_MS, i += 1) {
    const date = new Date(t).toISOString().slice(0, 10);
    const point = byDate.get(date);
    const tokens = point?.tokens ?? 0;
    // sqrt keeps quiet days visible next to huge ones
    cells.push({
      date,
      tokens,
      sessions: point?.sessions ?? 0,
      costUsd: point?.costUsd ?? 0,
      v: tokens > 0 ? 0.25 + 0.75 * Math.sqrt(tokens / max) : 0,
      day: i,
    });
  }
  return cells;
};

const Heatmap = ({ data }: { data: SharePayload }) => {
  const cells = useMemo(() => buildCells(data), [data]);
  const hostRef = useRef<HTMLDivElement | null>(null);
  const [width, setWidth] = useState(900);
  const [hover, setHover] = useState<{ cell: HeatCell; x: number; y: number } | null>(null);
  const weeks = Math.max(1, Math.ceil(cells.length / 7));
  const gap = weeks > 40 ? 3 : 4;
  const cell = Math.max(6, Math.min(22, Math.floor((width - (weeks - 1) * gap) / weeks)));

  useEffect(() => {
    const node = hostRef.current;
    if (!node) return;
    setWidth(node.clientWidth);
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver((entries) => setWidth(entries[0]?.contentRect.width ?? 900));
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const agentsFor = (date: string) => {
    const byAgent = data.dailyAgentTokensByDate[date];
    if (!byAgent) return [];
    return SESSION_SOURCES.map((source) => ({ source, tokens: byAgent[source] ?? 0 }))
      .filter((entry) => entry.tokens > 0)
      .sort((a, b) => b.tokens - a.tokens)
      .slice(0, 4);
  };

  return (
    <div ref={hostRef} className="relative" onMouseLeave={() => setHover(null)}>
      <div className="w-heat" style={{ "--w-cell": `${cell}px`, "--w-gap": `${gap}px` } as CSSProperties}>
        {cells.map((c, i) =>
          c ? (
            <i
              key={c.date}
              data-on={c.tokens > 0 ? "" : undefined}
              style={{ "--v": c.v, "--d": Math.floor(i / 7) } as CSSProperties}
              onMouseEnter={(event) => {
                const host = hostRef.current?.getBoundingClientRect();
                const rect = event.currentTarget.getBoundingClientRect();
                if (!host) return;
                setHover({ cell: c, x: rect.left - host.left + rect.width / 2, y: rect.top - host.top });
              }}
            />
          ) : (
            <span key={`pad-${i}`} />
          ),
        )}
      </div>
      {hover ? (
        <FloatTip host={hostRef.current} x={hover.x} y={hover.y}>
          <strong>{formatDate(hover.cell.date)}</strong>
          {/* Partial data: the cell value is conversations or messages, and spend isn't per day. */}
          <div className="w-tip-row">
            <span>{t(data.activityUnit === "messages" ? "common.messages" : data.activityUnit ? "common.conversations" : "common.tokens")}</span>
            <span className="w-num">{data.activityUnit ? int(hover.cell.tokens) : formatTokens(hover.cell.tokens)}</span>
          </div>
          {!data.activityUnit ? (
            <div className="w-tip-row">
              <span>{t(data.sessionUnit === "conversations" ? "common.conversations" : "common.sessions")}</span>
              <span className="w-num">{int(hover.cell.sessions)}</span>
            </div>
          ) : null}
          {!data.known ? (
            <div className="w-tip-row">
              <span>{t("common.spend")}</span>
              <span className="w-num">{usd(hover.cell.costUsd)}</span>
            </div>
          ) : null}
          {agentsFor(hover.cell.date).map((entry) => (
            <div key={entry.source} className="w-tip-row">
              <span style={{ color: SOURCE_COLORS[entry.source] }}>{SOURCE_LABELS[entry.source]}</span>
              <span className="w-num">{formatTokens(entry.tokens)}</span>
            </div>
          ))}
        </FloatTip>
      ) : null}
    </div>
  );
};

/** Activity by month, for recaps that only know monthly numbers. */
const MonthsActivity = ({ data, def }: BodyProps) => {
  const months = data.recap?.months ?? [];
  const unit = data.recap?.monthsUnit ?? "conversations";
  const peak = months.reduce<(typeof months)[number] | null>((best, row) => (!best || row.value > best.value ? row : best), null);
  const monthName = (month: string) =>
    new Intl.DateTimeFormat(intlTag(), { month: "short", timeZone: "UTC" }).format(Date.parse(`${month}-01T00:00:00Z`));
  const amount = (value: number) =>
    unit === "tokens" ? t("n.tokens", { n: formatTokens(value) }) : tp(unit === "messages" ? "n.messages" : "n.conversations", Math.round(value));
  return (
    <>
      <StoryHead def={def} title={t("activity.byMonth")} />
      <div className="w-panel mt-8 w-reveal" style={stagger(3)}>
        <Bars
          data={months.map((row) => ({
            key: row.month,
            label: monthName(row.month),
            value: row.value,
            highlight: row.month === peak?.month,
            tip: (
              <>
                <strong>{monthName(row.month)} {row.month.slice(0, 4)}</strong>
                <div className="w-tip-row">
                  <span className="w-num">{amount(row.value)}</span>
                </div>
              </>
            ),
          }))}
          labelEvery={months.length > 12 ? 2 : 1}
        />
      </div>
      {peak ? (
        <p className="w-label mt-5 w-reveal" style={stagger(5)}>
          {monthName(peak.month)} {peak.month.slice(0, 4)} · {amount(peak.value)}
        </p>
      ) : null}
    </>
  );
};

const ActivityStory = ({ data, def }: BodyProps) => {
  if (data.known && data.timeline.length === 0) return <MonthsActivity data={data} def={def} />;
  const unitLabel = (value: number) =>
    data.activityUnit === "messages"
      ? tp("n.messages", Math.round(value))
      : data.activityUnit
        ? tp("n.conversations", Math.round(value))
        : t("n.tokens", { n: formatTokens(value) });
  const hero = (
    <FancyNumber value={data.activeDays} format={(v) => tp("n.days", Math.round(v))} look={def.numbers} colors={numberColors(def)} />
  );
  return (
  <>
    <Headline def={def} hero={hero}>
      <h2 className="w-display w-display-lg mt-3">
        <SplitText fill="pearl" text={t("activity.before")} /> <span className="w-fill">{hero}</span>
      </h2>
    </Headline>
    <Subtitle def={def} i={2} />
    <div className="w-panel mt-8 w-reveal" style={stagger(3)}>
      <Heatmap data={data} />
      <div className="mt-4 flex flex-wrap justify-between gap-2 text-xs text-[var(--w-text-3)]">
        <span>
          {dateRange(data.dateFrom, data.dateTo, shortDate)}
        </span>
        <span className="flex items-center gap-1.5">
          {t("activity.less")}
          {[0.15, 0.4, 0.7, 1].map((v) => (
            <i
              key={v}
              className="inline-block h-2.5 w-2.5 rounded-[3px]"
              style={{ background: `color-mix(in srgb, var(--w-accent) ${v * 100}%, rgba(255,255,255,0.07))` }}
            />
          ))}
          {t("activity.more")}
        </span>
      </div>
    </div>
    <div className={`w-grid mt-4 ${knows(data, "weekdays") ? "w-grid-3" : ""}`}>
      <article className="w-panel w-panel-tight w-reveal" style={stagger(5)}>
        <p className="w-label">{t("activity.biggestDay")}</p>
        <p className="w-display w-display-sm mt-2">
          {data.busiestSingleDay ? shortDate(data.busiestSingleDay.date) : "—"}
        </p>
        <p className="w-stat-note">
          {data.busiestSingleDay ? unitLabel(data.busiestSingleDay.tokens) : t("activity.noActivity")}
        </p>
      </article>
      {knows(data, "weekdays") ? (
      <>
      <article className="w-panel w-panel-tight w-reveal" style={stagger(6)}>
        <p className="w-label">{t("activity.powerDay")}</p>
        <p className="w-display w-display-sm mt-2">{data.busiestDayOfWeek ? t("activity.powerDayValue", { day: weekdayName(data.busiestDayOfWeek) }) : "—"}</p>
        <p className="w-stat-note">{t("activity.powerDayNote")}</p>
      </article>
      <article className="w-panel w-panel-tight w-reveal" style={stagger(7)}>
        <p className="w-label">{t("activity.weekends")}</p>
        <FancyNumber
          value={data.weekendSessionPercent}
          format={(v) => `${v.toFixed(0)}%`}
          look={def.numbers}
          colors={numberColors(def)}
          className="w-display w-display-sm mt-2 block"
        />
        <p className="w-stat-note">{t("activity.ofSessions")}</p>
      </article>
      </>
      ) : null}
    </div>
  </>
  );
};

/* ---------------- cost ---------------- */

const CostStory = ({ data, def }: BodyProps) => {
  const [groupBy, setGroupBy] = useState<CostGroupBy>("none");
  const [agent, setAgent] = useState<CostAgentFilter>("all");
  const usedAgents = useMemo(
    () => data.agentBreakdown.filter((row) => row.costUsd > 0).map((row) => row.source),
    [data.agentBreakdown],
  );

  const { series, points, total, peak } = useMemo(() => {
    const filteredCost = (date: string, fallback: number) =>
      agent === "all" ? fallback : data.dailyAgentCostsByDate[date]?.[agent] ?? 0;

    let series: AreaSeries[];
    let points: AreaPoint[];
    if (groupBy === "by-agent") {
      const sources = agent === "all" ? usedAgents : [agent];
      series = sources.map((source) => ({ key: source, label: SOURCE_LABELS[source], color: SOURCE_COLORS[source] }));
      points = data.timeline.map((point) => {
        const row: AreaPoint = { date: point.date };
        for (const source of sources) row[source] = data.dailyAgentCostsByDate[point.date]?.[source] ?? 0;
        return row;
      });
    } else if (groupBy === "by-model") {
      const top = [...data.modelBreakdown].sort((a, b) => b.costUsd - a.costUsd).slice(0, 6);
      series = top.map((row, i) => ({ key: row.model, label: row.model, color: MODEL_COLORS[i % MODEL_COLORS.length] }));
      const hasOthers = data.modelBreakdown.length > top.length;
      if (hasOthers) series.push({ key: "__others", label: t("common.others"), color: "#8f8a9e" });
      points = data.timeline.map((point) => {
        const row: AreaPoint = { date: point.date };
        let sum = 0;
        for (const model of top) {
          const v = data.dailyModelCostsByDate[point.date]?.[model.model] ?? 0;
          row[model.model] = v;
          sum += v;
        }
        if (hasOthers) row.__others = Math.max(0, point.costUsd - sum);
        return row;
      });
    } else {
      series = [{ key: "cost", label: t("common.spend"), color: "var(--w-accent)" }];
      points = data.timeline.map((point) => ({ date: point.date, cost: filteredCost(point.date, point.costUsd) }));
    }

    const totals = data.timeline.map((point) => ({ date: point.date, cost: filteredCost(point.date, point.costUsd) }));
    const total = totals.reduce((sum, point) => sum + point.cost, 0);
    const peak = totals.reduce<{ date: string; cost: number } | null>(
      (best, point) => (point.cost > 0 && (!best || point.cost > best.cost) ? point : best),
      null,
    );
    return { series, points, total, peak };
  }, [agent, data, groupBy, usedAgents]);

  const dailyAverage = data.dateSpanDays > 0 ? total / data.dateSpanDays : 0;

  return (
    <>
      <div className="w-centered">
        <Headline
          def={def}
          hero={<FancyNumber value={total} format={usd} look={def.numbers} colors={numberColors(def)} />}
        >
          <h2 className="w-display w-display-lg mt-3">
            <SplitText fill="pearl" text={t("cost.before")} />{" "}
            <span className="w-fill">
              <FancyNumber value={total} format={usd} look={def.numbers} colors={numberColors(def)} />
            </span>
          </h2>
        </Headline>
        <Subtitle def={def} i={2} />
      </div>
      <div className="w-grid w-grid-3 mt-8 w-centered">
        <StatPanel i={3} def={def} label={t("cost.dailyAverage")} value={dailyAverage} format={usd} small />
        <article className="w-panel w-panel-hover w-reveal" style={stagger(4)}>
          <p className="w-label">{t("cost.mostExpensive")}</p>
          <p className="w-stat-value w-stat-value-sm">{peak ? shortDate(peak.date) : "—"}</p>
          <p className="w-stat-note">{peak ? usd(peak.cost) : t("cost.noSpendYet")}</p>
        </article>
        <StatPanel
          i={5}
          def={def}
          label={t("cost.perSession")}
          value={data.totalSessions > 0 ? data.totalCostUsd / data.totalSessions : 0}
          format={usd}
          small
        />
      </div>
      <div className="w-panel mt-4 w-reveal" style={stagger(6)}>
        <div className="mb-5 flex flex-wrap items-center justify-center gap-3 w-no-print">
          <div className="w-segment" role="group" aria-label={t("cost.group")}>
            {(
              [
                ["none", t("common.total")],
                ["by-agent", t("cost.byAgent")],
                ["by-model", t("cost.byModel")],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                aria-pressed={groupBy === value}
                onClick={() => {
                  setGroupBy(value);
                  if (value === "by-model") setAgent("all");
                }}
              >
                {label}
              </button>
            ))}
          </div>
          {usedAgents.length > 1 ? (
            <select
              className="w-select"
              value={agent}
              disabled={groupBy === "by-model"}
              aria-label={t("cost.agent")}
              onChange={(event) => setAgent(event.target.value as CostAgentFilter)}
            >
              <option value="all">{t("cost.allAgents")}</option>
              {usedAgents.map((source) => (
                <option key={source} value={source}>
                  {SOURCE_LABELS[source]}
                </option>
              ))}
            </select>
          ) : null}
        </div>
        {points.length === 0 ? (
          <p className="w-muted">{t("cost.noSpend")}</p>
        ) : (
          <StackedArea data={points} series={series} formatValue={usd} formatDate={shortDate} />
        )}
        {series.length > 1 ? (
          <div className="mt-4 flex flex-wrap justify-center gap-x-4 gap-y-1 text-xs text-[var(--w-text-2)]">
            {series.map((s) => (
              <span key={s.key} className="inline-flex items-center gap-1.5">
                <i className="inline-block h-2 w-2 rounded-full" style={{ background: s.color }} />
                {s.label}
              </span>
            ))}
          </div>
        ) : null}
      </div>
    </>
  );
};

/* ---------------- repos ---------------- */

const TechText = lazy(() => import("./rb/TechText"));
const BotAvatar = lazy(() => import("./BotAvatar"));

/** A repository name drawn as technical lettering (codes when names are hidden). */
const RepoName = ({ name, accent, big }: { name: string; accent: string; big?: boolean }) => {
  const seen = useStorySeen();
  const fallback = <span className={big ? "w-repo-plain w-repo-plain-big" : "w-repo-plain"}>{name}</span>;
  if (!seen) return fallback;
  return (
    <Suspense fallback={fallback}>
      <TechText
        text={name}
        fontFamily="Archivo Wrapped, system-ui, sans-serif"
        fontWeight={big ? 800 : 700}
        color="#ffffff"
        accentColor={accent}
        align="left"
        labels={big}
        guides={big}
        selection={false}
        draggable={false}
        intro={big ? "assemble" : "type"}
        introDuration={1.4}
        reach={big ? 220 : 120}
      />
    </Suspense>
  );
};

const ReposStory = ({ data, def, repos }: BodyProps) => {
  const total = data.topRepos.reduce((sum, repo) => sum + repo.sessions, 0);
  const [first, ...rest] = data.topRepos;
  const accent = THEMES[def.theme].accent;
  const hidden = data.reposMasked === true;
  return (
    <>
      <StoryHead
        def={def}
        title={t("repos.title")}
        aside={
          hidden || repos ? (
            <div className="flex flex-wrap items-center gap-2 w-no-print">
              {hidden ? <span className="w-chip">{t("repos.hidden")}</span> : null}
              {repos ? (
                <button type="button" className="w-pill" onClick={repos.onToggle}>
                  {repos.shown ? t("repos.hide") : t("repos.show")}
                </button>
              ) : null}
            </div>
          ) : undefined
        }
      />
      {first ? (
        <article className="w-panel w-reveal-scale w-repo-top" style={stagger(2)}>
          <p className="w-label">{t("repos.first")}</p>
          <div className="w-repo-canvas w-repo-canvas-big">
            <RepoName key={first.repo} name={first.repo} accent={accent} big />
          </div>
          <p className="w-stat-note w-num">
            {tp("n.sessions", first.sessions)} · {t("n.tokens", { n: formatTokens(first.tokens) })} · {formatDuration(first.durationMs)} ·{" "}
            {usd(first.costUsd)}
          </p>
        </article>
      ) : null}
      <ol className="w-repo-list">
        {rest.slice(0, 4).map((repo, i) => (
          <li key={repo.repo} className="w-panel w-panel-tight w-reveal" style={stagger(4 + i)}>
            <span className="w-num w-muted">{i + 2}</span>
            <div className="w-repo-canvas">
              <RepoName key={repo.repo} name={repo.repo} accent={accent} />
            </div>
            <span className="w-num w-muted text-sm whitespace-nowrap">
              {tp("n.sessions", repo.sessions)} · {total > 0 ? ((repo.sessions / total) * 100).toFixed(0) : 0}%
            </span>
          </li>
        ))}
      </ol>
    </>
  );
};

/* ---------------- hours ---------------- */

const HoursStory = ({ data, def }: BodyProps) => {
  const rows = data.hourlyBreakdown;
  const peak = rows.reduce((best, row) => (row.tokens > best.tokens ? row : best), rows[0]);
  const persona = codingStatus(peak?.hour ?? 12);
  const lateSessions = rows.filter((row) => row.hour < 6).reduce((sum, row) => sum + row.sessions, 0);
  const seen = useStorySeen();
  return (
    <>
      <div className="w-hours-head">
        <div className="w-hours-avatar w-reveal-scale" style={stagger(1)}>
          {seen ? (
            <Suspense fallback={null}>
            <BotAvatar
              className="h-full w-full"
              stats={{
                totalSessions: data.totalSessions,
                totalTokens: data.totalTokens,
                peakHour: peak?.hour ?? 12,
                currentStreakDays: data.currentStreakDays,
                hours: data.totalDurationMs / 3_600_000,
              }}
            />
            </Suspense>
          ) : null}
        </div>
        <div className="min-w-0">
          <h2 className="w-display w-display-xl w-halo mt-3">
            <SplitText text={def.spec.title ?? t(`status.${persona.id}.label` as MessageKey)} fill="accent" />
          </h2>
          <p className="w-muted mt-4 text-lg w-reveal" style={stagger(3)}>
            {def.spec.subtitle ?? t(`status.${persona.id}.line` as MessageKey)}
          </p>
        </div>
      </div>
      <div className="w-grid w-grid-2 mt-8">
        <div className="w-panel w-reveal" style={stagger(4)}>
          <Bars
            data={rows.map((row) => ({
              key: String(row.hour),
              label: hourLabel(row.hour),
              value: row.tokens,
              highlight: row.hour === peak?.hour,
              tip: (
                <>
                  <strong>{hourLabel(row.hour)}</strong>
                  <div className="w-tip-row">
                    <span>{t("common.tokens")}</span>
                    <span className="w-num">{formatTokens(row.tokens)}</span>
                  </div>
                  <div className="w-tip-row">
                    <span>{t("common.sessions")}</span>
                    <span className="w-num">{int(row.sessions)}</span>
                  </div>
                  <div className="w-tip-row">
                    <span>{t("common.spend")}</span>
                    <span className="w-num">{usd(row.costUsd)}</span>
                  </div>
                </>
              ),
            }))}
          />
        </div>
        <div className="grid gap-3">
          <article className="w-panel w-panel-tight w-reveal" style={stagger(5)}>
            <p className="w-label">{t("hours.peak")}</p>
            <p className="w-stat-value">{peak ? hourLabel(peak.hour) : "—"}</p>
            <p className="w-stat-note">{peak ? t("hours.atThisHour", { tokens: formatTokens(peak.tokens) }) : ""}</p>
          </article>
          <article className="w-panel w-panel-tight w-reveal" style={stagger(6)}>
            <p className="w-label">{t("hours.afterMidnight")}</p>
            <FancyNumber
              value={lateSessions}
              format={(v) => tp("n.sessions", Math.round(v))}
              look={def.numbers}
              colors={numberColors(def)}
              className="w-stat-value w-stat-value-sm"
            />
            <p className="w-stat-note">{t("hours.midnightTo6")}</p>
          </article>
        </div>
      </div>
    </>
  );
};

/* ---------------- recap: topics, highlights, archetype ---------------- */

const TopicsStory = ({ data, def }: BodyProps) => {
  const topics = data.recap?.topics ?? [];
  const maxShare = Math.max(0, ...topics.map((topic) => topic.share ?? 0));
  return (
    <>
      <StoryHead def={def} title={t("topics.title")} />
      <ol className="w-grid w-grid-2 mt-8">
        {topics.map((topic, i) => (
          <li key={topic.name} className="w-panel w-panel-tight w-panel-hover w-reveal" style={stagger(3 + i)}>
            <div className="flex items-baseline justify-between gap-3">
              <span className="w-display w-display-sm min-w-0 break-words">
                <span className="w-num w-accent mr-2 text-base">{i + 1}</span>
                {topic.name}
              </span>
              {topic.share !== undefined ? <span className="w-num w-muted shrink-0">{topic.share.toFixed(0)}%</span> : null}
            </div>
            {topic.share !== undefined && maxShare > 0 ? (
              <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-[rgba(255,255,255,0.08)]">
                <div className="h-full rounded-full bg-[var(--w-accent)]" style={{ width: `${(topic.share / maxShare) * 100}%` }} />
              </div>
            ) : null}
            {topic.description ? <p className="w-stat-note mt-2">{topic.description}</p> : null}
          </li>
        ))}
      </ol>
    </>
  );
};

const HighlightsStory = ({ data, def }: BodyProps) => {
  const achievements = data.recap?.achievements ?? [];
  const projects = data.recap?.projects ?? [];
  const both = achievements.length > 0 && projects.length > 0;
  return (
    <>
      <StoryHead def={def} title={t("highlights.title")} />
      <div className={`w-grid mt-8 ${both ? "w-grid-2" : ""}`}>
        {achievements.length > 0 ? (
          <section>
            {both ? <p className="w-label mb-3 w-reveal" style={stagger(2)}>{t("highlights.achievements")}</p> : null}
            <ul className="flex flex-col gap-3">
              {achievements.map((item, i) => (
                <li key={item.title} className="w-panel w-panel-tight w-reveal" style={stagger(3 + i)}>
                  <p className="font-semibold" style={{ fontStretch: "115%" }}>
                    <span className="w-accent mr-2">✦</span>
                    {item.title}
                  </p>
                  {item.description ? <p className="w-stat-note mt-1">{item.description}</p> : null}
                </li>
              ))}
            </ul>
          </section>
        ) : null}
        {projects.length > 0 ? (
          <section>
            {both ? <p className="w-label mb-3 w-reveal" style={stagger(2)}>{t("highlights.projects")}</p> : null}
            <ul className="flex flex-col gap-3">
              {projects.map((project, i) => (
                <li key={project.name} className="w-panel w-panel-tight w-reveal" style={stagger(4 + i)}>
                  <p className="w-display w-display-sm break-words">{project.name}</p>
                  {project.description ? <p className="w-stat-note mt-1">{project.description}</p> : null}
                  {project.milestones ? (
                    <ol className="mt-3 flex flex-col gap-1.5 border-l border-[var(--w-line-strong)] pl-3 text-sm text-[var(--w-text-2)]">
                      {project.milestones.map((milestone) => (
                        <li key={milestone}>{milestone}</li>
                      ))}
                    </ol>
                  ) : null}
                </li>
              ))}
            </ul>
          </section>
        ) : null}
      </div>
    </>
  );
};

const ArchetypeStory = ({ data, def }: BodyProps) => {
  const archetype = data.recap?.archetype;
  const insights = data.recap?.insights ?? [];
  return (
    <>
      {archetype ? (
        <>
          <p className="w-label mt-3 w-reveal" style={stagger(1)}>{t("archetype.label")}</p>
          <h2 className="w-display w-display-xl w-halo mt-3">
            <SplitText text={def.spec.title ?? archetype.name} fill="accent" />
          </h2>
          {def.spec.subtitle || archetype.description ? (
            <p className="w-muted mt-4 max-w-[52ch] text-lg w-reveal" style={stagger(3)}>
              {def.spec.subtitle ?? archetype.description}
            </p>
          ) : null}
        </>
      ) : (
        <StoryHead def={def} title={t("archetype.insights")} />
      )}
      {insights.length > 0 ? (
        <>
          {archetype ? <p className="w-label mt-8 w-reveal" style={stagger(4)}>{t("archetype.insights")}</p> : null}
          <ul className={`w-grid w-grid-2 ${archetype ? "mt-3" : "mt-8"}`}>
            {insights.map((insight, i) => (
              <li key={insight} className="w-panel w-panel-tight w-reveal" style={stagger(5 + i)}>
                {insight}
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </>
  );
};

/* ---------------- prompting portrait ---------------- */

const PortraitStory = ({ data, def }: BodyProps) => {
  const portrait = data.recap?.portrait;
  if (!portrait) return null;
  const author = data.notes?.author ?? t("portrait.yourAgent");
  return (
    <>
      <p className="w-label mt-3 w-reveal" style={stagger(1)}>{t("portrait.label")}</p>
      <h2 className="w-display w-display-xl w-halo mt-3">
        <SplitText text={def.spec.title ?? portrait.name} fill="accent" />
      </h2>
      {def.spec.subtitle || portrait.style ? (
        <p className="w-muted mt-4 max-w-[56ch] text-lg w-reveal" style={stagger(3)}>
          {def.spec.subtitle ?? portrait.style}
        </p>
      ) : null}
      <div className={`w-grid mt-8 ${portrait.traits && portrait.summary ? "w-grid-2" : ""}`}>
        {portrait.traits ? (
          <ul className="w-panel w-reveal flex flex-col gap-4" style={stagger(4)}>
            {portrait.traits.map((trait, i) => (
              <li key={trait.name}>
                <div className="flex items-baseline justify-between gap-3 text-sm">
                  <span className="font-semibold" style={{ fontStretch: "115%" }}>{trait.name}</span>
                  <span className="w-num w-muted">{trait.score}</span>
                </div>
                <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-[rgba(255,255,255,0.08)]">
                  <div className="w-trait-bar h-full rounded-full" style={{ width: `${trait.score}%`, ...stagger(5 + i) }} />
                </div>
              </li>
            ))}
          </ul>
        ) : null}
        {portrait.summary ? (
          <p className="w-panel w-reveal text-base leading-relaxed" style={stagger(5)}>
            {portrait.summary}
          </p>
        ) : null}
      </div>
      <p className="w-label mt-6 w-reveal" style={stagger(9)}>
        {t(portrait.basis === "conversations" ? "portrait.basisChats" : "portrait.basisPrompts", { author })}
      </p>
    </>
  );
};

/* ---------------- outro ---------------- */

export const SummaryCard = ({ data }: { data: SharePayload }) => {
  const copy = heroCopy(data.range);
  const agents = agentRowsFrom(data).slice(0, 3);
  // Chat apps stand in for agents when there are none (an assistant's recap).
  // Ranked by a measure every app has; no percentages without one.
  const cloudRows = rankCloud(data.cloud ?? []).map(({ row, part }) => ({ label: row.label, part }));
  const topModel = [...data.modelBreakdown].sort((a, b) => b.tokens - a.tokens)[0];
  const totals = data.known
    ? knownTotals(data).slice(0, 4)
    : knownTotals(data).filter((row) => ["sessions", "tokens", "cost", "activeDays"].includes(row.key));
  // A collectible card: frame colours, type and rarity come from the results.
  const card = cardStyle(data);
  return (
    <article
      className="w-holo-card w-reveal-scale"
      data-card-type={card.type}
      style={
        {
          ...stagger(2),
          "--c1": card.colors[0],
          "--c2": card.colors[1],
          "--c3": card.colors[2],
        } as CSSProperties
      }
    >
      <div className="w-holo-top">
        <span className="w-holo-type">{t(`card.type.${card.type}` as MessageKey)}</span>
        <span className="w-holo-rarity" title={t(`card.rarity.${card.rarity}` as MessageKey)}>
          <span aria-hidden="true">{"★".repeat(card.rarity)}<span className="w-holo-dim">{"★".repeat(5 - card.rarity)}</span></span>{" "}
          {t(`card.rarity.${card.rarity}` as MessageKey)}
        </span>
      </div>
      <div className="mt-5 flex items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="w-display w-display-md text-white">
            {copy.lines[0]} <span className="w-italic w-holo-text">{copy.lines[1]}</span>
          </p>
          {card.name ? <p className="w-holo-name mt-2">{card.name}</p> : null}
        </div>
        <p className="w-label whitespace-nowrap pt-2">
          {dateRange(data.dateFrom, data.dateTo, shortDate)}
        </p>
      </div>
      <div className="mt-8 grid grid-cols-2 gap-x-6 gap-y-5">
        {totals.map((row) => (
          <div key={row.key}>
            <p className="w-label">{row.label}</p>
            <p className="w-stat-value w-stat-value-sm w-num">{row.format(row.value)}</p>
          </div>
        ))}
      </div>
      <div className="mt-8 grid gap-6 sm:grid-cols-2">
        {agents.length === 0 && cloudRows.length > 0 ? (
          <div>
            <p className="w-label">{t("cloud.titleOnly")}</p>
            <ol className="mt-3 space-y-2">
              {cloudRows.slice(0, 3).map((row, i) => (
                <li key={row.label} className="flex items-center gap-3">
                  <span className="w-num w-accent w-4 text-sm">{i + 1}</span>
                  {(() => {
                    const brand = brandForModel(row.label);
                    return (
                      <span className="w-summary-logo" style={{ color: brand ? BRAND_COLORS[brand] : undefined }}>
                        <BrandLogo brand={brand} name={row.label} size="100%" />
                      </span>
                    );
                  })()}
                  <span className="flex-1 truncate text-base font-semibold" style={{ fontStretch: "115%" }}>
                    {row.label}
                  </span>
                  {row.part !== null && cloudRows.length > 1 ? (
                    <span className="w-num text-sm text-[var(--w-text-2)]">{(row.part * 100).toFixed(0)}%</span>
                  ) : null}
                </li>
              ))}
            </ol>
          </div>
        ) : null}
        {agents.length > 0 ? (
        <div>
          <p className="w-label">{t("summary.topAgents")}</p>
          <ol className="mt-3 space-y-2">
            {agents.map((row, i) => (
              <li key={row.key} className="flex items-center gap-3">
                <span className="w-num w-accent w-4 text-sm">{i + 1}</span>
                <span className="w-summary-logo" style={{ color: row.color }}>
                  <AgentLogo row={row} size="100%" />
                </span>
                <span className="flex-1 truncate text-base font-semibold" style={{ fontStretch: "115%" }}>
                  {row.label}
                </span>
                <span className="w-num text-sm text-[var(--w-text-2)]">{(row.share * 100).toFixed(0)}%</span>
              </li>
            ))}
          </ol>
        </div>
        ) : null}
        <div>
          {data.recap?.archetype && card.name !== data.recap.archetype.name ? (
            <>
              <p className="w-label">{t("archetype.label")}</p>
              <p className="mt-2 mb-5 text-base font-semibold" style={{ fontStretch: "115%" }}>
                {data.recap.archetype.name}
              </p>
            </>
          ) : null}
          {topModel ? (
          <>
          <p className="w-label">{t("summary.topModel")}</p>
          <p className="mt-3 flex items-center gap-2 text-base font-semibold" style={{ fontStretch: "115%" }}>
            {topModel ? (
              <span className="w-summary-logo">
                <BrandLogo brand={brandForModel(topModel.model)} name={topModel.model} size="100%" />
              </span>
            ) : null}
            <span className="truncate">{topModel?.model ?? "—"}</span>
          </p>
          </>
          ) : null}
          {knows(data, "streak") ? (
            <>
              <p className="w-label mt-5">{t("time.streak")}</p>
              <p className="mt-2 text-base font-semibold w-num">
                {tp("n.days", data.currentStreakDays)}
              </p>
            </>
          ) : null}
          {data.prompts && data.prompts.count > 0 ? (
            <>
              <p className="w-label mt-5">{t("story.prompts")}</p>
              <p className="mt-2 text-base font-semibold w-num">{int(data.prompts.count)}</p>
            </>
          ) : null}
        </div>
      </div>
      <p className="w-label mt-8 text-right">ai-wrapped.com</p>
      <span className="w-holo-sheen" aria-hidden="true" />
    </article>
  );
};

const OutroStory = ({ data, def, outro }: BodyProps) => (
  <>
    <h2 className="w-display w-display-lg mt-3 mb-2">
      <SplitText fill="pearl" text={def.spec.title ?? outroTitle(data.range)} />
    </h2>
    <Subtitle def={def} i={2} className="mb-6" />
    <div className="w-grid w-grid-2 mt-6 items-center">
      <SummaryCard data={data} />
      <div className="w-reveal" style={stagger(5)}>
        {outro}
      </div>
    </div>
  </>
);

/* ======================================================================= */

const STORY_BODIES: Record<string, (props: BodyProps) => ReactNode> = {
  intro: IntroStory,
  time: TimeStory,
  prompts: PromptsStory,
  models: ModelsStory,
  agents: AgentsStory,
  cloud: CloudStory,
  activity: ActivityStory,
  cost: CostStory,
  repos: ReposStory,
  hours: HoursStory,
  topics: TopicsStory,
  highlights: HighlightsStory,
  archetype: ArchetypeStory,
  portrait: PortraitStory,
  outro: OutroStory,
};

const StoryNote = ({ author, text }: { author: string; text: string }) => (
  <aside className="w-note w-reveal" style={stagger(9)}>
    <span className="w-note-mark" aria-hidden="true" />
    <div className="min-w-0">
      <p className="w-note-author">{author}</p>
      <p className="w-note-text">
        <SplitText text={text} delay={10} />
      </p>
    </div>
  </aside>
);

const WrappedStories = ({ data, only, onActive, outro, instant, seen, layerRef, repos }: WrappedStoriesProps) => {
  const defs = useMemo(() => storyDefs(data, only), [data, only]);
  const handleActive = useCallback((index: number) => onActive?.(index), [onActive]);
  return (
    <>
      {defs.map((def, index) => {
        const Body = STORY_BODIES[def.id];
        return (
          <Story
            key={def.id}
            id={def.id}
            theme={def.theme}
            index={index}
            onActive={handleActive}
            instant={instant}
            seen={seen ? seen.has(index) : undefined}
            layerRef={layerRef?.(index)}
          >
            <Body data={data} def={def} outro={outro} repos={repos} />
            {def.spec.note && data.notes ? <StoryNote author={data.notes.author} text={def.spec.note} /> : null}
          </Story>
        );
      })}
    </>
  );
};

export default WrappedStories;
