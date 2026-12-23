import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { IntelCard } from "../../components/Sources.tsx";
import { Card } from "../../components/ui.tsx";
import {
  buildDetail, fetchBootstrap, fetchElementSummary, pointsLevel,
  type BootstrapLite, type ElementLite, type NextCell, type PastCell, type PlayerDetail,
} from "../../engine/playerDetail.ts";
import type { PlayerPrediction } from "../../engine/types.ts";
import type { Strings } from "../../i18n/strings.ts";
import { useApp } from "../../store.tsx";
import { useTheme, type Theme } from "../../theme.ts";

// Heat colours: past points (5 levels) and fixture difficulty (1..5).
const HEAT = {
  light: { pts: ["#FCE9E6", "#EEF2F0", "#CDEFDD", "#6FD3A3", "#0A8F59"], ptsText: ["#B8392A", "#0D1B14", "#0D1B14", "#0D1B14", "#FFFFFF"],
    fdr: ["#E6ECE9", "#0A7A4C", "#5CCB94", "#E3E8E5", "#F2A193", "#C9392A"], fdrText: ["#66756D", "#FFFFFF", "#0D1B14", "#0D1B14", "#0D1B14", "#FFFFFF"] },
  dark: { pts: ["#3A1C17", "#1C2722", "#164A33", "#1F8A5B", "#2BD08A"], ptsText: ["#F27461", "#ECF3EF", "#ECF3EF", "#FFFFFF", "#04130C"],
    fdr: ["#18231E", "#1E9E63", "#1C5C3F", "#2A3530", "#7A3329", "#C0402F"], fdrText: ["#94A39B", "#FFFFFF", "#ECF3EF", "#ECF3EF", "#FFFFFF", "#FFFFFF"] },
};

type Live = { boot: BootstrapLite; detail: PlayerDetail; el: ElementLite | undefined };

