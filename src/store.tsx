import AsyncStorage from "@react-native-async-storage/async-storage";
import Constants from "expo-constants";
import { getLocales } from "expo-localization";
import { AppState as Phone } from "react-native";
import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { ImportedTeam } from "./engine/fplApi.ts";
import { analyse } from "./engine/analyse.ts";
import { resolveTarget, type Target } from "./engine/gameweek.ts";
import { applyLive, liveSignature } from "./engine/live.ts";
import { fetchBootstrap, type BootstrapLite } from "./engine/playerDetail.ts";
import type { PredictionsFile, Recommendation } from "./engine/types.ts";
import { STRINGS, type Lang, type Strings } from "./i18n/strings.ts";

export type ThemeMode = "system" | "light" | "dark";

// Bundled predictions (real model output). The hosted copy replaces it whenever it is newer.
const bundled: PredictionsFile = require("../assets/data/predictions.json");

const HOSTED_TIMEOUT = 8000;
/** While the app is on screen it checks the live data this often. */
const LIVE_EVERY = 60_000;

/** The hosted predictions, or null when unset, unreachable or slow. */
async function fetchHosted(): Promise<PredictionsFile | null> {
  const url = Constants.expoConfig?.extra?.predictionsUrl as string | undefined;
  if (!url) return null;
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), HOSTED_TIMEOUT);
  try {
    const r = await fetch(url, { signal: ctl.signal, cache: "no-store" });
    const f = r.ok ? await r.json() as PredictionsFile : null;
    return f && typeof f.createdUtc === "string" && Array.isArray(f.players) && f.players.length > 0 ? f : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

interface AppState {
  lang: Lang; t: Strings; setLang: (l: Lang) => void;
  predictions: PredictionsFile; // re-based on the next gameweek that has not started
  target: Target;
  /** Fetch the newest predictions and live injury flags. Throws when the live flags cannot be read. */
  refresh: () => Promise<Target>;
  liveAt: number | null; // when the live data was last read
  liveFailed: boolean;   // the last attempt to read it failed
  team: ImportedTeam | null; setTeam: (t: ImportedTeam | null) => void;
  result: Recommendation | null; setResult: (r: Recommendation | null) => void;
  savedTeamId: string; saveTeamId: (id: string) => void;
  themeMode: ThemeMode; setThemeMode: (m: ThemeMode) => void;
}

const Ctx = createContext<AppState | null>(null);

/** The live calendar tells which gameweek is next; the live flags correct the file's availability. */
function targetFor(file: PredictionsFile, live: BootstrapLite | null, now: number): Target {
  const t = resolveTarget(file, live?.events ?? null, now);
  return live ? { ...t, predictions: applyLive(t.predictions, live.elements, now) } : t;
}

export function AppProvider({ children }: { children: ReactNode }) {
  const deviceLang: Lang = getLocales()[0]?.languageCode === "ar" ? "ar" : "en";
  const [lang, setLangState] = useState<Lang>(deviceLang);
  const [team, setTeam] = useState<ImportedTeam | null>(null);
  const [result, setResult] = useState<Recommendation | null>(null);
  const [savedTeamId, setSavedTeamId] = useState("");
  const [themeMode, setThemeModeState] = useState<ThemeMode>("system");
  const [file, setFile] = useState<PredictionsFile>(bundled);
  const [live, setLive] = useState<BootstrapLite | null>(null);
  const [liveAt, setLiveAt] = useState<number | null>(null);
  const [liveFailed, setLiveFailed] = useState(false);
  const fileRef = useRef(file);
  const liveRef = useRef<{ sig: string; boot: BootstrapLite } | null>(null);
  const [now, setNow] = useState(() => Date.now());
  async function refresh(): Promise<Target> {
    let hosted: PredictionsFile | null, boot: BootstrapLite;
    try {
      [hosted, boot] = await Promise.all([fetchHosted(), fetchBootstrap()]);
    } catch (e) {
      setLiveFailed(true);
      throw e;
    }
    if (hosted && hosted.createdUtc > fileRef.current.createdUtc) fileRef.current = hosted;
    setFile(fileRef.current);
    const sig = liveSignature(boot);
    if (liveRef.current?.sig !== sig) liveRef.current = { sig, boot };
    setLive(liveRef.current!.boot);
    setLiveAt(Date.now());
    setLiveFailed(false);
    return targetFor(fileRef.current, liveRef.current!.boot, Date.now());
  }
  useEffect(() => {
    const update = () => { refresh().catch(() => { /* offline: the file's own dates and flags; analysing asks again */ }); };
    update();
    // The app can stay in memory for days: update every time it comes back to the screen.
    const sub = Phone.addEventListener("change", (s) => { if (s === "active") update(); });
    const poll = setInterval(() => { if (Phone.currentState !== "background") update(); }, LIVE_EVERY);
    const timer = setInterval(() => setNow(Date.now()), 60_000);
    return () => { clearInterval(timer); clearInterval(poll); sub.remove(); };
  }, []);
  // Recompute every minute, but keep the same object while the outcome is unchanged.
  const lastTarget = useRef<Target | null>(null);
  const lastInputs = useRef<[PredictionsFile, BootstrapLite | null]>([file, live]);
  const target = useMemo(() => {
    const t = targetFor(file, live, now);
    const prev = lastTarget.current;
    if (prev && lastInputs.current[0] === file && lastInputs.current[1] === live && prev.mode === t.mode
      && prev.gameweek === t.gameweek && prev.deadline === t.deadline) return prev;
    lastTarget.current = t;
    lastInputs.current = [file, live];
    return t;
  }, [file, live, now]);
  const predictions = target.predictions;
  // New data while a result is on screen: recalculate it. If a deadline passed, that advice is over.
  const resultGw = useRef(target.gameweek);
  useEffect(() => {
    if (resultGw.current !== target.gameweek) { resultGw.current = target.gameweek; setResult(null); }
    else if (result && team) setResult(analyse(team, predictions));
  }, [predictions]);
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
    predictions, target, refresh, liveAt, liveFailed, team, setTeam, result, setResult, savedTeamId,
    saveTeamId: (id) => { setSavedTeamId(id); AsyncStorage.setItem("teamId", id); },
    themeMode, setThemeMode: (m) => { setThemeModeState(m); AsyncStorage.setItem("theme", m); },
  }), [lang, predictions, target, liveAt, liveFailed, team, result, savedTeamId, themeMode]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useApp(): AppState {
  const v = useContext(Ctx);
  if (!v) throw new Error("useApp outside AppProvider");
  return v;
}
