// /import: paste, upload or open (via #d= / #z= / #json= links) the JSON an
// assistant wrote, preview the real wrapped, then publish on request or
// download it as one HTML file. Nothing leaves the browser until "Publish".

import { useCallback, useEffect, useRef, useState } from "react";
import { decodeShareData, encodeShareData, type SharePayload } from "@shared/shareData";
import { convertInput, readImportFragment } from "@shared/wrappedInput";
import WrappedShell from "../../wrapped/WrappedShell";
import { LogoMark } from "../../wrapped/primitives";
import { IdleBackdrop } from "../../wrapped/scenes";
import { browserLocale, resolveLocale, setLocale, t } from "../../wrapped/i18n";
import { standaloneHtml } from "./standalone";

type Published = { id: string; url: string; deleteToken?: string; expiresAt?: string | null };

type View =
  | { kind: "edit"; error?: string; warnings?: string[] }
  | { kind: "preview"; payload: SharePayload; input: unknown; warnings: string[] };

const EXAMPLE_URL = "/examples/chatgpt-partial.json";
const TOKENS_KEY = "aiw-delete-tokens";

const rememberToken = (id: string, token: string) => {
  try {
    const all = JSON.parse(localStorage.getItem(TOKENS_KEY) ?? "{}") as Record<string, string>;
    all[id] = token;
    localStorage.setItem(TOKENS_KEY, JSON.stringify(all));
  } catch {
    // Not kept; the link can still be deleted from this page while it's open.
  }
};

const download = (name: string, text: string, type: string) => {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};

