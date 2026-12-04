import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { SESSION_SOURCES, type SessionSource } from "@shared/schema";
import type { SharePayload } from "@shared/shareData";
import { codingStatus } from "@shared/buildPayload";
import { AGENT_ICONS } from "./agentIcons";
import { Bars, Donut, StackedArea, type AreaPoint, type AreaSeries } from "./charts";
import { CountUp, SplitText, Story, stagger, useStorySeen } from "./primitives";
import type { ThemeId } from "./palettes";
import { SOURCE_COLORS, SOURCE_LABELS } from "./lib/constants";
import { formatDate, formatDuration, formatNumber, formatTokens, formatUsd } from "./lib/formatters";
import { formatHourLabel, hasHourlyActivity } from "./lib/hourly";

export type CostGroupBy = "none" | "by-agent" | "by-model";
export type CostAgentFilter = "all" | SessionSource;

export interface StoryDef {
  id: string;
  theme: ThemeId;
  label: string;
}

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
}

const ONE_DAY_MS = 86_400_000;

const usd = (value: number): string => {
  const safe = Math.max(0, value);
  if (safe >= 10_000) {
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: "USD",
      notation: "compact",
      maximumFractionDigits: 1,
    }).format(safe);
  }
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: safe >= 100 ? 0 : 2,
    maximumFractionDigits: safe >= 100 ? 0 : 2,
  }).format(safe);
};

const int = (value: number) => formatNumber(Math.max(0, Math.round(value)));

const shortDate = (value: string): string => {
  const parsed = Date.parse(`${value}T00:00:00Z`);
  if (Number.isNaN(parsed)) return value;
  return new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" }).format(parsed);
};

export const heroCopy = (range: string): { lines: [string, string]; kicker: string } => {
  if (range.startsWith("year:")) {
    const year = range.slice(5);
    return { lines: [year, "Wrapped"], kicker: `Your ${year} in AI coding` };
  }
  const map: Record<string, [string, string]> = {
    last7: ["Your week", "in AI"],
    last30: ["Your month", "in AI"],
    last90: ["Your quarter", "in AI"],
    last365: ["Your year", "in AI"],
  };
  return { lines: map[range] ?? ["Your AI", "Wrapped"], kicker: "AI Wrapped" };
};

const periodWord = (range: string): string => {
  if (range.startsWith("year:")) return range.slice(5);
  return ({ last7: "week", last30: "month", last90: "quarter", last365: "year" } as Record<string, string>)[range] ?? "year";
};

const MODEL_COLORS = ["#ff6b5e", "#9d8bff", "#39c6c9", "#c6e84b", "#ffb347", "#ff7ac8", "#7fe3df", "#d9d4ff"];

/** Which stories appear, in order. Exported so the app can draw progress bars. */
export const storyDefs = (data: SharePayload, only?: string[]): StoryDef[] => {
  const defs: StoryDef[] = [
    { id: "intro", theme: "prism", label: "Intro" },
    { id: "time", theme: "lagoon", label: "Time" },
    { id: "models", theme: "violet", label: "Models" },
    { id: "agents", theme: "coral", label: "Agents" },
    { id: "activity", theme: "teal", label: "Activity" },
    { id: "cost", theme: "lime", label: "Spend" },
  ];
  if (data.topRepos.length > 0) defs.push({ id: "repos", theme: "ember", label: "Repos" });
  if (hasHourlyActivity(data.hourlyBreakdown)) defs.push({ id: "hours", theme: "night", label: "Hours" });
  defs.push({ id: "outro", theme: "spectrum", label: "Summary" });
  return only ? defs.filter((def) => only.includes(def.id)) : defs;
};

/* ======================================================================= */

const StatPanel = ({
  label,
  value,
  format,
  note,
  i,
  small,
}: {
  label: string;
  value: number;
  format: (v: number) => string;
  note?: ReactNode;
  i: number;
  small?: boolean;
}) => (
  <article className="w-panel w-panel-hover w-reveal" style={stagger(i)}>
    <p className="w-label">{label}</p>
    <CountUp value={value} format={format} className={`w-stat-value ${small ? "w-stat-value-sm" : ""}`} />
    {note ? <p className="w-stat-note">{note}</p> : null}
  </article>
);

