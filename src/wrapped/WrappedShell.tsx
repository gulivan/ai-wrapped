import { useCallback, useMemo, useRef, useState, type ReactNode } from "react";
import type { SharePayload } from "@shared/shareData";
import WrappedStories, { storyDefs } from "./WrappedStories";
import { LogoMark, ShaderBackdrop } from "./primitives";
import { seedFromString } from "./shader";

interface WrappedShellProps {
  data: SharePayload;
  /** Controls on the right side of the top bar. */
  actions?: ReactNode;
  /** Content for the final story. */
  outro?: ReactNode;
  only?: string[];
  instant?: boolean;
  logoHref?: string;
  onLogoClick?: (event: React.MouseEvent) => void;
}

/** Fixed shader backdrop + top bar with story progress + the story stack. */
const WrappedShell = ({ data, actions, outro, only, instant, logoHref, onLogoClick }: WrappedShellProps) => {
  const defs = useMemo(() => storyDefs(data, only), [data, only]);
  const [active, setActive] = useState(0);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  // Every wrapped gets its own field, like a fingerprint.
  const seed = useMemo(
    () => seedFromString(`${data.dateFrom}:${data.dateTo}:${Math.round(data.totalTokens)}`),
    [data.dateFrom, data.dateTo, data.totalTokens],
  );

  const onActive = useCallback((index: number) => setActive(index), []);

  const jump = (index: number) => {
    const node = scrollRef.current?.querySelector<HTMLElement>(`[data-story-index="${index}"]`);
    node?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const theme = defs[Math.min(active, defs.length - 1)]?.theme ?? "prism";

  return (
    <>
      <ShaderBackdrop theme={theme} seed={seed} pulseKey={active} />
      <header className="w-topbar">
        <div className="w-topbar-inner">
          <a
            className="w-logo"
            href={logoHref ?? "#intro"}
            onClick={(event) => {
              if (onLogoClick) {
                onLogoClick(event);
                return;
              }
              if (!logoHref) {
                event.preventDefault();
                jump(0);
              }
            }}
          >
            <LogoMark />
            <span>AI Wrapped</span>
          </a>
          <div className="flex min-w-0 items-center gap-2">{actions}</div>
        </div>
        <nav className="w-progress" aria-label="Stories">
          {defs.map((def, i) => (
            <button
              key={def.id}
              type="button"
              title={def.label}
              aria-label={def.label}
              aria-current={i === active ? "step" : undefined}
              data-state={i < active ? "done" : i === active ? "active" : "todo"}
              onClick={() => jump(i)}
            >
              <span />
            </button>
          ))}
        </nav>
      </header>
      <div ref={scrollRef} className="w-scroll">
        <WrappedStories data={data} only={only} onActive={onActive} outro={outro} instant={instant} />
      </div>
    </>
  );
};

export default WrappedShell;
