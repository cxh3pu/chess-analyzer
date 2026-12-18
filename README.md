# Atlas Chess Analyzer

A free chess practice app: play the computer, review your games with Stockfish, and train with puzzles,
openings, endgames and coordinates. Everything runs in your browser — no server, no account, no cost.

## Start it

Double-click **`START.cmd`**. It opens http://localhost:5180 in your browser. Close the black window to stop it.

(It needs Python, which this machine already has. A plain double-click on `index.html` won't work: browsers block
the engine when a page is opened straight from a file.)

## Install it on your phone

Open the site on your phone and install it: **Settings → Install on this device → Install the app** (Android and
Chrome or Edge on a computer). On iPhone or iPad, open it in Safari, tap **Share**, then **Add to Home Screen**.
It then opens full screen from your home screen and works without a connection: bots, your Rival, puzzles, training,
analysis and reviews. Online games still need one. Updates arrive by themselves the next time it opens online.

## What's in it

The top bar (a bottom bar on phones) has six places: **Home**, **Play** (every way to play: quick game, bots, your
Rival, a friend, coach game, best-move challenge, blindfold), **Analyse** (the analysis board), **Learn** (opening
courses, any opening line, your mistakes, endgames, coordinates), **Puzzles** and **Stats**, plus a sound on/off button
and **Settings** (the gear). Every page starts with a breadcrumb (for example *Learn › Openings*) that takes you back
up a level. The **‹** at the top left goes back to wherever you were —
so do the browser's back button and the phone's back gesture. Every page and tab is its own step, so you can always
go back and forward.

### Home
**Today's training** is a four-item plan for every day — 10 puzzles, clear your due mistakes, one real game you then
study, one skill drill — with a day streak and a four-week calendar. Below it: start a **Quick game**, **Choose a
bot**, **Play a friend**, resume a game, and see your latest numbers and games.

