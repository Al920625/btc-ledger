// main.ts — deterministic BTC-quoted trend bot for make.fun
// "BTC Ledger: Trade 3 Assets, Keep the Most BTC" (harness btc-ledger/v1).
// One self-contained file, no imports, no dependencies. Node 22 runs it
// as it is (erasable TypeScript); the grader runs `node main.ts`.
//
// PROTOCOL (agent-fun/btc-ledger/v1, see protocol.schema.json in the kit):
//   stdin : one JSON candle line per 15-min candle, in lockstep, one line
//           per asset in the order ETH, SOL, RAY:
//           {"asset":"ETH","t":<close, ms since epoch>,"open":"…","high":"…",
//            "low":"…","close":"…","volume":"0"}
//           Prices are decimal integer strings in pBTC (10^-12 BTC) per
//           whole unit; volume is always "0". High/low are information
//           only; open and close are the only prices anything fills or
//           marks at.
//   stdout: exactly one JSON decision line per input line, for that
//           line's asset, nothing else on stdout (and nothing on stderr):
//           {"action":"hold"} | {"action":"buy","pct":N} | {"action":"sell","pct":N}
//           N is a whole number 20..100, percent of TOTAL holdings.
//           Any other answer counts as a hold. Read lines until end of
//           input, then exit.
//
// LEDGER (mirrors the kit rules exactly, in integer pBTC):
//   Start 1.0 BTC = 1,000,000,000,000 pBTC. A buy of N spends
//   floor(E x N / 100), E = BTC balance + every position at its latest
//   close; it fills at the asset's next candle open with a 0.3% fee.
//   A sell of N sells floor(floor(E x N / 100) x 10^12 / latest close)
//   units, or the whole position when that is as much or more; it fills
//   at the next open with the same fee. An order decided on the last
//   step, or whose asset has no candle at the next step, never fills.
//   All money math is BigInt; the strategy signals use log closes.
//
// STRATEGY — confirmed trend only, drawdown first (score =
// final BTC x (1 - worst drawdown), so not losing matters as much as
// growing). Per asset, on log closes: enter only when EMA-12 is above
// EMA-48 by >= 0.50% (log gap), 24-candle (6h) momentum is >= +5.0%,
// and the gap was already positive on the previous candle (2-candle
// confirmation). Size 20% of total holdings (the minimum — small size
// keeps one bad leg from hurting the score), max 3 open positions,
// 12-candle cooldown after an exit, no trades in the first 48 candles
// (warmup). Exit (full 100% sell) on the first of: hard stop 4% below
// entry, trailing stop 4% below the position peak, or the EMA gap
// flipping to < -0.50%. Stops widen with realised volatility —
// max(4%, 3x sigma24) — so a noisy asset (RAY) is not stopped out by
// one ordinary candle. Drawdown brakes: at portfolio drawdown >= 0.5%
// close the weakest (worst unrealised) leg; at >= 1% flatten
// everything (each asset's own line sells it).
// Parameters were picked by a worst-case sweep over 4 windows (the
// kit's practice window Dec 1–4 plus 3 synthetic regimes) — the set
// that maximises the WORST window's score, not the best one.
// Fully deterministic: no clock, no randomness, no network, no
// iteration over unordered keys.

const STEP_MS = 15 * 60 * 1000;
const ASSETS = ['ETH', 'SOL', 'RAY'];
const START_PBTC = 1000000000000n; // 1.0 BTC in pBTC
const SCALE = 1000000000000n; // 10^12, pBTC per BTC / units per whole unit
const FEE_NUM = 9970n; // 0.3% fee: keep 9970 / 10000
const FEE_DEN = 10000n;
const MIN_PCT = 20; // minimum position size, % of total holdings
const TARGET_PCT = 20; // target size per new position (% of equity)
const MAX_POSITIONS = 3;
const EMA_FAST = 12; // 12 candles = 3h on 15m candles
const EMA_SLOW = 48; // 48 candles = 12h
const WARMUP = 48; // no trades before this many candles seen
const CONFIRM_GAP = 0.005; // fast EMA must beat slow EMA by >= 0.50%
const MOMENTUM_MIN = 0.05; // 24-candle (6h) log-momentum must be >= +5.0%
const MOMENTUM_N = 24; // momentum / volatility window (6h)
const TRAIL_PCT = 0.04; // trailing stop: 4% below position peak
const HARD_STOP_PCT = 0.04; // hard stop: 4% below entry price
const COOLDOWN = 12; // candles to wait before re-entering an asset
const DD_BRAKE = 0.005; // portfolio drawdown: close weakest position
const DD_FLAT = 0.01; // portfolio drawdown: close everything
const HOLD = { action: 'hold' };

function ema(prev: number | null, price: number, n: number): number {
  const k = 2 / (n + 1);
  return prev === null ? price : price * k + prev * (1 - k);
}

function isPrice(s: unknown): s is string {
  return typeof s === 'string' && /^[0-9]{1,20}$/.test(s);
}

interface Pending {
  side: 'buy' | 'sell';
  t: number;
  spend: bigint; // buy: pBTC to spend at the fill
  qty: bigint; // sell: units (10^-12) to sell at the fill
}

