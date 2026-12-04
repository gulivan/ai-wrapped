import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { encodeShareData, type SharePayload } from "@shared/shareData";
import WrappedShell from "../../wrapped/WrappedShell";
import { LogoMark, ShaderBackdrop } from "../../wrapped/primitives";
import { canvasToPngBase64, canvasToPreviewJpegBase64, renderSummaryCanvas } from "../../wrapped/shareImage";
import { useRPC } from "../hooks/useRPC";
import { useDashboardData, type DashboardDateRange } from "../hooks/useDashboardData";

const MAX_SHARE_HASH_LENGTH = 60_000;

type ShareAction = "link" | "link-no-repos" | "image" | "pdf";

interface Toast {
  text: string;
  url?: string;
}

const SHARE_ITEMS: Array<{ action: ShareAction; title: string; desc: string }> = [
  { action: "link", title: "Copy share link", desc: "Anyone with the link can view it" },
  { action: "link-no-repos", title: "Copy link without repos", desc: "Hides repository names" },
  { action: "image", title: "Save image", desc: "PNG in your Downloads folder" },
  { action: "pdf", title: "Save PDF", desc: "Every story, in your Downloads folder" },
];

const Dashboard = () => {
  const rpc = useRPC();
  const data = useDashboardData();
  const [busy, setBusy] = useState<ShareAction | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [toast, setToast] = useState<Toast | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const toastTimer = useRef<number>(0);

  const payload = useMemo<SharePayload | null>(() => {
    if (!data.summary) return null;
    const { totals } = data;
    return {
      v: 1,
      range: data.selectedRange,
      dateFrom: data.dateFrom,
      dateTo: data.dateTo,
      totalSessions: totals.totalSessions,
      totalCostUsd: totals.totalCostUsd,
      totalTokens: totals.totalTokens,
      totalToolCalls: data.summary.totals.toolCalls,
      totalDurationMs: totals.totalDurationMs,
      averageSessionDurationMs: totals.averageSessionDurationMs,
      longestSessionEstimateMs: totals.longestSessionEstimateMs,
      currentStreakDays: totals.currentStreakDays,
      currentStreakStartDate: totals.currentStreakStartDate,
      activeDays: totals.activeDays,
      dateSpanDays: totals.dateSpanDays,
      modelBreakdown: data.modelBreakdown,
      agentBreakdown: data.agentBreakdown,
      timeline: data.timeline,
      dailyAgentTokensByDate: data.dailyAgentTokensByDate,
      dailyAgentCostsByDate: data.dailyAgentCostsByDate,
      dailyModelCostsByDate: data.dailyModelCostsByDate,
      dailyAverageCostUsd: totals.dailyAverageCostUsd,
      mostExpensiveDay: totals.mostExpensiveDay,
      topRepos: data.topRepos,
      hourlyBreakdown: data.hourlyBreakdown,
      weekendSessionPercent: data.weekendSessionPercent,
      busiestDayOfWeek: data.busiestDayOfWeek,
      busiestSingleDay: data.busiestSingleDay,
    };
  }, [data]);

  const showToast = useCallback((next: Toast) => {
    window.clearTimeout(toastTimer.current);
    setToast(next);
    toastTimer.current = window.setTimeout(() => setToast(null), 7000);
  }, []);

  useEffect(() => {
    if (!menuOpen) return;
    const onDown = (event: MouseEvent) => {
      if (event.target instanceof Node && menuRef.current?.contains(event.target)) return;
      setMenuOpen(false);
    };
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && setMenuOpen(false);
    document.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [menuOpen]);

  const runShare = useCallback(
    async (action: ShareAction) => {
      if (!payload || busy) return;
      setMenuOpen(false);
      setBusy(action);
      try {
        if (action === "image") {
          const canvas = await renderSummaryCanvas(payload);
          const saved = await rpc.request.saveShareImage({ pngBase64: canvasToPngBase64(canvas) });
          showToast({ text: `Image saved to ${saved.path}` });
          return;
        }

        const shared = action === "link-no-repos" ? { ...payload, topRepos: [] } : payload;
        const encoded = encodeShareData(shared);

        if (action === "pdf") {
          if (encoded.length > MAX_SHARE_HASH_LENGTH) throw new Error("This range has too much data for a PDF.");
          const exported = await rpc.request.exportFullSharePdf({ url: `https://ai-wrapped.com/share#${encoded}` });
          showToast({ text: `PDF saved to ${exported.path}` });
          return;
        }

        let image: string | undefined;
        try {
          image = canvasToPreviewJpegBase64(await renderSummaryCanvas(shared));
        } catch {
          image = undefined;
        }
        const created = await rpc.request.createShareLink({ payload: encoded, imageJpegBase64: image });
        let url: string;
        if ("url" in created) {
          url = created.url;
        } else {
          if (encoded.length > MAX_SHARE_HASH_LENGTH) throw new Error(created.error);
          url = `https://ai-wrapped.com/share#${encoded}`;
        }
        await rpc.request.copyText({ text: url });
        showToast({ text: "Link copied", url });
      } catch (caught) {
        console.error("Share failed", caught);
        showToast({ text: caught instanceof Error ? caught.message : "Something went wrong. Try again." });
      } finally {
        setBusy(null);
      }
    },
    [busy, payload, rpc, showToast],
  );

  const open = (url: string) => rpc.send.openExternal({ url });

  const actions: ReactNode = (
    <>
      {data.isScanning ? (
        <span className="hidden items-center gap-2 px-2 text-xs text-[var(--w-text-2)] sm:inline-flex" title="Looking for new sessions">
          <span className="w-dot" />
          Updating
        </span>
      ) : null}
      <select
        className="w-select"
        aria-label="Range"
        value={data.selectedRange}
        onChange={(event) => {
          const next = event.target.value as DashboardDateRange;
          if (data.rangeOptions.some((option) => option.value === next)) data.setSelectedRange(next);
        }}
      >
        {data.rangeOptions.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
      <div ref={menuRef} className="relative">
        <button
          type="button"
          className="w-pill w-pill-solid"
          disabled={!payload || busy !== null}
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          onClick={() => setMenuOpen((value) => !value)}
        >
          {busy ? "Preparing…" : "Share"}
        </button>
        {menuOpen ? (
          <div className="w-menu" role="menu">
            {SHARE_ITEMS.map((item) => (
              <button key={item.action} type="button" role="menuitem" onClick={() => void runShare(item.action)}>
                <span className="w-menu-title">{item.title}</span>
                <span className="w-menu-desc">{item.desc}</span>
              </button>
            ))}
          </div>
        ) : null}
      </div>
    </>
  );

  const outro = (
    <div className="flex flex-col gap-3">
      <button type="button" className="w-pill w-pill-solid h-14 justify-center text-base" disabled={busy !== null} onClick={() => void runShare("link")}>
        {busy === "link" ? "Creating link…" : "Copy share link"}
      </button>
      <div className="grid grid-cols-3 gap-3">
        <button type="button" className="w-pill justify-center" disabled={busy !== null} onClick={() => void runShare("link-no-repos")}>
          No repos
        </button>
        <button type="button" className="w-pill justify-center" disabled={busy !== null} onClick={() => void runShare("image")}>
          Image
        </button>
        <button type="button" className="w-pill justify-center" disabled={busy !== null} onClick={() => void runShare("pdf")}>
          PDF
        </button>
      </div>
      <div className="mt-4 flex gap-3 text-sm text-[var(--w-text-2)]">
        <button type="button" className="w-pill" onClick={() => open("https://github.com/gulivan/ai-wrapped")}>
          GitHub
        </button>
        <button type="button" className="w-pill" onClick={() => open("https://x.com/gulivan_dev")}>
          Follow on X
        </button>
      </div>
    </div>
  );

  const toastNode = toast ? (
    <div className="w-toast" role="status">
      <span className="min-w-0">{toast.text}</span>
      {toast.url ? (
        <button type="button" className="w-pill" onClick={() => open(toast.url as string)}>
          Open
        </button>
      ) : null}
    </div>
  ) : null;

  if (!payload) {
    return (
      <>
        <ShaderBackdrop theme="prism" />
        <main className="w-page flex min-h-screen flex-col items-center justify-center gap-6 px-6 text-center">
          <LogoMark className="h-14 w-14" />
          <h1 className="w-display w-display-md">{data.error ? "Couldn't load your stats" : "Wrapping up your year…"}</h1>
          <p className="w-muted max-w-md">
            {data.error ? data.error : "Reading your agent sessions. The first run can take a minute."}
          </p>
          {data.error ? (
            <button type="button" className="w-pill w-pill-solid" onClick={() => void data.refresh()}>
              Try again
            </button>
          ) : null}
        </main>
      </>
    );
  }

  return (
    <>
      <WrappedShell key={data.selectedRange} data={payload} actions={actions} outro={outro} />
      {toastNode}
    </>
  );
};

export default Dashboard;
