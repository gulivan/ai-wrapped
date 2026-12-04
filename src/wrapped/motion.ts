// Motion setting. The wrapped is a motion piece, so it animates by default even
// when the system asks for reduced motion; people who want it calm choose
// "Calm motion" on the start screen (offered when the system prefers reduced
// motion), and that choice is remembered. Everything that used to read
// `prefers-reduced-motion` reads this instead.

const KEY = "aiw-calm-motion";

export const systemPrefersReducedMotion = (): boolean =>
  typeof window !== "undefined" &&
  typeof window.matchMedia === "function" &&
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;

export const calmMotion = (): boolean => {
  try {
    return typeof localStorage !== "undefined" && localStorage.getItem(KEY) === "1";
  } catch {
    return false;
  }
};

export const setCalmMotion = (on: boolean) => {
  try {
    localStorage.setItem(KEY, on ? "1" : "0");
  } catch {
    // Not persisted.
  }
  if (typeof document !== "undefined") document.documentElement.classList.toggle("w-calm", on);
};

/** Stand-in for matchMedia("(prefers-reduced-motion: reduce)") in vendored components. */
export const motionQuery = (): Pick<MediaQueryList, "matches" | "addEventListener" | "removeEventListener"> & {
  addListener: (fn: unknown) => void;
  removeListener: (fn: unknown) => void;
} => ({
  matches: calmMotion(),
  addEventListener: () => undefined,
  removeEventListener: () => undefined,
  addListener: () => undefined,
  removeListener: () => undefined,
});

if (typeof document !== "undefined" && calmMotion()) document.documentElement.classList.add("w-calm");
