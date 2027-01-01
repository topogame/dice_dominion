# The rooms

The server of the matches over the internet. It knows no rules: every device
plays the whole match itself, and the server puts the moves in one order and
adds its share of the dice (`rooms.mjs`). No accounts, no database,
no packages; rooms live in memory and are gone after a restart. A name and a
banner somebody has chosen are shown to the others in the room and forgotten
with it.

- Try it here: `node server/server.mjs` (port 8787); the dev page finds it by itself.
- Tests: `src/net/room.test.ts` (whole matches between pretended devices),
  `src/net/rules.test.ts` (raise `RULES` in `src/net/room.ts` when it fails),
  `tests/server.test.ts` (real connections).
- It runs on Railway, project `dice-dominion`, service `rooms`, one replica only.
  To put a new version there, from this folder:
  `railway up . --path-as-root --service rooms --detach`.
  Matches under way end with it.
