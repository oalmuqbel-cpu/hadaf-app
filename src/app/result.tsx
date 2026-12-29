import { router } from "expo-router";
import { useMemo } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Chip, Pitch } from "../components/Pitch.tsx";
import { SourcesCard } from "../components/Sources.tsx";
import { Card, LiveStamp } from "../components/ui.tsx";
import { formatWhen } from "../engine/gameweek.ts";
import { indexPlayers } from "../engine/optimizer.ts";
import type { PlayerPrediction } from "../engine/types.ts";
import { useApp } from "../store.tsx";
import { useTheme, type Theme } from "../theme.ts";

export default function Result() {
  const { t, lang, predictions, target, result, team } = useApp();
  const th = useTheme();
  const idx = useMemo(() => indexPlayers(predictions.players), [predictions]);
  if (!result || !team) {
    return <SafeAreaView style={{ flex: 1, padding: 20, backgroundColor: th.bg }}><Pressable onPress={() => router.replace("/")}><Text style={{ color: th.accent }}>{t.back}</Text></Pressable></SafeAreaView>;
  }
  const align = lang === "ar" ? "right" : "left";
  const P = (id: number) => idx.get(id)!;
  const openPlayer = (id: number) => router.push({ pathname: "/player/[id]", params: { id: String(id) } });
  const incoming = new Set(result.transfers.map((x) => x.in));
  const riskText = (code: string) => {
    const [kind, id] = code.split(":");
    const p = P(Number(id));
    if (kind === "quote") return `${p.name}: ${p.intel!.quotes!.map((q) => q[lang]).join(" ")}`;
    const label = { flagged: t.flagged, low_minutes: t.lowMinutes, sources_conflict: t.conflictRisk, not_in_xi: t.notInXiRisk }[kind] ?? t.enginesDisagree;
    return `${p.name}: ${label}${p.news ? ` (${p.news})` : ""}`;
  };
  const whyLines = (out: PlayerPrediction, inn: PlayerPrediction) =>
    Object.keys(inn.components)
      .map((k) => ({ k, d: (inn.components[k] ?? 0) - (out.components[k] ?? 0) }))
      .filter((x) => Math.abs(x.d) >= 0.1)
      .sort((a, b) => Math.abs(b.d) - Math.abs(a.d))
      .slice(0, 3)
      .map((x) => `${t.comp[x.k] ?? x.k} ${x.d > 0 ? "+" : ""}${x.d.toFixed(1)}`)
      .join(" · ");
  const created = new Date(predictions.createdUtc.replace(/(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z/, "$1-$2-$3T$4:$5:$6Z"))
    .toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

  const gws = predictions.gameweeks ?? result.gameweeks.map((k) => predictions.gameweek + k);
  const shortOf = new Map(predictions.players.map((p) => [p.team, p.teamShort ?? p.team.slice(0, 3).toUpperCase()]));
  const oppText = (p: PlayerPrediction, k: number) => {
    const o = p.oppByGw?.[k] ?? p.opponent; const v = p.venueByGw?.[k] ?? "";
    return o ? `${o.split(",").map((x) => shortOf.get(x.trim()) ?? x).join("+")}${v ? ` (${v})` : ""}` : "–";
  };
  const sign = (x: number) => `${x >= 0 ? "+" : ""}${x.toFixed(1)}`;
  const pct = (x?: number) => (x == null ? "–" : `${Math.round(x * 100)}%`);
  const none = result.plans.find((p) => p.kind === "none")!;
  const planName = (k: string) => (k === "none" ? t.planNone : k === "one" ? t.planOne : t.planTwo);

  const PlansCard = () => (
    <Card>
      <Text style={[styles.h, { color: th.text, textAlign: align }]}>{t.plansTitle}</Text>
      <Text style={{ color: th.muted, fontSize: 12, lineHeight: 18, textAlign: align }}>{t.plansNote}</Text>
      {result.plans.map((plan) => {
        const picked = plan === result.chosen;
        return (
          <View key={plan.kind} style={[styles.plan, { borderColor: picked ? th.accent : th.border, backgroundColor: picked ? th.accentSoft : th.surface }]}>
            <View style={styles.planHead}>
              <Text style={{ color: th.text, fontWeight: "900", fontSize: 15, flex: 1, textAlign: align }}>{planName(plan.kind)}</Text>
              {picked && <View style={[styles.pickTag, { backgroundColor: th.accent }]}><Text style={{ color: th.accentText, fontSize: 11, fontWeight: "900" }}>{t.recommended}</Text></View>}
            </View>
            {plan.transfers.length > 0 && (
              <Text style={{ color: th.muted, fontSize: 13, textAlign: align }}>
                {plan.transfers.map((x) => `${P(x.out).name} → ${P(x.in).name}`).join("  ·  ")}
              </Text>
            )}
            <View style={styles.gwRow}>
              {plan.pointsByGw.map((v, k) => (
                <View key={k} style={[styles.gwCell, { backgroundColor: th.card }]}>
                  <Text style={{ color: th.muted, fontSize: 10, fontWeight: "700" }}>{t.gwShort}{gws[k]}</Text>
                  <Text style={{ color: th.text, fontSize: 14, fontWeight: "900" }}>{v.toFixed(1)}</Text>
                  {plan.kind !== "none" && (
                    <Text style={{ color: v - none.pointsByGw[k] >= 0 ? th.accent : th.danger, fontSize: 11, fontWeight: "800" }}>{sign(v - none.pointsByGw[k])}</Text>
                  )}
                </View>
              ))}
            </View>
            <View style={styles.planFoot}>
              <Text style={{ color: th.muted, fontSize: 12 }}>{t.totalShort} {plan.total.toFixed(1)}</Text>
              <Text style={{ color: plan.hitCost ? th.danger : th.muted, fontSize: 12 }}>{t.hit} {plan.hitCost ? `\u200E-${plan.hitCost}` : "0"}</Text>
              <Text style={{ color: plan.kind === "none" ? th.muted : plan.vsNone >= 0 ? th.accent : th.danger, fontSize: 14, fontWeight: "900" }}>
                {t.vsNone} {plan.kind === "none" ? "0.0" : sign(plan.vsNone)}
              </Text>
            </View>
          </View>
        );
      })}
    </Card>
  );

  const CaptainCard = () => (
    <Card>
      <Text style={[styles.h, { color: th.text, textAlign: align }]}>{t.captainTitle}</Text>
      <View style={[styles.capHead, { borderColor: th.border }]}>
        <Text style={[styles.capName, { color: th.muted, fontSize: 11 }]}> </Text>
        <Text style={[styles.capNum, { color: th.muted }]}>{t.pts}</Text>
        {t.capCols.map((c) => <Text key={c} style={[styles.capNum, { color: th.muted }]}>{c}</Text>)}
      </View>
      {result.captainOptions.map(({ id, xp }) => {
        const p = P(id);
        const badge = id === result.lineup.captain ? "C" : id === result.lineup.viceCaptain ? "VC" : null;
        return (
          <Pressable key={id} onPress={() => openPlayer(id)} style={({ pressed }) => [styles.capLine, { borderColor: th.border, opacity: pressed ? 0.6 : 1 }]}>
            <View style={[styles.capName, { flexDirection: "row", alignItems: "center", gap: 6 }]}>
              {badge ? <View style={[styles.cBadge, { backgroundColor: badge === "C" ? th.text : th.muted }]}><Text style={{ color: th.bg, fontSize: 10, fontWeight: "900" }}>{badge}</Text></View> : <View style={styles.cBadge} />}
              <View style={{ flex: 1 }}>
                <Text numberOfLines={1} style={{ color: th.text, fontWeight: "800", fontSize: 14 }}>{p.name}</Text>
                <Text numberOfLines={1} style={{ color: th.muted, fontSize: 11 }}>{oppText(p, 0)}</Text>
              </View>
            </View>
            <Text style={[styles.capNum, { color: th.accent, fontWeight: "900", fontSize: 14 }]}>{xp.toFixed(1)}</Text>
            <Text style={[styles.capNum, { color: th.text }]}>{p.expMinutes != null ? Math.round(p.expMinutes) : "–"}</Text>
            <Text style={[styles.capNum, { color: th.text }]}>{pct(p.pGoal)}</Text>
            <Text style={[styles.capNum, { color: th.text }]}>{pct(p.pAssist)}</Text>
            <Text style={[styles.capNum, { color: th.text }]}>{p.position === "MID" || p.position === "FWD" ? "–" : pct(p.pCleanSheet)}</Text>
          </Pressable>
        );
      })}
      <Text style={{ color: th.muted, fontSize: 11, lineHeight: 16, textAlign: align }}>{t.capNote}{target.mode === "provisional" && predictions.players[0]?.expMinutes == null ? ` ${t.capNoteProvisional}` : ""}</Text>
    </Card>
  );

  const ChipCard = () => result.chipAdvice.length === 0 ? null : (
    <Card>
      <Text style={[styles.h, { color: th.text, textAlign: align }]}>{t.chipAdviceTitle}</Text>
      {result.chipAdvice.map((c) => (
        <View key={c.chip} style={{ gap: 6 }}>
          <Text style={{ color: th.text, fontWeight: "800", textAlign: align }}>{t.chipNames[c.chip]} · <Text style={{ color: th.muted, fontWeight: "600" }}>{c.chip === "benchboost" ? t.bbLabel : t.tcLabel}</Text></Text>
          <View style={styles.gwRow}>
            {c.valueByGw.map((v, k) => {
              const best = k === c.bestIndex;
              return (
                <View key={k} style={[styles.gwCell, { backgroundColor: best ? th.accent : th.surface }]}>
                  <Text style={{ color: best ? th.accentText : th.muted, fontSize: 10, fontWeight: "700" }}>{t.gwShort}{gws[k]}</Text>
                  <Text style={{ color: best ? th.accentText : th.text, fontSize: 15, fontWeight: "900" }}>{v.toFixed(1)}</Text>
                  {best && <Text style={{ color: th.accentText, fontSize: 10, fontWeight: "800" }}>{t.bestGw}</Text>}
                </View>
              );
            })}
          </View>
        </View>
      ))}
      <Text style={{ color: th.muted, fontSize: 11, lineHeight: 16, textAlign: align }}>{t.chipExpiry}</Text>
    </Card>
  );

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: th.bg }}>
      <ScrollView contentContainerStyle={styles.wrap}>
        <View style={styles.topBar}>
          <Pressable onPress={() => router.back()} hitSlop={10} style={[styles.backBtn, { backgroundColor: th.surface }]}>
            <Text style={{ color: th.text, fontWeight: "800" }}>{lang === "ar" ? "→" : "←"} {t.back}</Text>
          </Pressable>
          <Text numberOfLines={1} style={[styles.team, { color: th.text }]}>{team.teamName}</Text>
        </View>

        <LiveStamp />
        {target.mode === "provisional" && (
          <View style={[styles.notice, { backgroundColor: th.warnSoft }]}>
            <Text style={[styles.h, { color: th.warn, textAlign: align }]}>{t.provisionalTag}</Text>
            <Text style={{ color: th.text, fontSize: 13, lineHeight: 20, textAlign: align }}>
              {target.basedOnGw < target.gameweek ? t.provisionalStarted(target.basedOnGw, target.gameweek) : t.provisionalEarly} {target.finalBy ? t.finalBy(formatWhen(target.finalBy, lang)) : ""}
            </Text>
          </View>
        )}

        <View style={[styles.hero, { backgroundColor: th.hero }]}>
          <Text style={[styles.heroKicker, { color: th.heroMuted, textAlign: align }]}>{t.decision} · {t.gameweek} {predictions.gameweek}</Text>
          {result.transfers.length === 0 ? (
            <>
              <Text style={[styles.heroTitle, { color: th.heroText, textAlign: align }]}>{t.noTransfer}</Text>
              <Text style={{ color: th.heroMuted, fontSize: 13, textAlign: align }}>{t.noTransferWhy}</Text>
            </>
          ) : result.transfers.map((x) => {
            const o = P(x.out), i = P(x.in);
            return (
              <View key={x.out} style={styles.transfer}>
                <TransferRow th={th} tag={t.out} color={th.danger} p={o} pts={t.pts} onPress={openPlayer} />
                <TransferRow th={th} tag={t.in} color="#22C47E" p={i} pts={t.pts} onPress={openPlayer} />
                <Text style={{ color: th.heroMuted, fontSize: 12, textAlign: align }}>{t.why} {whyLines(o, i)}</Text>
              </View>
            );
          })}
          <View style={styles.stats}>
            <Stat th={th} label={t.netGainN(gws.length)} value={`${result.netGain >= 0 ? "+" : ""}${result.netGain.toFixed(1)}`} />
            <Stat th={th} label={t.hit} value={result.hitCost ? `-${result.hitCost}` : "0"} />
            <Stat th={th} label={t.bankAfter} value={`£${result.bankAfter.toFixed(1)}m`} />
          </View>
        </View>

        <PlansCard />
        <CaptainCard />

        <View style={styles.sectionHead}>
          <Text style={[styles.h, { color: th.text }]}>{t.expectedTotal}</Text>
          <Text style={[styles.total, { color: th.accent }]}>{result.lineup.expectedPoints.toFixed(1)} · {result.lineup.formation}</Text>
        </View>
        <Text style={{ color: th.muted, fontSize: 12, textAlign: "center", marginTop: -8 }}>{t.tapHint}</Text>
        <Pitch lineup={result.lineup} players={idx} incoming={incoming} ptsLabel={t.pts} onPress={openPlayer} />

        <View style={[styles.bench, { backgroundColor: th.pitch }]}>
          <Text style={[styles.benchTitle, { textAlign: align }]}>{t.bench}</Text>
          <View style={styles.benchRow}>
            {result.lineup.bench.map((id, n) => (
              <View key={id} style={{ alignItems: "center", gap: 6 }}>
                <Chip p={P(id)} badge={null} isIn={incoming.has(id)} ptsLabel={t.pts} compact onPress={openPlayer} />
                <Text style={{ color: "rgba(255,255,255,0.8)", fontSize: 11, fontWeight: "700" }}>{n === 0 ? "GK" : n}</Text>
              </View>
            ))}
          </View>
        </View>

        {result.risks.length > 0 && (
          <View style={[styles.notice, { backgroundColor: th.warnSoft }]}>
            <Text style={[styles.h, { color: th.warn, textAlign: align }]}>{t.risks}</Text>
            {result.risks.map((r) => <Text key={r} style={{ color: th.text, fontSize: 13, lineHeight: 20, textAlign: align }}>• {riskText(r)}</Text>)}
          </View>
        )}

        <ChipCard />
        <SourcesCard />

        <Text style={[styles.note, { color: th.muted, textAlign: align }]}>
          {t.basis} {created}.{"\n"}{t.horizonNoteN(gws.length)}{"\n"}{t.importNote}{"\n"}{t.sellNote}
        </Text>
        <Text style={[styles.note, { color: th.muted, textAlign: "center" }]}>{t.disclaimer}</Text>
      </ScrollView>
    </SafeAreaView>
  );
}

