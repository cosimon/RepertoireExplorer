# ArborChess

Explore your own chess openings as a branching 3D tree. Selecting a move updates the board, notation, statistics and continuations. My Repertoire separates your games as White and Black.

## Run locally

Use Node.js 24 or newer (tested with Node 26). Install dependencies once, then start the local server.

```sh
npm ci
node scripts/serve.mjs
```

Open [the explorer](http://127.0.0.1:8080/) and restart the preview after editing source files. Set the `PORT` environment variable to change the port. Stop the server with Ctrl+C. The preview and published site use the same static files. Google Fonts and Material Symbols load over the network.

## Publish on GitHub Pages

1. Commit the source files, including `openings.json`, the npm lockfile, scripts, tests and `.github/workflows/pages.yml`. Leave `dist/`, `node_modules/` and `.local/` out of Git.
2. In the GitHub repository, open **Settings → Pages** and select **GitHub Actions** as the source.
3. Push to `main` or run **Publish ArborChess** from the Actions tab. The workflow installs dependencies, runs tests, builds the site and deploys the contents of `dist/`. The deploy job reports the site URL.

For a manual build, run `npm ci` and `npm run build`. Serve the contents of `dist/` over HTTP or HTTPS. The build uses `code.html` as the source for `index.html`, compiles Tailwind, copies Chessground and bundles chess.js and the opening database into a Web Worker. Relative asset URLs work at both the domain root and a repository subpath. No application server or API keys are required.

The server loads [Chessground](https://github.com/lichess-org/chessground) locally for view-only piece animation and last-move highlights. The tree and navigation controls choose the position. Opening the HTML file directly uses the static board. After upgrading, run `npm ci` and restart the server to enable the new asset routes.

Chessground is licensed under GPL-3.0-or-later. Review its [distribution and source requirements](https://github.com/lichess-org/chessground#license) before publishing the combined app.

## Import your games

Choose **Sync Games**, enter either or both usernames and select **Check Profiles**. Use each slider to select recent games, then choose **Import Games**. The meter tracks accepted games across both accounts. Chess.com downloads whole monthly archives, so the status shows downloaded bytes before counting games. Cancel to keep your current tree. Your browser requests public games directly from the [Chess.com archives](https://www.chess.com/news/view/published-data-api) and [Lichess game export](https://lichess.org/api#tag/Games/operation/apiGamesUser). Providers may restrict browser requests, rate-limit downloads or return an unavailable export. Opening `code.html` directly only supports the demo.

To import without contacting a game provider, enter one username, choose a **PGN file** in Sync Games and select **Import PGN**. Use an unannotated standard game export from Chess.com or Lichess with Event, White, Black and Result headers. The file stays on the device. The importer takes the first 5,000 matching games in file order and skips games with variations, custom starting positions or unfinished results.

Each import replaces the session's repertoire. Refresh to restore the sample. No games are saved to disk. If either provider fails, the previous tree stays intact.

The slider defaults to 100 games or the profile count, whichever is lower. Each sync supports up to 5,000 games per account. Lichess reports the overall profile count. Chess.com shows the sum of bullet, blitz, rapid and daily records. Actual imports can be smaller when history includes variants, incomplete games or unsupported positions. It groups the first eight half-moves of standard games and measures results from your perspective. Imported trees omit engine analysis, ratings and performance estimates.

## Explore an opening

Use **Opening** to switch between the most frequent opening families for the current color or **All openings**. The badge shows the total for that color. The tree, inspector and branch percentages use the selected family. **Focus line** keeps the selected path and the next available moves visible. Step back to see alternatives.

The most-played continuation grows straight up at each fork. Variations spiral around each vertical line at the golden angle (about 137.5°), with more space reserved for larger subtrees. Drag horizontally to orbit, vertically to change elevation, Shift-drag to pan and scroll to zoom. A manual drag stops automatic rotation. Reset the camera to return to the straight-on view. Select a move or its label to inspect it. When space is tight, the selected line gets priority.

Under **Palette**, use **Branch spread** for horizontal and front-to-back spacing and **Level spacing** for the distance between half-moves. Increase **Repulsion** to separate nearby lines or **Gravity** to bring displaced lines back toward their planned positions. Forces move each vertical line as a unit and preserve its height. The sliders update the tree live and keep their values across openings until refresh. The rings beneath Start are visual guides only.

Set **Minimum games** to hide lines played fewer times than the selected count. For example, 5 keeps lines played at least five times in the current opening and color. If a selected move disappears, the board returns to its nearest visible ancestor. Set the slider back to 1 to include every recorded line within the depth limit.

For imports, `openings.json` contains 1,764 positions derived from the [Lichess opening database](https://github.com/lichess-org/chess-openings) (CC0). The importer matches board position, side to move, castling and en passant rights after each half-move through ply eight. Each game belongs to the last recognized opening family or falls back to its first move. The demo uses predefined branches because only aggregate counts are available.

## Verify changes

Run `node --test` from the repository root. The offline suite checks script syntax, literal DOM references, tree structure, navigation, FEN board dimensions and mocked imports. Rendering and live API checks are separate.

For UI changes, exercise the [manual checks](AGENTS.md#browser-checks). See the [initial code review](REVIEW.md) for known issues and the [design system](arborchess_design_system.md) for visual guidance.
