# Chess Analyzer

Play against the computer or move freely, then review the game with a real chess engine.
Go back to any move, try something different, and the engine shows how it plays out.
Everything runs in your browser — no server, no account, no cost.

## Start it

Double-click **`START.cmd`**. It opens http://localhost:5180 in your browser. Close the black window to stop it.

(It needs Python, which this machine already has. A plain double-click on `index.html` won't work: browsers block
the engine when a page is opened straight from a file.)

## How to use it

| You want to… | Do this |
|---|---|
| Play the computer | **New game** → *Play against the computer*, pick colour and strength |
| Get help while playing | Tick *Engine help during play* (New game or Settings). Off = engine stays hidden until the game ends |
| Review a finished game | **Review this game** — marks inaccuracies `?!`, mistakes `?`, blunders `??`, shows accuracy and a graph |
| Try a different move | Click any move in the list (or use ← →), then play another move on the board. It's saved as a side line |
| See where a line goes | Turn on **Engine answers my moves**: every move you try, the engine replies with its best answer |
| Use the engine's idea | Click any engine line to play its first move, or **Play best move**. In review, **Try it** plays the move you should have played |
| Keep a side line | **Make main line**; or **Delete from here** to throw it away |
| Review a game from Chess.com / Lichess | Copy its PGN there, **Import**, paste, then **Review this game** |
| Save your analysis | **Export** → copy or download the PGN (side lines included) |

Keys: ← → step through moves, Home / End jump to start / end, F flips the board.

## Change the look

- **Quick:** Settings → Theme, piece size, coordinates, arrows, eval bar, and *Custom colours* for any single colour.
  Saved in your browser.
- **Permanent / new themes:** edit [`config.js`](config.js). It's commented; copy a theme block, rename it,
  change the colours, save, refresh. The defaults (depth, strength, help-during-play) are at the bottom of the same file.
- **Layout and sizes:** [`styles.css`](styles.css).

## What's inside

| File | What it does |
|---|---|
| `config.js` | Themes and default settings — the file to edit |
| `js/app.js` | Screens, buttons, play vs computer, review |
| `js/board.js` | Draws the board, click and drag moves, arrows |
| `js/engine.js` | Talks to Stockfish |
| `js/tree.js` | The moves and every side line you try; PGN in and out |
| `vendor/stockfish/` | Stockfish 19 (lite, single-threaded WebAssembly, ~1.9 MB) |
| `vendor/chess.js` | chess.js 1.4.0 — the rules (legal moves, check, mate, PGN) |
| `serve.py`, `START.cmd` | Local web server with caching off, so edits show on refresh |

## Licences — read before putting this online

- **Stockfish** is GPL-3.0 (`vendor/stockfish/Copying.txt`). Free to use. If you **publish** the app, anyone who gets
  it must also be able to get Stockfish's source: link to https://github.com/nmrugg/stockfish.js and keep the licence
  file next to it. Using it privately has no obligations.
- **chess.js** is BSD-2-Clause (`vendor/chess.js.LICENSE.txt`): keep the licence file.
- Pieces are Unicode characters drawn by the system font, so there are no image licences to worry about.

## Hosting it for free (when you want to)

It's a folder of static files, so any static host works — e.g. Cloudflare Pages or GitHub Pages, both free.
Nothing is sent anywhere: games, analysis and settings stay in the player's browser.
