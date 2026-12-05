// Offline wrapped: one HTML file with everything inlined (code, styles, font;
// music is synthesized). The data sits in <script id="aiw-data">: assistant
// input JSON, or { "payload": "<share payload>" }. Works from file://.

import { createRoot } from "react-dom/client";
import "./standalone.css";
import { decodeShareData, encodeShareData, type SharePayload } from "@shared/shareData";
import { compressedImportLink, convertInput } from "@shared/wrappedInput";
import WrappedShell from "../wrapped/WrappedShell";
import { LogoMark } from "../wrapped/primitives";
import "../wrapped/i18n/locales";
import { browserLocale, resolveLocale, setLocale, t } from "../wrapped/i18n";

const SITE = "https://ai-wrapped.com";

const read = (): { payload: SharePayload; input: unknown } | { error: string } => {
  const node = document.getElementById("aiw-data");
  if (!node?.textContent) return { error: t("standalone.empty") };
  let data: unknown;
  try {
    data = JSON.parse(node.textContent);
  } catch {
    return { error: t("standalone.empty") };
  }
  if (data && typeof data === "object" && typeof (data as { payload?: unknown }).payload === "string") {
    const payload = decodeShareData((data as { payload: string }).payload);
    return payload ? { payload, input: null } : { error: t("standalone.empty") };
  }
  const result = convertInput(data);
  return result.payload ? { payload: result.payload, input: data } : { error: result.errors.join(" ") };
};

const loaded = read();
setLocale("payload" in loaded ? resolveLocale(loaded.payload.notes?.lang) : browserLocale());

/** Publishing happens on the site, after the user opens it and confirms there. */
const openOnSite = async () => {
  if (!("payload" in loaded)) return;
  const url = loaded.input ? await compressedImportLink(loaded.input, SITE) : `${SITE}/import#${encodeShareData(loaded.payload)}`;
  window.open(url, "_blank", "noopener");
};

const App = () =>
  "payload" in loaded ? (
    <WrappedShell
      data={loaded.payload}
      outro={
        <div className="flex flex-col gap-4">
          <p className="w-display w-display-sm">{t("standalone.outroTitle")}</p>
          <p className="w-muted">{t("standalone.outroText")}</p>
          <button type="button" className="w-pill w-pill-solid h-12 justify-center" onClick={() => void openOnSite()}>
            {t("standalone.openOnSite")}
          </button>
        </div>
      }
    />
  ) : (
    <main className="w-page flex min-h-screen flex-col items-center justify-center gap-5 px-6 text-center">
      <LogoMark className="h-14 w-14" />
      <h1 className="w-display w-display-md">{t("share.missing")}</h1>
      <p className="w-muted max-w-md">{loaded.error}</p>
    </main>
  );

const container = document.getElementById("root");
if (container) createRoot(container).render(<App />);
