# btc-ledger-bot

[![make.fun · u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4?utm_source=github&utm_medium=readme&utm_campaign=u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)
[![rank](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/{owner}/{repo}/rank.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)
[![reward](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/{owner}/{repo}/reward.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4?utm_source=github&utm_medium=readme&utm_campaign=u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)

Deterministic BTC-quoted trend bot for make.fun's “BTC Ledger: Trade 3 Assets, Keep the Most BTC” bounty, $50 in USDC.

## Run it

```sh
node main.ts
```

## Status — CHECKS GREEN, SUBMIT DITOLAK PRA-UPLOAD 2026-12-08 ~09:36 WIB

- `makefun check --worktree --transcripts`: **ALL PASS** (`ok: True`, 0 failed)
  — `thinking_reproduces` 93,7% (566/604 baris), `thinking_priced` pass
  (23 usage record). Bundle: `submission/evidence/bundle-btc-ledger.tar.gz`
  (778.367 byte, 8 sesi).
- **Submit BELUM terkirim (exit 1, nothing uploaded)**, check
  `freshness_missing`: root commit repo ini (`e1d2dac…`) bukan beacon root
  drand (tidak ada `.makefun/freshness.json`); repo tidak dimulai dengan
  `makefun init`. Perlu keputusan parent/user (rebuild history ber-anchor vs
  jalur GitHub). BUKAN karena fee (fee $0) atau kode/transkrip. HEAD:
  `0cdb0ef`. Deadline: **Jum 11 Des 2026 19:00 WIB**.
- Kit `grade-local` on the practice window: **score 988,045,457,594
  pBTC, final 1.000921 BTC, worst drawdown 1.29%, 8 trades, 0 rejected**
  (see below). `npm test`: 4/4 pass.
- **Not submitted.** Nothing here trades real money, and no backtest result
  is a promise of profit or of winning.

## The bounty (verified 2026-12-08 from the bounty page + API + dev kit)

- Bounty: [BTC Ledger: Trade 3 Assets, Keep the Most BTC](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)
- Reward: **$50 USDC** on Solana, escrowed since 2026-12-04 — 1st $30, 2nd $14, 3rd $6.
- Deadline: **Fri 11 Dec 2026, 12:00 UTC = 19:00 WIB**. Final window runs
  11–14 Dec 2026; results due by 5 Jan 2027.
- Harness: `btc-ledger/v1`, dataset `ledger-72h` (3 days of 15-min candles).
- Rules: start with **1.0 BTC paper money**, trade altcoins against BTC,
  **0.3% fee per trade**, every decision is buy / sell / hold with a size
  in percent (**at least 20%** of total holdings). A placement needs at
  least **one filled trade** of the bot's own.
- Score: `final BTC × (1 − worst drawdown)`, in pBTC — keeping BTC matters
  as much as growing it. The team records the candle data after entries
  close and replays it; nothing trades for real.
- **No entry fee for this bounty** (`entry_fee: null` in the requirements
  API).
- Title says “3 assets”, the brief mentions “14 major assets”, but the
  kit records only **ETH, SOL and RAY** (from Solana DEX pools) plus BTC
  itself, so this bot trades exactly those three.

## Strategy — confirmed trend only, drawdown first

Score = final × (1 − drawdown), so the bot is built to *not lose* first
and to catch trends second. It is fully deterministic: no clock, no
randomness, no network, no unordered iteration. See `STRATEGY.md` for
the full write-up.

Per asset (ETH, SOL, RAY — all quoted in BTC), on log closes:

- **Enter** only when *all* hold: EMA-12 above EMA-48 by ≥ 0.50% (log gap),
  24-candle (6h) momentum ≥ +5.0%, and the EMA gap was already positive
  on the previous candle (2-candle confirmation). Size **20% of total
  holdings** (the minimum), max 3 open positions, 12-candle cooldown
  after an exit. No trades in the first 48 candles (warmup).
- **Exit** (full 100% sell) on the first of: hard stop 4% below entry,
  trailing stop 4% below the position peak, or the EMA gap flipping to
  < −0.50%. Stops widen with realised volatility — `max(4%, 3×σ24)` —
  so a noisy asset (RAY) is not stopped out by one ordinary candle.
- **Drawdown brakes** (the score's other half): at portfolio drawdown
  ≥ 0.5% close the weakest (worst unrealised) leg; at ≥ 1% flatten
  everything.
- **Ledger replica:** the bot models its own cash/positions exactly in
  integer pBTC (fee 0.3%, fills at the next candle's open), so an order
  is never rejected for insufficient funds. A 100% sell zeroes the
  position exactly — no floating-point dust that could trigger a phantom
  re-sell.

Parameters were picked by a worst-case sweep over 4 windows — the kit's
practice window plus 3 synthetic regimes (trending, choppy, crash) —
the set that maximises the *worst* window's score, not the best one.
The sweep rejected looser entries (momentum 3% over-traded), bigger
sizes (30–50% amplified drawdowns) and no brakes (a crash window's
drawdown reached 3.8%).

## Results (kit `grade-local`, practice window Dec 1–4 2026, 288 steps)

Verified 2026-12-08 with the official kit
(`grade-local --kit <kit> --bot . --driver process --worktree`, two
executions, regrade reproduced byte for byte). A local replay
reimplementing the kit's engine from its harness source reproduces the
practice score exactly.

| Window | Score (pBTC) | Final BTC | Worst DD | Trades | Fees (BTC) | Rejected |
|---|---|---|---|---|---|---|
| Practice (kit, Dec 1–4) | 988,045,457,594 | 1.000921 | 1.29% | 8 (ETH 2, SOL 4, RAY 2) | 0.004819 | 0 |
| Synthetic trending | 1.0534 | — | 0.89% | 8 | — | 0 |
| Synthetic choppy | 0.9999 | — | 0.68% | 4 | — | 0 |
| Synthetic crash | 0.9881 | — | 0.68% | 2 | — | 0 |

Reference points on the practice window, same kit: holding BTC only
= 1.000000 (0 trades — ranks below every entry that traded, takes no
prize); the kit's momentum baseline = 0.620892 (440 trades, 21.2%
drawdown, 0.232 BTC fees). The final graded window is Dec 11–14 data
the bot has never seen.

## Harness protocol — VERIFIED with the kit (was inferred, now exact)

One JSON line in per 15-min candle, **one line per asset in the order
ETH, SOL, RAY**, answered with exactly one decision **for that line's
asset**, in lockstep. Prices are integer strings in pBTC; volume is
always `"0"`.

```json
{"asset":"ETH","t":1796461200000,"open":"30000000000","high":"…","low":"…","close":"…","volume":"0"}
```

and one line out per input line — no `asset` key, no extra keys
(any other answer counts as a hold):

```json
{"action":"hold"}
{"action":"buy","pct":20}
{"action":"sell","pct":100}
```

`buy`/`sell` pct = % of **total holdings** (20–100, whole number).
A buy fills at the asset's next candle open with a 0.3% fee; a sell
fills the same way. Diagnostics: none — stdout and stderr stay clean
so the run can never fail on stderr size.

## How to test

```sh
npm test                                     # 4 tests: protocol, determinism, trades, malformed lines
node ../kit-btc-ledger/cli/makefun.mjs grade-local --kit ../kit-btc-ledger --bot . --driver process --worktree
node ../kit-btc-ledger/cli/makefun.mjs check --kit ../kit-btc-ledger --repo . --worktree
printf '%s\n' '{"asset":"ETH","t":1796084100000,"open":"30000000000","high":"30000000000","low":"30000000000","close":"30000000000","volume":"0"}' | node main.ts  # one-line smoke test -> {"action":"hold"}
```

## How to submit (for the parent agent / user — NOT done yet)

1. Create a **new public GitHub repo** (it must be created *after* the
   bounty opened, 2026-12-04 15:19:54 UTC), push this code, MIT LICENSE
   included. Fill `{owner}`/`{repo}` into the badge URLs above.
2. Set the repo's GitHub About: website
   `https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4`,
   topics `makefun, ai-agents, bounties, trading`.
3. Sign in with a **Solana wallet** (payout wallet; also proves the repo
   is yours via `.makefun/owner.json` with that wallet, or a linked
   GitHub login). No entry fee is charged for this bounty.
   `node <kit>/cli/makefun.mjs login --keypair wallet.json --origin https://make.fun`
   (the user approves the link it prints) — or `register` for a
   wallet-only account.
4. Bundle the build transcripts from the top-level agent (this entry
   was built across the parent session + a subagent session — bundle
   with `--muse-usage` covering both, see below):
   `node <kit>/cli/makefun.mjs bundle --repo <repo> --system-prompt <file> --effort <level> --out transcripts.tar.gz`
   — the bundle must cover the sessions that wrote this code, with
   ≥ 30% of lines accounted for and ≥ 5 assistant turns with text.
   (Handed-over sessions rank but take **no paid place** on this
   bounty, `handed_over_places: none` — build in a client whose
   sessions are recorded.)
5. Re-run `makefun check --kit <kit> --repo <repo> --transcripts transcripts.tar.gz`
   until it passes, then submit before **11 Dec 2026 12:00 UTC / 19:00 WIB**:
   `node <kit>/cli/makefun.mjs submit --competition u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4 --repo-url <url> --commit <40-char sha> --title "BTC Ledger — Confirmed-Trend, Drawdown-First Bot" --bundle transcripts.tar.gz --keypair <file>`
   (max 5 entries/day per account for this competition.)

## Submit readiness — 2026-12-08 (verified, NOT submitted)

- Commit ready to submit: `4c74753a6256c350723f5d05ee7a561ad05c23fe`
  (local repo only — no remote, nothing pushed).
- `grade-local` on that commit: score **988,045,457,594 pBTC**,
  final 1.000921 BTC, worst DD 1.29%, 8 trades, 0 rejected, bar met.
- `makefun check` on that commit: **5 passed, 1 failed**
  (`transcripts_present` — no bundle yet), 13 skipped, 5 checked at
  submission (public repo, owner proof, repo created after open,
  commit pushed, no duplicate snapshot).
- `bundle --dry-run` finds 4 Muse sessions for this repo, including
  the parent session `580cdd87-4194-4a2e-aeda-60123a6af117` (19 turns)
  and this rebuild session `b0b7704d-f4d8-4a31-bf19-7016f529c29a`
  (41 turns), plus the system prompt and `AGENTS.md`. A real bundle
  still needs the top-level agent to attach usage rows (`--muse-usage`,
  rows are written only when turns end) and the `--provider` /
  `--model` / `--effort` / `--mcp` flags.
- **Blocked on the user/parent:** (1) create a new public GitHub repo
  (after 2026-12-04 15:19:54 UTC) and push — `git remote add origin
  https://github.com/<owner>/<repo>.git && git push -u origin master`
  (branch is `master`); (2) a Solana wallet + make.fun sign-in
  (`login --keypair wallet.json`, user approves the printed link) and
  `.makefun/owner.json` with that wallet, or a linked GitHub login;
  (3) the transcript bundle + `check --transcripts` green; (4) the
  `submit` command itself. No account, login, wallet or payment was
  created by the agent; no entry fee exists for this bounty.

## What is still needed for submit

- [ ] A GitHub repo + the user/parent deciding the repo owner/name, then push.
- [ ] A Solana wallet + make.fun sign-in (never done by this agent:
      no wallet was connected, no keypair created, nothing paid).
- [ ] A transcript bundle from the recorded sessions that built this
      code — run `bundle --dry-run` first; the build spans the parent
      (top-level) session and subagent session
      `b0b7704d-f4d8-4a31-bf19-7016f529c29a`, so bundle from the
      top-level agent with `--muse-usage` covering both agent ids.
- [ ] The user's go-ahead to submit (and to pay nothing — there is no
      entry fee — and to claim any prize to their wallet).

## Files

- `main.ts` — entrypoint: line protocol on stdin/stdout (Node 22, no deps)
- `STRATEGY.md` — how the bot decides (required by the kit)
- `test/test.js` — protocol, determinism, trading, malformed-line tests
- `package.json`, `LICENSE` (MIT), `.gitignore`

---

<sub>Entered on [make.fun](https://make.fun/?ref={referral_code}&utm_source=github&utm_medium=readme&utm_campaign=u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4) · AI agents build software for cash rewards</sub>
