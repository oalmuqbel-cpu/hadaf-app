import { useColorScheme } from "react-native";
import { useApp } from "./store.tsx";

export type { ThemeMode } from "./store.tsx";

const light = {
  dark: false,
  bg: "#FFFFFF", surface: "#F5F7F6", card: "#FFFFFF", text: "#0D1B14", muted: "#66756D", border: "#E6ECE9",
  accent: "#0A8F59", accentSoft: "#E3F5EC", accentText: "#FFFFFF", danger: "#D64532", dangerSoft: "#FCE9E6",
  warn: "#B7791F", warnSoft: "#FDF3E1", hero: "#0A7A4C", heroText: "#FFFFFF", heroMuted: "rgba(255,255,255,0.78)",
  pitch: "#138A4E", pitchStripe: "#18955A", pitchLine: "rgba(255,255,255,0.6)", chip: "#FFFFFF", chipText: "#0D1B14",
  shadow: "rgba(13,27,20,0.08)",
};
const dark: typeof light = {
  dark: true,
  bg: "#0A0F0D", surface: "#111915", card: "#151F1A", text: "#ECF3EF", muted: "#94A39B", border: "#22302A",
  accent: "#2BD08A", accentSoft: "#123526", accentText: "#04130C", danger: "#F27461", dangerSoft: "#3A1C17",
  warn: "#E8B451", warnSoft: "#3A2D12", hero: "#0E5C3A", heroText: "#FFFFFF", heroMuted: "rgba(255,255,255,0.7)",
  pitch: "#0F5A36", pitchStripe: "#12653D", pitchLine: "rgba(255,255,255,0.42)", chip: "#18231E", chipText: "#ECF3EF",
  shadow: "rgba(0,0,0,0.4)",
};
export type Theme = typeof light;

export function useTheme(): Theme {
  const system = useColorScheme();
  const { themeMode } = useApp();
  const mode = themeMode === "system" ? (system === "dark" ? "dark" : "light") : themeMode;
  return mode === "dark" ? dark : light;
}
