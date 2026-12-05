// One-file wrapped: the offline template (built with everything inlined,
// served as /wrapped.html) with the data dropped in.

export const DATA_MARKER = "<!--aiw-data-->";

/** Safe inside <script type="application/json">: no "</script>" or "<!--" can close it. */
export const embedJson = (value: unknown): string =>
  JSON.stringify(value).replace(/</g, "\\u003c").replace(/>/g, "\\u003e").replace(/&/g, "\\u0026").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");

export const fillTemplate = (template: string, data: unknown): string => {
  if (!template.includes(DATA_MARKER)) throw new Error("template has no data marker");
  return template.replace(DATA_MARKER, () => `<script type="application/json" id="aiw-data">${embedJson(data)}</script>`);
};

let template: Promise<string> | null = null;

/** The standalone HTML with `data` (input JSON, or { payload } from a share). */
export const standaloneHtml = async (data: unknown): Promise<string> => {
  template ??= fetch("/wrapped.html").then((response) => {
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return response.text();
  });
  return fillTemplate(await template, data);
};