function TransferRow({ th, tag, color, p, pts, onPress }: { th: Theme; tag: string; color: string; p: PlayerPrediction; pts: string; onPress: (id: number) => void }) {
  return (
    <Pressable onPress={() => onPress(p.id)} style={({ pressed }) => [styles.tRow, pressed && { opacity: 0.7 }]}>
      <View style={[styles.tag, { backgroundColor: color }]}><Text style={styles.tagText}>{tag}</Text></View>
      <Text numberOfLines={1} style={[styles.tName, { color: th.heroText }]}>{p.name}</Text>
      <Text style={{ color: th.heroMuted, fontSize: 13 }}>£{p.price.toFixed(1)}m</Text>
      <Text style={{ color: th.heroText, fontSize: 14, fontWeight: "800" }}>{p.xp.toFixed(1)} {pts}</Text>
    </Pressable>
  );
}

function Stat({ th, label, value }: { th: Theme; label: string; value: string }) {
  return (
    <View style={styles.stat}>
      <Text style={{ color: th.heroText, fontSize: 20, fontWeight: "900" }}>{value}</Text>
      <Text style={{ color: th.heroMuted, fontSize: 11, textAlign: "center" }}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { padding: 16, gap: 14, paddingBottom: 40 },
  topBar: { flexDirection: "row", alignItems: "center", gap: 12 },
  backBtn: { borderRadius: 12, paddingHorizontal: 12, paddingVertical: 8 },
  team: { fontSize: 20, fontWeight: "900", flex: 1 },
  hero: { borderRadius: 24, padding: 18, gap: 10 },
  heroKicker: { fontSize: 13, fontWeight: "700" },
  heroTitle: { fontSize: 20, fontWeight: "900" },
  transfer: { gap: 6, backgroundColor: "rgba(255,255,255,0.08)", borderRadius: 16, padding: 12 },
  tRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  tag: { borderRadius: 8, paddingHorizontal: 8, paddingVertical: 3, minWidth: 44, alignItems: "center" },
  tagText: { color: "#fff", fontWeight: "900", fontSize: 11 },
  tName: { fontSize: 16, fontWeight: "900", flex: 1 },
  stats: { flexDirection: "row", gap: 8 },
  stat: { flex: 1, backgroundColor: "rgba(255,255,255,0.12)", borderRadius: 14, paddingVertical: 10, alignItems: "center", gap: 2 },
  capRow: { flexDirection: "row", gap: 12 },
  capCard: { flex: 1, gap: 2, alignItems: "flex-start" },
  capBadge: { width: 30, height: 30, borderRadius: 15, alignItems: "center", justifyContent: "center", marginBottom: 6 },
  sectionHead: { flexDirection: "row", justifyContent: "space-between", alignItems: "baseline", paddingHorizontal: 4 },
  h: { fontSize: 16, fontWeight: "900" },
  total: { fontSize: 16, fontWeight: "900" },
  bench: { borderRadius: 22, padding: 14, gap: 10, opacity: 0.95 },
  benchTitle: { color: "#fff", fontSize: 14, fontWeight: "900" },
  benchRow: { flexDirection: "row", justifyContent: "space-between" },
  notice: { borderRadius: 18, padding: 14, gap: 6 },
  plan: { borderWidth: 1.5, borderRadius: 16, padding: 12, gap: 8 },
  planHead: { flexDirection: "row", alignItems: "center", gap: 8 },
  pickTag: { borderRadius: 8, paddingHorizontal: 8, paddingVertical: 3 },
  gwRow: { flexDirection: "row", gap: 6 },
  gwCell: { flex: 1, borderRadius: 10, paddingVertical: 6, alignItems: "center", gap: 1 },
  planFoot: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  capHead: { flexDirection: "row", alignItems: "center", paddingBottom: 4, borderBottomWidth: 1 },
  capLine: { flexDirection: "row", alignItems: "center", paddingVertical: 7, borderBottomWidth: StyleSheet.hairlineWidth },
  capName: { flex: 1 },
  capNum: { width: 46, textAlign: "center", fontSize: 12, fontWeight: "700" },
  cBadge: { width: 22, height: 22, borderRadius: 11, alignItems: "center", justifyContent: "center" },
  altRow: { flexDirection: "row", alignItems: "center", gap: 10, borderTopWidth: 1, paddingTop: 8 },
  note: { fontSize: 11, lineHeight: 17 },
});
