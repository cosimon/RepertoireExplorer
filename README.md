# Repertoire Explorer

Explore your own chess openings as a branching 3D tree. Selecting a move updates the board, notation, statistics and continuations. My Repertoire separates your games as White and Black.

## Run locally

Use Node.js 24 or newer (tested with Node 26). Install dependencies once, then start the local server.

```sh
npm ci
node scripts/serve.mjs
```

Open [the explorer](http://127.0.0.1:8080/) and restart the preview after editing source files. Set the `PORT` environment variable to change the port. Stop the server with Ctrl+C. Google Fonts and Material Symbols load over the network.

## Import your games

Choose **Sync Games**, enter either or both usernames and select **Check Profiles**. Use each slider to select recent games, then choose **Import Games**. The meter tracks accepted games across both accounts. Chess.com downloads whole monthly archives, so the status shows downloaded bytes before counting games. Cancel to keep your current tree. Your browser requests public games directly from the [Chess.com archives](https://www.chess.com/news/view/published-data-api) and [Lichess game export](https://lichess.org/api#tag/Games/operation/apiGamesUser). Providers may restrict browser requests, rate-limit downloads or return an unavailable export. Opening `code.html` directly only supports the demo.

To import without contacting a game provider, enter one username, choose a **PGN file** in Sync Games and select **Import PGN**. Use an unannotated standard game export from Chess.com or Lichess with Event, White, Black and Result headers. The file stays on the device. The importer takes the first 5,000 matching games in file order and skips games with variations, custom starting positions or unfinished results.

Each successful import replaces the repertoire. Cancelling or failing either provider leaves the previous games intact. On GitHub Pages, refreshing restores the sample.

### Local preview storage

The loopback preview saves the latest successful sync or PGN import in IndexedDB. It keeps the account, players, result and full move list for each accepted game. Reloading rebuilds the opening trees without contacting the providers and starts a fresh Stockfish scan. Large imports can take a while to reappear. The original PGN file, annotations, clocks and engine scores are excluded.

The preview uses localStorage for the selected color, opening and move, board orientation, filters, focus, palette, lens, layout, camera, orbit, deep analysis, usernames and recent-game sliders. Check Profiles again to see the saved counts, capped at the current totals. The file picker stays empty.

Use the same browser profile, address and port to restore your data. Other apps served from that origin can access it. Clear site data for that address to remove games and preferences. Private browsing, blocked storage or browser eviction can prevent restoration. Keep original exports separately. Browser data stays outside Git and the Pages build.

The slider defaults to 100 games or the profile count, whichever is lower. Each sync supports up to 5,000 games per account. Lichess reports the overall profile count. Chess.com shows the sum of bullet, blitz, rapid and daily records. Actual imports can be smaller when history includes variants, incomplete games or unsupported positions. Max Depth defaults to 20 half-moves (10 full moves). The importer groups the first 20 half-moves of standard games and measures results from your perspective. Imported trees omit ratings and performance estimates.

## Analyze locally

Choose **Analyze locally** below the board for deeper analysis with [Stockfish 19 Lite](https://github.com/nmrugg/stockfish.js/tree/v19.0.2) in a single-threaded WebAssembly worker. The preview and Pages build serve the engine themselves. Positions stay in your browser. After updating an existing checkout, run `npm ci` and restart the preview.

The Stockfish card below the board automatically shows the selected position’s quick score, assessment, depth and best line after sync. With deeper analysis on, each selection searches to depth 15 or three seconds, whichever comes first. The first move in the displayed line is the recommended move for the side to play. Positive scores favor White, negative scores favor Black, and +M3 means White can force mate in three. Flipping the board leaves scores unchanged.

When the served demo loads and after each successful sync or PGN import, a background worker evaluates each distinct FEN in both trees, including hidden branches. The quick search stops at depth 6 or 1,500 search nodes. The counter above the tree tracks progress. Large imports can take time, and shallow scores are approximate.

Outlines show the evaluation from your repertoire side. The palette legend marks better (+0.22 pawns or higher), even, and worse (−0.15 or lower). Pending positions have muted outlines. The engine card keeps White’s perspective. **Analyze locally** overrides quick scores with deeper results for visited positions. **Turn off** clears the deeper results and keeps the quick scores until the next import or refresh.

The graph below the board plots every drawn node from your side. The horizontal axis shows Stockfish scores in pawns, with more space near zero. The vertical axis shows your win rate. **Prune** marks negative scores. **Study** marks favorable positions where you win fewer than half your games. Unscored moves appear in the **?** column. Hover for details or click to highlight the move in the tree. Click again to cycle through overlapping moves. Opening the HTML file directly uses sample scores.

## Explore an opening

Use **Opening** to switch between the most frequent opening families for the current color or **All openings**. The badge shows the total for that color. The tree, inspector and branch percentages use the selected family. **Focus line** keeps the selected path and the next available moves visible. Step back to see alternatives.

The most-played continuation grows straight up at each fork. Variations spiral around each vertical line at the golden angle (about 137.5°), with more space reserved for larger subtrees. Drag horizontally to orbit, vertically to change elevation, Shift-drag to pan and scroll to zoom. A manual drag stops automatic rotation. Reset the camera to return to the straight-on view. Select a move or its label to inspect it. When space is tight, the selected line gets priority.

Under **Palette**, use **Branch spread** for horizontal and front-to-back spacing and **Level spacing** for the distance between half-moves. Increase **Repulsion** to separate nearby lines or **Gravity** to bring displaced lines back toward their planned positions. Forces move each vertical line as a unit and preserve its height. The sliders update the tree live and keep their values across openings. The rings beneath Start are visual guides only.

**Minimum games** defaults to 4 and hides lines played fewer times in the current opening and color. If a selected move disappears, the board returns to its nearest visible ancestor. Set the slider to 1 to include every recorded line within the depth limit.

For imports, `openings.json` contains 1,764 positions derived from the [Lichess opening database](https://github.com/lichess-org/chess-openings) (CC0). The importer matches board position, side to move, castling and en passant rights after each half-move through ply eight. Each game belongs to the last recognized opening family or falls back to its first move. The demo uses predefined branches because only aggregate counts are available.

## Verify changes

Run `node --test` from the repository root. The offline suite checks script syntax, literal DOM references, tree structure, navigation, FEN board dimensions and mocked imports. Rendering and live API checks are separate.

For UI changes, exercise the [manual checks](AGENTS.md#browser-checks). See the [initial code review](REVIEW.md) for known issues and the [design system](repertoire_explorer_design_system.md) for visual guidance.
