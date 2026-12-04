import type { SessionSource } from "./schema";

export interface AppSettings {
  scanOnLaunch: boolean;
  scanIntervalMinutes: number;
  theme: "system" | "light" | "dark";
  customPaths: Partial<Record<SessionSource, string>>;
}
