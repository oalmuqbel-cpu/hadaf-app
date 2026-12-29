import { useMemo } from "react";
import { StyleSheet, Text, View } from "react-native";
import { replacesSquad } from "../engine/chips.ts";
import { indexPlayers, xpAt } from "../engine/optimizer.ts";
import type { ChipAdvice, PlayerPrediction } from "../engine/types.ts";
import { useApp } from "../store.tsx";
import { useTheme } from "../theme.ts";
import { Chip, Pitch } from "./Pitch.tsx";
import { Card } from "./ui.tsx";

/** For every chip the user still has: the gameweek to play it in, the gain per gameweek and the squad. */
export function ChipAdviceCard({ onPress }: { onPress: (id: number) => void }) {
  const { t, lang, result, team } = useApp();
  const th = useTheme();
  const align = lang === "ar" ? "right" : "left";
  const used = team?.chipsUsed ?? [];
  if (!result || (result.chipAdvice.length === 0 && used.length === 0)) return null;
  return (
    <Card>
      <Text style={[styles.h, { color: th.text, textAlign: align }]}>{t.chipAdviceTitle}</Text>
      {team?.chipsDetected && <Text style={[styles.small, { color: th.muted, textAlign: align }]}>{t.chipsDetected}</Text>}
      {used.map((c) => (
        <Text key={c} style={[styles.small, { color: th.warn, textAlign: align }]}>{t.chipAlreadyUsed(t.chipNames[c])}</Text>
      ))}
      {result.chipAdvice.map((c) => <Row key={c.chip} advice={c} onPress={onPress} />)}
    </Card>
  );
}

function Row({ advice: c, onPress }: { advice: ChipAdvice; onPress: (id: number) => void }) {
  const { t, lang, predictions } = useApp();
  const th = useTheme();
  const align = lang === "ar" ? "right" : "left";
  const gws = predictions.gameweeks ?? [predictions.gameweek];
  const best = c.bestIndex;
  const now = best === 0;
  // The pitch shows next-gameweek points and opponents: re-base them on the chip's gameweek.
  const players = useMemo<Map<number, PlayerPrediction>>(() => {
    if (best === null || !c.lineup) return new Map();
    const ids = new Set([...c.lineup.starters, ...c.lineup.bench]);
    return indexPlayers(predictions.players.filter((p) => ids.has(p.id)).map((p) => ({
      ...p, xp: xpAt(p, best), opponent: p.oppByGw?.[best] ?? p.opponent, availability: p.availByGw?.[best] ?? p.availability,
    })));
  }, [c, best, predictions]);
  return (
    <View style={[styles.box, { borderColor: now ? th.accent : th.border, backgroundColor: now ? th.accentSoft : th.surface }]}>
      <Text style={[styles.title, { color: th.text, textAlign: align }]}>
        {t.chipNames[c.chip]}: {best === null ? t.chipNoWeek : now ? t.chipPlayNow(gws[0]) : t.chipWait(gws[best])}
      </Text>
      <Text style={[styles.small, { color: th.muted, textAlign: align }]}>{t.chipGain[c.chip]}</Text>
      <View style={styles.weeks}>
        {c.valueByGw.map((v, k) => (
          <View key={k} style={[styles.week, { backgroundColor: k === best ? th.accent : th.card }]}>
            <Text style={{ color: k === best ? th.accentText : th.muted, fontSize: 10, fontWeight: "700" }}>{t.gwShort}{gws[k]}</Text>
            <Text style={{ color: k === best ? th.accentText : th.text, fontSize: 15, fontWeight: "900" }}>{`\u200E+${v.toFixed(1)}`}</Text>
            {k === best && <Text style={{ color: th.accentText, fontSize: 10, fontWeight: "800" }}>{t.bestGw}</Text>}
          </View>
        ))}
      </View>
      {c.close && <Text style={[styles.small, { color: th.warn, textAlign: align }]}>{t.chipClose}</Text>}
      <Text style={[styles.small, { color: th.muted, textAlign: align }]}>
        {c.windowCovered ? t.chipLastWeek(c.untilGw) : t.chipLaterWeeks(gws[c.valueByGw.length - 1], c.untilGw)}
      </Text>
      {now && replacesSquad(c.chip) && <Text style={[styles.small, { color: th.text, fontWeight: "700", textAlign: align }]}>{t.chipSkipTransfers}</Text>}
      {c.lineup && best !== null && (
        <>
          <Text style={[styles.title, { color: th.text, textAlign: align, marginTop: 4 }]}>{t.chipSquad(gws[best])} · {c.lineup.expectedPoints.toFixed(1)}</Text>
          <Pitch lineup={c.lineup} players={players} incoming={NONE} ptsLabel={t.pts} onPress={onPress} />
          <View style={[styles.bench, { backgroundColor: th.pitch }]}>
            {c.lineup.bench.map((id) => <Chip key={id} p={players.get(id)!} badge={null} isIn={false} ptsLabel={t.pts} onPress={onPress} />)}
          </View>
        </>
      )}
    </View>
  );
}

const NONE = new Set<number>();

const styles = StyleSheet.create({
  h: { fontSize: 16, fontWeight: "900" },
  title: { fontSize: 15, fontWeight: "900", lineHeight: 22 },
  small: { fontSize: 12, lineHeight: 18 },
  box: { borderWidth: 1.5, borderRadius: 16, padding: 12, gap: 8 },
  weeks: { flexDirection: "row", gap: 6 },
  week: { flex: 1, borderRadius: 10, paddingVertical: 6, alignItems: "center", gap: 1 },
  bench: { borderRadius: 18, paddingVertical: 12, paddingHorizontal: 6, flexDirection: "row", justifyContent: "space-evenly" },
});
