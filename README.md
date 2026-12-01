# Guan Dan Practice (掼蛋)

A practice game of Guan Dan against three AI players. See the build spec for the full feature list.

## Run it
```
npm install      # once
npm run dev      # play in the browser (from Milestone 2)
npm test         # rules-engine tests, including a 2,000-hand bot simulation
npm run demo     # watch four bots play one hand in the console
npm run sim -- 300 strong casual        # bot-vs-bot statistics (hands, teamA, teamB, ms budget)
```

## Layout
- `src/engine/` — pure rules engine (cards, combos, play generation, turn flow, tribute, levels, player views)
- `src/ai/` — bots. They only ever receive a `PlayerView` (own hand + public information)
  - `plan.ts` hand planner (fewest plays, wild use) — also powers Auto-sort
  - `knowledge.ts` card counting, unseen cards, unbeatable ("boss") checks, pass reads
  - `expert.ts` expert heuristics + determinized Monte Carlo search; `rollout.ts` fast playouts
  - `worker.ts` / `client.ts` run the AI in a Web Worker
- `tests/` — Vitest tests for every rule in Section 3 of the spec

## Deploy (GitHub Pages)
1. Push this repo to GitHub (public repo).
2. On GitHub: **Settings → Pages → Build and deployment → Source: GitHub Actions**.
3. Every push to `main` runs `.github/workflows/deploy.yml`, which builds and publishes the site to
   `https://<your-username>.github.io/guandan-practice/`.
4. On iPhone: open that URL in Safari → Share → **Add to Home Screen**. It then opens fullscreen and works offline.

## Features
- Full match rules (levels 2→A, A rule, tribute/return/anti-tribute, 接风, house-rule toggles)
- Expert / Strong / Casual bots (partner difficulty separate), running in a Web Worker
- Hint, Expert suggestion, Coach mode, Undo, post-hand Review, Stats
- Learner Mode: four expert bots, step through every move with the bot's reasoning
- Real match mode: no hints/coach/undo/tracker, realistic card counts
- Illustrated rules page and glossary (English + 中文 + pinyin)
