# STRATEGY.md — how this bot decides

Entry for make.fun's “BTC Ledger: Trade 3 Assets, Keep the Most BTC”
(harness `btc-ledger/v1`). One file, `main.ts`: Node 22, no imports, no
dependencies, no network, no clock, no randomness — fully deterministic,
so its two graded runs always agree.

## The protocol it speaks

One JSON line in per 15-minute candle, one line per asset in the order
ETH, SOL, RAY, answered with exactly one decision for that line's asset
before the next line is sent:

- In: `{"asset":"ETH","t":<close, ms>,"open":"…","high":"…","low":"…","close":"…","volume":"0"}`
  — prices are integer strings in pBTC (10^-12 BTC) per whole unit.
- Out: `{"action":"hold"}` or `{"action":"buy","pct":N}` or
  `{"action":"sell","pct":N}`, N a whole number 20–100, percent of
  **total holdings**. Nothing else is ever written to stdout (or stderr).

## The ledger it models (exactly, in integer pBTC)

Start 1.0 BTC. A buy of N spends `floor(E × N / 100)`, E = BTC balance
plus every position at its latest close; it fills at the asset's next
candle open with a 0.3% fee. A sell of N sells that much at the latest
close, or the whole position when that is as much or more; it also
fills at the next open with the same fee. An order decided on the last
step, or whose asset has no candle at the next step, never fills. The
bot tracks its own cash, quantities, pending orders and latest closes
with `BigInt`, so an order is never decided that the replay would
reject for insufficient funds, and a 100% sell always closes the whole
position (no dust, no phantom re-sell). Buys still waiting to fill
reserve their spend; sells waiting to fill are not counted twice.

## The strategy — confirmed trend only, drawdown first

Score = final BTC × (1 − worst drawdown), so not losing matters as
much as growing. Per asset, on log closes:

- **Enter** only when *all* hold: EMA-12 above EMA-48 by ≥ 0.50% (log
  gap), 24-candle (6h) momentum ≥ +5.0%, and the EMA gap was already
  positive on the previous candle (2-candle confirmation). Size **20%**
  of total holdings (the minimum — a small size keeps one bad leg from
  hurting the score), max 3 open positions, 12-candle cooldown after an
  exit. No trades in the first 48 candles (warmup).
- **Exit** (full 100% sell) on the first of: hard stop 4% below entry,
  trailing stop 4% below the position peak, or the EMA gap flipping to
  < −0.50%. Stops widen with realised volatility — `max(4%, 3×σ24)` —
  so a noisy asset (RAY) is not stopped out by one ordinary candle.
- **Drawdown brakes** (the score's other half): at portfolio drawdown
  ≥ 0.5% close the weakest (worst unrealised) leg; at ≥ 1% flatten
  everything (each asset's own line sells it).

Parameters were picked by a worst-case sweep over 4 windows — the kit's
practice window (Dec 1–4, 2026) plus 3 synthetic regimes (trending,
choppy, crash) — choosing the set that maximises the *worst* window's
score, not the best one. The sweep rejected looser entries (momentum
3% over-traded), bigger sizes (30–50% amplified drawdowns) and no
brakes (a crash window's drawdown reached 3.8%).

## Results (paper money, local replay of the kit's practice window)

Kit `grade-local` on the practice window (Dec 1–4, 2026, 288 steps):

| | Score (pBTC) | Final BTC | Worst DD | Trades | Fees (BTC) | Rejected |
|---|---|---|---|---|---|---|
| This bot | 988,045,457,594 | 1.000921 | 1.29% | 8 (ETH 2, SOL 4, RAY 2) | 0.004819 | 0 |
| Hold (baseline) | 1,000,000,000,000 | 1.000000 | 0% | 0 | 0 | 0 |
| Momentum (baseline) | 620,892,344,722 | 0.787967 | 21.20% | 440 | 0.232408 | 3 |

Hold scores 1.0 but makes no trade, so it ranks below every entry
that traded and takes no prize. The final graded window is Dec 11–14
data the bot has never seen; nothing here promises a win.
