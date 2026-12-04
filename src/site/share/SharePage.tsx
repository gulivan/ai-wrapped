import { useEffect, useState } from "react";
import {
  decodeShareData,
  decodeShareSummaryData,
  type SharePayload,
  type ShareSummaryPayload,
} from "@shared/shareData";
import WrappedShell from "../../wrapped/WrappedShell";
import { LogoMark } from "../../wrapped/primitives";
import { IdleBackdrop } from "../../wrapped/scenes";
import { browserLocale, resolveLocale, setLocale, t } from "../../wrapped/i18n";

declare global {
  interface Window {
    /** Injected by the share server for /s/:id pages so the page renders without a second request. */
    __AIW_SHARE__?: { payload: string };
  }
}

type View =
  | { kind: "loading" }
  | { kind: "missing" }
  | { kind: "full"; payload: SharePayload; only?: string[] };

const SUMMARY_STORIES = ["intro", "outro"];

/** Old summary links only carry totals; show them as a short two-story wrapped. */
const fromSummary = (summary: ShareSummaryPayload): SharePayload => ({
  v: 1,
  range: summary.range,
  dateFrom: summary.dateFrom,
  dateTo: summary.dateTo,
  totalSessions: summary.totalSessions,
  totalCostUsd: summary.totalCostUsd,
  totalTokens: summary.totalTokens,
  totalToolCalls: summary.totalToolCalls,
  totalDurationMs: 0,
  averageSessionDurationMs: 0,
  longestSessionEstimateMs: 0,
  currentStreakDays: summary.longestStreakDays,
  currentStreakStartDate: null,
  activeDays: summary.activeDays,
  dateSpanDays: summary.dateSpanDays,
  modelBreakdown: [],
  agentBreakdown: summary.topAgents.map((agent) => ({
    source: agent.source,
    label: agent.label,
    tokens: agent.tokens,
    sessions: 0,
    costUsd: 0,
  })),
  timeline: [],
  dailyAgentTokensByDate: {},
  dailyAgentCostsByDate: {},
  dailyModelCostsByDate: {},
  dailyAverageCostUsd: 0,
  mostExpensiveDay: null,
  topRepos: [],
  hourlyBreakdown: [],
  weekendSessionPercent: 0,
  busiestDayOfWeek: "",
  busiestSingleDay: null,
});

const readLocal = (): View | null => {
  const inline = window.__AIW_SHARE__?.payload;
  if (inline) {
    const payload = decodeShareData(inline);
    return payload ? { kind: "full", payload } : { kind: "missing" };
  }
  const fromHash = decodeShareData(window.location.hash);
  if (fromHash) return { kind: "full", payload: fromHash };
  const summary = new URLSearchParams(window.location.search).get("share_summary");
  if (summary) {
    const decoded = decodeShareSummaryData(summary);
    if (decoded) return { kind: "full", payload: fromSummary(decoded), only: SUMMARY_STORIES };
  }
  return null;
};

const shortId = (): string | null => window.location.pathname.match(/^\/s\/([A-Za-z0-9_-]{4,32})\/?$/)?.[1] ?? null;

const SharePage = () => {
  const [view, setView] = useState<View>(() => readLocal() ?? (shortId() ? { kind: "loading" } : { kind: "missing" }));

  useEffect(() => {
    if (view.kind !== "loading") return;
    const id = shortId();
    if (!id) return;
    const controller = new AbortController();
    fetch(`/api/share/${id}`, { signal: controller.signal })
      .then((response) => (response.ok ? (response.json() as Promise<{ payload?: string }>) : null))
      .then((body) => {
        const payload = body?.payload ? decodeShareData(body.payload) : null;
        setView(payload ? { kind: "full", payload } : { kind: "missing" });
      })
      .catch(() => {
        if (!controller.signal.aborted) setView({ kind: "missing" });
      });
    return () => controller.abort();
  }, [view.kind]);

  useEffect(() => {
    const onChange = () => {
      const next = readLocal();
      if (next) setView(next);
    };
    window.addEventListener("hashchange", onChange);
    return () => window.removeEventListener("hashchange", onChange);
  }, []);

  // PDF export opens the page with ?download=pdf
  useEffect(() => {
    if (view.kind !== "full") return;
    if (new URLSearchParams(window.location.search).get("download") !== "pdf") return;
    const timer = window.setTimeout(() => window.print(), 600);
    return () => window.clearTimeout(timer);
  }, [view.kind]);

  const printing = new URLSearchParams(window.location.search).get("download") === "pdf";

  setLocale(view.kind === "full" ? resolveLocale(view.payload.notes?.lang) : browserLocale());

  if (view.kind !== "full") {
    return (
      <>
        <IdleBackdrop />
        <main className="w-page flex min-h-screen flex-col items-center justify-center gap-6 px-6 text-center">
          <LogoMark className="h-14 w-14" />
          <h1 className="w-display w-display-md">
            {view.kind === "loading" ? t("share.loading") : t("share.missing")}
          </h1>
          {view.kind === "missing" ? (
            <>
              <p className="w-muted max-w-md">{t("share.missingText")}</p>
              <a className="w-pill w-pill-solid" href="/">
                {t("share.makeOwn")}
              </a>
            </>
          ) : null}
        </main>
      </>
    );
  }

  return (
    <WrappedShell
      data={view.payload}
      only={view.only}
      instant={printing}
      logoHref="/"
      actions={
        <a className="w-pill w-pill-solid" href="/">
          {t("share.getYours")}
        </a>
      }
      outro={
        <div className="flex flex-col gap-4">
          <p className="w-display w-display-sm">{t("share.outroTitle")}</p>
          <p className="w-muted">{t("share.outroText")}</p>
          <div className="mt-2 rounded-[18px] border border-[var(--w-line-strong)] bg-[rgba(12,11,16,0.7)] px-4 py-3 font-mono text-sm">
            <span className="text-[var(--w-text-3)]">$ </span>npx ai-wrapped@latest
          </div>
          <a className="w-pill w-pill-solid h-12 justify-center" href="/">
            {t("share.getApp")}
          </a>
        </div>
      }
    />
  );
};

export default SharePage;
