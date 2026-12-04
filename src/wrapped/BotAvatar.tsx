import { useEffect, useRef } from "react";
import { getExample, type AvatarDefinition } from "open-bot-avatar";
import { mountAvatar } from "open-bot-avatar/dom";
import gallery from "./avatarGallery.json";
import { calmMotion } from "./motion";

// Avatars: the package's built-in examples plus the community gallery
// (https://github.com/dominikscholz/open-bot-avatar, MIT).
const BUILT_IN = ["controller", "barbell", "mug", "lightbulb", "chat", "sprout", "watering-can"];

const ALL: AvatarDefinition[] = [
  ...BUILT_IN.map((id) => getExample(id)).filter((d): d is AvatarDefinition => Boolean(d)),
  ...(gallery as AvatarDefinition[]),
];

export interface AvatarStats {
  totalSessions: number;
  totalTokens: number;
  peakHour: number;
  currentStreakDays: number;
  hours: number;
}

const hash = (value: string): number => {
  let h = 2166136261;
  for (let i = 0; i < value.length; i += 1) h = Math.imul(h ^ value.charCodeAt(i), 16777619);
  return h >>> 0;
};

/** The same stats always give the same avatar, colour and mood. */
export const pickAvatar = (stats: AvatarStats) => {
  const seed = hash(`${stats.totalSessions}:${Math.round(stats.totalTokens)}:${stats.peakHour}`);
  const definition = ALL[seed % ALL.length];
  // Colour follows the peak hour around the colour wheel: night is violet, noon is warm.
  const hue = Math.round(((stats.peakHour + 14) % 24) * 15);
  const color = `hsl(${hue} 80% 62%)`;
  const mood = stats.currentStreakDays >= 3 ? "happy" : "neutral";
  const state = stats.hours >= 200 ? "working" : stats.hours >= 40 ? "thinking" : "idle";
  return { definition, color, mood, state } as const;
};

const BotAvatar = ({ stats, className }: { stats: AvatarStats; className?: string }) => {
  const ref = useRef<HTMLDivElement | null>(null);
  const { definition, color, mood, state } = pickAvatar(stats);
  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    const avatar = mountAvatar(node, { definition, color, mood, state, followPointer: true, depth: 8, label: "", reducedMotion: calmMotion() });
    return () => avatar.destroy();
  }, [definition, color, mood, state]);
  return <div ref={ref} className={className} aria-hidden="true" />;
};
export default BotAvatar;
