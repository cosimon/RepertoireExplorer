# Working on Repertoire Explorer

These instructions apply throughout the repository. Read [README.md](README.md) for setup and [REVIEW.md](REVIEW.md) for the initial limitations. Check `git status --short` before editing and preserve unrelated changes.

## Where to work

- `code.html` is the browser entry point. Its head defines the Tailwind theme and CSS. Consult `repertoire_explorer_design_system.md` before changing visual tokens. Keep edits focused to avoid reformatting the inline SVGs or entire datasets.
- The final script defines `repertoire`, palettes, mutable `state`, tree helpers, board and inspector rendering, canvas projection, input handlers and sync. Search by function name. The tree uses a 2D canvas with custom projection.
- `renderInspector()` also renders the board. `draw3DTree()` refreshes projected nodes used for hit testing. Selection changes should update both views through `selectNode()`. Redraw only the canvas for camera movement.
- `scripts/site.mjs` prepares the static files for both the loopback preview (`scripts/serve.mjs`) and the GitHub Pages build (`scripts/build.mjs`). `sync-worker.mjs` runs `import.mjs` in the browser for public game requests and local PGN imports. Keep asset paths relative, and update `test/site.test.mjs` and the script extraction in `test/explorer.test.mjs` when moving files.

## Data and interaction rules

- Node IDs are scoped to the active color and opening tree. The aggregate tree and individual opening trees share the same navigation helpers. Keep `root` first with ply zero and null parent. Every other parent must be one ply earlier. Array order determines the first continuation used by Next and Last.
- Keep the FEN, move, last-move squares and ply consistent. Verify equivalent chess positions before adding transposition links. Treat the existing links as unverified examples.
- Depth counts half-moves. Verify the selected node is visible after changing depth or color. Board flipping changes presentation only.
- Keep external names and imported text out of HTML templates. Use textContent for plain text. Use mocked game responses for automated tests and keep local game exports under ignored `.local/`.

## Verification

Run `node --test` and `git diff --check`. Add regression tests for changed logic. Report which checks ran and any unverified behavior.

### Browser checks

Run `node scripts/serve.mjs` and open http://127.0.0.1:8080/ with the console visible.

1. Switch between White and Black. Compare the selected tree node, notation, board and player badge.
2. Select a branch, step backward and forward, flip the board and change depth in both directions. Check the matrix and continuations against the visible tree.
3. Check upward growth and Focus line on a large opening. Rotate, Shift-drag to pan, zoom, reset and toggle auto-orbit. Switch lenses and palettes, then resize and check pointer selection.
4. Open Sync Games, submit empty fields, then dismiss with Escape. Check that changing usernames clears the sliders. Test progress, cancellation, errors and successful replacement with mocked provider responses.
