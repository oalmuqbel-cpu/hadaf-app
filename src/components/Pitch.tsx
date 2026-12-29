import { Pressable, StyleSheet, Text, View } from "react-native";
import type { Lineup, PlayerPrediction, Position } from "../engine/types.ts";
import { useTheme } from "../theme.ts";

interface Props {
  lineup: Lineup;
  players: Map<number, PlayerPrediction>;
  incoming: Set<number>;
  ptsLabel: string;
  onPress?: (id: number) => void;
}

const ROWS: Position[] = ["FWD", "MID", "DEF", "GK"];

/** Vertical pitch, own goal at the bottom: forwards on top, goalkeeper last. */
export function Pitch({ lineup, players, incoming, ptsLabel, onPress }: Props) {
  const th = useTheme();
  const byPos = (pos: Position) => lineup.starters.filter((id) => players.get(id)?.position === pos);
  return (
    <View style={[styles.pitch, { backgroundColor: th.pitch }]}>
      {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => (
        <View key={i} style={[styles.stripe, { top: `${i * 12.5}%`, backgroundColor: i % 2 ? th.pitchStripe : "transparent" }]} />
      ))}
      <View style={[styles.border, { borderColor: th.pitchLine }]} />
      <View style={[styles.halfway, { backgroundColor: th.pitchLine }]} />
      <View style={[styles.circle, { borderColor: th.pitchLine }]} />
      <View style={[styles.boxTop, { borderColor: th.pitchLine }]} />
      <View style={[styles.boxBottom, { borderColor: th.pitchLine }]} />
      {ROWS.map((pos) => (
        <View key={pos} style={styles.row}>
          {byPos(pos).map((id) => (
            <Chip key={id} p={players.get(id)!} badge={id === lineup.captain ? "C" : id === lineup.viceCaptain ? "VC" : null}
              isIn={incoming.has(id)} ptsLabel={ptsLabel} onPress={onPress} />
          ))}
        </View>
      ))}
    </View>
  );
}

export function Chip({ p, badge, isIn, ptsLabel, compact, onPress }: { p: PlayerPrediction; badge: string | null; isIn: boolean; ptsLabel: string; compact?: boolean; onPress?: (id: number) => void }) {
  const th = useTheme();
  const flagged = p.availability < 1;
  const pts = badge === "C" ? p.xp * 2 : p.xp;
  return (
    <Pressable onPress={onPress && (() => onPress(p.id))} disabled={!onPress} hitSlop={4}
      style={({ pressed }) => [styles.chipWrap, compact && { width: 78 }, pressed && { opacity: 0.7 }]}>
      <View style={[styles.shirt, { backgroundColor: isIn ? "#FFD84A" : th.chip, borderColor: isIn ? "#FFFFFF" : "rgba(0,0,0,0.08)", borderWidth: isIn ? 2 : 1 }]}>
        <Text style={[styles.shirtText, { color: isIn ? "#111" : th.chipText }]}>{p.teamShort ?? p.team.slice(0, 3).toUpperCase()}</Text>
        {badge && <View style={[styles.badge, { backgroundColor: badge === "C" ? "#111" : "#6B7280" }]}><Text style={styles.badgeText}>{badge}</Text></View>}
        {isIn && <View style={[styles.inTag, { backgroundColor: "#0A8F59" }]}><Text style={styles.badgeText}>IN</Text></View>}
      </View>
      <View style={[styles.label, { backgroundColor: th.chip }]}>
        <Text numberOfLines={1} style={[styles.name, { color: th.chipText }]}>{p.name}</Text>
        <View style={[styles.ptsBar, { backgroundColor: flagged ? th.warn : th.accent }]}>
          <Text style={[styles.pts, { color: flagged ? "#fff" : th.accentText }]}>{pts.toFixed(1)}{flagged ? " !" : ""}</Text>
        </View>
      </View>
      <Text numberOfLines={1} style={styles.opp}>{p.opponent}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  pitch: { borderRadius: 22, paddingVertical: 18, gap: 10, overflow: "hidden" },
  stripe: { position: "absolute", left: 0, right: 0, height: "12.5%" },
  border: { position: "absolute", top: 8, bottom: 8, left: 8, right: 8, borderWidth: 1.5, borderRadius: 6 },
  halfway: { position: "absolute", left: 8, right: 8, top: "50%", height: 1.5 },
  circle: { position: "absolute", width: 90, height: 90, borderRadius: 45, borderWidth: 1.5, top: "50%", left: "50%", marginTop: -45, marginLeft: -45 },
  boxTop: { position: "absolute", top: 8, left: "28%", right: "28%", height: "11%", borderWidth: 1.5, borderTopWidth: 0 },
  boxBottom: { position: "absolute", bottom: 8, left: "28%", right: "28%", height: "11%", borderWidth: 1.5, borderBottomWidth: 0 },
  row: { flexDirection: "row", justifyContent: "space-evenly", paddingHorizontal: 6 },
  chipWrap: { width: 72, flexShrink: 1, alignItems: "center" },
  shirt: { width: 40, height: 40, borderRadius: 12, alignItems: "center", justifyContent: "center", borderWidth: 1 },
  shirtText: { fontSize: 11, fontWeight: "900", letterSpacing: 0.3 },
  label: { marginTop: 4, width: "100%", borderRadius: 8, overflow: "hidden", alignItems: "center" },
  name: { fontSize: 11, fontWeight: "800", paddingHorizontal: 4, paddingVertical: 3 },
  ptsBar: { width: "100%", alignItems: "center", paddingVertical: 2 },
  pts: { fontSize: 11, fontWeight: "900" },
  opp: { fontSize: 9, color: "rgba(255,255,255,0.85)", marginTop: 2, fontWeight: "600" },
  badge: { position: "absolute", top: -7, left: -9, borderRadius: 9, minWidth: 20, height: 18, alignItems: "center", justifyContent: "center", paddingHorizontal: 4 },
  inTag: { position: "absolute", top: -7, right: -9, borderRadius: 9, height: 18, alignItems: "center", justifyContent: "center", paddingHorizontal: 4 },
  badgeText: { color: "#fff", fontSize: 10, fontWeight: "900" },
});
