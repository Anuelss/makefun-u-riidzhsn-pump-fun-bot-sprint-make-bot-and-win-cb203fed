# Strategy notes — launch sniper (pump.fun replay v2)

## Hypothesis

On pump.fun, almost every new curve rugs or bleeds out within seconds.
Chasing a coin after it has already run up means buying someone else's exit.
The only repeatable edge in the tape is at the launch itself: buy in the first
few slots after creation, but only launches that do not look like a bundle
dump. Then exit fast either way.

## Rules

- Entry (decided once, while age <= 3 slots since CreateEvent):
  - creator bought 0.1–2.5 SOL in the create slot and has not sold;
  - zero distinct non-creator buyers seen before entry;
  - real SOL reserve in [0.30, 30];
  - sell SOL <= 20% of buy SOL; price run-up <= 100% vs create price.
- Size: 0.10 SOL per coin, capped by the harness's 1%-of-real-reserve rule;
  smallest buy 0.005 SOL; at most 5 open positions.
- Exits (whole position): take profit +15%, stop loss −12%, max hold 10 slots,
  exit at once on a creator sell, exit if no trade for 50 slots.
- Paper trading only. Deterministic: no clock, no randomness, no env reads.

## Experiments (dev window, kit grade-local --driver process)

Each run is one config change from the launch-sniper baseline; full log in
`~/workspace/makefun/tasks/u-riidzhsn-pump-fun-bot-sprint-make-bot-and-win-cb203fed/experiments.jsonl`.

| run | config | net PnL (SOL) | max DD | fills | coins |
|---|---|---|---|---|---|
| v1 | momentum chasing (buy run-ups, hold to 1500 slots) | −6.01 | 66.9% | 1,744 | 259 |
| pilot-momentum (kit) | kit pilot | −9.46 | 95.6% | 411 | 46 |
| pilot-sniper (kit) | kit pilot | −0.47 | 5.2% | 841 | 351 |
| pilot-reversion (kit) | kit pilot | −3.89 | 48.2% | 2,330 | 195 |
| v2 | sniper TP15/SL12/hold10/stake0.10/maxBuyers3 | −0.455 | 5.1% | 684 | 342 |
| A | TP25/SL8/hold25 | −0.504 | 5.6% | 684 | 342 |
| B | TP10/SL6/hold10 | −0.452 | 5.1% | 684 | 342 |
| C | stake 0.20 SOL | −0.477 | 5.3% | 684 | 342 |
| D | maxBuyers 2 | −0.319 | 3.8% | 554 | 277 |
| E | maxBuyers 1 | −0.211 | 2.3% | 418 | 209 |
| F | maxBuyers 2 + TP10/SL6 | −0.300 | 3.6% | 554 | 277 |
| G | maxBuyers 0 | −0.054 | 0.5% | 156 | 78 |
| H | maxBuyers 1 + TP10/SL6 | −0.206 | 2.3% | 418 | 209 |
| I | maxBuyers 0 + hold25 | −0.065 | 0.6% | 156 | 78 |
| J | maxBuyers 0 + TP25/SL8 | −0.058 | 0.6% | 156 | 78 |
| K | maxBuyers 0 + minRealSol 5 SOL | 0 trades | — | 0 | 0 |
| L | maxBuyers 0 + minRealSol 2 SOL | −0.009 | 0.1% | 12 | 6 |
| M | age60/minRealSol2/maxBuyers5/hold25 | −0.719 | 7.5% | 578 | 289 |
| O (shipped) | maxBuyers 0 + minDevBuy 0.1 SOL | −0.054 | 0.5% | 156 | 78 |

## What was learned

- The stricter the early-buyer filter, the better: maxBuyers 3 → 2 → 1 → 0
  improves PnL monotonically (−0.455 → −0.319 → −0.211 → −0.054). Launches
  with other wallets already piled in are dumps in waiting.
- The minDevBuy 0.1 SOL filter changed nothing (identical score to G): every
  launch G buys already has the creator buying in.
- Buys are cap-limited to ~0.003–0.01 SOL (1% of a young curve's real SOL),
  so ~77% of G's small loss is fees, not price moves. Raising minRealSol
  kills volume (2 SOL → 6 coins, below the 20-coin guardrail; 5 SOL → 0).
- Holding longer or aiming for bigger take-profits does not help on dev.
- The shipped config was chosen for its mechanism (anti-bundle filter), its
  tiny drawdown (0.5% vs the 50% guardrail), and 78 coins (guardrail: ≥20),
  not for a single best cell. The final window is fresh data; dev numbers
  are not a promise.

## Walk-forward / out-of-sample

No separate out-of-sample window exists in the kit: the dev set is one frozen
24 h window and the final set is recorded after entries close. To avoid
overfitting, only mechanism-level choices were kept (the buyer filter), and
single-parameter tweaks that moved PnL by <0.01 SOL were treated as noise.
A stress run (10 rebuilt copies of the dev window) is in the task logs.
