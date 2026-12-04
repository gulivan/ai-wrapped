import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { encodeShareData, hideRepoNames } from "@shared/shareData";
import WrappedShell from "../../wrapped/WrappedShell";
import { LogoMark } from "../../wrapped/primitives";
import { IdleBackdrop } from "../../wrapped/scenes";
import { canvasToPreviewJpegBase64, renderSummaryCanvas } from "../../wrapped/shareImage";
import { createShareLink } from "../api";
import { useDashboardData, type DashboardDateRange } from "../hooks/useDashboardData";

const MAX_SHARE_HASH_LENGTH = 60_000;

type ShareAction = "link" | "image";

const SHOW_REPOS_KEY = "aiw-show-repo-names";

interface Toast {
  text: string;
  url?: string;
}

const SHARE_ITEMS: Array<{ action: ShareAction; title: string; desc: string }> = [
  { action: "link", title: "Copy share link", desc: "Anyone with the link can view it" },
  { action: "image", title: "Save image", desc: "A PNG for socials" },
];

const copyText = async (text: string) => {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
};

const download = (blob: Blob, name: string) => {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
};

const open = (url: string) => window.open(url, "_blank", "noopener");

const Dashboard = () => {
  const data = useDashboardData();
  const [busy, setBusy] = useState<ShareAction | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [toast, setToast] = useState<Toast | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const toastTimer = useRef<number>(0);

  // Repository names stay hidden (as codes) unless the user chooses to show them.
  const [showRepos, setShowRepos] = useState(() => {
    try {
      return localStorage.getItem(SHOW_REPOS_KEY) === "1";
    } catch {
      return false;
    }
  });
  const toggleRepos = useCallback(() => {
    setShowRepos((value) => {
      try {
        localStorage.setItem(SHOW_REPOS_KEY, value ? "0" : "1");
      } catch {
        // Not persisted; still toggles for this session.
      }
      return !value;
    });
  }, []);
  const payload = useMemo(
    () => (data.payload ? (showRepos ? data.payload : hideRepoNames(data.payload)) : null),
    [data.payload, showRepos],
  );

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
          const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
          if (!blob) throw new Error("Couldn't make the image.");
          download(blob, `ai-wrapped-${new Date().toISOString().slice(0, 10)}.png`);
          showToast({ text: "Image saved to your downloads" });
          return;
        }

        const shared = payload;
        const encoded = encodeShareData(shared);

        let image: string | undefined;
        try {
          image = canvasToPreviewJpegBase64(await renderSummaryCanvas(shared));
        } catch {
          image = undefined;
        }
        const created = await createShareLink(encoded, image);
        let url: string;
        if ("url" in created) {
          url = created.url;
        } else {
          if (encoded.length > MAX_SHARE_HASH_LENGTH) throw new Error(created.error);
          url = `https://ai-wrapped.com/share#${encoded}`;
        }
        showToast({ text: (await copyText(url)) ? "Link copied" : "Your link is ready", url });
      } catch (caught) {
        console.error("Share failed", caught);
        showToast({ text: caught instanceof Error ? caught.message : "Something went wrong. Try again." });
      } finally {
        setBusy(null);
      }
    },
    [busy, payload, showToast],
  );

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
            {payload && payload.topRepos.length > 0 ? (
              <button type="button" role="menuitemcheckbox" aria-checked={showRepos} onClick={toggleRepos}>
                <span className="w-menu-title">{showRepos ? "Hide repo names" : "Show repo names"}</span>
                <span className="w-menu-desc">{showRepos ? "Names are visible to anyone with the link" : "Shown as codes for now"}</span>
              </button>
            ) : null}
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
      <div className="grid grid-cols-2 gap-3">
        <button type="button" className="w-pill justify-center" disabled={busy !== null || !payload?.topRepos.length} onClick={toggleRepos}>
          {showRepos ? "Hide repos" : "Show repos"}
        </button>
        <button type="button" className="w-pill justify-center" disabled={busy !== null} onClick={() => void runShare("image")}>
          Save image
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
        <IdleBackdrop />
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
      <WrappedShell
        key={data.selectedRange}
        data={payload}
        actions={actions}
        outro={outro}
        repos={{ shown: showRepos, onToggle: toggleRepos }}
      />
      {toastNode}
    </>
  );
};

export default Dashboard;