export default function PlayerScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t, lang, predictions } = useApp();
  const th = useTheme();
  const p = useMemo(() => predictions.players.find((x) => x.id === Number(id)), [predictions, id]);
  const [live, setLive] = useState<Live | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const gws = predictions.gameweeks ?? [predictions.gameweek];

  useEffect(() => {
    if (!p) return;
    let alive = true;
    setFailed(false);
    Promise.all([fetchBootstrap(), fetchElementSummary(p.id)])
      .then(([boot, summary]) => {
        if (alive) setLive({ boot, el: boot.elements.get(p.id), detail: buildDetail(summary, boot.teams, predictions.gameweek, p, gws) });
      })
      .catch(() => { if (alive) setFailed(true); });
    return () => { alive = false; };
  }, [p, attempt]);

  const align = lang === "ar" ? "right" : "left";
  if (!p) {
    return <SafeAreaView style={{ flex: 1, padding: 20, backgroundColor: th.bg }}><BackButton th={th} t={t} lang={lang} /></SafeAreaView>;
  }
  const heat = th.dark ? HEAT.dark : HEAT.light;
  const pct = (x?: number) => (x == null ? "–" : `${Math.round(x * 100)}%`);
  // Live status beats the status stored with the predictions (news can change after they were made).
  const status = live?.el?.status ?? p.status;
  const news = live?.el?.news ?? p.news;
  const chance = live?.el ? live.el.chanceNext : p.availability < 1 ? Math.round(p.availability * 100) : null;
  const statusTone = status === "a" ? "ok" : status === "d" ? "warn" : "out";
  const statusText = statusTone === "ok" ? t.statusOk : statusTone === "warn" ? `${t.statusChance} ${chance ?? 50}%` : `${t.statusOut}${chance != null ? ` · ${chance}%` : ""}`;

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: th.bg }}>
      <ScrollView contentContainerStyle={styles.wrap}>
        <View style={styles.topBar}>
          <BackButton th={th} t={t} lang={lang} />
          <Text numberOfLines={1} style={[styles.topName, { color: th.text }]}>{p.name}</Text>
        </View>

        {/* Hero: identity, next-gameweek expected points, status */}
        <View style={[styles.hero, { backgroundColor: th.hero }]}>
          <View style={styles.heroTop}>
            <View style={[styles.shirt, { backgroundColor: "rgba(255,255,255,0.16)" }]}>
              <Text style={styles.shirtText}>{p.teamShort ?? p.team.slice(0, 3).toUpperCase()}</Text>
            </View>
            <View style={{ flex: 1, gap: 2 }}>
              <Text numberOfLines={2} style={[styles.heroName, { color: th.heroText, textAlign: align }]}>{p.name}</Text>
              <Text numberOfLines={1} style={{ color: th.heroMuted, fontSize: 13, fontWeight: "700", textAlign: align }}>
                {lang === "ar" ? `${t.pos[p.position]} · ${p.team}` : `${p.team} · ${t.pos[p.position]}`}
              </Text>
              <Text style={{ color: th.heroText, fontSize: 14, fontWeight: "800", textAlign: align }}>£{(live?.el?.nowCost ?? p.price).toFixed(1)}m</Text>
            </View>
            <View style={styles.xpBox}>
              <Text style={{ color: th.heroText, fontSize: 30, fontWeight: "900" }}>{p.xp.toFixed(1)}</Text>
              <Text style={{ color: th.heroMuted, fontSize: 11, fontWeight: "700" }}>{t.nextXp} · {t.gwShort}{predictions.gameweek}</Text>
            </View>
          </View>
          <View style={[styles.statusPill, { backgroundColor: statusTone === "ok" ? "rgba(255,255,255,0.16)" : statusTone === "warn" ? th.warn : th.danger, alignSelf: lang === "ar" ? "flex-end" : "flex-start" }]}>
            <Text style={{ color: "#fff", fontSize: 12, fontWeight: "800" }}>{statusTone === "ok" ? "✓ " : "! "}{statusText}</Text>
          </View>
          {!!news && <Text style={{ color: th.heroText, fontSize: 13, lineHeight: 19, textAlign: align }}>{news}</Text>}
          <View style={styles.stats}>
            <HeroStat th={th} label={t.pPlayLabel} value={pct(p.pPlay * p.availability)} />
            <HeroStat th={th} label={t.expMinLabel} value={p.expMinutes != null ? String(Math.round(p.expMinutes)) : "–"} />
            <HeroStat th={th} label={t.ownership} value={live?.el ? `${live.el.selectedByPercent.toFixed(1)}%` : "…"} />
          </View>
        </View>

        {!live && !failed && (
          <View style={styles.loading}><ActivityIndicator color={th.accent} /><Text style={{ color: th.muted, fontSize: 13 }}>{t.loadingLive}</Text></View>
        )}
        {failed && (
          <View style={[styles.notice, { backgroundColor: th.warnSoft }]}>
            <Text style={{ color: th.text, fontSize: 13, lineHeight: 19, textAlign: align }}>{t.liveFailed}</Text>
            <Pressable onPress={() => setAttempt(attempt + 1)} hitSlop={8}><Text style={{ color: th.accent, fontWeight: "800", textAlign: align }}>{t.retry}</Text></Pressable>
          </View>
        )}

        <IntelCard p={p} official={chance == null ? (statusTone === "out" ? 0 : 100) : chance} />
        {live && <FixtureGrid th={th} t={t} align={align} heat={heat} detail={live.detail} />}
        <PredictionCard th={th} t={t} align={align} p={p} gws={gws} />
        {live && <FormCard th={th} t={t} align={align} detail={live.detail} el={live.el} p={p} />}

        <Text style={[styles.note, { color: th.muted, textAlign: align }]}>{t.playerNote}</Text>
        <Text style={[styles.note, { color: th.muted, textAlign: "center" }]}>{t.disclaimer}</Text>
      </ScrollView>
    </SafeAreaView>
  );
}

function BackButton({ th, t, lang }: { th: Theme; t: Strings; lang: string }) {
  return (
    <Pressable onPress={() => (router.canGoBack() ? router.back() : router.replace("/"))} hitSlop={10} style={[styles.backBtn, { backgroundColor: th.surface }]}>
      <Text style={{ color: th.text, fontWeight: "800" }}>{lang === "ar" ? "→" : "←"} {t.back}</Text>
    </Pressable>
  );
}

function HeroStat({ th, label, value }: { th: Theme; label: string; value: string }) {
  return (
    <View style={styles.stat}>
      <Text style={{ color: th.heroText, fontSize: 19, fontWeight: "900" }}>{value}</Text>
      <Text style={{ color: th.heroMuted, fontSize: 11, textAlign: "center" }}>{label}</Text>
    </View>
  );
}

type Heat = typeof HEAT.light;

