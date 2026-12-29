# Hadaf — fantasy football decision app (Expo / React Native)

Three steps: enter team ID → Analyse → decision (transfers IN/OUT, captain, vice, lineup on a pitch, bench order, risks, alternatives).

- Engine (`src/engine/`): lineup and transfer search (0-2 transfers, hits, budget, 3-per-club), pure TypeScript, unit-tested on real model output.
- Predictions: `assets/data/predictions.json` is real output of the Python model in `model/`, refreshed on `main` every 6 hours by `.github/workflows/predictions.yml`. Installed apps load it within about 5 minutes (`expo.extra.predictionsUrl`); no build needed.
- Live data (`src/engine/live.ts`): injuries, suspensions and prices are read from the game on opening, every 60 seconds and before each analysis.
- Arabic/English, light/dark.

```bash
npm install
npm test            # engine tests (node --test)
npm run typecheck
npx expo start      # open in Expo Go on a phone
```
Team import calls the game's public endpoints directly from the phone. On the web build this is blocked by the browser (CORS), so test on a phone.

