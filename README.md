# Chess Trainer

A local web app for learning chess openings, in the spirit of course-based opening trainers:

- **Learn** repertoire lines move by move. New moves are shown with an arrow and an explanation, then you play them yourself.
- **Review** with spaced repetition. Every move you have to find is a card that comes back after 4 h → 1 d → 3 d → 1 w → 2 w → 1 m → 3 m → 6 m. A mistake sends it back to the start.
- **Drill** any repertoire or chapter whenever you like.
- **Explore** a chapter like a Lichess study: variations, comments, arrows, your own notes per move, and Stockfish analysis.
- **Play** against Stockfish (8 strength levels). While the game stays in your repertoire you see the explanations, and you're told when you (or the engine) leave your preparation. Optionally the engine plays your repertoire's lines for the opponent.
- **Import** any public Lichess study (link to a study or a single chapter) or paste PGN. Comments become explanations; `[%cal]`/`[%csl]` arrows and highlights are shown on the board. You pick which chapters to import; model games, quiz copies and outdated chapters are deselected automatically.
- **Recommended studies** on the Import page: hand-picked public Lichess studies for the Italian, London and Caro-Kann with a curated chapter selection (`client/src/lib/recommended.ts`). Only links are stored in the repo; the content comes from Lichess at import time.
- Your own moves that a study marks with `?`, `??` or `?!` are shown in Explore but never quizzed. If you play one in training or in a game, the study's explanation of why it is bad is shown.

Three built-in courses with explanations are included: **Italian Game** and **London System** (White) and **Caro-Kann** (Black).

## Run it

Requires Node.js 22.13+ (uses the built-in `node:sqlite` and TypeScript type stripping).

```bash
npm install
npm run dev        # http://localhost:5173 (API on :3001)
```

Production build, served by the Node server on one port:

```bash
npm run build
npm start          # http://localhost:3001
```

## Where your progress lives

Everything (repertoires, card schedule, review log, notes, games) is stored in SQLite at `data/trainer.db` (git-ignored). Back it up by copying that file, or download a JSON dump from `/api/export`. Set `TRAINER_DB=/path/to/file.db` to use another location and `API_PORT` to change the server port.

## Project layout

```
shared/          PGN parser (variations, comments, Lichess arrows), spaced-repetition schedule, types
server/          Express API + SQLite; seed/ holds the built-in courses as annotated PGN
client/src/      React UI: pages/ (Dashboard, Repertoire, Train, Explore, Play, Import), components/Board.tsx
scripts/         validate-seeds.ts (checks every built-in line is legal), copy-stockfish.mjs (postinstall)
```

Adding a built-in course: drop an annotated PGN into `server/seed/`, register it in `server/seed/index.ts`, and run `npm run validate-seeds`.

Stockfish runs in the browser (WASM, single-threaded build from the `stockfish` npm package, GPLv3).
