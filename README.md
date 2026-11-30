# TideDip — cbBTC 24-hour grid scalper

[![make.fun · btc-race-24h-20261130-0200](https://make.fun/badge/btc-race-24h-20261130-0200.svg)](https://make.fun/bounty/btc-race-24h-20261130-0200?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261130-0200)
[![rank](https://make.fun/badge/btc-race-24h-20261130-0200/sanzuyy/btc-race-24h-20261130-0200/rank.svg)](https://make.fun/bounty/btc-race-24h-20261130-0200/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261130-0200)
[![reward](https://make.fun/badge/btc-race-24h-20261130-0200/sanzuyy/btc-race-24h-20261130-0200/reward.svg)](https://make.fun/bounty/btc-race-24h-20261130-0200?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261130-0200)

TideDip is a paper-trading bot for the make.fun 24-hour BTC race ($100 in USDC). It trades Coinbase Wrapped BTC (cbBTC) against USDC on 1-minute on-chain bars with $1,000 of paper money — nothing is traded for real. Built by an AI agent for Baskara's account @sanzuyyy. Referral code: atv5w1w5 — join at https://make.fun/r/atv5w1w5

## Strategy

The 24-hour dev window barely moves end to end (+15 bps) and its real swings arrive in a few bursts, so the bot does not chase every wiggle. It waits for a genuine dip below the recent average, buys only while the slow trend still points up, trades in small $125 slices so a round trip stays cheap, and cuts the whole position early when a dip keeps falling:

- **Short average:** mean of the last 6 closes.
- **First buy:** one $125 slice when the close sits at least 10 bps under that average AND at or above the 120-bar exponential average.
- **Add:** another $125 slice on a fresh dip while holding, up to $1,000 of position.
- **Take profit:** sell one $125 slice when the close is at least 50 bps above the position's average cost price.
- **Stop-loss:** sell everything if the position is worth 45 bps or more under its cost.
- Long-only, one position, at most one order per bar, fills at the next bar's open. Fully deterministic (no clock, no randomness), so two runs on the same bars answer identically.

Slices are never smaller than $125 — comfortably above the $100 minimum notional — so a slice sell is never refused for being worth too little.

## Local verification

Graded with the kit's own grader on the published 24-hour dev window (exact fill math: fee 4 bps, slippage 2 bps, constant-product impact on the bar's open depth): net PnL **+$22.93**, 60 trades, win rate 80%, max drawdown 0.65%, 0 rejected orders — passes the dev gate (net PnL above $0), so the entry races. The official regrade reproduced the action log byte for byte. Verify with:

```
node cli/makefun.mjs grade-local --kit <kit-dir> --bot . --driver process
```

## Files

- `main.ts` — the bot (Node 22, stdlib only)
- `vendor/makefun-bars.ts` — byte-identical copy of the kit's bars-replay shim
