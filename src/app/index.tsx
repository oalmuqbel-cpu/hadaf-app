import { router } from "expo-router";
import { useEffect, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { SourcesCard } from "../components/Sources.tsx";
import { Brand, Card, LiveStamp, TopControls } from "../components/ui.tsx";
import { importTeam } from "../engine/fplApi.ts";
import { formatWhen } from "../engine/gameweek.ts";
import { analyse } from "../engine/analyse.ts";
import type { Chip } from "../engine/types.ts";
import { useApp } from "../store.tsx";
import { useTheme } from "../theme.ts";

export default function Home() {
  const { t, lang, target, refresh, setTeam, setResult, savedTeamId, saveTeamId } = useApp();
  const th = useTheme();
  const [teamId, setTeamId] = useState("");
  const [ft, setFt] = useState(1);
  const [chips, setChips] = useState<Chip[]>([]);
  const toggleChip = (c: Chip) => setChips(chips.includes(c) ? chips.filter((x) => x !== c) : [...chips, c]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showHow, setShowHow] = useState(false);
  useEffect(() => { if (savedTeamId && !teamId) setTeamId(savedTeamId); }, [savedTeamId]);
  const align = lang === "ar" ? "right" : "left";
  const deadline = formatWhen(target.deadline, lang);
  const unavailable = target.mode === "unavailable";
  const finalNote = target.finalBy ? t.finalBy(formatWhen(target.finalBy, lang)) : "";
  const stageNote = target.mode === "provisional"
    ? `${target.basedOnGw < target.gameweek ? t.provisionalStarted(target.basedOnGw, target.gameweek) : t.provisionalEarly} ${finalNote}`
    : unavailable ? `${t.unavailableNote} ${finalNote}` : null;

  async function onAnalyse() {
    if (unavailable) return;
    const id = Number(teamId.trim());
    if (!Number.isInteger(id) || id <= 0) { setError(t.errInvalid); return; }
    setBusy(true); setError(null);
    try {
      // Never analyse on old injury news: no live flags, no advice.
      const fresh = await refresh();
      if (fresh.mode === "unavailable") return;
      const team = await importTeam(id, fresh.gameweek);
      team.freeTransfers = ft;
      team.chips = chips;
      saveTeamId(String(id));
      setTeam(team);
      await new Promise((r) => setTimeout(r, 30)); // let the spinner paint before the search
      setResult(analyse(team, fresh.predictions));
      router.push("/result");
    } catch (e) {
      setError((e as Error).message === "team_not_found" ? t.errNotFound : t.errNetwork);
    } finally {
      setBusy(false);
    }
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: th.bg }}>
      <ScrollView contentContainerStyle={styles.wrap} keyboardShouldPersistTaps="handled">
        <Brand />
        <TopControls />
        <LiveStamp />

        <View style={[styles.hero, { backgroundColor: th.hero }]}>
          <Text style={[styles.heroKicker, { color: th.heroMuted, textAlign: align }]}>{t.tagline}</Text>
          <Text style={[styles.heroTitle, { color: th.heroText, textAlign: align }]}>{t.gameweek} {target.gameweek}</Text>
          <View style={[styles.pillRow, { flexDirection: lang === "ar" ? "row-reverse" : "row" }]}>
            {deadline !== "" && (
              <View style={styles.deadlinePill}>
                <Text style={{ color: th.heroText, fontSize: 13, fontWeight: "700" }}>{t.deadline} · {deadline}</Text>
              </View>
            )}
            {target.mode !== "final" && (
              <View style={[styles.deadlinePill, { backgroundColor: th.warn }]}>
                <Text style={{ color: "#fff", fontSize: 13, fontWeight: "800" }}>{unavailable ? t.unavailableTitle(target.gameweek) : t.provisionalTag}</Text>
              </View>
            )}
          </View>
          {stageNote && <Text style={[styles.stageNote, { color: th.heroText, textAlign: align }]}>{stageNote}</Text>}
        </View>

        <Card>
          <Text style={[styles.h, { color: th.text, textAlign: align }]}>{t.step1}</Text>
          <TextInput value={teamId} onChangeText={setTeamId} keyboardType="number-pad" placeholder={t.teamIdPlaceholder}
            placeholderTextColor={th.muted}
            style={[styles.input, { color: th.text, backgroundColor: th.surface, borderColor: th.border, textAlign: align }]} />
          <Pressable onPress={() => setShowHow(!showHow)} hitSlop={8}>
            <Text style={[styles.howLink, { color: th.accent, textAlign: align }]}>{showHow ? "▾" : "▸"} {t.howToFind}</Text>
          </Pressable>
          {showHow && (
            <View style={[styles.howBox, { backgroundColor: th.accentSoft }]}>
              {t.howSteps.map((step, n) => (
                <View key={n} style={styles.howRow}>
                  <View style={[styles.stepNum, { backgroundColor: th.accent }]}><Text style={{ color: th.accentText, fontWeight: "800", fontSize: 12 }}>{n + 1}</Text></View>
                  <Text style={[styles.howStep, { color: th.text, textAlign: align }]}>{step}</Text>
                </View>
              ))}
            </View>
          )}
          <Text style={[styles.label, { color: th.text, textAlign: align }]}>{t.freeTransfers}</Text>
          <View style={styles.ftRow}>
            {[0, 1, 2, 3, 4, 5].map((n) => (
              <Pressable key={n} onPress={() => setFt(n)}
                style={[styles.ft, { backgroundColor: n === ft ? th.accent : th.surface, borderColor: n === ft ? th.accent : th.border }]}>
                <Text style={{ color: n === ft ? th.accentText : th.text, fontWeight: "800", fontSize: 16 }}>{n}</Text>
              </Pressable>
            ))}
          </View>
          <Text style={[styles.label, { color: th.text, textAlign: align }]}>{t.chipsTitle}</Text>
          <Text style={{ color: th.muted, fontSize: 12, textAlign: align }}>{t.chipsHint}</Text>
          <View style={styles.chipGrid}>
            {(["benchboost", "triplecaptain", "wildcard", "freehit"] as Chip[]).map((c) => {
              const on = chips.includes(c);
              return (
                <Pressable key={c} onPress={() => toggleChip(c)}
                  style={[styles.chipBtn, { backgroundColor: on ? th.accentSoft : th.surface, borderColor: on ? th.accent : th.border }]}>
                  <View style={[styles.tick, { borderColor: on ? th.accent : th.muted, backgroundColor: on ? th.accent : "transparent" }]}>
                    {on && <Text style={{ color: th.accentText, fontSize: 11, fontWeight: "900" }}>✓</Text>}
                  </View>
                  <Text style={{ color: th.text, fontWeight: "700", fontSize: 14 }}>{t.chipNames[c]}</Text>
                </Pressable>
              );
            })}
          </View>
          {(chips.includes("wildcard") || chips.includes("freehit")) && <Text style={{ color: th.muted, fontSize: 12, textAlign: align }}>{t.chipLater}</Text>}
        </Card>

        <Pressable onPress={onAnalyse} disabled={busy || unavailable} style={({ pressed }) => [styles.cta, { backgroundColor: unavailable ? th.muted : th.accent, opacity: busy || pressed ? 0.85 : 1, shadowColor: th.accent }]}>
          {busy ? <ActivityIndicator color={th.accentText} /> : <Text style={[styles.ctaText, { color: th.accentText }]}>{unavailable ? t.waitBtn : t.step2}</Text>}
        </Pressable>
        {error && <Text style={[styles.error, { color: th.danger, backgroundColor: th.dangerSoft, textAlign: align }]}>{error}</Text>}
        <SourcesCard />
        <Text style={[styles.soon, { color: th.muted }]}>{t.screenshotSoon}</Text>
        <Text style={[styles.disclaimer, { color: th.muted }]}>{t.disclaimer}</Text>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  wrap: { padding: 20, gap: 16, paddingBottom: 40 },
  hero: { borderRadius: 24, padding: 22, gap: 6 },
  heroKicker: { fontSize: 14, fontWeight: "600" },
  heroTitle: { fontSize: 40, fontWeight: "900", letterSpacing: -0.5 },
  pillRow: { flexWrap: "wrap", gap: 8, marginTop: 4 },
  deadlinePill: { backgroundColor: "rgba(255,255,255,0.16)", borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6 },
  stageNote: { fontSize: 13, lineHeight: 20, fontWeight: "600", marginTop: 6 },
  h: { fontSize: 18, fontWeight: "800" },
  input: { borderWidth: 1, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 14, fontSize: 20, fontWeight: "700", letterSpacing: 1 },
  howLink: { fontSize: 14, fontWeight: "700" },
  howBox: { borderRadius: 14, padding: 12, gap: 10 },
  howRow: { flexDirection: "row", gap: 10, alignItems: "flex-start" },
  stepNum: { width: 22, height: 22, borderRadius: 11, alignItems: "center", justifyContent: "center", marginTop: 1 },
  howStep: { fontSize: 14, lineHeight: 21, flex: 1 },
  label: { fontSize: 14, fontWeight: "700", marginTop: 4 },
  ftRow: { flexDirection: "row", gap: 8 },
  ft: { flex: 1, height: 44, borderRadius: 12, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  chipGrid: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chipBtn: { flexGrow: 1, flexBasis: "45%", flexDirection: "row", alignItems: "center", gap: 8, borderWidth: 1, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 11 },
  tick: { width: 20, height: 20, borderRadius: 6, borderWidth: 2, alignItems: "center", justifyContent: "center" },
  cta: { borderRadius: 18, paddingVertical: 18, alignItems: "center", shadowOpacity: 0.35, shadowRadius: 14, shadowOffset: { width: 0, height: 8 }, elevation: 4 },
  ctaText: { fontSize: 19, fontWeight: "900" },
  error: { fontSize: 14, borderRadius: 12, padding: 12, overflow: "hidden" },
  soon: { fontSize: 12, textAlign: "center" },
  disclaimer: { fontSize: 11, textAlign: "center", lineHeight: 17 },
});