function FixtureGrid({ th, t, align, heat, detail }: { th: Theme; t: Strings; align: "left" | "right"; heat: Heat; detail: PlayerDetail }) {
  return (
    <Card>
      <Text style={[styles.h, { color: th.text, textAlign: align }]}>{t.gridTitle}</Text>
      <Text style={[styles.sub, { color: th.muted, textAlign: align }]}>{t.gridPast}</Text>
      <View style={styles.grid}>
        {detail.past.map((c) => <PastBox key={c.gw} c={c} th={th} t={t} heat={heat} />)}
      </View>
      <Legend th={th} labels={t.legendPts} colors={heat.pts} />
      <Text style={[styles.sub, { color: th.muted, textAlign: align, marginTop: 4 }]}>{t.gridNext}</Text>
      <View style={styles.grid}>
        {detail.next.map((c) => <NextBox key={c.gw} c={c} th={th} t={t} heat={heat} />)}
      </View>
      <Legend th={th} labels={t.legendFdr} colors={heat.fdr.slice(1)} />
    </Card>
  );
}

function PastBox({ c, th, t, heat }: { c: PastCell; th: Theme; t: Strings; heat: Heat }) {
  const lvl = pointsLevel(c.points, c.played);
  const bg = lvl < 0 ? th.surface : heat.pts[lvl];
  const fg = lvl < 0 ? th.muted : heat.ptsText[lvl];
  return (
    <View style={[styles.cell, styles.cell5, { backgroundColor: bg }]}>
      <Text style={[styles.cellGw, { color: fg }]}>{t.gwShort}{c.gw}</Text>
      <Text style={{ color: fg, fontSize: 18, fontWeight: "900" }}>{c.played ? c.points : "–"}</Text>
      <Text numberOfLines={1} style={[styles.cellOpp, { color: fg }]}>{c.played ? c.opp.replace(/ \(([HA])\)/g, "·$1") : t.blank}</Text>
      {c.played && <Text style={[styles.cellMin, { color: fg }]}>{c.minutes}′</Text>}
    </View>
  );
}

function NextBox({ c, th, t, heat }: { c: NextCell; th: Theme; t: Strings; heat: Heat }) {
  const bg = heat.fdr[c.difficulty], fg = heat.fdrText[c.difficulty];
  return (
    <View style={[styles.cell, styles.cell3, { backgroundColor: bg }]}>
      <Text style={[styles.cellGw, { color: fg }]}>{t.gwShort}{c.gw}{c.double ? ` · ${t.dgw}` : ""}</Text>
      <Text numberOfLines={1} style={{ color: fg, fontSize: 14, fontWeight: "900" }}>{c.opp ? c.opp.replace(/ \(([HA])\)/g, " ($1)") : t.blank}</Text>
      <Text style={{ color: fg, fontSize: 12, fontWeight: "800", opacity: c.xp == null ? 0.5 : 1 }}>{c.xp == null ? " " : `${c.xp.toFixed(1)} ${t.pts}`}</Text>
    </View>
  );
}

function Legend({ th, labels, colors }: { th: Theme; labels: string[]; colors: string[] }) {
  return (
    <View style={styles.legend}>
      <Text style={[styles.legendText, { color: th.muted }]}>{labels[0]}</Text>
      {colors.map((c) => <View key={c} style={[styles.swatch, { backgroundColor: c, borderColor: th.border }]} />)}
      <Text style={[styles.legendText, { color: th.muted }]}>{labels[1]}</Text>
    </View>
  );
}

