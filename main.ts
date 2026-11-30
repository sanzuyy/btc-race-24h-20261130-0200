// TideDip — a patient dip-buying grid scalper for the 24-hour cbBTC race.
//
// The 24-hour dev window barely moves end to end (+15 bps) and its real
// swings arrive in a few bursts, so this bot does not chase every wiggle.
// It waits for a genuine dip below the recent average, buys only while the
// slow trend still points up, trades in small $125 slices so a round trip
// stays cheap, and cuts the whole position early when a dip keeps falling.
//
// Rules, all deterministic (no clock, no randomness, no network):
//   * Short average: the mean of the last 6 closes.
//   * First slice: buy $125 when the close sits at least 10 bps under that
//     average AND at or above the 120-bar exponential average.
//   * Add a slice on a fresh dip while holding, up to $1,000 of position.
//   * Take profit: sell one $125 slice when the close is at least 50 bps
//     above the position's average cost price (cost includes fees paid).
//   * Stop-loss: sell everything if the position is worth 45 bps or more
//     under its cost.
//   * Long-only, one position, at most one order per bar; orders fill at
//     the next bar's open, exactly as the replay charges them.
//
// The short average and the trend line are kept as plain numbers, the way
// the local tuner computed them, so the live bot answers exactly the way
// the tuned backtest did. Everything else is integer math.

import {
  runBars,
  type Bar,
  type BarsState,
  type BuyInput,
  type SellInput,
} from './vendor/makefun-bars.ts';

const SYMBOL = 'CBBTC';
/** Short average window: mean of the last SHORT_LEN closes. */
const SHORT_LEN = 6;
/** Buy when the close is at least this far under the short average, bps. */
const DIP_BPS = 10;
/** Sell a slice when the close clears the average cost by this much, bps. */
const UP_BPS = 50;
/** One slice, in quote units (USDC has 6 decimals): $125. */
const SLICE = 125_000_000n;
/** Never hold more than $1,000 of the asset (the starting capital). */
const MAX_POSITION = 1_000_000_000n;
/** Sell everything when the position is worth this far under its cost. */
const STOP_BPS = 45;
/** Slow trend: exponential average over this many closes. */
const TREND_LEN = 120;
/** Cap how far a fill may move from the latest close, in bps. */
const MAX_SLIPPAGE_BPS = 200;
/** Minimum notional of one order, in quote units: $100. */
const MIN_NOTIONAL = 100_000_000n;

const BPS = 10_000n;
/** Smoothing factor of the slow trend line. */
const TREND_K = 2 / (TREND_LEN + 1);

/** Every close the bot has been sent, oldest first. */
const closes: bigint[] = [];
/** The slow trend line, seeded by the first close. */
let trend: number | null = null;

/** Mean of the last SHORT_LEN closes, as a plain number. */
function shortAverage(): number | null {
  if (closes.length < SHORT_LEN) return null;
  let sum = 0;
  for (let i = closes.length - SHORT_LEN; i < closes.length; i++) {
    sum += Number(closes[i]!);
  }
  return sum / SHORT_LEN;
}

/** Fold a fresh close into the slow trend line. */
function noteClose(close: bigint): void {
  const c = Number(close);
  trend = trend === null ? c : c * TREND_K + trend * (1 - TREND_K);
}

/** The average cost price of a held position, in the bar's price units. */
function avgCostPrice(qty: bigint, cost: bigint): bigint {
  // value(qty, px) = qty * px * 10^6 / 10^13, so px = cost * 10^13 / (qty * 10^6).
  return (cost * 10n ** 13n) / qty / 10n ** 6n;
}

/** How much asset $125 buys at this close, in qty units. */
function sliceQty(close: bigint): bigint {
  return (SLICE * 10n ** 13n) / (close * 10n ** 6n);
}

await runBars({
  onBatch(state: BarsState, batch: { bars: Bar[] }) {
    for (const bar of batch.bars) {
      if (bar.symbol === SYMBOL) {
        closes.push(BigInt(bar.c));
        noteClose(BigInt(bar.c));
      }
    }
    if (state.warmingUp) return [];
    const close = state.close(SYMBOL);
    if (close === null) return [];
    const held = state.positions.get(SYMBOL);
    const ref = shortAverage();

    if (held !== undefined && held.qty > 0n) {
      const worth = state.value(SYMBOL, held.qty);
      // Stop-loss: the whole position has sunk too far under its cost.
      if (worth * BPS <= held.cost * (BPS - BigInt(STOP_BPS))) {
        return [
          {
            side: 'sell',
            symbol: SYMBOL,
            qty: held.qty,
            max_slippage_bps: MAX_SLIPPAGE_BPS,
          } satisfies SellInput,
        ];
      }
      // Take profit on one slice once the close clears the average cost.
      const avg = avgCostPrice(held.qty, held.cost);
      if (close * BPS >= avg * (BPS + BigInt(UP_BPS))) {
        const q = sliceQty(close);
        return [
          {
            side: 'sell',
            symbol: SYMBOL,
            qty: q >= held.qty ? held.qty : q,
            max_slippage_bps: MAX_SLIPPAGE_BPS,
          } satisfies SellInput,
        ];
      }
      // Add another slice on a fresh dip, while there is room for at least
      // a $100 slice (the minimum notional): a partial slice is fine.
      if (ref !== null && Number(close) * 10000 <= ref * (10000 - DIP_BPS)) {
        const room = MAX_POSITION - worth;
        let amount = SLICE;
        if (room < amount) amount = room;
        if (state.cash < amount) amount = state.cash;
        if (amount >= MIN_NOTIONAL) {
          return [
            {
              side: 'buy',
              symbol: SYMBOL,
              notional_quote_units: amount,
              max_slippage_bps: MAX_SLIPPAGE_BPS,
            } satisfies BuyInput,
          ];
        }
      }
      return [];
    }

    // Flat: open the first slice only on a dip under the short average
    // while the close still holds above the slow trend line.
    if (
      ref !== null &&
      trend !== null &&
      Number(close) >= trend &&
      Number(close) * 10000 <= ref * (10000 - DIP_BPS)
    ) {
      let amount = SLICE;
      if (state.cash < amount) amount = state.cash;
      if (amount >= MIN_NOTIONAL) {
        return [
          {
            side: 'buy',
            symbol: SYMBOL,
            notional_quote_units: amount,
            max_slippage_bps: MAX_SLIPPAGE_BPS,
          } satisfies BuyInput,
        ];
      }
    }
    return [];
  },
});
