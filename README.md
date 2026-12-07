# Chess Analyzer

A free chess practice app: play the computer, review your games with Stockfish, and train with puzzles,
openings, endgames and coordinates. Everything runs in your browser — no server, no account, no cost.

## Start it

Double-click **`START.cmd`**. It opens http://localhost:5180 in your browser. Close the black window to stop it.

(It needs Python, which this machine already has. A plain double-click on `index.html` won't work: browsers block
the engine when a page is opened straight from a file.)

## What's in it

The top bar (a bottom bar on phones) has five places: **Home**, **Play**, **Puzzles**, **Train** and **Stats**,
plus a sound on/off button and **Settings** (the gear).

### Home
Start a **Quick game** (random colour, your usual level), pick game settings, resume a game in progress, jump to
puzzles or training, and see your latest numbers and games.

### Play & analyse
| You want to… | Do this |
|---|---|
| Play the computer | **Quick game**, or **⋯ → New game** for strength 0–20, colour and a clock |
| Get a report on your game | It's automatic: when a game against the computer ends it's reviewed and a **Game report** shows accuracy, a "played like" rating estimate, accuracy per phase (opening / middlegame / endgame), what went well, what didn't, and the key moments to look at |
| Premove | While the computer thinks, move your piece anyway — it's highlighted blue and played the moment it's your turn (if still legal). Tap an empty square to cancel |
| Get help while playing | Settings → *Engine help during play*. Off = engine hidden until the game ends; **Hint** still shows one move (it's counted) |
| Practise your mistakes | After a review, **Practise my mistakes** puts you back before each mistake to find a better move |
| Try a different move | Click any move, play another on the board; it's kept as a side line |
| Follow the engine's idea | Click an engine line to play its first move, **+ line** adds the whole line, or **Play best move** |
| Play on, set up, import, export | The **⋯** menu: Play from here, Set up position, Import PGN/FEN, Export |
| Make notes / draw | Type under the moves (notes go into the PGN); right-click to circle, right-drag for arrows |

Keys: ← → step through moves, Home / End jump to start / end, F flips the board.

### Blindfold
Tap the eye in the top bar (or Settings → Board → Blindfold) to hide **all pieces** or only **the opponent's**.
The pieces are still there: tap a square to pick up what's on it (it appears while you hold it), then tap or drag
to move. The last move and checks stay highlighted. **Hold to peek** under the board (or hold the space bar)
shows everything for a moment. Works in every mode — games, coach, puzzles, openings, endgames.

**Voice moves:** tap **🎤 Speak moves** under the board and just say your moves — "e4", "knight f3", "bishop takes
c6", "castle", "queenside castle", "e8 queen". The mic stays on until you tap it again. If two pieces can reach the
same square it asks which one ("knight b1 c3"). You can also **type** moves the same way (e4, Nf3, O-O). With
*Read the opponent's moves aloud* (Settings → Board) the computer says its moves, so you can play without looking.
Speech recognition is the browser's own: in Chrome and Edge your voice is sent to Google or Microsoft to be turned
into text, only while the mic is on. Firefox doesn't support it; typing works everywhere.

### Coach game and Best-move challenge
Open them from **Home → Learn by playing** or **Play → ⋯**.

- **Move grades** — every move you make gets a badge on the board with a small animation: **!! Brilliant**
  (a sacrifice that works), **! Great** (the only good move), **★ Best**, **👍 Excellent**, **✓ Good**, **📖 Book**,
  **?! Inaccuracy**, **? Mistake**, **?? Blunder**. Badges also show when you step through a reviewed game.
- **Coach game** — play the computer at any level. When a move is bad (you choose: inaccuracies, mistakes or only
  blunders) the game stops and explains why in plain words — the piece left hanging, the material you'd lose, the
  mate you allow or miss. Then:
  - **Show what happens** plays the engine's punishment move by move (◀ ▶ to step, arrow keys work too).
  - **Show the better move** plays out how it could have gone.
  - **Play it out myself** lets you play on after your move against full-strength Stockfish, to feel the
    consequences for real; **Play on after the best move** does the same from the better position.
  - **Try another move** goes back and lets you try again; every move you tried stays in **Scenarios here**.
  - **Keep my move** carries on with the game.
- **Best-move challenge** — play only the engine's best move against a full-strength opponent, from the start, a
  random opening, or your Play board position. Your streak and record are tracked. Miss and you get **How my move
  unfolds** next to **How it could have been**, then continue with the best move or restart. *Strict* mode counts
  only the engine's number-one move; otherwise moves that are just as good count too.

### Puzzles
About 3,700 real puzzles (ratings 500–2900) from the Lichess puzzle database, with a puzzle rating that moves
with each result. Pick a theme (48) and easier or harder puzzles.
- **Next puzzle automatically** after you solve one (switch on the puzzle page or in Settings; you can set the wait).
  Tap *Stay here* to stop it for that puzzle.
- **◀ Previous** and the **Puzzles you've done** list take you back to any finished puzzle. Replays don't change
  your rating.
- Hint, Show solution, Retry, and Analyse any puzzle position.

### Train
**Openings** (3,865 named lines; star yours and drill them from memory), **Endgames** (12 classic positions vs
full-strength Stockfish) and **Coordinates** (30-second square-naming drill). Switch between them with the tabs at
the top of the panel; Train remembers the last one you used.

### Stats (your admin page)
- **Overview** — puzzle rating (with change over the last week), estimated strength, average accuracy (and whether
  it's going up), wins/draws/losses, a puzzle-rating chart, a game-accuracy chart, 28 days of activity, and
  results per computer level.
- **Strength report** — reads your last 50 reviewed games against the computer and your puzzle results: your
  strengths, your weaknesses (weakest phase, blunders, hanging pieces, missed wins, missed mates, king safety,
  converting won positions), puzzle themes you're good and bad at, and buttons that start the right practice.
- **Games** — every saved game, filter by won / lost / drawn / not reviewed; open, review or delete.
- **Data** — back up everything, restore a backup, download all games as PGN, reset puzzles / training, delete games.

Everything is stored in your browser on that device. Use **Stats → Data → Download backup** to move it.

### Settings
Everything can be switched off: sounds, sliding pieces, coordinates, engine arrows, eval bar, legal-move dots,
engine help during play, automatic game review, Hint and Take back buttons, next puzzle automatically, rating
pop-ups. Plus computer strength, think time, clock, engine depth, and all the looks below.

## Change the look

- **Settings** (gear, top right) has visual pickers for **12 board palettes**, **11 piece sets**, **8 piece-colour palettes** (for the
  Classic and Simple sets) and **7 app themes**, plus piece size, coordinates, arrows, eval bar, sliding pieces and
  sounds. *Custom colours* fine-tunes any single colour. Saved in your browser.
- **Add your own palettes or themes:** edit [`config.js`](config.js). It's commented — copy a block, rename it,
  change the colours, save, refresh. Default settings are at the bottom of the same file.
- **Add endgame positions:** the `ENDGAMES` list at the top of [`js/endgames.js`](js/endgames.js).
- **Layout and sizes:** [`styles.css`](styles.css).

## What's inside

| File | What it does |
|---|---|
| `config.js` | Themes, palettes, piece sets, defaults — the file to edit |
| `js/app.js` | Starts everything; the Settings page; moving between pages |
| `js/analysis.js` | Play & analyse: computer games, clock, review, mistake practice |
| `js/puzzles.js`, `js/openings.js`, `js/endgames.js`, `js/coords.js` | The trainers |
| `js/home.js`, `js/stats.js` | Home page; Stats (overview, strength report, games, data) |
| `js/voice.js` | Voice and typed moves, reading moves aloud |
| `js/judge.js`, `js/coach.js` | Move grades and explanations; Coach game and Best-move challenge |
| `js/report.js` | Game report and strength report: accuracy, phases, mistake types, rating estimate |
| `js/library.js`, `js/store.js` | Saving games and progress in the browser |
| `js/editor.js` | Set up position |
| `js/board.js`, `js/pieces.js`, `js/piece-classic.js` | The board and piece drawing |
| `js/engine.js` | Talks to Stockfish |
| `js/tree.js` | Moves and side lines; PGN in and out |
| `js/sound.js` | Move sounds (generated, no sound files) |
| `data/puzzles.json`, `data/openings.json` | Puzzle and opening data |
| `vendor/` | Stockfish 19 (lite WebAssembly), chess.js, piece sets |
| `stamp.py` | Run `py stamp.py` before publishing a change: adds fingerprints so browsers never mix old and new files |
| `serve.py`, `START.cmd` | Local web server with caching off, so edits show on refresh |

## Licences — read before putting this online

Everything here is free to use. If you **publish** the app, keep these notices:

| Part | Licence | What to do if you publish |
|---|---|---|
| Stockfish 19 (`vendor/stockfish/`) | GPL-3.0 | Keep `Copying.txt`; link to https://github.com/nmrugg/stockfish.js for the source |
| chess.js | BSD-2-Clause | Keep `vendor/chess.js.LICENSE.txt` |
| Classic pieces (cburnett), Merida | GPLv2+ | Credit Colin M.L. Burnett / Armando Hernandez Marroquin |
| Chessnut pieces | Apache 2.0 | Credit Alexis Luengas |
| Fantasy, Celtic, Spatial pieces | MIT | Credit Maurizio Monge |
| RhosGFX pieces | CC0 (public domain) | Nothing required |
| Papercut, Totoy pieces | CC BY 4.0 | Credit Nikolay Anzarov / Kosal Sen |
| Shapes pieces | CC BY-SA 4.0 | Credit flugsio; changes to these files stay CC BY-SA |
| Puzzles, opening names (Lichess) | CC0 (public domain) | Nothing required |

The piece files come from the Lichess project (github.com/lichess-org/lila), which lists these licences. Sets
marked "non-commercial" there were deliberately left out, so this app could be sold or run commercially.

## Hosting it for free (when you want to)

It's a folder of static files, so any static host works — e.g. Cloudflare Pages or GitHub Pages, both free.
Nothing is sent anywhere: games, analysis and progress stay in the player's browser (the only outside link is
"see on Lichess" under a solved puzzle).
