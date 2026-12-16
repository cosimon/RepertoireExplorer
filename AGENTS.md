# Working on ArborChess

These instructions apply throughout the repository. Read [README.md](README.md) for setup and [REVIEW.md](REVIEW.md) for the initial limitations. Check `git status --short` before editing and preserve unrelated changes.

## Where to work

- `code.html` is the browser entry point. Its head defines the Tailwind theme and CSS. Consult `arborchess_design_system.md` before changing visual tokens. Keep edits focused to avoid reformatting the inline SVGs or entire datasets.
- The final script defines `REPERTOIRE_DATA`, palettes, mutable `state`, tree helpers, board and inspector rendering, canvas projection, input handlers and sync. Search by function name. The tree uses a 2D canvas with custom projection.
- `renderInspector()` also renders the board. `draw3DTree()` refreshes projected nodes used for hit testing. Selection changes should update both views through `selectNode()`. Redraw only the canvas for camera movement.
- `scripts/serve.mjs` serves only the HTML page on loopback. If extracting files, update the server routes and the script extraction in `test/explorer.test.mjs` together.

## Data and interaction rules

- Node IDs are scoped to mode and color. Keep `root` first with ply zero and null parent. Every other parent must be one ply earlier. Array order determines the first continuation used by Next and Last.
- Keep the FEN, move, last-move squares and ply consistent. Verify equivalent chess positions before adding transposition links. Treat the existing links as unverified examples.
- Depth counts half-moves. Verify the selected node is visible after changing depth, color or mode. Board flipping changes presentation only.
- Keep external names and imported text out of HTML templates. Use textContent for plain text. Use mocked profile responses for automated tests and keep local game exports under ignored `.local/`.

## Verification

Run `node --test` and `git diff --check`. Add regression tests for changed logic. Report which checks ran and any unverified behavior.

### Browser checks

Run `node scripts/serve.mjs` and open http://127.0.0.1:8080/ with the console visible.

1. Switch both modes and colors. Compare the selected tree node, notation, board and player badge.
2. Select a branch, step backward and forward, flip the board and change depth in both directions. Check the matrix and continuations against the visible tree.
3. Rotate, zoom, reset and toggle orbit. Switch lenses and palettes, then resize and check pointer selection.
4. Open Sync Games, submit empty fields, then dismiss with Escape. Use mocked success and failure responses for sync changes.
