import "./site.css";
import { THEMES } from "../wrapped/palettes";

/* Hero background: the same Strands as the first story, loaded after first paint. */
const backdrop = document.getElementById("hero-backdrop");
const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
if (backdrop) {
  backdrop.style.setProperty("--w-fallback", THEMES.prism.fallback);
  void (async () => {
    const [{ createElement }, { createRoot }, { default: Strands }] = await Promise.all([
      import("react"),
      import("react-dom/client"),
      import("../wrapped/rb/Strands"),
    ]);
    const host = document.createElement("div");
    host.className = "absolute inset-0";
    backdrop.appendChild(host);
    const t = THEMES.prism;
    createRoot(host).render(
      createElement(Strands, { colors: [t.hex[0], t.hex[1], t.accent, t.hex[3], t.hex[2]], speed: reduced ? 0 : 0.75 }),
    );
    backdrop.dataset.ready = "true";
    // Sections in between are opaque; take the background out of layout (which
    // pauses it) while no see-through section is on screen.
    const windows = document.querySelectorAll("[data-shader]");
    if (windows.length > 0 && "IntersectionObserver" in window) {
      const onScreen = new Set<Element>();
      const io = new IntersectionObserver((entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) onScreen.add(entry.target);
          else onScreen.delete(entry.target);
        }
        host.style.display = onScreen.size === 0 ? "none" : "";
      });
      windows.forEach((node) => io.observe(node));
    }
  })();
}

/* Reveal sections as they scroll in. */
const sections = document.querySelectorAll<HTMLElement>("[data-reveal]");
if ("IntersectionObserver" in window) {
  const io = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) {
          (entry.target as HTMLElement).dataset.seen = "true";
          io.unobserve(entry.target);
        }
      }
    },
    { threshold: 0.01, rootMargin: "0px 0px -12% 0px" },
  );
  sections.forEach((section) => io.observe(section));
} else {
  sections.forEach((section) => (section.dataset.seen = "true"));
}

/* Install command tabs + copy. */
const cmd = document.getElementById("cmd");
document.querySelectorAll<HTMLButtonElement>("[data-pkg]").forEach((button) => {
  button.addEventListener("click", () => {
    document.querySelectorAll("[data-pkg]").forEach((b) => b.setAttribute("aria-pressed", "false"));
    button.setAttribute("aria-pressed", "true");
    if (cmd) cmd.textContent = button.dataset.pkg ?? "";
  });
});
const copyButton = (buttonId: string, textId: string, labelId: string, event: string) => {
  const label = document.getElementById(labelId);
  document.getElementById(buttonId)?.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(document.getElementById(textId)?.textContent ?? "");
      if (label) label.textContent = "Copied";
    } catch {
      if (label) label.textContent = "Select it";
    }
    window.setTimeout(() => label && (label.textContent = "Copy"), 1800);
    (window as { umami?: { track: (name: string) => void } }).umami?.track(event);
  });
};
copyButton("copy", "cmd", "copy-label", "copy-install");
copyButton("copy-prompt", "agent-prompt", "copy-prompt-label", "copy-agent-prompt");

/* Mini heatmap and hour bars on the story cards (deterministic pseudo data). */
let s = 7;
const rand = () => ((s = (s * 16807) % 2147483647) / 2147483647);
const heat = document.getElementById("mini-heat");
if (heat) {
  const frag = document.createDocumentFragment();
  for (let i = 0; i < 7 * 20; i += 1) {
    const cell = document.createElement("i");
    const r = rand();
    if (r > 0.22) {
      cell.dataset.on = "";
      cell.style.setProperty("--v", (0.25 + 0.75 * r * r).toFixed(2));
    }
    cell.style.setProperty("--d", String(Math.floor(i / 7)));
    frag.appendChild(cell);
  }
  heat.appendChild(frag);
}
const bars = document.getElementById("mini-bars");
if (bars) {
  const shape = [5, 3, 2, 1, 1, 1, 1, 2, 3, 4, 5, 5, 4, 5, 6, 6, 5, 6, 7, 8, 9, 10, 9, 7];
  shape.forEach((v, i) => {
    const bar = document.createElement("div");
    bar.className = "w-grow-y flex-1 rounded-t-[3px]";
    bar.style.height = `${v * 10}%`;
    bar.style.setProperty("--i", String(i));
    bar.style.background = i === 21 ? "var(--w-accent)" : "color-mix(in srgb, var(--w-accent) 40%, transparent)";
    bars.appendChild(bar);
  });
}

/* Count-up for numbers marked with data-count. */
document.querySelectorAll<HTMLElement>("[data-count]").forEach((node) => {
  const target = Number(node.dataset.count);
  const section = node.closest<HTMLElement>("[data-reveal]");
  if (!section || !Number.isFinite(target)) return;
  const run = () => {
    const start = performance.now();
    const tick = (now: number) => {
      const p = Math.min(1, (now - start) / 1600);
      node.textContent = String(Math.round(target * (1 - (1 - p) ** 4)));
      if (p < 1) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  };
  new MutationObserver((_, observer) => {
    if (section.dataset.seen === "true") {
      observer.disconnect();
      run();
    }
  }).observe(section, { attributes: true, attributeFilter: ["data-seen"] });
});
