import { useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { t } from "./i18n";
import { useStorySeen } from "./primitives";

/* ---------------- donut ---------------- */

export interface DonutSlice {
  key: string;
  value: number;
  color: string;
}

interface DonutProps {
  slices: DonutSlice[];
  size?: number;
  thickness?: number;
  center?: ReactNode;
  activeKey?: string | null;
  onHover?: (key: string | null) => void;
}

/**
 * Tooltip drawn on top of the page (a portal), so panels that clip their
 * content can't cut it off. Sits above the point (x, y), given in pixels
 * relative to `host`; flips below when there's no room and stays on screen.
 */
export const FloatTip = ({ host, x, y, children }: { host: HTMLElement | null; x: number; y: number; children: ReactNode }) => {
  const ref = useRef<HTMLDivElement | null>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  useLayoutEffect(() => {
    const node = ref.current;
    if (!node || !host) return;
    const box = host.getBoundingClientRect();
    const w = node.offsetWidth;
    const h = node.offsetHeight;
    const margin = 8;
    const ax = box.left + x;
    const ay = box.top + y;
    const left = Math.max(margin, Math.min(window.innerWidth - margin - w, ax - w / 2));
    const above = ay - h - 10;
    const top = above >= margin ? above : Math.min(window.innerHeight - margin - h, ay + 24);
    setPos((current) => (current && current.left === left && current.top === top ? current : { left, top }));
  });
  if (typeof document === "undefined") return null;
  return createPortal(
    <div
      ref={ref}
      className="w-tip w-tip-float"
      style={{ left: pos?.left ?? -9999, top: pos?.top ?? -9999, visibility: pos ? "visible" : "hidden" }}
    >
      {children}
    </div>,
    document.body,
  );
};

export const Donut = ({ slices, size = 260, thickness = 34, center, activeKey, onHover }: DonutProps) => {
  const seen = useStorySeen();
  const total = slices.reduce((sum, slice) => sum + Math.max(0, slice.value), 0);
  const radius = (size - thickness) / 2;
  const circumference = 2 * Math.PI * radius;
  const gap = slices.length > 1 ? 4 : 0;
  let offset = 0;

  return (
    <div className="relative" style={{ width: size, height: size, maxWidth: "100%" }}>
      <svg viewBox={`0 0 ${size} ${size}`} width="100%" height="100%" style={{ transform: "rotate(-90deg)" }}>
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="rgba(255,255,255,0.08)"
          strokeWidth={thickness}
        />
        {total > 0 &&
          slices.map((slice, i) => {
            const length = (Math.max(0, slice.value) / total) * circumference;
            const visible = Math.max(0, length - gap);
            const dash = `${seen ? visible : 0} ${circumference}`;
            const node = (
              <circle
                key={slice.key}
                cx={size / 2}
                cy={size / 2}
                r={radius}
                fill="none"
                stroke={slice.color}
                strokeWidth={activeKey === slice.key ? thickness + 8 : thickness}
                strokeDasharray={dash}
                strokeDashoffset={-offset}
                strokeLinecap="butt"
                style={{
                  transition: `stroke-dasharray 1300ms cubic-bezier(0.22,1,0.36,1) ${120 + i * 90}ms, stroke-width 250ms`,
                  opacity: activeKey && activeKey !== slice.key ? 0.45 : 1,
                  cursor: onHover ? "pointer" : undefined,
                }}
                onMouseEnter={() => onHover?.(slice.key)}
                onMouseLeave={() => onHover?.(null)}
              />
            );
            offset += length;
            return node;
          })}
      </svg>
      {center ? (
        <div className="absolute inset-0 flex flex-col items-center justify-center text-center">{center}</div>
      ) : null}
    </div>
  );
};

/* ---------------- stacked area ---------------- */

export interface AreaSeries {
  key: string;
  label: string;
  color: string;
}

export type AreaPoint = { date: string } & Record<string, number | string>;

interface StackedAreaProps {
  data: AreaPoint[];
  series: AreaSeries[];
  height?: number;
  formatValue: (value: number) => string;
  formatDate: (value: string) => string;
}

const niceMax = (value: number): number => {
  if (value <= 0) return 1;
  const exponent = 10 ** Math.floor(Math.log10(value));
  const fraction = value / exponent;
  const nice = fraction <= 1 ? 1 : fraction <= 2 ? 2 : fraction <= 2.5 ? 2.5 : fraction <= 5 ? 5 : 10;
  return nice * exponent;
};

const smoothPath = (points: Array<[number, number]>): string => {
  if (points.length === 0) return "";
  if (points.length === 1) return `M${points[0][0]},${points[0][1]}`;
  let d = `M${points[0][0]},${points[0][1]}`;
  for (let i = 0; i < points.length - 1; i += 1) {
    const [x0, y0] = points[i];
    const [x1, y1] = points[i + 1];
    const mx = (x0 + x1) / 2;
    d += ` C${mx},${y0} ${mx},${y1} ${x1},${y1}`;
  }
  return d;
};

export const StackedArea = ({ data, series, height = 260, formatValue, formatDate }: StackedAreaProps) => {
  const seen = useStorySeen();
  const hostRef = useRef<HTMLDivElement | null>(null);
  const [hover, setHover] = useState<number | null>(null);
  const clipId = `w-area-clip-${useId().replace(/:/g, "")}`;
  const width = 1000;
  const padTop = 12;
  const padBottom = 26;
  const innerHeight = height - padTop - padBottom;

  const { layers, max, totals } = useMemo(() => {
    const totals = data.map((point) =>
      series.reduce((sum, s) => sum + Math.max(0, Number(point[s.key] ?? 0)), 0),
    );
    const max = niceMax(Math.max(0, ...totals));
    const cumulative = new Array<number>(data.length).fill(0);
    const layers = series.map((s) => {
      const lower = cumulative.slice();
      for (let i = 0; i < data.length; i += 1) cumulative[i] += Math.max(0, Number(data[i][s.key] ?? 0));
      return { series: s, lower, upper: cumulative.slice() };
    });
    return { layers, max, totals };
  }, [data, series]);

  const n = data.length;
  const x = (i: number) => (n <= 1 ? width / 2 : (i / (n - 1)) * width);
  const y = (v: number) => padTop + innerHeight - (v / max) * innerHeight;

  const ticks = [0, 0.5, 1].map((k) => k * max);
  const labelEvery = Math.max(1, Math.ceil(n / 6));

  const onMove = (event: React.MouseEvent<HTMLDivElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const ratio = (event.clientX - rect.left) / rect.width;
    setHover(Math.max(0, Math.min(n - 1, Math.round(ratio * (n - 1)))));
  };

  const hoverPoint = hover !== null ? data[hover] : null;
  const hoverLeft = hover !== null ? (x(hover) / width) * 100 : 0;

  return (
    <div
      ref={hostRef}
      className="relative"
      style={{ height }}
      onMouseMove={n > 0 ? onMove : undefined}
      onMouseLeave={() => setHover(null)}
    >
      <svg viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" width="100%" height="100%" data-no-tap>
        <defs>
          <clipPath id={clipId}>
            <rect
              x="0"
              y="0"
              height={height}
              width={seen ? width : 0}
              style={{ transition: "width 1600ms cubic-bezier(0.22,1,0.36,1) 150ms" }}
            />
          </clipPath>
        </defs>
        {ticks.map((tick) => (
          <line
            key={tick}
            x1="0"
            x2={width}
            y1={y(tick)}
            y2={y(tick)}
            stroke="rgba(255,255,255,0.1)"
            strokeDasharray="3 6"
            vectorEffect="non-scaling-stroke"
          />
        ))}
        <g clipPath={`url(#${clipId})`}>
          {layers.map(({ series: s, lower, upper }) => {
            const top = upper.map((v, i) => [x(i), y(v)] as [number, number]);
            const bottom = lower.map((v, i) => [x(i), y(v)] as [number, number]).reverse();
            const topPath = smoothPath(top);
            const bottomPath = smoothPath(bottom).replace(/^M/, "L");
            return (
              <g key={s.key}>
                <path d={`${topPath} ${bottomPath} Z`} fill={s.color} fillOpacity={series.length > 1 ? 0.35 : 0.22} />
                <path
                  d={topPath}
                  fill="none"
                  stroke={s.color}
                  strokeWidth="2"
                  vectorEffect="non-scaling-stroke"
                />
              </g>
            );
          })}
        </g>
        {hover !== null ? (
          <line
            x1={x(hover)}
            x2={x(hover)}
            y1={padTop}
            y2={padTop + innerHeight}
            stroke="rgba(255,255,255,0.6)"
            vectorEffect="non-scaling-stroke"
          />
        ) : null}
      </svg>
      <div className="pointer-events-none absolute inset-x-0 bottom-0 flex justify-between text-[11px] text-[var(--w-text-3)]">
        {data.map((point, i) =>
          i % labelEvery === 0 || i === n - 1 ? (
            <span
              key={point.date}
              className="absolute -translate-x-1/2 whitespace-nowrap"
              style={{ left: `${(x(i) / width) * 100}%` }}
            >
              {formatDate(point.date)}
            </span>
          ) : null,
        )}
      </div>
      <div className="pointer-events-none absolute left-0 top-0 text-[11px] text-[var(--w-text-3)]">
        {formatValue(max)}
      </div>
      {hoverPoint && hover !== null ? (
        <FloatTip host={hostRef.current} x={(hoverLeft / 100) * (hostRef.current?.clientWidth ?? 0)} y={y(totals[hover])}>
          <strong>{formatDate(hoverPoint.date)}</strong>
          <div className="w-tip-row">
            <span>{t("common.total")}</span>
            <span className="w-num">{formatValue(totals[hover])}</span>
          </div>
          {series.length > 1
            ? series
                .map((s) => ({ s, v: Number(hoverPoint[s.key] ?? 0) }))
                .filter((entry) => entry.v > 0)
                .sort((a, b) => b.v - a.v)
                .slice(0, 6)
                .map(({ s, v }) => (
                  <div key={s.key} className="w-tip-row">
                    <span style={{ color: s.color }}>{s.label}</span>
                    <span className="w-num">{formatValue(v)}</span>
                  </div>
                ))
            : null}
        </FloatTip>
      ) : null}
    </div>
  );
};

/* ---------------- vertical bars ---------------- */

export interface BarDatum {
  key: string;
  label: string;
  value: number;
  highlight?: boolean;
  tip?: ReactNode;
}

interface BarsProps {
  data: BarDatum[];
  height?: number;
  labelEvery?: number;
}

export const Bars = ({ data, height = 240, labelEvery = 3 }: BarsProps) => {
  const [hover, setHover] = useState<number | null>(null);
  const hostRef = useRef<HTMLDivElement | null>(null);
  const max = Math.max(1, ...data.map((d) => d.value));

  return (
    <div ref={hostRef} className="relative" style={{ height }} data-no-tap>
      <div className="flex h-[calc(100%-1.5rem)] items-end gap-[3px]">
        {data.map((d, i) => (
          <div
            key={d.key}
            className="relative flex h-full flex-1 items-end"
            onMouseEnter={() => setHover(i)}
            onMouseLeave={() => setHover(null)}
          >
            <div
              className="w-grow-y w-full rounded-t-[6px]"
              style={
                {
                  "--i": i,
                  height: `${Math.max(d.value > 0 ? 2 : 0, (d.value / max) * 100)}%`,
                  background: d.highlight ? "var(--w-accent)" : "color-mix(in srgb, var(--w-accent) 38%, transparent)",
                  outline: hover === i ? "2px solid #fff" : undefined,
                } as CSSProperties
              }
            />
          </div>
        ))}
      </div>
      <div className="mt-2 flex gap-[3px] text-[10px] text-[var(--w-text-3)]">
        {data.map((d, i) => (
          <span key={d.key} className="flex-1 text-center">
            {i % labelEvery === 0 ? d.label : ""}
          </span>
        ))}
      </div>
      {hover !== null && data[hover]?.tip ? (
        <FloatTip host={hostRef.current} x={((hover + 0.5) / data.length) * (hostRef.current?.clientWidth ?? 0)} y={0}>
          {data[hover].tip}
        </FloatTip>
      ) : null}
    </div>
  );
};