### Your Rival
**Play → ⋯ → Your Rival** (or **Your Rival** on Home). It first measures how strong you are with a four-part
test of 17 positions: tactics, defence (one natural move loses: play a safe one), openings and strategy (calm
positions with no tactic, scored on how much your move gives away). Each part gets harder when you're right and
easier when you're wrong. The **strength profile** puts that together with your reviewed games (how you play the
opening, middlegame and endgame, your endgame lessons, and your results) as six ratings, marks your weakest part with
a link to train it, and the Rival aims at it. Real games count most in the overall number. Then it always plays a bit above you — and picks the moves that are hardest for *you*: forcing
moves and kingside pressure, keeping the tension, and steering towards your weakest phase (it trades into endgames
if those are your weak spot, takes you out of book early if it's openings). Win and it pushes harder; lose and it
eases off, so you're always at the edge. Your strength (with a ± that shrinks as you play) and a chart of it over
time are on the Rival page; every game is reviewed and corrects the estimate.

### Bots
Twelve opponents from **Pip (400)** to **Stockfish (3200)**. The weak ones look only a move or two ahead and
sometimes play a worse move on purpose, like a real beginner; from 1400 up they use Stockfish's own rating limit.
Every result moves your **bot rating**, and the page suggests the next bot to beat — climb the ladder.
Each bot has its own portrait, which also shows beside the move status while you play it.

### Play a friend online
**Play → ⋯ → Play a friend online** (or **Play a friend** on Home): create a game, then copy or share the link (or
read out the 6-letter code). Your friend opens it and the game starts — choose colours and a clock first. There's
chat, draw offers, resign and rematch (colours swap); finished games are saved and can be analysed like any other.
If either of you reloads or loses signal, the game reconnects by itself.

How it connects: moves and chat go straight from one browser to the other (WebRTC). To find each other, the two
browsers first swap a few set-up messages through free public MQTT brokers (HiveMQ, EMQX, Eclipse Mosquitto),
encrypted with a key made from the game code so the brokers can't read them; a Google STUN server tells each
browser its public internet address. No account, nothing stored on a server. Limits: those are free services with
no guarantee, and some strict networks (some mobile carriers, office firewalls) block direct connections — then
the game can't start — unless a relay is set up.

**Relay for mobile data (TURN):** on most mobile networks phones can't connect directly, so the game goes through
a relay. Set one up once with a free Cloudflare account — see [`turn-worker/README.md`](turn-worker/README.md)
(about 10 minutes) — and put its address in `TURN_URL` in `config.js`. Anyone can also paste a relay address in
*Settings → Online play* and press **Test relay**. Games stay end-to-end encrypted through the relay.

### Play & analyse
| You want to… | Do this |
|---|---|
| Play the computer | **Play → Quick game**, or **Play → Custom game** for strength 0–20, colour, a clock and a start position |
| Get a report on your game | It's automatic: when a game against the computer ends it's reviewed and a **Game report** shows accuracy, a "played like" rating estimate, accuracy per phase (opening / middlegame / endgame), what went well, what didn't, and the key moments to look at |
| Premove | While the computer thinks, move your piece anyway — it's highlighted blue and played the moment it's your turn (if still legal). Tap an empty square to cancel |
| Get help while playing | Settings → *Engine help during play*. Off = engine hidden until the game ends; **Hint** still shows one move (it's counted) |
| My repertoire | Learn → Openings: pick one opening as White and an answer to 1.e4, 1.d4 and 1.c4/1.Nf3 as Black. Their lines come first in your practice, the card shows the next line to learn or practise, and each game review says where you (or your opponent) left it |
| Try it out | On the analysis board (**Play it out from here, graded**: as White or as Black, from any position), in coach games (**Play it out myself** / **Play on after the best move**, which also offer **Play a game from here**), in the guided review and in Learn → Mistakes, once the answer shows, **Play the best move out** (or **Play my move out**) lets you play on from there. The engine answers with the other side's strongest reply, or tap **I'll play Black** (or White) to make the reply you were worried about and find the answer yourself. Each of your moves is graded against the engine. **Back to the review** (or **Back to the position**) returns to the same move |
| Guided review | After a review, **Guided review** takes you through every move you played, in game order. Best moves and book moves are shown and you go on; for every other move you try to find a better one. **Only the ones to improve** skips the best moves and takes each inaccuracy, mistake, miss and blunder, plus moves that cost a pawn or more once the game was already won or lost (when winning chances hardly move, so the grade doesn't change). You try to find the better move, then see the best move, the line that follows and what went wrong with yours |
| Stricter grades | **Settings → Analysis → Move grading**. *Atlas* (the default) calls a move an inaccuracy, mistake or blunder when it loses 10, 20 or 30% of your winning chances. *Chess.com-style* uses 5, 10 and 20%, so more moves are flagged, closer to what Chess.com shows. Accuracy is the same either way |
| Misses | A **Miss** (pink ✗) is a move that let a chance go: your opponent's last move was a mistake or blunder that left you clearly better (60% or more), and your move gave a real part of it back. It counts with your mistakes in the report, the guided review and Learn → Mistakes. The live coach marks misses too: it compares your chances before the computer's reply with after it |
| Review the other side | **Report for: White / Black** at the top of the game report switches the report, "where it went wrong" and the guided review to either side. At the end of a guided review, **Now review …'s moves** does the other side |
| See the board from Black's side | **Flip board** under the board (or F) works on every page. On the analysis board, **View from: White / Black** does the same |
| Full screen | **Full screen** under the board. On a phone it turns the screen into just the game: the board across the full width, both clocks, whose move it is and the board buttons. Leave with the **×** at the top right or the phone's back gesture. Chrome on Android also hides its own bars; iPhones only allow that for videos (add Atlas to the home screen to lose Safari's bars). On a computer it hides the top bar and makes the board bigger; Esc leaves |
| Play on from any position | **Play the computer from here: as White / as Black** on the analysis board. Pick the side not to move and the computer moves first |
| Try a different move | Click any move, play another on the board; it's kept as a side line |
| Follow the engine's idea | Click an engine line to play its first move, **+ line** adds the whole line, or **Play best move** |
| Set up, import, export | The **Menu** above the panel: new game, empty board, set up a position, paste a PGN or FEN, your games, export |
| Make notes / draw | Type under the moves (notes go into the PGN); right-click to circle, right-drag for arrows |

Keys: ← → step through moves, Home / End jump to start / end, F flips the board.

### Blindfold
Tap the eye in the top bar (or Settings → Board → Blindfold) to hide **all pieces** or only **the opponent's**.
The pieces are still there: tap a square to pick up what's on it (it appears while you hold it), then tap or drag
to move. The last move and checks stay highlighted. **Hold to peek** under the board (or hold the space bar)
shows everything for a moment. Works in every mode — games, coach, puzzles, openings, endgames.

**Voice moves:** tap **Speak moves** under the board and just say your moves — "e4", "knight f3", "bishop takes
c6", "castle", "queenside castle", "e8 queen". The mic stays on until you tap it again. If two pieces can reach the
same square it asks which one ("knight b1 c3"). You can also **type** moves the same way (e4, Nf3, O-O). With
*Read the opponent's moves aloud* (Settings → Board) the computer says its moves, so you can play without looking.
Speech recognition is the browser's own: in Chrome and Edge your voice is sent to Google or Microsoft to be turned
into text, only while the mic is on. Firefox doesn't support it; typing works everywhere.

### Coach game and Best-move challenge
Open them from **Home → Learn by playing** or **Play → ⋯**.

- **Move grades** — every move you make gets a badge on the board with a small animation: **!! Brilliant**
  (a sacrifice that works), **! Great** (the only good move), **★ Best**, **✓ Excellent**, **+ Good**, **≡ Book**,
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

### Learn
**Openings** has two tabs. **Courses** teaches ten openings properly: the Italian Game, London System, Queen's
Gambit and Ruy Lopez for White; the Caro-Kann, Sicilian Najdorf and 1...e5 (against the Italian, Ruy Lopez, Scotch
and King's Gambit) against 1.e4; the Queen's Gambit Declined and King's Indian against 1.d4; and a set-up against
1.c4, 1.Nf3 and 1.g3. Each course has the main ideas, what to avoid, three or four lines and its traps. **Learn** steps
through a line with the reason for every move (an arrow shows the next one); **Practise** has you play your side from
memory, with a clue after a wrong move and the piece highlighted after two. A clean run brings the line back in 1, 3,
7, 14 and 30 days. *Where to start* reads your saved games and points at the openings you play most and score worst
in. The analysis board shows a **Learn the …** link when a game's opening has a course. **Practise any line** drills
any of 3,865 named lines (star yours). **Endgames** (12 classic positions vs
full-strength Stockfish), **Coordinates** (30-second square-naming drill) and **Mistakes** — your own mistakes and
blunders from reviewed games and coach games, brought back after 1, 3, 7, 16 and 35 days (spaced repetition). Get one
wrong and it starts over; fix it five times in a row and it's mastered. Switch between them with the tabs at
the top of the panel.

### Stats (your admin page)
- **Overview** — puzzle rating (with change over the last week), estimated strength, average accuracy (and whether
  it's going up), wins/draws/losses, a puzzle-rating chart, a game-accuracy chart, 28 days of activity, and
  results per computer level.
- **Strength report** — reads your last 50 reviewed games (against the computer and imported) and your puzzle results:
  your strengths, your weaknesses (weakest phase, blunders, hanging pieces, missed wins, missed mates, king safety,
  converting won positions, mistakes made with under 30 seconds left), your results in the openings you play most,
  puzzle themes you're good and bad at, and buttons that start the right practice.
- **Games** — every saved game, filter by won / lost / drawn / imported / not reviewed. **Review** starts the guided
  review of that game (the engine's verdicts are kept with the game, so it opens straight away); **Open** shows it on the
  board. Games you've been through say "guided review done".
  **Import your online games** brings in your last 10 to 100 games from Lichess or Chess.com by username and reviews
  them, so the strength report, your Rival and Learn → Mistakes learn from how you really play. Your username goes
  to the site you pick (Lichess is run from France, Chess.com from the USA), the same as visiting it. Switch on
  **Import my new games automatically** and it checks for new games when the app opens and every 30 minutes while
  it's open, then reviews them while you're on Home, Stats or Settings (it pauses while you play or analyse).
- **Data** — back up everything, restore a backup, download all games as PGN, reset puzzles / training, delete games.

Everything is stored in your browser on that device. Use **Stats → Data → Download backup** to move it.

### Engines
*Settings → Analysis → Engine*: **Stockfish 19 Lite** (default, 2 MB, fast — good for phones) or **Stockfish 19
Full** (the full-size network, strongest, a one-time 99 MB download — use Wi-Fi). If the Full engine can't start on a
device, the app switches back to Lite by itself. **Lozza 11** is a different engine altogether — written from
scratch in JavaScript by Colin Jenkins, with its own self-taught network — so it sometimes judges a position
differently; comparing the two is a good way to see that "best move" isn't always clear-cut. Lozza can't play weaker
on purpose, so the bots, your Rival and computer levels below 20 always use Stockfish.

### Settings
Everything can be switched off: sounds, sliding pieces, coordinates, engine arrows, eval bar, legal-move dots,
engine help during play, automatic game review, Hint and Take back buttons, next puzzle automatically, rating
pop-ups. Plus computer strength, think time, clock, engine depth, and all the looks below.

## Change the look

- **Settings** (gear, top right) has **6 palettes** that set the app and board together (Navy club, the default;
  Graphite and brass; Tournament green; Oxblood; Monochrome; Ink and paper), a **font** choice (Roboto or your
  system font), and separate pickers for **18 board palettes**, **11 piece sets**, **8 piece-colour palettes** (for the
  Classic and Simple sets) and **13 app themes**, plus piece size, coordinates, arrows, eval bar, sliding pieces and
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
| `js/bots.js` | The bots: how each picks a move, your bot rating, the ladder |
| `js/faces.js` | Bot portraits, drawn in code (no image files) |
| `js/online.js`, `js/net.js` | Play a friend: game, clocks, chat, rematch; the browser-to-browser connection |
| `js/rival.js` | Your Rival: strength test, adaptive strength, how it picks uncomfortable moves |
| `turn-worker/` | Optional Cloudflare Worker that hands out relay (TURN) credentials for online play |
| `js/bank.js`, `js/review.js` | Mistake bank (spaced repetition), training log and streak; Learn → Mistakes |
| `js/courses-data.js`, `js/courses.js` | Opening courses: the content (every move explained) and the Learn / Practise player |
| `js/hubs.js` | The Play and Learn pages |
| `js/puzzles.js`, `js/openings.js`, `js/endgames.js`, `js/coords.js` | The trainers |
| `js/home.js`, `js/stats.js` | Home page; Stats (overview, strength report, games, data) |
| `js/voice.js` | Voice and typed moves, reading moves aloud |
| `js/judge.js`, `js/coach.js` | Move grades and explanations; Coach game and Best-move challenge |
| `js/papi.js` | GM Papi, the coach: plays engine lines forward and explains in plain words why one move beats another; your title ladder (Novice → Grandmaster) from your estimated strength |
| `videos/`, `tools/clips/` | GM Papi's 83 video lessons (every course line and trap, tactics, puzzle rushes, themes, mating patterns, defence, strategy, attacks, endgames, checkmates) and the scripts that make them: `node tools/clips/prep.mjs`, then `python tools/clips/make_clips.py [ids]` with Kokoro, Pillow and ffmpeg installed. Positions checked with Stockfish; puzzle clips use the Lichess puzzles in `data/`. Runs offline; no keys |
| `js/video.js`, `js/narrate.js` | The video dialog, and Papi's live replay voice (the device's own speech) for your Rival, imported and coach games |
| `js/report.js` | Game report and strength report: accuracy, phases, mistake types, rating estimate |
| `js/library.js`, `js/store.js` | Saving games and progress in the browser |
| `js/cloud.js` | Optional account: emailed sign-in link, sync of games and progress across devices (Supabase, EU) |
| `supabase/` | The database tables and security rules (`schema.sql`), and a test that one user can't see another's data (`rls-test.sql`) |
| `js/editor.js` | Set up position |
| `js/board.js`, `js/pieces.js`, `js/piece-classic.js` | The board and piece drawing |
| `js/engine.js` | Talks to Stockfish |
| `js/tree.js` | Moves and side lines; PGN in and out |
| `js/sound.js` | Move sounds (generated, no sound files) |
| `data/puzzles.json`, `data/openings.json` | Puzzle and opening data |
| `vendor/` | Stockfish 19 (lite WebAssembly), chess.js, piece sets |
| `stamp.py` | Run `py stamp.py` before publishing a change: adds fingerprints so browsers never mix old and new files |
| `serve.py`, `START.cmd` | Local web server with caching off, so edits show on refresh |

## How to get much stronger with this

There's no shortcut, but there is a method, and the app is built around it:

1. **Every day, do the plan on Home.** Ten puzzles (tactics decide most games below master level), your due mistakes,
   one real game, one drill. The streak is there to make it a habit.
2. **Play longer games and study every one.** 10+5 or slower against a bot just above you, or a friend. The review
   shows where it went wrong; your mistakes go to Learn → Mistakes automatically.
3. **Fix your own mistakes until they're gone.** That's what the Mistakes trainer is for — the same position comes back
   until you get it right without thinking.
4. **Play your Rival.** It stays just above you and goes after your weak spots; when it starts losing to you, it
   gets stronger. That's the "uncomfortable" practice that makes you grow. The bot ladder is there for variety.
5. **Coach games and the Best-move challenge** for "why is that bad?" — play the bad move out and see what it costs.
6. **Blindfold and voice** once you're comfortable: seeing the board in your head is how strong players calculate.

## Licences — read before putting this online

Everything here is free to use. If you **publish** the app, keep these notices:

| Part | Licence | What to do if you publish |
|---|---|---|
| Stockfish 19 Lite and Full (`vendor/stockfish/`) | GPL-3.0 | Keep `Copying.txt`; link to https://github.com/nmrugg/stockfish.js for the source |
| Lozza 11 (`vendor/lozza/`) | Free to use ("use as you like") | Keep `vendor/lozza/LICENCE.txt`; the author asks for an email if you use it |
| Roboto and Roboto Mono (`vendor/fonts/`) | SIL Open Font Licence 1.1 | Keep `vendor/fonts/LICENCE-roboto.txt` |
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
Without an account nothing is sent anywhere: games, analysis and progress stay in the player's browser (the only
outside link is "see on Lichess" under a solved puzzle).

### Accounts and sync (optional)

Stats → Data → **Your account**: sign in with an emailed link (no password) and games, progress, the mistake bank,
the training log and the Rival are kept in a Supabase database as well, so every device you sign in on has the same.

- **Where:** Supabase free plan, project `atlas-chess`, region West EU (Ireland). Only the email address and chess
  data are stored. "Delete my account" removes both.
- **Security:** the key in `js/cloud.js` is Supabase's *publishable* key and is public by design. Row-level security
  (`supabase/schema.sql`) lets a signed-in user read and change only their own rows; signed-out requests get
  nothing. Never put the *secret* key in the app.
- **How sync decides:** games merge one by one (the newest copy of each game wins; deleting a game deletes it
  everywhere). Progress, mistake bank, training log and best streak are one value each: the most recent change wins.
  The first time a device joins an account that already has progress, it asks which to keep.
- **Email:** Supabase's built-in mailer only sends to members of the Supabase organisation and only a few emails
  an hour. To let friends sign up, add your own mail server (Authentication → Emails → SMTP Settings).
- **Free plan pauses** after a week with no use: the app keeps working on its own; click *Restore* in the Supabase
  dashboard to sync again.
