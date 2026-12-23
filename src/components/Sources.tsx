import type { ReactNode } from "react";
import { Linking, Pressable, StyleSheet, Text, View } from "react-native";
import type { AnalysisSource, PlayerPrediction } from "../engine/types.ts";
import { useApp } from "../store.tsx";
import { useTheme } from "../theme.ts";
import { Card } from "./ui.tsx";

const open = (url: string) => { Linking.openURL(url).catch(() => { /* no browser available */ }); };

function useFormat() {
  const { lang } = useApp();
  const locale = lang === "ar" ? "ar-u-ca-gregory-nu-latn" : "en-GB";
  return {
    align: lang === "ar" ? "right" as const : "left" as const,
    row: { flexDirection: lang === "ar" ? "row-reverse" as const : "row" as const },
    day: (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString(locale, { day: "numeric", month: "short" }),
  };
}

/** Every source behind the loaded predictions, its date, and whether it changes the numbers. */
export function SourcesCard() {
  const th = useTheme();
  const { t, predictions } = useApp();
  const f = useFormat();
  const sources = predictions.sources ?? [];
  if (sources.length === 0) return null;
  const detail = (s: AnalysisSource) => [
    s.gws ? t.srcGw(s.gws) : s.gw ? t.srcGw([s.gw]) : null, s.clubs ? t.srcClubs(s.clubs) : null, s.asOf ? f.day(s.asOf) : null,
  ].filter(Boolean).join(" · ");
  return (
    <Card>
      <Text style={[styles.h, { color: th.text, textAlign: f.align }]}>{t.srcTitle}</Text>
      <Text style={{ color: th.muted, fontSize: 12, textAlign: f.align }}>{t.srcIntro}</Text>
      {(["numbers", "warning", "info"] as const).map((use) => {
        const rows = sources.filter((s) => s.use === use);
        return rows.length === 0 ? null : (
          <View key={use} style={{ gap: 2 }}>
            <Text style={[styles.sub, { color: use === "numbers" ? th.accent : use === "warning" ? th.warn : th.muted, textAlign: f.align }]}>{t.srcUse[use]}</Text>
            {rows.map((s) => (
              <Pressable key={s.id} disabled={!s.url} accessibilityRole={s.url ? "link" : "text"} onPress={() => s.url && open(s.url)}
                style={({ pressed }) => [styles.line, f.row, { borderColor: th.border, opacity: pressed ? 0.6 : 1 }]}>
                <Text style={[styles.name, { color: th.text, textAlign: f.align }]}>{t.srcNames[s.id]}</Text>
                <Text style={{ color: th.muted, fontSize: 12 }}>{detail(s)}</Text>
              </Pressable>
            ))}
          </View>
        );
      })}
    </Card>
  );
}

/** What each outside source says about one player. `official` is the game's own chance of playing (0..100). */
export function IntelCard({ p, official }: { p: PlayerPrediction; official: number }) {
  const th = useTheme();
  const { t, lang, predictions } = useApp();
  const f = useFormat();
  const x = p.intel;
  if (!x) return null;
  const nameOf = (id: string) => t.srcNames[id] ?? id;
  const dateOf = (id: string) => predictions.sources?.find((s) => s.id === id)?.asOf;
  const chance = (v: number) => (v >= 100 ? t.intelFit : v <= 0 ? t.intelOut : `${v}%`);
  const tone = (v: number) => (v >= 100 ? th.accent : v <= 0 ? th.danger : th.warn);
  const Line = ({ label, note, value, color }: { label: string; note?: string; value: string; color?: string }) => (
    <View style={[styles.line, f.row, { borderColor: th.border }]}>
      <View style={{ flex: 1 }}>
        <Text style={{ color: th.text, fontSize: 13, fontWeight: "700", textAlign: f.align }}>{label}</Text>
        {!!note && <Text style={{ color: th.muted, fontSize: 11, textAlign: f.align }}>{note}</Text>}
      </View>
      <Text style={{ color: color ?? th.text, fontSize: 13, fontWeight: "900" }}>{value}</Text>
    </View>
  );
  const Block = ({ title, children }: { title: string; children: ReactNode }) => (
    <View style={{ gap: 2 }}>
      <Text style={[styles.sub, { color: th.muted, textAlign: f.align }]}>{title}</Text>
      {children}
    </View>
  );
  const Tiles = ({ items }: { items: [string, string][] }) => (
    <View style={[f.row, { gap: 8, marginTop: 4 }]}>
      {items.map(([label, value]) => (
        <View key={label} style={[styles.tile, { backgroundColor: th.surface }]}>
          <Text style={{ color: th.text, fontSize: 16, fontWeight: "900" }}>{value}</Text>
          <Text style={{ color: th.muted, fontSize: 11, fontWeight: "700" }}>{label}</Text>
        </View>
      ))}
    </View>
  );
  const pct = (v: number) => `${Math.round(v * 100)}%`;
  const trackers = Object.entries(x.trackers ?? {});
  const xi = Object.entries(x.xi ?? {});
  const pieces = Object.entries(x.setPieces ?? {});
  return (
    <Card>
      <Text style={[styles.h, { color: th.text, textAlign: f.align }]}>{t.intelTitle}</Text>
      {x.quotes?.map((q) => (
        <Pressable key={q.url} accessibilityRole="link" onPress={() => open(q.url)} style={({ pressed }) => [styles.quote, { backgroundColor: th.warnSoft, opacity: pressed ? 0.7 : 1 }]}>
          <Text style={{ color: th.text, fontSize: 13, lineHeight: 20, textAlign: f.align }}>{q[lang]}</Text>
          <Text style={{ color: th.accent, fontSize: 12, fontWeight: "700", textAlign: f.align }}>{t.openSource}: {q.source} · {f.day(q.date)}</Text>
        </Pressable>
      ))}
      {trackers.length > 0 && (
        <Block title={t.intelStatus}>
          <Line label={t.intelOfficial} value={chance(official)} color={tone(official)} />
          {trackers.map(([id, v]) => (
            <Line key={id} label={nameOf(id)} note={[v.until && v.pct < 100 ? `${t.intelBack} ${f.day(v.until)}` : null, f.day(v.asOf)].filter(Boolean).join(" · ")}
              value={chance(v.pct)} color={tone(v.pct)} />
          ))}
          {x.conflict && <Text style={{ color: th.warn, fontSize: 12, fontWeight: "700", textAlign: f.align, marginTop: 4 }}>{t.conflictRisk}</Text>}
        </Block>
      )}
      {xi.length > 0 && (
        <Block title={t.intelXi}>
          {xi.map(([id, starts]) => {
            const d = dateOf(`${id}Xi`);
            return <Line key={id} label={nameOf(`${id}Xi`)} note={d ? f.day(d) : undefined} value={starts ? t.intelIn : t.intelNotIn} color={starts ? th.accent : th.muted} />;
          })}
        </Block>
      )}
      {pieces.length > 0 && (
        <Block title={t.intelPieces}><Tiles items={pieces.map(([k, n]) => [t.pieceNames[k], t.pieceRank(n)])} /></Block>
      )}
      {x.market && (
        <Block title={t.intelMarket}><Tiles items={[[t.marketGf, x.market.gf.toFixed(1)], [t.marketGa, x.market.ga.toFixed(1)], [t.marketWin, pct(x.market.win)]]} /></Block>
      )}
      {x.top100 && (
        <Block title={t.intelTop}><Tiles items={[[t.topOwn, pct(x.top100.own)], [t.topCap, pct(x.top100.cap)]]} /></Block>
      )}
    </Card>
  );
}

const styles = StyleSheet.create({
  h: { fontSize: 16, fontWeight: "900" },
  sub: { fontSize: 12, fontWeight: "800", marginTop: 4 },
  line: { alignItems: "center", gap: 10, paddingVertical: 8, borderBottomWidth: StyleSheet.hairlineWidth },
  name: { flex: 1, fontSize: 14, fontWeight: "700" },
  quote: { borderRadius: 14, padding: 12, gap: 4 },
  tile: { flex: 1, borderRadius: 12, paddingVertical: 8, alignItems: "center", gap: 1 },
});
