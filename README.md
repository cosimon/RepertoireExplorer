# ArborChess

Explore sample chess openings as a branching 3D tree. Selecting a move updates the board, notation, statistics and continuations. My Repertoire and Scout Opponent each have White and Black datasets.

## Run locally

Use a recent Node.js release (tested with Node 26). No package installation or build is required.

```sh
node scripts/serve.mjs
```

Open [the explorer](http://127.0.0.1:8080/) and refresh after editing `code.html`. Set the `PORT` environment variable to change the port. Stop the server with Ctrl+C. The page loads Tailwind, Google Fonts and Material Symbols over the network.

**Sync Games is a prototype.** Submitting a username can send it to a public profile API. The move trees and evaluations remain examples. Refreshing resets all changes.

## Verify changes

Run `node --test` from the repository root. The offline suite checks script syntax, literal DOM references, tree structure, navigation and FEN board dimensions. It does not verify legal chess moves, rendering or live APIs.

For UI changes, exercise the [manual checks](AGENTS.md#browser-checks). See the [initial code review](REVIEW.md) for known issues and the [design system](arborchess_design_system.md) for visual guidance.