const StoryHead = ({ kicker, title, aside }: { kicker: string; title: string; aside?: ReactNode }) => (
  <header className="w-story-head">
    <div>
      <p className="w-kicker w-reveal" style={stagger(0)}>
        {kicker}
      </p>
      <h2 className="w-display w-display-lg mt-3">
        <SplitText text={title} fill="accent" />
      </h2>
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

const IntroStory = ({ data }: { data: SharePayload }) => {
  const copy = heroCopy(data.range);
  return (
    <>
      <p className="w-kicker w-reveal" style={stagger(0)}>
        {copy.kicker}
      </p>
      <h1 className="w-display w-display-xl w-halo mt-4 text-white">
        <SplitText text={copy.lines[0]} fill="pearl" />
        <br />
        <span className="w-italic">
          <SplitText text={copy.lines[1]} delay={2} fill="accent" />
        </span>
      </h1>
      <p className="w-muted mt-5 w-reveal text-base" style={stagger(3)}>
        {formatDate(data.dateFrom)} – {formatDate(data.dateTo)}
      </p>
      <div className="w-grid w-grid-4 mt-10">
        <StatPanel i={4} label="Sessions" value={data.totalSessions} format={int} />
        <StatPanel i={5} label="Tokens" value={data.totalTokens} format={formatTokens} />
        <StatPanel i={6} label="Spend" value={data.totalCostUsd} format={usd} />
        <StatPanel i={7} label="Tool calls" value={data.totalToolCalls} format={int} />
      </div>
    </>
  );
};

/* ---------------- time ---------------- */

const Ring = ({ percent }: { percent: number }) => {
  const seen = useStorySeen();
  const r = 70;
  const c = 2 * Math.PI * r;
  return (
    <svg viewBox="0 0 180 180" width="180" height="180" style={{ transform: "rotate(-90deg)" }}>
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

const TimeStory = ({ data }: { data: SharePayload }) => {
  const hours = data.totalDurationMs / 3_600_000;
  const coverage = data.dateSpanDays > 0 ? Math.min(100, (data.activeDays / data.dateSpanDays) * 100) : 0;
  return (
    <>
      <p className="w-kicker w-reveal" style={stagger(0)}>
        Time with your agents
      </p>
      <h2 className="w-display w-display-lg mt-3 max-w-[18ch]">
        <SplitText fill="pearl" text="You spent" />{" "}
        <span className="w-fill">
          <CountUp value={hours} format={(v) => `${formatNumber(Math.round(v))} hours`} />
        </span>{" "}
        <SplitText fill="pearl" text="building with AI." delay={3} />
      </h2>
      <p className="w-muted mt-4 w-reveal" style={stagger(4)}>
        That's {(data.totalDurationMs / ONE_DAY_MS).toFixed(1)} full days.
      </p>
      <div className="w-grid w-grid-2 mt-8">
        <div className="w-grid sm:grid-cols-2">
          <StatPanel
            i={5}
            label="Average session"
            value={data.averageSessionDurationMs}
            format={(v) => formatDuration(Math.round(v))}
            small
          />
          <StatPanel
            i={6}
            label="Longest session"
            value={data.longestSessionEstimateMs}
            format={(v) => formatDuration(Math.round(v))}
            small
          />
          <div className="sm:col-span-2">
            <StatPanel
              i={7}
              label="Current streak"
              value={data.currentStreakDays}
              format={(v) => `${int(v)} ${Math.round(v) === 1 ? "day" : "days"}`}
              note={
                data.currentStreakStartDate ? `Since ${formatDate(data.currentStreakStartDate)}` : "Start a new one today"
              }
              small
            />
          </div>
        </div>
        <article className="w-panel w-reveal-scale flex flex-col items-center justify-center text-center" style={stagger(6)}>
          <div className="relative">
            <Ring percent={coverage} />
            <div className="absolute inset-0 flex flex-col items-center justify-center">
              <CountUp value={coverage} format={(v) => `${v.toFixed(0)}%`} className="w-stat-value mt-0" />
            </div>
          </div>
          <p className="w-label mt-4">Days with activity</p>
          <p className="w-stat-note">
            {int(data.activeDays)} of {int(data.dateSpanDays)} days
          </p>
        </article>
      </div>
    </>
  );
};

/* ---------------- ranked list ---------------- */

interface RankItem {
  key: string;
  name: string;
  value: string;
  share: number;
  sub: ReactNode;
  title?: string;
}

const RankList = ({ items, scroll }: { items: RankItem[]; scroll?: boolean }) => {
  const max = Math.max(0.0001, ...items.map((item) => item.share));
  const list = (
    <ol className="w-rank">
      {items.map((item, i) => (
        <li key={item.key} className="w-rank-row w-reveal" style={stagger(Math.min(i, 10) + 2)} title={item.title}>
          <span className="w-rank-index w-num">{i + 1}</span>
          <span className="w-rank-name">{item.name}</span>
          <span className="w-rank-value w-num">{item.value}</span>
          <span className="w-rank-sub">
            <span className="w-bar">
              <span style={{ "--w-bar": item.share / max } as CSSProperties} />
            </span>
            <span className="w-num">{item.sub}</span>
          </span>
        </li>
      ))}
    </ol>
  );
  return scroll ? <div className="w-rank-scroll">{list}</div> : list;
};

/* ---------------- models ---------------- */

const ModelsStory = ({ data }: { data: SharePayload }) => {
  const total = data.modelBreakdown.reduce((sum, row) => sum + row.tokens, 0);
  const rows = [...data.modelBreakdown].sort((a, b) => b.tokens - a.tokens);
  const top = rows[0];
  return (
    <>
      <StoryHead kicker="Ranked by tokens" title="Your top models" />
      {rows.length === 0 ? (
        <Empty>No model activity in this range.</Empty>
      ) : (
        <div className="w-grid w-grid-2">
          <RankList
            scroll={rows.length > 6}
            items={rows.map((row) => {
              const share = total > 0 ? row.tokens / total : 0;
              return {
                key: row.model,
                name: row.model,
                value: formatTokens(row.tokens),
                share,
                sub: `${(share * 100).toFixed(1)}% · ${int(row.sessions)} sessions · ${usd(row.costUsd)}`,
                title: `${row.model}: ${formatNumber(row.tokens)} tokens`,
              };
            })}
          />
          {top ? (
            <article className="w-panel w-reveal-scale flex flex-col justify-between gap-8" style={stagger(4)}>
              <div>
                <p className="w-label">Your #1</p>
                <p className="w-display w-display-md mt-3 break-words">
                  <span className="w-fill">{top.model}</span>
                </p>
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <p className="w-label">Share</p>
                  <CountUp
                    value={total > 0 ? (top.tokens / total) * 100 : 0}
                    format={(v) => `${v.toFixed(0)}%`}
                    className="w-stat-value w-stat-value-sm"
                  />
                </div>
                <div>
                  <p className="w-label">Spend</p>
                  <CountUp value={top.costUsd} format={usd} className="w-stat-value w-stat-value-sm" />
                </div>
                <div>
                  <p className="w-label">Tokens</p>
                  <CountUp value={top.tokens} format={formatTokens} className="w-stat-value w-stat-value-sm" />
                </div>
                <div>
                  <p className="w-label">Models used</p>
                  <CountUp value={rows.length} format={int} className="w-stat-value w-stat-value-sm" />
                </div>
              </div>
            </article>
          ) : null}
        </div>
      )}
    </>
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
      label: "Others",
      tokens: minor.reduce((s, r) => s + r.tokens, 0),
      sessions: minor.reduce((s, r) => s + r.sessions, 0),
      costUsd: minor.reduce((s, r) => s + r.costUsd, 0),
      color: "#8f8a9e",
      share: minor.reduce((s, r) => s + r.share, 0),
    },
  ];
};

const AgentsStory = ({ data }: { data: SharePayload }) => {
  const rows = useMemo(() => agentRowsFrom(data), [data]);
  const [active, setActive] = useState<string | null>(null);
  const total = rows.reduce((sum, row) => sum + row.tokens, 0);
  const focus = rows.find((row) => row.key === active) ?? null;
  return (
    <>
      <StoryHead kicker="Token share by agent" title="Your agent lineup" />
      {rows.length === 0 ? (
        <Empty>No agent activity in this range.</Empty>
      ) : (
        <div className="w-grid w-grid-2-rev items-center">
          <div className="w-reveal-scale flex justify-center" style={stagger(2)}>
            <Donut
              slices={rows.map((row) => ({ key: row.key, value: row.tokens, color: row.color }))}
              activeKey={active}
              onHover={setActive}
              size={300}
              center={
                focus ? (
                  <>
                    <p className="w-label">{focus.label}</p>
                    <p className="w-stat-value w-stat-value-sm">{(focus.share * 100).toFixed(1)}%</p>
                    <p className="w-stat-note">{formatTokens(focus.tokens)} tokens</p>
                  </>
                ) : (
                  <>
                    <p className="w-label">Total</p>
                    <CountUp value={total} format={formatTokens} className="w-stat-value w-stat-value-sm" />
                    <p className="w-stat-note">{rows.length} agents</p>
                  </>
                )
              }
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            {rows.slice(0, 6).map((row, i) => (
              <article
                key={row.key}
                className="w-panel w-panel-tight w-panel-hover w-reveal"
                style={{ ...stagger(i + 3), borderColor: active === row.key ? row.color : undefined }}
                onMouseEnter={() => setActive(row.key)}
                onMouseLeave={() => setActive(null)}
              >
                <div className="flex items-center justify-between gap-2">
                  <p className="flex min-w-0 items-center gap-2 text-sm font-semibold" style={{ color: row.color }}>
                    <span className="text-base leading-none">{AGENT_ICONS[row.source] ?? "✦"}</span>
                    <span className="truncate">{row.label}</span>
                  </p>
                  <span className="w-num text-xs text-[var(--w-text-3)]">#{i + 1}</span>
                </div>
                <CountUp value={row.tokens} format={formatTokens} className="w-stat-value w-stat-value-sm" />
                <p className="w-stat-note w-num">
                  {(row.share * 100).toFixed(1)}% · {int(row.sessions)} sessions · {usd(row.costUsd)}
                </p>
              </article>
            ))}
          </div>
        </div>
      )}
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
        <div
          className="w-tip"
          style={{ left: Math.max(90, Math.min(width - 90, hover.x)), top: hover.y }}
        >
          <strong>{formatDate(hover.cell.date)}</strong>
          <div className="w-tip-row">
            <span>Tokens</span>
            <span className="w-num">{formatTokens(hover.cell.tokens)}</span>
          </div>
          <div className="w-tip-row">
            <span>Sessions</span>
            <span className="w-num">{int(hover.cell.sessions)}</span>
          </div>
          <div className="w-tip-row">
            <span>Spend</span>
            <span className="w-num">{usd(hover.cell.costUsd)}</span>
          </div>
          {agentsFor(hover.cell.date).map((entry) => (
            <div key={entry.source} className="w-tip-row">
              <span style={{ color: SOURCE_COLORS[entry.source] }}>{SOURCE_LABELS[entry.source]}</span>
              <span className="w-num">{formatTokens(entry.tokens)}</span>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
};

const ActivityStory = ({ data }: { data: SharePayload }) => (
  <>
    <p className="w-kicker w-reveal" style={stagger(0)}>
      Daily activity
    </p>
    <h2 className="w-display w-display-lg mt-3">
      <SplitText fill="pearl" text="You showed up" />{" "}
      <span className="w-fill">
        <CountUp value={data.activeDays} format={(v) => `${int(v)} days`} />
      </span>
    </h2>
    <div className="w-panel mt-8 w-reveal" style={stagger(3)}>
      <Heatmap data={data} />
      <div className="mt-4 flex flex-wrap justify-between gap-2 text-xs text-[var(--w-text-3)]">
        <span>
          {shortDate(data.dateFrom)} – {shortDate(data.dateTo)}
        </span>
        <span className="flex items-center gap-1.5">
          Less
          {[0.15, 0.4, 0.7, 1].map((v) => (
            <i
              key={v}
              className="inline-block h-2.5 w-2.5 rounded-[3px]"
              style={{ background: `color-mix(in srgb, var(--w-accent) ${v * 100}%, rgba(255,255,255,0.07))` }}
            />
          ))}
          More
        </span>
      </div>
    </div>
    <div className="w-grid w-grid-3 mt-4">
      <article className="w-panel w-panel-tight w-reveal" style={stagger(5)}>
        <p className="w-label">Biggest day</p>
        <p className="w-display w-display-sm mt-2">
          {data.busiestSingleDay ? shortDate(data.busiestSingleDay.date) : "—"}
        </p>
        <p className="w-stat-note">
          {data.busiestSingleDay ? `${formatTokens(data.busiestSingleDay.tokens)} tokens` : "No activity yet"}
        </p>
      </article>
      <article className="w-panel w-panel-tight w-reveal" style={stagger(6)}>
        <p className="w-label">Power day</p>
        <p className="w-display w-display-sm mt-2">{data.busiestDayOfWeek ? `${data.busiestDayOfWeek}s` : "—"}</p>
        <p className="w-stat-note">Your busiest day of the week</p>
      </article>
      <article className="w-panel w-panel-tight w-reveal" style={stagger(7)}>
        <p className="w-label">Weekends</p>
        <CountUp value={data.weekendSessionPercent} format={(v) => `${v.toFixed(0)}%`} className="w-display w-display-sm mt-2 block" />
        <p className="w-stat-note">of your sessions</p>
      </article>
    </div>
  </>
);

/* ---------------- cost ---------------- */

const CostStory = ({ data }: { data: SharePayload }) => {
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
      if (hasOthers) series.push({ key: "__others", label: "Others", color: "#8f8a9e" });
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
      series = [{ key: "cost", label: "Spend", color: "var(--w-accent)" }];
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
      <p className="w-kicker w-reveal" style={stagger(0)}>
        Your spend
      </p>
      <h2 className="w-display w-display-lg mt-3">
        <SplitText fill="pearl" text="You invested" />{" "}
        <span className="w-fill">
          <CountUp value={total} format={usd} />
        </span>
      </h2>
      <div className="w-grid w-grid-3 mt-8">
        <StatPanel i={3} label="Daily average" value={dailyAverage} format={usd} small />
        <article className="w-panel w-panel-hover w-reveal" style={stagger(4)}>
          <p className="w-label">Most expensive day</p>
          <p className="w-stat-value w-stat-value-sm">{peak ? shortDate(peak.date) : "—"}</p>
          <p className="w-stat-note">{peak ? usd(peak.cost) : "No spend yet"}</p>
        </article>
        <StatPanel
          i={5}
          label="Per session"
          value={data.totalSessions > 0 ? data.totalCostUsd / data.totalSessions : 0}
          format={usd}
          small
        />
      </div>
      <div className="w-panel mt-4 w-reveal" style={stagger(6)}>
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3 w-no-print">
          <div className="w-segment" role="group" aria-label="Group spend">
            {(
              [
                ["none", "Total"],
                ["by-agent", "By agent"],
                ["by-model", "By model"],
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
              aria-label="Agent"
              onChange={(event) => setAgent(event.target.value as CostAgentFilter)}
            >
              <option value="all">All agents</option>
              {usedAgents.map((source) => (
                <option key={source} value={source}>
                  {SOURCE_LABELS[source]}
                </option>
              ))}
            </select>
          ) : null}
        </div>
        {points.length === 0 ? (
          <p className="w-muted">No spend in this range.</p>
        ) : (
          <StackedArea data={points} series={series} formatValue={usd} formatDate={shortDate} />
        )}
        {series.length > 1 ? (
          <div className="mt-4 flex flex-wrap gap-x-4 gap-y-1 text-xs text-[var(--w-text-2)]">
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

const ReposStory = ({ data }: { data: SharePayload }) => {
  const total = data.topRepos.reduce((sum, repo) => sum + repo.sessions, 0);
  return (
    <>
      <StoryHead kicker="Where the work happened" title="Your top repos" />
      <div className="w-grid w-grid-2">
        <RankList
          items={data.topRepos.slice(0, 5).map((repo) => ({
            key: repo.repo,
            name: repo.repo,
            value: `${int(repo.sessions)}`,
            share: total > 0 ? repo.sessions / total : 0,
            sub: `sessions · ${formatTokens(repo.tokens)} tokens`,
          }))}
        />
        <article className="w-panel w-reveal" style={stagger(4)}>
          <p className="w-label mb-4">Receipt</p>
          <table className="w-receipt">
            <thead>
              <tr>
                <th>Repo</th>
                <th className="w-r">Time</th>
                <th className="w-r">Spend</th>
              </tr>
            </thead>
            <tbody>
              {data.topRepos.map((repo) => (
                <tr key={repo.repo}>
                  <td className="max-w-[14rem] truncate">{repo.repo}</td>
                  <td className="w-r">{formatDuration(repo.durationMs)}</td>
                  <td className="w-r">{usd(repo.costUsd)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </article>
      </div>
    </>
  );
};

/* ---------------- hours ---------------- */

const HoursStory = ({ data }: { data: SharePayload }) => {
  const rows = data.hourlyBreakdown;
  const peak = rows.reduce((best, row) => (row.tokens > best.tokens ? row : best), rows[0]);
  const persona = codingStatus(peak?.hour ?? 12);
  const lateSessions = rows.filter((row) => row.hour < 6).reduce((sum, row) => sum + row.sessions, 0);
  return (
    <>
      <p className="w-kicker w-reveal" style={stagger(0)}>
        Your coding status
      </p>
      <h2 className="w-display w-display-xl w-halo mt-3">
        <SplitText text={persona.label} fill="accent" />
      </h2>
      <p className="w-muted mt-4 text-lg w-reveal" style={stagger(3)}>
        {persona.line}
      </p>
      <div className="w-grid w-grid-2 mt-8">
        <div className="w-panel w-reveal" style={stagger(4)}>
          <Bars
            data={rows.map((row) => ({
              key: String(row.hour),
              label: formatHourLabel(row.hour),
              value: row.tokens,
              highlight: row.hour === peak?.hour,
              tip: (
                <>
                  <strong>{formatHourLabel(row.hour)}</strong>
                  <div className="w-tip-row">
                    <span>Tokens</span>
                    <span className="w-num">{formatTokens(row.tokens)}</span>
                  </div>
                  <div className="w-tip-row">
                    <span>Sessions</span>
                    <span className="w-num">{int(row.sessions)}</span>
                  </div>
                  <div className="w-tip-row">
                    <span>Spend</span>
                    <span className="w-num">{usd(row.costUsd)}</span>
                  </div>
                </>
              ),
            }))}
          />
        </div>
        <div className="grid gap-3">
          <article className="w-panel w-panel-tight w-reveal" style={stagger(5)}>
            <p className="w-label">Peak hour</p>
            <p className="w-stat-value">{peak ? formatHourLabel(peak.hour) : "—"}</p>
            <p className="w-stat-note">{peak ? `${formatTokens(peak.tokens)} tokens at this hour` : ""}</p>
          </article>
          <article className="w-panel w-panel-tight w-reveal" style={stagger(6)}>
            <p className="w-label">After midnight</p>
            <CountUp value={lateSessions} format={(v) => `${int(v)} sessions`} className="w-stat-value w-stat-value-sm" />
            <p className="w-stat-note">Between midnight and 6am</p>
          </article>
        </div>
      </div>
    </>
  );
};

/* ---------------- outro ---------------- */

export const SummaryCard = ({ data }: { data: SharePayload }) => {
  const copy = heroCopy(data.range);
  const agents = agentRowsFrom(data).slice(0, 3);
  const topModel = [...data.modelBreakdown].sort((a, b) => b.tokens - a.tokens)[0];
  return (
    <article className="w-panel w-reveal-scale" style={{ ...stagger(2), padding: "2rem" }}>
      <div className="flex items-start justify-between gap-4">
        <p className="w-display w-display-md text-white">
          {copy.lines[0]} <span className="w-italic w-accent">{copy.lines[1]}</span>
        </p>
        <p className="w-label whitespace-nowrap pt-2">
          {shortDate(data.dateFrom)} – {shortDate(data.dateTo)}
        </p>
      </div>
      <div className="mt-8 grid grid-cols-2 gap-x-6 gap-y-5">
        {(
          [
            ["Sessions", int(data.totalSessions)],
            ["Tokens", formatTokens(data.totalTokens)],
            ["Spend", usd(data.totalCostUsd)],
            ["Active days", int(data.activeDays)],
          ] as const
        ).map(([label, value]) => (
          <div key={label}>
            <p className="w-label">{label}</p>
            <p className="w-stat-value w-stat-value-sm w-num">{value}</p>
          </div>
        ))}
      </div>
      <div className="mt-8 grid gap-6 sm:grid-cols-2">
        <div>
          <p className="w-label">Top agents</p>
          <ol className="mt-3 space-y-2">
            {agents.map((row, i) => (
              <li key={row.key} className="flex items-center gap-3">
                <span className="w-num w-accent w-6 text-sm">{i + 1}</span>
                <span className="flex-1 truncate text-base font-semibold" style={{ fontStretch: "115%" }}>
                  {row.label}
                </span>
                <span className="w-num text-sm text-[var(--w-text-2)]">{(row.share * 100).toFixed(0)}%</span>
              </li>
            ))}
          </ol>
        </div>
        <div>
          <p className="w-label">Top model</p>
          <p className="mt-3 truncate text-base font-semibold" style={{ fontStretch: "115%" }}>
            {topModel?.model ?? "—"}
          </p>
          <p className="w-label mt-5">Current streak</p>
          <p className="mt-2 text-base font-semibold w-num">
            {int(data.currentStreakDays)} {data.currentStreakDays === 1 ? "day" : "days"}
          </p>
        </div>
      </div>
      <p className="w-label mt-8 text-right">ai-wrapped.com</p>
    </article>
  );
};

const OutroStory = ({ data, outro }: { data: SharePayload; outro?: ReactNode }) => (
  <>
    <p className="w-kicker w-reveal" style={stagger(0)}>
      That's a wrap
    </p>
    <h2 className="w-display w-display-lg mt-3 mb-8">
      <SplitText fill="pearl" text={`Here's your ${periodWord(data.range)} at a glance.`} />
    </h2>
    <div className="w-grid w-grid-2 items-center">
      <SummaryCard data={data} />
      <div className="w-reveal" style={stagger(5)}>
        {outro}
      </div>
    </div>
  </>
);

/* ======================================================================= */

const STORY_BODIES: Record<string, (props: { data: SharePayload; outro?: ReactNode }) => ReactNode> = {
  intro: IntroStory,
  time: TimeStory,
  models: ModelsStory,
  agents: AgentsStory,
  activity: ActivityStory,
  cost: CostStory,
  repos: ReposStory,
  hours: HoursStory,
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

const WrappedStories = ({ data, only, onActive, outro, instant, seen, layerRef }: WrappedStoriesProps) => {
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
            <Body data={data} outro={outro} />
            {data.notes?.stories[def.id as keyof NonNullable<SharePayload["notes"]>["stories"]] ? (
              <StoryNote
                author={data.notes.author}
                text={data.notes.stories[def.id as keyof NonNullable<SharePayload["notes"]>["stories"]] as string}
              />
            ) : null}
          </Story>
        );
      })}
    </>
  );
};

export default WrappedStories;
