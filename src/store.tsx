import AsyncStorage from "@react-native-async-storage/async-storage";
import Constants from "expo-constants";
import { getLocales } from "expo-localization";
import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { ImportedTeam } from "./engine/fplApi.ts";
import { resolveTarget, type EventLite, type Target } from "./engine/gameweek.ts";
import { fetchBootstrap } from "./engine/playerDetail.ts";
import type { PredictionsFile, Recommendation } from "./engine/types.ts";
import { STRINGS, type Lang, type Strings } from "./i18n/strings.ts";

export type ThemeMode = "system" | "light" | "dark";

// Bundled predictions (real model output). A hosted file can replace it later.
const bundled: PredictionsFile = require("../assets/data/predictions.json");

interface AppState {
  lang: Lang; t: Strings; setLang: (l: Lang) => void;
  predictions: PredictionsFile; // re-based on the next gameweek that has not started
  target: Target;
  team: ImportedTeam | null; setTeam: (t: ImportedTeam | null) => void;
  result: Recommendation | null; setResult: (r: Recommendation | null) => void;
  savedTeamId: string; saveTeamId: (id: string) => void;
  themeMode: ThemeMode; setThemeMode: (m: ThemeMode) => void;
}

const Ctx = createContext<AppState | null>(null);

export function AppProvider({ children }: { children: ReactNode }) {
  const deviceLang: Lang = getLocales()[0]?.languageCode === "ar" ? "ar" : "en";
  const [lang, setLangState] = useState<Lang>(deviceLang);
  const [team, setTeam] = useState<ImportedTeam | null>(null);
  const [result, setResult] = useState<Recommendation | null>(null);
  const [savedTeamId, setSavedTeamId] = useState("");
  const [themeMode, setThemeModeState] = useState<ThemeMode>("system");
  const [file, setFile] = useState<PredictionsFile>(bundled);
  const [events, setEvents] = useState<EventLite[] | null>(null);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    // The live calendar tells which gameweek is next once a deadline passes.
    fetchBootstrap().then((b) => setEvents(b.events)).catch(() => { /* fall back to the file's own dates */ });
    const timer = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, []);
  // Recompute every minute, but keep the same object while the outcome is unchanged.
  const lastTarget = useRef<Target | null>(null);
  const target = useMemo(() => {
    const t = resolveTarget(file, events, now);
    const prev = lastTarget.current;
    if (prev && prev.predictions.createdUtc === file.createdUtc && prev.mode === t.mode
      && prev.gameweek === t.gameweek && prev.deadline === t.deadline) return prev;
    lastTarget.current = t;
    return t;
  }, [file, events, now]);
  const predictions = target.predictions;
  // A deadline passed while the app was open: the old advice is for a gameweek that has started.
  useEffect(() => { setResult(null); }, [target.gameweek]);
  useEffect(() => {
    // Optional hosted file (e.g. GitHub Pages, refreshed by a free scheduled workflow).
    const url = Constants.expoConfig?.extra?.predictionsUrl as string | undefined;
    if (!url) return;
    fetch(url).then((r) => (r.ok ? r.json() : null)).then((remote: PredictionsFile | null) => {
      if (remote && remote.createdUtc > bundled.createdUtc && Array.isArray(remote.players)) setFile(remote);
    }).catch(() => { /* keep bundled predictions offline */ });
  }, []);
  useEffect(() => {
    AsyncStorage.multiGet(["lang", "teamId", "theme"]).then((kv) => {
      const m = Object.fromEntries(kv);
      if (m.theme === "light" || m.theme === "dark" || m.theme === "system") setThemeModeState(m.theme);
      if (m.lang === "ar" || m.lang === "en") setLangState(m.lang);
      if (m.teamId) setSavedTeamId(m.teamId);
    });
  }, []);
  const value = useMemo<AppState>(() => ({
    lang, t: STRINGS[lang],
    setLang: (l) => { setLangState(l); AsyncStorage.setItem("lang", l); },
    predictions, target, team, setTeam, result, setResult, savedTeamId,
    saveTeamId: (id) => { setSavedTeamId(id); AsyncStorage.setItem("teamId", id); },
    themeMode, setThemeMode: (m) => { setThemeModeState(m); AsyncStorage.setItem("theme", m); },
  }), [lang, predictions, target, team, result, savedTeamId, themeMode]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useApp(): AppState {
  const v = useContext(Ctx);
  if (!v) throw new Error("useApp outside AppProvider");
  return v;
}
