# Guan Dan Practice — status and handoff (2026-12-01)

## Status
All 5 milestones from the build spec are complete, plus **Learner Mode** (user request).
- 82 automated tests pass (`npm test`, ~3 min including a 2,000-hand bot simulation).
- Test build (private claude.ai page): https://claude.ai/artifact/518oqCEzbwCgdJbAZtBgBZ
- Code lives in git (branch `main`) in this folder. **Not yet on GitHub** (GitHub was never connected).
  Backups were sent as zip files in the chat (latest: `guandan-practice-milestone5.zip` / `guandan-practice-latest.zip`).

## How to resume in a new session
1. Unzip the latest backup (or clone from GitHub once pushed).
2. `npm install`, then `npm test` and `npm run dev`.
3. To refresh the claude.ai test page: `npx vite build && python3 scripts/publish-artifact.py <out.html>` and publish that file.
4. To deploy for real: push to a public GitHub repo, set Settings → Pages → Source: GitHub Actions
   (workflow `.github/workflows/deploy.yml` is included).

## Rule decisions (confirmed by the user unless marked)
- Tied double tribute → each loser gives to the winner clockwise from them.
- Return tribute: natural rank ≤10; if none, the lowest card.
- Anti-tribute: losing team holds both Big Jokers (one player with 2, or 1+1). In a 1st+4th finish only last place's own jokers count (recommended default, unconfirmed).
- "A must be played" OFF = reaching A wins the match.
- No tribute → previous 1st place leads.
- Defaults from spec: realistic counts ON, A must be played ON, three strikes ON, jump past A OFF, tribute from partner in 1st+4th ON.

## Known issues / open questions
See the list in the chat message of 2026-12-01, mirrored here:
1. GitHub not connected — biggest risk; code exists only here + zip backups.
2. The claude.ai test page can't be added to the iPhone home screen and has no offline mode (needs GitHub Pages).
3. Bots only measured against other bots, never against humans. Bot-vs-bot double-win rate (50–60%) looks high.
4. Coach thresholds are heuristic; "points" costs (when no search ran) are rough.
5. Tribute cards are shown only to giver/receiver (many tables show them to everyone) — ask user.
6. Custom Sort is "select cards → tap Sort", not drag-and-drop as the spec described.
7. Learner Mode isn't saved across reloads; all four learner bots are Expert.
8. English-only language setting still shows some Chinese (rules page, toasts, tags).
9. Not tested on a physical iPhone (only emulated 844×390 and 844×330).
10. Scenario drills (stretch goal) not built.
