// Number, money, date and duration formatting in the current interface language.
import { getLocale, intlTag, t } from "../i18n";

export const formatNumber = (value: number): string =>
  new Intl.NumberFormat(intlTag(), { maximumFractionDigits: 0 }).format(value);

/** 1.2K / 3.4M / 5.6B (localized compact notation, e.g. "3,4 млн"). */
export const formatTokens = (value: number): string => {
  if (Math.abs(value) < 1000) return formatNumber(value);
  return new Intl.NumberFormat(intlTag(), { notation: "compact", maximumFractionDigits: 1, minimumFractionDigits: 1 }).format(value);
};

export const formatUsd = (value: number | null | undefined): string =>
  new Intl.NumberFormat(intlTag(), {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
    maximumFractionDigits: 4,
  }).format(value ?? 0);

/** Story money: whole dollars from $100, compact from $10,000. */
export const usd = (value: number): string => {
  const safe = Math.max(0, value);
  if (safe >= 10_000) {
    return new Intl.NumberFormat(intlTag(), { style: "currency", currency: "USD", notation: "compact", maximumFractionDigits: 1 }).format(safe);
  }
  const digits = safe >= 100 ? 0 : 2;
  return new Intl.NumberFormat(intlTag(), {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(safe);
};

/** "Jan 4, 2026" */
export const formatDate = (value: string | null): string => {
  if (!value) return "-";
  const parsed = Date.parse(/^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T00:00:00Z` : value);
  if (Number.isNaN(parsed)) return value;
  return new Intl.DateTimeFormat(intlTag(), { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }).format(parsed);
};

/** "Jan 4" for YYYY-MM-DD. */
export const shortDate = (value: string): string => {
  const parsed = Date.parse(`${value}T00:00:00Z`);
  if (Number.isNaN(parsed)) return value;
  return new Intl.DateTimeFormat(intlTag(), { month: "short", day: "numeric", timeZone: "UTC" }).format(parsed);
};

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/** English weekday name (as stored in the payload) in the current language. */
export const weekdayName = (english: string): string => {
  const index = WEEKDAYS.indexOf(english);
  if (index < 0) return english;
  // 2023-01-01 was a Sunday.
  return new Intl.DateTimeFormat(intlTag(), { weekday: "long", timeZone: "UTC" }).format(Date.UTC(2023, 0, 1 + index));
};

/** "2pm" in English, the local clock style elsewhere ("14"). */
export const hourLabel = (hour: number): string => {
  if (getLocale() === "en") {
    if (hour === 0) return "12am";
    if (hour < 12) return `${hour}am`;
    if (hour === 12) return "12pm";
    return `${hour - 12}pm`;
  }
  return new Intl.DateTimeFormat(intlTag(), { hour: "numeric", timeZone: "UTC" }).format(Date.UTC(2023, 0, 1, hour));
};

export const formatDuration = (durationMs: number | null): string => {
  if (!durationMs || durationMs < 0) return "-";
  const totalSeconds = Math.floor(durationMs / 1000);
  const h = Math.floor(totalSeconds / 3600);
  const m = Math.floor((totalSeconds % 3600) / 60);
  const s = totalSeconds % 60;
  if (h > 0) return t("dur.hm", { h: formatNumber(h), m });
  if (m > 0) return t("dur.ms", { m, s });
  return t("dur.s", { s });
};
