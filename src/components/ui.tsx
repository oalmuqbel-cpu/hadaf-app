import type { ReactNode } from "react";
import { Image, Pressable, StyleSheet, Text, View, type ViewStyle } from "react-native";
import { useApp, type ThemeMode } from "../store.tsx";
import { useTheme } from "../theme.ts";

/** When the live data was last read, or a plain warning that it could not be. */
export function LiveStamp() {
  const { t, lang, liveAt, liveFailed } = useApp();
  const th = useTheme();
  if (liveAt == null && !liveFailed) return null;
  const at = liveAt == null ? "" : new Date(liveAt).toLocaleTimeString(lang === "ar" ? "ar-u-nu-latn" : "en-GB", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
  return (
    <Text style={{ color: liveFailed ? th.danger : th.muted, fontSize: 12, fontWeight: "700", textAlign: "center" }}>
      {liveFailed ? t.liveStale(at) : t.liveOk(at)}
    </Text>
  );
}

export function Card({ children, style }: { children: ReactNode; style?: ViewStyle }) {
  const th = useTheme();
  return (
    <View style={[ui.card, { backgroundColor: th.card, borderColor: th.border, shadowColor: th.shadow }, style]}>{children}</View>
  );
}

export function Brand() {
  const th = useTheme();
  const { t } = useApp();
  return (
    <View style={ui.brandRow}>
      <Image source={require("../../assets/icon.png")} style={ui.logo} />
      <Text style={[ui.brand, { color: th.text }]}>{t.appName}</Text>
    </View>
  );
}

export function TopControls() {
  const th = useTheme();
  const { t, lang, setLang, themeMode, setThemeMode } = useApp();
  const modes: [ThemeMode, string][] = [["system", t.themeSystem], ["light", t.themeLight], ["dark", t.themeDark]];
  return (
    <View style={ui.controls}>
      <View style={[ui.segment, { backgroundColor: th.surface, borderColor: th.border }]}>
        {modes.map(([m, label]) => (
          <Pressable key={m} onPress={() => setThemeMode(m)}
            style={[ui.segItem, themeMode === m && { backgroundColor: th.card, shadowColor: th.shadow }, themeMode === m && ui.segActive]}>
            <Text style={{ color: themeMode === m ? th.text : th.muted, fontSize: 13, fontWeight: "700" }}>{label}</Text>
          </Pressable>
        ))}
      </View>
      <Pressable onPress={() => setLang(lang === "ar" ? "en" : "ar")} style={[ui.langPill, { borderColor: th.border }]} hitSlop={8}>
        <Text style={{ color: th.text, fontSize: 13, fontWeight: "700" }}>{t.langToggle}</Text>
      </Pressable>
    </View>
  );
}

export const ui = StyleSheet.create({
  card: { borderRadius: 20, borderWidth: 1, padding: 16, gap: 10, shadowOpacity: 1, shadowRadius: 16, shadowOffset: { width: 0, height: 6 }, elevation: 2 },
  brandRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  logo: { width: 36, height: 36, borderRadius: 10 },
  brand: { fontSize: 26, fontWeight: "900" },
  controls: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10 },
  segment: { flexDirection: "row", borderRadius: 12, borderWidth: 1, padding: 3 },
  segItem: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 9 },
  segActive: { shadowOpacity: 1, shadowRadius: 4, shadowOffset: { width: 0, height: 1 }, elevation: 1 },
  langPill: { borderWidth: 1, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 8 },
});
