# Guan Dan Practice — status and handoff (2026-12-01)

## Status
All 5 milestones from the build spec are complete, plus **Learner Mode** (user request).
- 85 automated tests pass (`npm test`, ~3 min including a 2,000-hand bot simulation).
- Test build (private claude.ai page): https://claude.ai/artifact/518oqCEzbwCgdJbAZtBgBZ
- Code is on GitHub: https://github.com/jordanglickman-katagiri/guandan-practice (branch `main`).
- Site (once Pages is enabled: Settings → Pages → Source: GitHub Actions): https://jordanglickman-katagiri.github.io/guandan-practice/

## Round 2 improvements (after Milestone 5)
- Expert AI: the search only considers moves the expert rules rate as plausible → early bombs 107→~4 per 60 hands,
  overtaking partner 95→~1, bomb wars halved; spare bombs cheaper to use; stronger "stop the opponent at ≤3 cards".
- Double-win defence: after an opponent finishes 1st, bots avoid low leads the remaining opponent ("runner") can use,
  and take over partner's weak plays when the runner is next and low.
- English-only mode now strips Chinese everywhere except the Rules page glossary.
- Learner Mode saves progress (survives reload) and has per-team difficulty (e.g. Expert vs Casual).
- Tests: no-cheat tests use a fixed search size (time-limited search made them flaky under CPU load) and now
  also cover Monte Carlo positions.
- Tools: `scripts/diagnose.ts` (bot behaviour counts), `scripts/ab.ts` (A/B test vs an older version of src/).
- UI soak tests (random human behaviour, undo, menus, tribute, A-level match end, Learner reloads): no errors.

## Round 3 (user requests)
- Cards: suit sits beside the rank in the corner so stacked columns show both.
- Group button (2+ selected) → labelled column (tap label to ungroup); press-and-hold a column, then drag to reorder.
- Enter = play / confirm tribute, Esc = clear selection.
- ♫ button opens the user's Spotify playlist in the Spotify app (in-game Spotify playback isn't possible on iOS).
- Online play (src/net): host's phone runs the game; friends join via `#room-CODE` link, pick seats, bots fill the rest.
  PeerJS (WebRTC) with the public PeerJS signalling server; each phone gets only its own cards (`viewFor` = redact + rotate).
  A disconnected friend is covered by a bot after 20 s and gets the seat back on reconnect; the host resumes its room after a reload.
  Tested with 2 and 3 browser "phones" against a local signalling server (see tests/net.test.ts for the view logic).
  To test locally: run a PeerJS server on 127.0.0.1:9000 path /myapp and set
  localStorage `guandan.peerserver` = {"host":"127.0.0.1","port":9000,"path":"/myapp","secure":false}.

## Round 4 (coaching + navigation)
- Played combos display in natural order (full house triple→pair, sequences low→high).
- Expert / Compare / coach "Why?" open a full-screen Analysis page (src/ui/AnalysisPage.tsx): expert move vs
  your idea, verdict, strategy differences with principles, every option, facts, your hand highlighted.
- One expert decision per turn (cached); Compare pins it and evaluates the player's move head-to-head.
- Safeguards: the look-ahead may overrule the expert rules only by a margin that grows with the rules' preference
  (decide, coach and Compare verdict all use this); breaking a bomb for a weaker play is penalised.
- Home screen (src/ui/HomeScreen.tsx) on launch: Continue/Play, New match, Learner, Friends, Rules, Stats, Settings.

## Round 5 (bot play + learning)
- Spending strong cards: price scales with control surplus (bombs + unbeatable combos vs plays) and is lower for
  unbeatable plays. Partner: take a low lead from partner (送牌) when you're the stronger hand, overtake when the
  next opponent (≤6 cards) would beat partner cheaply, or when it lets you run out. A/B: 55% hands, 331–259 levels.
- Explanations list controls, what each opponent has passed on, and the unseen cards that could beat a move.
- Hand review "Turning points" (src/ai/review.ts, runs in the worker): replays the hand with all cards known,
  projects the result from every moment (expert-rule play-outs with common random numbers), and marks
  mistakes (the expert's own move was clearly better), hindsight-only moments, swings by others, and good plays.
- Phone layout: classic corners in played rows, partner pile placed by measured seat width, cards sized so the
  tallest hand column stays readable.

## Round 6 (journal + fixes)
- Move journal (src/ui/journal.ts, IndexedDB, last 10 matches): every hand (deal, tribute, log) + my decisions
  (move, think time, aids used, expert suggestion, coach flags). Online: my seat only until hand end.
  Export via Stats → Move journal (share sheet / download). Validate an export: `npx tsx scripts/check-journal.ts file.json`
  (replays every hand through the engine).
- Expert picks the right physical cards (refineCards: e.g. loose K♦ rather than the K♠ in a straight flush).
- Honest wording: "win the trick" only when nothing still out can beat the play; explanations list what can.
- Journal keeps a hand's saved decisions across an app reload; Stats shows when it last recorded and whether you are in the home-screen app or a browser tab (separate storage on iPhone).

## Round 7 (groups, bombs, styles)
- **Baseline for "revert the bots"**: branch `bots-2026-12-03` = bot play as of 2026-12-03 3:30pm ET (user's keyword:
  "restore bots 12/3"). To revert: copy `src/ai/` from that branch (keep newer UI files), run tests, deploy.
- Bomb rule: a play that loses a bomb (bomb count drops) is penalised unless it cuts plays-minus-bombs by 2+.
- "Check groups" button (shown when the player has grouped columns): src/ai/groups.ts judges each group vs the
  expert plan (agree / fine / costs plays / not one play), wild usage, and "bomb or not"; on your turn it also
  compares the expert's move with the best move that keeps your groups (Compare pipeline, pinned).
- Explanations mention when the expert's move breaks one of your groups, and bombs before → after.
- Play styles (expert.ts `Style`): aggressive / patient / defender ("Blocker") / teamPlayer, small nudges to rule
  scores; each match the opponents get two different styles (hidden from the player, by request) (Settings → Bot styles: Varied / All standard).
  A/B vs standard (192 hands each, 100ms budget): aggressive 105/192 hands, levels 228–187; defender 106/192,
  220–180; teamPlayer 101/192, 206–186. 'patient' failed twice (49% over 395 hands, 396–421) and is not used.
  Bomb-loss rule vs baseline: 211/395 hands, levels 450–382.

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
1. (fixed) Code pushed to GitHub. Pages must be enabled once in the repo settings.
2. The claude.ai test page can't be added to the iPhone home screen and has no offline mode (needs GitHub Pages).
3. Bots only measured against other bots, never against humans. Bot-vs-bot double-win rate (50–60%) looks high.
4. Coach thresholds are heuristic; "points" costs (when no search ran) are rough.
5. Tribute cards are shown only to giver/receiver (many tables show them to everyone) — ask user.
6. Custom Sort is "select cards → tap Sort", not drag-and-drop as the spec described.
7. (fixed) Learner Mode saving + difficulty.
8. (fixed) English-only mode.
9. Not tested on a physical iPhone (only emulated 844×390 and 844×330).
10. Scenario drills (stretch goal) not built.