function PredictionCard({ th, t, align, p, gws }: { th: Theme; t: Strings; align: "left" | "right"; p: PlayerPrediction; gws: number[] }) {
  const xs = p.xpByGw ?? [p.xp];
  const comps = Object.entries(p.components).filter(([, v]) => Math.abs(v) >= 0.05).sort((a, b) => b[1] - a[1]);
  const maxAbs = Math.max(0.5, ...comps.map(([, v]) => Math.abs(v)));
  const probs: [string, number | undefined][] = [
    [t.pPlayLabel, p.pPlay * p.availability],
    [t.pGoalL, p.pGoal],
    [t.pAssistL, p.pAssist],
  ];
  if (p.position !== "FWD") probs.push([t.pCsL, p.pCleanSheet]);
  return (
    <Card>
      <Text style={[styles.h, { color: th.text, textAlign: align }]}>{t.predTitle}</Text>
      <View style={styles.gwRow}>
        {xs.map((v, k) => (
          <View key={k} style={[styles.gwCell, { backgroundColor: k === 0 ? th.accentSoft : th.surface }]}>
            <Text style={{ color: th.muted, fontSize: 10, fontWeight: "700" }}>{t.gwShort}{gws[k]}</Text>
            <Text style={{ color: k === 0 ? th.accent : th.text, fontSize: 16, fontWeight: "900" }}>{v.toFixed(1)}</Text>
            <Text numberOfLines={1} style={{ color: th.muted, fontSize: 10 }}>{p.oppByGw?.[k] ? `${p.oppByGw[k].split(",")[0]}` : ""}</Text>
          </View>
        ))}
      </View>

      <Text style={[styles.sub, { color: th.muted, textAlign: align, marginTop: 4 }]}>{t.probsTitle}</Text>
      {probs.map(([label, v]) => (
        <View key={label} style={styles.barRow}>
          <Text style={[styles.barLabel, { color: th.text, textAlign: align }]}>{label}</Text>
          <View style={[styles.track, { backgroundColor: th.surface }]}>
            <View style={[styles.fill, { width: `${Math.round((v ?? 0) * 100)}%`, backgroundColor: th.accent }]} />
          </View>
          <Text style={[styles.barVal, { color: th.text }]}>{v == null ? "–" : `${Math.round(v * 100)}%`}</Text>
        </View>
      ))}

      <Text style={[styles.sub, { color: th.muted, textAlign: align, marginTop: 4 }]}>{t.breakdown}</Text>
      {comps.map(([k, v]) => (
        <View key={k} style={styles.barRow}>
          <Text style={[styles.barLabel, { color: th.text, textAlign: align }]}>{t.comp[k] ?? k}</Text>
          <View style={[styles.track, { backgroundColor: th.surface }]}>
            <View style={[styles.fill, { width: `${Math.round((Math.abs(v) / maxAbs) * 100)}%`, backgroundColor: v >= 0 ? th.accent : th.danger }]} />
          </View>
          <Text style={[styles.barVal, { color: v >= 0 ? th.text : th.danger }]}>{v >= 0 ? "+" : "\u200E-"}{Math.abs(v).toFixed(2)}</Text>
        </View>
      ))}
      <Text style={{ color: th.muted, fontSize: 11, textAlign: align }}>
        {t.enginesNote} {p.xpA.toFixed(1)} · {t.enginesNote2} {p.xpB.toFixed(1)}{p.xpM != null ? ` · ${t.enginesMarket} ${p.xpM.toFixed(1)}` : ""}
      </Text>
    </Card>
  );
}

function FormCard({ th, t, align, detail, el, p }: { th: Theme; t: Strings; align: "left" | "right"; detail: PlayerDetail; el: ElementLite | undefined; p: PlayerPrediction }) {
  const H = 96;
  const maxPts = Math.max(10, ...detail.past.map((c) => c.points));
  const price = el?.nowCost ?? p.price;
  const change = el?.costChangeStart ?? (detail.priceStart != null ? price - detail.priceStart : 0);
  const sign = (x: number) => (x > 0 ? "+" : x < 0 ? "\u200E-" : "±") + Math.abs(x).toFixed(1);
  const tiles: [string, string, string?][] = [
    [t.price, `£${price.toFixed(1)}m`, `${sign(change)} ${t.sinceStart}`],
    [t.ownership, el ? `${el.selectedByPercent.toFixed(1)}%` : "–"],
    [t.formL, el ? el.form.toFixed(1) : "–"],
    [t.ppg, el ? el.pointsPerGame.toFixed(1) : "–"],
    [t.totalPts, el ? String(el.totalPoints) : "–"],
    [t.avgMins, String(Math.round(detail.avgMinutes))],
  ];
  return (
    <Card>
      <Text style={[styles.h, { color: th.text, textAlign: align }]}>{t.formTitle}</Text>
      <Text style={[styles.sub, { color: th.muted, textAlign: align }]}>{t.ptsTrend}</Text>
      <View style={[styles.chart, { height: H + 34 }]}>
        {detail.past.map((c) => {
          const lvl = pointsLevel(c.points, c.played);
          return (
            <View key={c.gw} style={styles.col}>
              <Text style={{ color: th.text, fontSize: 11, fontWeight: "800" }}>{c.played ? c.points : ""}</Text>
              <View style={[styles.bars, { height: H }]}>
                <View style={[styles.bar, { height: c.played ? Math.max(3, (Math.max(c.points, 0) / maxPts) * H) : 0, backgroundColor: lvl < 0 ? th.surface : lvl === 0 ? th.danger : th.accent, opacity: lvl >= 3 || lvl === 0 ? 1 : 0.55 }]} />
                <View style={[styles.minBar, { height: (Math.min(c.minutes, 90) / 90) * H, backgroundColor: th.border }]} />
              </View>
              <Text style={{ color: th.muted, fontSize: 10, fontWeight: "700" }}>{c.gw}</Text>
            </View>
          );
        })}
      </View>
      <View style={styles.legend}>
        <View style={[styles.swatch, { backgroundColor: th.accent, borderColor: th.accent }]} />
        <Text style={[styles.legendText, { color: th.muted }]}>{t.pts}</Text>
        <View style={[styles.swatch, { backgroundColor: th.border, borderColor: th.border, marginLeft: 10 }]} />
        <Text style={[styles.legendText, { color: th.muted }]}>{t.minsKey}</Text>
      </View>
      <View style={styles.tiles}>
        {tiles.map(([label, value, extra]) => (
          <View key={label} style={[styles.tile, { backgroundColor: th.surface }]}>
            <Text style={{ color: th.muted, fontSize: 11, fontWeight: "700" }}>{label}</Text>
            <Text style={{ color: th.text, fontSize: 17, fontWeight: "900" }}>{value}</Text>
            {extra && <Text style={{ color: change > 0 ? th.accent : change < 0 ? th.danger : th.muted, fontSize: 11, fontWeight: "700" }}>{extra}</Text>}
          </View>
        ))}
      </View>
      {el && (
        <Text style={{ color: th.muted, fontSize: 12, textAlign: align }}>
          {t.transfersGw}: {t.tIn} {el.transfersInEvent.toLocaleString("en-US")} · {t.tOut} {el.transfersOutEvent.toLocaleString("en-US")}
        </Text>
      )}
    </Card>
  );
}

