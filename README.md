# Chess Analyzer

A free chess practice app: play the computer, review your games with Stockfish, and train with puzzles,
openings, endgames and coordinates. Everything runs in your browser — no server, no account, no cost.

## Start it

Double-click **`START.cmd`**. It opens http://localhost:5180 in your browser. Close the black window to stop it.

(It needs Python, which this machine already has. A plain double-click on `index.html` won't work: browsers block
the engine when a page is opened straight from a file.)

## What's in it

### Play & analyse
| You want to… | Do this |
|---|---|
| Play the computer | **New game** → strength 0–20, colour, and a clock (bullet to classical) if you want one |
| Get help while playing | Tick *Engine help during play*. Off = engine hidden until the game ends; **Hint** still shows one move (it's counted) |
| Review a game | **Review this game** — marks `?!` `?` `??`, accuracy per side, a clickable graph, and "Best was…" with **Try it** |
| Practise your mistakes | After a review, **Practise my mistakes** puts you back before each mistake to find a better move |
| Try a different move | Click any move, play another on the board; it's kept as a side line. **Engine answers my moves** replies for the other side |
| Follow the engine's idea | Click an engine line to play its first move, **+ line** adds the whole line, or **Play best move** |
| Play on from any position | **Play from here** — you take the side to move against the computer |
| Set up a position | **Set up position** — place pieces, then analyse it or play it |
| Make notes | Type in the box under the moves; notes go into the PGN |
| Draw on the board | Right-click a square to circle it, right-drag for an arrow |
| Import / export | Paste a PGN or FEN from Chess.com, Lichess or anywhere; export with side lines and notes |

Opening names show above the engine as you play.

### Puzzles
About 3,700 real puzzles (ratings 500–2900) from the Lichess puzzle database. You get a puzzle rating that moves
with each result; pick a theme (forks, pins, mate in 2, endgames… 48 themes) and easier or harder puzzles.
Hint, Show solution, Retry, and Analyse any puzzle position.

### Openings
3,865 named openings. Search, star ★ the ones you play to build your list, choose White or Black, and play your
side from memory — the app plays the other side and shakes if you go wrong (after two misses it highlights the
piece). Finish a line and **Play on vs computer** from there. **Random from my list** for review.

### Endgames
12 classic positions to win or hold against full-strength Stockfish: queen, rook and two-bishop mates, key
pawn endings, opposition, Lucena, Philidor, and bishop + knight for experts. Each has a tip, Hint and Take back.

### Coordinates
30-second drill: a square is named, click it. From White's or Black's side, with or without labels.

### My games
Games against the computer save themselves (others with Export → **Save to My games**). Stats on games,
accuracy, puzzle rating (with a graph), openings, endgames and coordinates. Download all games as PGN, and
**Back up everything** / **Restore backup** to move your progress to another computer or browser.

Keys in Play & analyse: ← → step through moves, Home / End jump to start / end, F flips the board.

## Change the look

- **Settings** has visual pickers for **12 board palettes**, **11 piece sets**, **8 piece-colour palettes** (for the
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
| `js/app.js` | Starts everything; settings window; switching tabs |
| `js/analysis.js` | Play & analyse: computer games, clock, review, mistake practice |
| `js/puzzles.js`, `js/openings.js`, `js/endgames.js`, `js/coords.js` | The trainers |
| `js/progress.js`, `js/library.js`, `js/store.js` | My games, stats, saving in the browser |
| `js/editor.js` | Set up position |
| `js/board.js`, `js/pieces.js`, `js/piece-classic.js` | The board and piece drawing |
| `js/engine.js` | Talks to Stockfish |
| `js/tree.js` | Moves and side lines; PGN in and out |
| `js/sound.js` | Move sounds (generated, no sound files) |
| `data/puzzles.json`, `data/openings.json` | Puzzle and opening data |
| `vendor/` | Stockfish 19 (lite WebAssembly), chess.js, piece sets |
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
