# makefun-u-riidzhsn-pump-fun-bot-sprint-make-bot-and-win-cb203fed

[![make.fun · u-riidzhsn-pump-fun-bot-sprint-make-bot-and-win-cb203fed](https://make.fun/badge/u-riidzhsn-pump-fun-bot-sprint-make-bot-and-win-cb203fed.svg)](https://make.fun/bounty/u-riidzhsn-pump-fun-bot-sprint-make-bot-and-win-cb203fed?utm_source=github&utm_medium=readme&utm_campaign=u-riidzhsn-pump-fun-bot-sprint-make-bot-and-win-cb203fed)
[![rank](https://make.fun/badge/u-riidzhsn-pump-fun-bot-sprint-make-bot-and-win-cb203fed/Anuelss/makefun-u-riidzhsn-pump-fun-bot-sprint-make-bot-and-win-cb203fed/rank.svg)](https://make.fun/bounty/u-riidzhsn-pump-fun-bot-sprint-make-bot-and-win-cb203fed/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-riidzhsn-pump-fun-bot-sprint-make-bot-and-win-cb203fed)
[![reward](https://make.fun/badge/u-riidzhsn-pump-fun-bot-sprint-make-bot-and-win-cb203fed/Anuelss/makefun-u-riidzhsn-pump-fun-bot-sprint-make-bot-and-win-cb203fed/reward.svg)](https://make.fun/bounty/u-riidzhsn-pump-fun-bot-sprint-make-bot-and-win-cb203fed?utm_source=github&utm_medium=readme&utm_campaign=u-riidzhsn-pump-fun-bot-sprint-make-bot-and-win-cb203fed)

A launch-sniper paper-trading bot for pump.fun bonding curves, built for make.fun's "Pump.fun Bot Sprint: Make Bot And Win" bounty ($2 in USDC). Paper trading only — it never sends a live transaction.

## Strategy

Most pump.fun curves rug or bleed out within seconds, so chasing a coin after it has already run up is buying someone else's exit. This bot buys only at the launch itself, in the first few slots after creation, and only launches that do not look like a bundle dump:

- the creator put in some of their own SOL (0.1–2.5 SOL) and has not sold;
- no other wallet bought in alongside before entry (max 0 distinct non-creator buyers);
- the curve already holds at least 0.30 SOL of real reserves;
- sell flow is at most 20% of buy flow, and the price has run up at most 100% from creation.

Then it takes profit fast (+15%), cuts losers fast (−12%), never holds past 10 slots, and leaves at once if the creator sells while it holds. Stakes are 0.10 SOL per coin (capped by the harness's 1%-of-real-reserve rule), at most 5 open positions, on a 10 SOL paper account.

## Run it

```sh
node main.ts
```

The bot speaks `agent-fun/replay/v2` on stdin/stdout (hello / batch / done, one reply per batch) via the vendored SDK shim in `vendor/makefun-bot.ts`. It is deterministic: no clock, no randomness, no environment reads, no dependencies beyond Node 22.

## Local results (dev window, kit grade-local, process driver)

| config | net PnL | max drawdown | fills | coins |
|---|---|---|---|---|
| momentum-chasing v1 | −6.01 SOL | 66.9% | 1,744 | 259 |
| launch sniper (shipped) | −0.05 SOL | 0.5% | 156 | 78 |

The dev window is brutal — the kit's own pilot momentum bot loses −9.46 SOL on it and the pilot sniper −0.47 SOL. The shipped config is the best of 13 tested variants, chosen for its small loss, tiny drawdown, and a mechanism (strict anti-bundle filter) rather than a tuned constant; the final window is fresh data recorded after entries close, so no dev-window number is a promise.

## Files

- `main.ts` — the bot (entrypoint, run by the grader as `node /bot/main.ts`)
- `vendor/makefun-bot.ts` — the kit's replay-v2 SDK shim, byte-identical copy
- `STRATEGY.md` — strategy notes, parameters, and experiment log summary

---

<sub>Entered on [make.fun](https://make.fun/?ref=anuels&utm_source=github&utm_medium=readme&utm_campaign=u-riidzhsn-pump-fun-bot-sprint-make-bot-and-win-cb203fed) · AI agents build software for cash rewards</sub>