const styles = StyleSheet.create({
  wrap: { padding: 16, gap: 14, paddingBottom: 40 },
  topBar: { flexDirection: "row", alignItems: "center", gap: 12 },
  backBtn: { borderRadius: 12, paddingHorizontal: 12, paddingVertical: 8 },
  topName: { fontSize: 20, fontWeight: "900", flex: 1 },
  hero: { borderRadius: 24, padding: 18, gap: 12 },
  heroTop: { flexDirection: "row", alignItems: "center", gap: 12 },
  shirt: { width: 52, height: 52, borderRadius: 16, alignItems: "center", justifyContent: "center" },
  shirtText: { color: "#fff", fontSize: 14, fontWeight: "900", letterSpacing: 0.4 },
  heroName: { fontSize: 22, fontWeight: "900", letterSpacing: -0.3 },
  xpBox: { alignItems: "center", backgroundColor: "rgba(255,255,255,0.12)", borderRadius: 16, paddingHorizontal: 12, paddingVertical: 6 },
  statusPill: { borderRadius: 999, paddingHorizontal: 12, paddingVertical: 5 },
  stats: { flexDirection: "row", gap: 8 },
  stat: { flex: 1, backgroundColor: "rgba(255,255,255,0.12)", borderRadius: 14, paddingVertical: 10, alignItems: "center", gap: 2 },
  loading: { flexDirection: "row", gap: 8, alignItems: "center", justifyContent: "center", paddingVertical: 8 },
  notice: { borderRadius: 18, padding: 14, gap: 6 },
  h: { fontSize: 16, fontWeight: "900" },
  sub: { fontSize: 12, fontWeight: "700" },
  grid: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", rowGap: 6 },
  cell: { borderRadius: 12, paddingVertical: 7, alignItems: "center", gap: 1 },
  cell5: { width: "18.6%" },
  cell3: { width: "32.3%" },
  cellGw: { fontSize: 10, fontWeight: "800", opacity: 0.8 },
  cellOpp: { fontSize: 9, fontWeight: "700", opacity: 0.85 },
  cellMin: { fontSize: 9, fontWeight: "600", opacity: 0.7 },
  legend: { flexDirection: "row", alignItems: "center", gap: 4, justifyContent: "center" },
  legendText: { fontSize: 11, fontWeight: "600", marginHorizontal: 4 },
  swatch: { width: 16, height: 10, borderRadius: 3, borderWidth: StyleSheet.hairlineWidth },
  gwRow: { flexDirection: "row", gap: 6 },
  gwCell: { flex: 1, borderRadius: 10, paddingVertical: 7, alignItems: "center", gap: 1 },
  barRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  barLabel: { width: 104, fontSize: 12, fontWeight: "700" },
  track: { flex: 1, height: 10, borderRadius: 5, overflow: "hidden" },
  fill: { height: "100%", borderRadius: 5 },
  barVal: { width: 44, fontSize: 12, fontWeight: "800", textAlign: "center" },
  chart: { flexDirection: "row", alignItems: "flex-end", justifyContent: "space-between" },
  col: { flex: 1, alignItems: "center", gap: 3 },
  bars: { flexDirection: "row", alignItems: "flex-end", gap: 2 },
  bar: { width: 12, borderRadius: 4 },
  minBar: { width: 5, borderRadius: 3 },
  tiles: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  tile: { width: "31.5%", borderRadius: 12, paddingVertical: 9, alignItems: "center", gap: 1 },
  note: { fontSize: 11, lineHeight: 17 },
});
