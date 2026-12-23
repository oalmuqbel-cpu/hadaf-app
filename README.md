# Hadaf — fantasy football decision app (Expo / React Native)

Three steps: enter team ID → Analyse → decision (transfers IN/OUT, captain, vice, lineup on a pitch, bench order, risks, alternatives).

- Engine (`src/engine/`): lineup and transfer search (0-2 transfers, hits, budget, 3-per-club), pure TypeScript, unit-tested on real model output.
- Predictions: `assets/data/predictions.json` is real output of the Python model (fpl-intel). Set `expo.extra.predictionsUrl` in app.json to a hosted file to refresh without an app update.
- Arabic/English, light/dark.

```bash
npm install
npm test            # engine tests (node --test)
npm run typecheck
npx expo start      # open in Expo Go on a phone
```
Team import calls the game's public endpoints directly from the phone. On the web build this is blocked by the browser (CORS), so test on a phone.