const ImportPage = () => {
  const [text, setText] = useState("");
  const [view, setView] = useState<View>({ kind: "edit" });
  const [confirming, setConfirming] = useState(false);
  const [keepDays, setKeepDays] = useState<0 | 30 | 7>(0);
  const [busy, setBusy] = useState(false);
  const [published, setPublished] = useState<Published | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const load = useCallback((input: unknown) => {
    // Already a share payload (lz link)? Show it as is.
    const result = convertInput(input);
    if (!result.payload) {
      setView({ kind: "edit", error: result.errors.join(" "), warnings: result.warnings });
      return;
    }
    setPublished(null);
    setView({ kind: "preview", payload: result.payload, input, warnings: result.warnings });
  }, []);

  const loadText = useCallback(
    (raw: string) => {
      try {
        load(JSON.parse(raw) as unknown);
      } catch (error) {
        setView({ kind: "edit", error: t("import.invalidJson", { error: error instanceof Error ? error.message : "" }) });
      }
    },
    [load],
  );

  // Links: /import#d=… / #z=… / #json=… (assistant-made), or a share payload.
  useEffect(() => {
    const fromHash = async () => {
      const hash = window.location.hash;
      if (!hash || hash === "#") return;
      const read = await readImportFragment(hash);
      if (read && "input" in read) {
        setText(JSON.stringify(read.input, null, 2));
        load(read.input);
        return;
      }
      if (read && "error" in read) {
        setView({ kind: "edit", error: read.error });
        return;
      }
      const payload = decodeShareData(hash);
      if (payload) setView({ kind: "preview", payload, input: null, warnings: [] });
    };
    void fromHash();
    window.addEventListener("hashchange", fromHash);
    return () => window.removeEventListener("hashchange", fromHash);
  }, [load]);

  const publish = async () => {
    if (view.kind !== "preview") return;
    setBusy(true);
    try {
      const response = await fetch("/api/share", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ payload: encodeShareData(view.payload), ...(keepDays ? { expiresInDays: keepDays } : {}) }),
      });
      const body = (await response.json().catch(() => ({}))) as Published & { error?: string };
      if (!response.ok || !body.url) throw new Error(body.error ?? `HTTP ${response.status}`);
      if (body.deleteToken) rememberToken(body.id, body.deleteToken);
      setPublished(body);
      setConfirming(false);
    } catch (error) {
      setNotice(t("import.failed", { error: error instanceof Error ? error.message : "" }));
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!published?.deleteToken) return;
    setBusy(true);
    try {
      const response = await fetch(`/api/share/${published.id}`, { method: "DELETE", headers: { "x-delete-token": published.deleteToken } });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      setPublished(null);
      setNotice(t("import.deleted"));
    } catch (error) {
      setNotice(t("import.failed", { error: error instanceof Error ? error.message : "" }));
    } finally {
      setBusy(false);
    }
  };

  const saveHtml = async () => {
    if (view.kind !== "preview") return;
    try {
      download("ai-wrapped.html", await standaloneHtml(view.input ?? { payload: encodeShareData(view.payload) }), "text/html");
    } catch {
      setNotice(t("import.failed", { error: "HTML" }));
    }
  };

  setLocale(view.kind === "preview" ? resolveLocale(view.payload.notes?.lang) : browserLocale());

  if (view.kind === "edit") {
    return (
      <>
        <IdleBackdrop />
        <main className="w-page mx-auto flex min-h-screen max-w-3xl flex-col gap-5 px-5 py-10">
          <a href="/" className="flex items-center gap-3" aria-label="AI Wrapped">
            <LogoMark className="h-10 w-10" />
          </a>
          <h1 className="w-display w-display-md">{t("import.title")}</h1>
          <p className="w-muted">{t("import.text")}</p>
          <textarea
            className="w-import-text"
            value={text}
            spellCheck={false}
            placeholder='{ "aiw": 1, "usage": { "conversations": 120 }, "topics": [{ "name": "…" }] }'
            onChange={(event) => setText(event.target.value)}
            aria-label={t("import.title")}
          />
          {view.error ? <p className="w-import-error" role="alert">{view.error}</p> : null}
          {view.warnings && view.warnings.length > 0 ? (
            <ul className="w-import-warnings">
              {view.warnings.map((warning) => (
                <li key={warning}>{warning}</li>
              ))}
            </ul>
          ) : null}
          <div className="flex flex-wrap gap-3">
            <button type="button" className="w-pill w-pill-solid" disabled={!text.trim()} onClick={() => loadText(text)}>
              {t("import.preview")}
            </button>
            <button type="button" className="w-pill" onClick={() => fileRef.current?.click()}>
              {t("import.upload")}
            </button>
            <button
              type="button"
              className="w-pill"
              onClick={async () => {
                const example = await (await fetch(EXAMPLE_URL)).text();
                setText(example);
              }}
            >
              {t("import.example")}
            </button>
            <input
              ref={fileRef}
              type="file"
              accept="application/json,.json"
              hidden
              onChange={async (event) => {
                const file = event.target.files?.[0];
                if (!file) return;
                const content = await file.text();
                setText(content);
                loadText(content);
                event.target.value = "";
              }}
            />
          </div>
          <p className="w-label">
            <a href="/agents.md">agents.md</a> · <a href="/schema.json">schema.json</a>
          </p>
        </main>
      </>
    );
  }

  return (
    <>
      <WrappedShell
        data={view.payload}
        logoHref="/"
        actions={
          <>
            <button type="button" className="w-pill" onClick={() => setView({ kind: "edit", warnings: view.warnings })}>
              {t("import.edit")}
            </button>
            <button type="button" className="w-pill w-pill-solid" onClick={() => (published ? setNotice(published.url) : setConfirming(true))}>
              {t("import.publish")}
            </button>
          </>
        }
        outro={
          <div className="flex flex-col gap-4">
            <p className="w-display w-display-sm">{published ? t("import.published") : t("import.publish")}</p>
            {published ? (
              <>
                <a className="w-import-link" href={published.url} target="_blank" rel="noreferrer">
                  {published.url}
                </a>
                <div className="flex flex-wrap gap-3">
                  <button type="button" className="w-pill w-pill-solid" onClick={() => void navigator.clipboard?.writeText(published.url).then(() => setNotice(t("import.copied")))}>
                    {t("import.copy")}
                  </button>
                  {published.deleteToken ? (
                    <button type="button" className="w-pill" disabled={busy} onClick={() => void remove()}>
                      {t("import.delete")}
                    </button>
                  ) : null}
                </div>
              </>
            ) : (
              <>
                <p className="w-muted">{t("import.outroText")}</p>
                <button type="button" className="w-pill w-pill-solid h-12 justify-center" onClick={() => setConfirming(true)}>
                  {t("import.publish")}
                </button>
              </>
            )}
            <button type="button" className="w-pill h-12 justify-center" onClick={() => void saveHtml()}>
              {t("import.download")}
            </button>
          </div>
        }
      />
      {confirming ? (
        <div className="w-dialog-backdrop" role="presentation" onClick={() => !busy && setConfirming(false)}>
          <div className="w-dialog" role="dialog" aria-modal="true" aria-labelledby="aiw-publish-title" onClick={(event) => event.stopPropagation()}>
            <h2 id="aiw-publish-title" className="w-display w-display-sm">
              {t("import.confirmTitle")}
            </h2>
            <p className="w-muted mt-3">{t("import.confirmText")}</p>
            <label className="w-label mt-5 block">
              {t("import.keep")}
              <select className="w-import-select mt-2" value={keepDays} onChange={(event) => setKeepDays(Number(event.target.value) as 0 | 30 | 7)}>
                <option value={0}>{t("import.keepForever")}</option>
                <option value={30}>{t("import.keep30")}</option>
                <option value={7}>{t("import.keep7")}</option>
              </select>
            </label>
            <div className="mt-6 flex flex-wrap justify-end gap-3">
              <button type="button" className="w-pill" disabled={busy} onClick={() => setConfirming(false)}>
                {t("import.cancel")}
              </button>
              <button type="button" className="w-pill w-pill-solid" disabled={busy} onClick={() => void publish()}>
                {busy ? t("import.publishing") : t("import.publish")}
              </button>
            </div>
          </div>
        </div>
      ) : null}
      {notice ? (
        <div className="w-toast" role="status" onClick={() => setNotice(null)}>
          {notice.startsWith("http") ? <a href={notice}>{notice}</a> : notice}
        </div>
      ) : null}
    </>
  );
};

export default ImportPage;