interface AssetState {
  n: number; // lines seen for this asset
  logClose: number[];
  emaFast: number | null;
  emaSlow: number | null;
  prevGap: number | null; // EMA gap on the previous candle
  qty: bigint; // units held, in 10^-12 units
  entry: number; // entry price, BTC per whole unit (float, signals only)
  peak: number; // peak price since entry, BTC per whole unit
  lastExit: number; // n at which the last exit filled
  latestClose: bigint; // latest close, pBTC per whole unit
  pending: Pending | null; // order decided on the last line, awaiting fill
}

function newAsset(): AssetState {
  return {
    n: 0,
    logClose: [],
    emaFast: null,
    emaSlow: null,
    prevGap: null,
    qty: 0n,
    entry: 0,
    peak: 0,
    lastExit: -1e9,
    latestClose: 0n,
    pending: null,
  };
}

class Bot {
  cash: bigint = START_PBTC;
  equityPeak: bigint = START_PBTC;
  assets = new Map<string, AssetState>();

  state(asset: string): AssetState {
    let s = this.assets.get(asset);
    if (s === undefined) this.assets.set(asset, (s = newAsset()));
    return s;
  }

  // Total holdings E: BTC balance plus every position valued at its
  // latest close, with no fee, as of the line being answered. Pending
  // buys still count as cash until they fill, exactly as the rules say.
  totalHoldings(): bigint {
    let e = this.cash;
    for (const s of this.assets.values()) {
      if (s.qty > 0n && s.latestClose > 0n) e += (s.qty * s.latestClose) / SCALE;
    }
    return e;
  }

  // pBTC still committed to buys that are waiting to fill.
  reservedBuys(): bigint {
    let r = 0n;
    for (const s of this.assets.values()) {
      if (s.pending !== null && s.pending.side === 'buy') r += s.pending.spend;
    }
    return r;
  }

  openCount(): number {
    let c = 0;
    for (const a of ASSETS) {
      const s = this.assets.get(a);
      if (!s) continue;
      if (s.qty > 0n) c++;
      else if (s.pending !== null && s.pending.side === 'buy') c++;
    }
    return c;
  }

  // Realised volatility: std-dev of log returns over the last
  // MOMENTUM_N candles. Used to widen stops on noisy assets (RAY) so
  // noise alone cannot stop us out.
  sigma(s: AssetState): number {
    const c = s.logClose;
    if (c.length < MOMENTUM_N + 1) return 0;
    const rets: number[] = [];
    for (let i = c.length - MOMENTUM_N; i < c.length; i++) rets.push(c[i] - c[i - 1]);
    const mean = rets.reduce((a, r) => a + r, 0) / rets.length;
    const variance = rets.reduce((a, r) => a + (r - mean) ** 2, 0) / rets.length;
    return Math.sqrt(variance);
  }

  weakest(): string | null {
    let worst: string | null = null;
    let worstRet = Infinity;
    for (const a of ASSETS) {
      const s = this.assets.get(a);
      if (!s || s.qty <= 0n) continue;
      const price = Number(s.latestClose) / 1e12;
      const ret = s.entry > 0 ? price / s.entry - 1 : 0;
      if (ret < worstRet) {
        worstRet = ret;
        worst = a;
      }
    }
    return worst;
  }

  // Apply the pending order for this asset, if this line is its very
  // next step (t + 15 minutes). A later line means the asset had no
  // candle at the next step, so the order was rejected. Fills at this
  // line's open, with the 0.3% fee, exactly as the rules say.
  applyPending(s: AssetState, t: number, open: bigint): void {
    const p = s.pending;
    s.pending = null;
    if (p === null) return;
    if (t !== p.t + STEP_MS) return; // rejected: no candle at next step
    if (p.side === 'buy') {
      const qty = ((p.spend * FEE_NUM) / FEE_DEN) * SCALE / open;
      if (qty <= 0n) return; // rejected at the fill: zero quantity
      this.cash -= p.spend;
      s.qty += qty;
      s.entry = Number(open) / 1e12;
      s.peak = s.entry;
    } else {
      if (p.qty <= 0n || s.qty <= 0n) return; // rejected: nothing to sell
      const sold = p.qty > s.qty ? s.qty : p.qty;
      const proceeds = ((sold * open) / SCALE) * FEE_NUM / FEE_DEN;
      this.cash += proceeds;
      s.qty -= sold;
      if (s.qty === 0n) {
        s.entry = 0;
        s.peak = 0;
        s.lastExit = s.n;
      }
    }
  }

