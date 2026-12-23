import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { AppProvider } from "../store.tsx";
import { useTheme } from "../theme.ts";

function Nav() {
  const th = useTheme();
  return (
    <>
      <StatusBar style={th.dark ? "light" : "dark"} />
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: th.bg } }} />
    </>
  );
}

export default function RootLayout() {
  return (
    <AppProvider>
      <Nav />
    </AppProvider>
  );
}
