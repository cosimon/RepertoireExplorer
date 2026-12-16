# Initial code review

This historical review covers the original single-page prototype at commit `075c5b2`. The personal import workflow has since replaced the profile handler and updated depth filtering. Line numbers refer to the original snapshot. The observations below follow from the source and sample data. The baseline tests check structure and navigation. They do not exercise browser event handlers.

## High priority — Sync Games can misrepresent a player's repertoire

The submit handler (line 1483) fetches profile metadata only. With both usernames entered, only Lichess is queried, yet both names appear. A failed request silently uses sample values. The handler splits the count evenly between colors and overwrites root counts while leaving every branch intact. A small account can therefore show a branch share above 100%.

Separate profile preview from import. Preserve the previous dataset on failure and label sample trees explicitly. For a real import, derive both root and branch counts from the same games. Test a missing user, a zero-game account and both providers selected.

## High priority — Selection and depth can disagree

Switch to Black in My Repertoire. The default selection (line 562) is ply 8, while the slider (line 260) stops at 7. The canvas (line 1065) filters it out. Switching tabs at lower depths can also hide the selection. The slider handler (line 1393) refreshes the inspector only when it moves the selection, leaving continuations and matrix points stale when depth changes around a shallow node.

Derive the maximum from the dataset, reconcile selection with the visible path on every dataset change and refresh depth-dependent views on every slider input. Test lowering and raising depth at root and switching tabs at depth 2.

## Medium priority — Transposition links join different positions

All three sample links have different piece placements at their endpoints. In My Repertoire White, qgd_nf6 (line 523) points to d4_nf6 and ind_e6 (line 530) points to qgd_nf6. In Black, b_ind_e6 (line 574) points to b_fr_d5. The transposition lens therefore suggests move orders reach the same position when they do not.

Remove or replace these links and test position equivalence using piece placement, side to move, castling rights and legal en passant availability. Ignore move counters.

## Medium priority — Diagnostics need a clear perspective

The inspector (line 808) identifies win rate as White's. The verdict logic (line 832) uses the same evaluation and win thresholds for either color. A position favorable to Black can receive a prune recommendation in Black's repertoire. Confirm the intended perspective, label it consistently and test the same position from both sides before relying on recommendations.