  decide(asset: string, t: number, open: bigint, close: bigint): object {
    const s = this.state(asset);
    s.n += 1;
    this.applyPending(s, t, open);

    const closeBtc = Number(close) / 1e12;
    s.latestClose = close;
    const lp = Math.log(closeBtc);
    s.logClose.push(lp);
    s.emaFast = ema(s.emaFast, lp, EMA_FAST);
    s.emaSlow = ema(s.emaSlow, lp, EMA_SLOW);
    if (s.qty > 0n && closeBtc > s.peak) s.peak = closeBtc;

    const eq = this.totalHoldings();
    if (eq > this.equityPeak) this.equityPeak = eq;
    const dd = this.equityPeak > 0n
      ? (Number(this.equityPeak - eq) / Number(this.equityPeak))
      : 0;

    const gap = s.emaFast !== null && s.emaSlow !== null ? s.emaFast - s.emaSlow : null;
    let decision: object = HOLD;

    if (s.n > WARMUP) {
      // --- exits first: stops and drawdown brakes ---------------------
      if (s.qty > 0n) {
        const stop = Math.max(HARD_STOP_PCT, 3 * this.sigma(s));
        const trail = Math.max(TRAIL_PCT, 3 * this.sigma(s));
        const trendDown = gap !== null && gap < -CONFIRM_GAP;
        if (dd >= DD_FLAT) {
          // Portfolio drawdown: flatten everything (this leg now).
          decision = this.sell(s, asset, 100, t);
        } else if (
          closeBtc <= s.entry * (1 - stop) ||
          closeBtc <= s.peak * (1 - trail) ||
          trendDown
        ) {
          decision = this.sell(s, asset, 100, t);
        } else if (dd >= DD_BRAKE && this.weakest() === asset) {
          // Soft drawdown brake: close the weakest leg, if it is this one.
          decision = this.sell(s, asset, 100, t);
        }
      }

      // --- entries: confirmed uptrend only, this asset's line --------
      if (decision === HOLD && s.qty <= 0n && s.pending === null) {
        if (
          this.openCount() < MAX_POSITIONS &&
          s.n - s.lastExit >= COOLDOWN &&
          s.logClose.length >= MOMENTUM_N + 1 &&
          gap !== null &&
          gap >= CONFIRM_GAP &&
          (s.prevGap === null || s.prevGap >= 0)
        ) {
          const momentum = s.logClose[s.logClose.length - 1]
            - s.logClose[s.logClose.length - 1 - MOMENTUM_N];
          if (momentum >= MOMENTUM_MIN) {
            // Size: 20% of total holdings (the minimum), but never more
            // than the cash actually free (other buys still waiting to
            // fill reserve theirs), and never below the 20% minimum.
            let pct = TARGET_PCT;
            const spend = (eq * BigInt(pct)) / 100n;
            const free = this.cash - this.reservedBuys();
            if (spend > free) pct = Number((free * 100n) / eq);
            if (pct >= MIN_PCT && free > 0n) {
              s.pending = { side: 'buy', t, spend: (eq * BigInt(pct)) / 100n, qty: 0n };
              decision = { action: 'buy', pct };
            }
          }
        }
      }
    }

    if (gap !== null) s.prevGap = gap;
    return decision;
  }

  sell(s: AssetState, asset: string, pct: number, t: number): object {
    const eq = this.totalHoldings();
    let amount = ((eq * BigInt(pct)) / 100n) * SCALE / s.latestClose;
    if (amount >= s.qty) amount = s.qty;
    if (amount <= 0n) return HOLD;
    // The pending sell remembers the quantity decided now; the fill at
    // the next open uses it. The position is NOT reduced until the fill.
    s.pending = { side: 'sell', t, spend: 0n, qty: amount };
    return { action: 'sell', pct };
  }
}

// The decision for one candle line. A line the bot cannot read (never
// sent by the replay: not JSON, a bad price) is answered hold, so it
// stays in lockstep whatever comes.
const bot = new Bot();

function decideLine(line: string): object {
  let c: { asset?: unknown; t?: unknown; open?: unknown; close?: unknown };
  try {
    c = JSON.parse(line);
  } catch {
    return HOLD;
  }
  if (c === null || typeof c !== 'object') return HOLD;
  const { asset, t, open, close } = c;
  if (
    typeof asset !== 'string' ||
    !Number.isSafeInteger(t) ||
    !isPrice(open) ||
    !isPrice(close)
  ) {
    return HOLD;
  }
  return bot.decide(asset, t as number, BigInt(open), BigInt(close));
}

// Every line of stdin, split on "\n" alone and decoded as UTF-8: a "\r"
// stays inside its line (the replay never sends one), an empty line is
// a line, and a last line with no newline is yielded too. Each is
// answered before the next is read on.
async function* stdinLines(): AsyncGenerator<string> {
  let rest: Buffer = Buffer.alloc(0);
  for await (const chunk of process.stdin as AsyncIterable<Buffer>) {
    rest = rest.length === 0 ? chunk : Buffer.concat([rest, chunk]);
    for (let nl = rest.indexOf(0x0a); nl !== -1; nl = rest.indexOf(0x0a)) {
      yield rest.subarray(0, nl).toString('utf8');
      rest = rest.subarray(nl + 1);
    }
  }
  if (rest.length > 0) yield rest.toString('utf8');
}

for await (const line of stdinLines()) {
  // Wait for the pipe to take the answer before reading on: one line
  // out per line in, in lockstep.
  if (!process.stdout.write(`${JSON.stringify(decideLine(line))}\n`)) {
    await new Promise<void>((resolve) => process.stdout.once('drain', resolve));
  }
}
