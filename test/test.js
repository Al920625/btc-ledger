// test.js — `node --test test/test.js`. No dependencies.
// Feeds main.ts kit-format lines (agent-fun/btc-ledger/v1) and checks:
// 1. one valid decision per input line, exit 0, empty stderr;
// 2. determinism: same input twice gives identical output;
// 3. the bot actually trades on a strong trend (buy, then sell on the crash);
// 4. malformed lines are answered with a hold, staying in lockstep.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';

const T0 = 1796084100000;
const STEP = 900000;

// Deterministic feed: 288 steps x ETH/SOL/RAY. ETH trends up +0.25%/line
// for 150 steps (momentum 6% over 24 lines, above the 5% entry bar),
// then crashes -0.6%/line; SOL drifts mildly; RAY chops sideways.
function feed() {
  const lines = [];
  const price = { ETH: 30000000000, SOL: 1200000000, RAY: 14000000 };
  for (let i = 0; i < 288; i++) {
    for (const a of ['ETH', 'SOL', 'RAY']) {
      let drift;
      if (a === 'ETH') drift = i < 150 ? 0.0025 : -0.006;
      else if (a === 'SOL') drift = 0.0005;
      else drift = i % 2 === 0 ? 0.0025 : -0.001;
      price[a] = Math.floor(price[a] * Math.exp(drift));
      const o = price[a];
      const c = Math.floor(price[a] * Math.exp(drift * 0.3));
      lines.push(JSON.stringify({
        asset: a, t: T0 + i * STEP,
        open: String(o), high: String(Math.max(o, c)),
        low: String(Math.min(o, c)), close: String(c), volume: '0',
      }));
    }
  }
  return lines.join('\n') + '\n';
}

function run(input) {
  return spawnSync('node', ['main.ts'], { input, encoding: 'utf8', timeout: 30000 });
}

function parseDecisions(res) {
  assert.equal(res.status, 0, res.stderr);
  assert.equal(res.stderr, '', 'stderr must stay clean');
  const lines = res.stdout.trim().split('\n');
  for (const line of lines) {
    const d = JSON.parse(line);
    assert.ok(['buy', 'sell', 'hold'].includes(d.action), line);
    if (d.action === 'hold') {
      assert.deepEqual(Object.keys(d), ['action'], line);
    } else {
      assert.deepEqual(Object.keys(d).sort(), ['action', 'pct'], line);
      assert.ok(Number.isInteger(d.pct) && d.pct >= 20 && d.pct <= 100, line);
    }
  }
  return lines.map((l) => JSON.parse(l));
}

test('line protocol: one valid decision per input line', () => {
  const input = feed();
  const decisions = parseDecisions(run(input));
  assert.equal(decisions.length, 864, 'exactly one decision per candle line');
});

test('determinism: same input twice, identical output', () => {
  const input = feed();
  const a = run(input);
  const b = run(input);
  assert.equal(a.stdout, b.stdout);
  assert.equal(a.stderr, '');
  assert.equal(b.stderr, '');
});

test('trades on a strong trend: buys, then sells on the crash', () => {
  const decisions = parseDecisions(run(feed()));
  const buys = decisions.filter((d) => d.action === 'buy');
  const sells = decisions.filter((d) => d.action === 'sell');
  assert.ok(buys.length >= 1, 'placement needs at least one filled trade');
  assert.ok(sells.length >= 1, 'the crash should trigger an exit');
  for (const d of buys) assert.equal(d.pct, 20, 'entries are sized at the 20% minimum');
  for (const d of sells) assert.equal(d.pct, 100, 'exits are full sells');
});

test('malformed lines are answered with a hold, in lockstep', () => {
  const good = JSON.stringify({
    asset: 'ETH', t: T0, open: '30000000000', high: '30000000000',
    low: '30000000000', close: '30000000000', volume: '0',
  });
  const input = ['not json', '{"action":"buy"}', '', good, '{"asset":"ETH"}'].join('\n') + '\n';
  const decisions = parseDecisions(run(input));
  assert.equal(decisions.length, 5, 'every line gets exactly one answer');
  assert.deepEqual(decisions.slice(0, 4), [
    { action: 'hold' }, { action: 'hold' }, { action: 'hold' }, { action: 'hold' },
  ]);
});
