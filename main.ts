// Launch sniper for the pump.fun replay (agent-fun/replay/v2).
//
// Paper trading only: it never sends a live transaction. It reads the replay's
// hello / batch / orders / slot stream through the vendored SDK shim
// (vendor/makefun-bot.ts, a byte-identical copy of the kit's sdk/ts shim)
// and answers each batch with buy/sell orders.
//
// Idea (written before tuning): on pump.fun almost every new curve rugs or
// bleeds out within seconds, so chasing a coin after it has already run up
// is buying someone else's exit. The only repeatable edge in the tape is at
// the launch itself: buy in the first few slots after creation, but only
// launches that do not look like a bundle dump -- the creator put in some of
// their own SOL but not a fortune, only a few distinct wallets bought in
// alongside, the creator has not sold, and the curve already holds some real
// SOL. Then take profit fast (+15%), cut losers fast (-12%), never hold past
// 10 slots, and leave at once if the creator sells while we hold. Stakes are
// small (0.10 SOL) and every order is capped by the harness's 1%-of-real-
// reserve rule, so one bad launch costs little and the 10 SOL paper account
// survives the many losers while the few runners pay.
//
// Deterministic: no clock, no randomness, no environment reads; iteration only
// over insertion-ordered Maps fed by the batch stream. Order sizing uses
// integer bigint lamports; ratios use plain numbers.

import {
  runBot,
  LAMPORTS_PER_SOL,
  type Batch,
  type BotState,
  type OrderInput,
  type Pubkey,
} from './vendor/makefun-bot.ts';

const LAM = LAMPORTS_PER_SOL;

// ---- Tunable parameters (single config object; tuned one at a time) ------
const PARAMS = {
  maxAgeSlots: 3, // oldest age (slots since create) at which a first buy may be decided
  stake: LAM / 10n, // 0.10 SOL per coin
  minBuy: LAM / 200n, // 0.005 SOL smallest buy worth sending
  minRealSol: 3n * LAM / 10n, // 0.30 SOL real reserve at decision time
  maxRealSol: 30n * LAM, // 30 SOL
  maxDevBuy: (25n * LAM) / 10n, // creator's own buys in the create slot, at most 2.5 SOL
  minDevBuy: LAM / 10n, // creator's own buys in the create slot, at least 0.1 SOL
  maxBuyers: 0, // distinct non-creator buyers seen before entry, at most
  maxSellShareBps: 2000, // sell SOL / buy SOL at entry, at most (20%)
  maxRunupBps: 10000, // price now / create price - 1, at most (100%)
  buySlipBps: 10000,
  sellSlipBps: 10000,
  tpBps: 1500, // take profit at +15% over cost
  slBps: 1200, // stop loss at -12% under cost
  maxHoldSlots: 10, // never hold past this many slots
  staleSlots: 50, // exit if no trade hit the coin for this long
};

type Params = typeof PARAMS;

interface Launch {
  mint: Pubkey;
  createdSlot: number;
  creator: string;
  createPrice: number;
  decided: boolean;
  devBuy: bigint;
  devSold: boolean;
  buyers: Set<string>;
  buySol: bigint;
  sellSol: bigint;
  lastTradeSlot: number;
  boughtSlot: number;
  cost: bigint;
}

class Bot {
  private readonly p: Params;
  private readonly launches = new Map<Pubkey, Launch>();

  constructor(params: Params) {
    this.p = params;
  }

  private markValue(state: BotState, mint: Pubkey): bigint {
    const holding = state.positions.get(mint);
    const curve = state.curves.get(mint);
    if (!holding || !curve) return 0n;
    if (curve.virtual_token_reserves <= 0n) return 0n;
    const price =
      Number(curve.virtual_quote_reserves) / Number(curve.virtual_token_reserves);
    return BigInt(Math.floor(Number(holding.token_amount) * price));
  }

  onBatch(state: BotState, batch: Batch): OrderInput[] {
    const p = this.p;
    const orders: OrderInput[] = [];
    const caps = state.hello.caps;

    // 1. Fold this batch's events into the launch table.
    const touched: Pubkey[] = [];
    for (const e of batch.events) {
      const mint = e.mint;
      if (e.event === 'CreateEvent') {
        if (!this.launches.has(mint)) {
          const vTok = BigInt(e.virtual_token_reserves);
          const vSol = BigInt(e.virtual_quote_reserves);
          this.launches.set(mint, {
            mint,
            createdSlot: e.slot,
            creator: e.creator,
            createPrice: vTok > 0n ? Number(vSol) / Number(vTok) : 0,
            decided: false,
            devBuy: 0n,
            devSold: false,
            buyers: new Set<string>(),
            buySol: 0n,
            sellSol: 0n,
            lastTradeSlot: e.slot,
            boughtSlot: -1,
            cost: 0n,
          });
        }
      } else if (e.event === 'TradeEvent') {
        let launch = this.launches.get(mint);
        if (!launch) {
          // Trade seen before its create (should not happen): track it anyway.
          launch = {
            mint,
            createdSlot: e.slot,
            creator: e.creator,
            createPrice: 0,
            decided: false,
            devBuy: 0n,
            devSold: false,
            buyers: new Set<string>(),
            buySol: 0n,
            sellSol: 0n,
            lastTradeSlot: e.slot,
            boughtSlot: -1,
            cost: 0n,
          };
          this.launches.set(mint, launch);
        }
        launch.lastTradeSlot = e.slot;
        const sol = BigInt(e.sol_amount);
        const isDev = e.user === launch.creator;
        if (e.is_buy) {
          launch.buySol += sol;
          if (isDev) {
            if (e.slot === launch.createdSlot) launch.devBuy += sol;
          } else {
            launch.buyers.add(e.user);
          }
        } else {
          launch.sellSol += sol;
          if (isDev) launch.devSold = true;
        }
        if (!touched.includes(mint)) touched.push(mint);
      } else {
        // CompleteEvent: curve done; never buy it again.
        const launch = this.launches.get(mint);
        if (launch) launch.decided = true;
      }
    }

    // 2. Exits: sell every held position that hits a rule (whole position).
    for (const mint of [...state.positions.keys()]) {
      const launch = this.launches.get(mint);
      const holding = state.positions.get(mint)!;
      if (!launch) continue;
      const value = this.markValue(state, mint);
      if (value <= 0n) continue;
      const cost = holding.cost_lamports || launch.cost || value;
      const tpAt = (cost * BigInt(10000 + p.tpBps)) / 10000n;
      const slAt = (cost * BigInt(10000 - p.slBps)) / 10000n;
      let reason: string | null = null;
      if (value >= tpAt) reason = 'tp';
      else if (value <= slAt) reason = 'sl';
      else if (launch.boughtSlot >= 0 && state.slot - launch.boughtSlot > p.maxHoldSlots) reason = 'time';
      else if (launch.devSold) reason = 'dev-sell';
      else if (state.slot - launch.lastTradeSlot > p.staleSlots) reason = 'stale';
      if (reason !== null) {
        if (orders.length >= caps.max_orders_per_batch) break;
        orders.push({
          side: 'sell',
          mint,
          token_amount: holding.token_amount,
          max_slippage_bps: p.sellSlipBps,
        });
        launch.cost = 0n;
        launch.boughtSlot = -1;
      }
    }
    const exiting = new Set<Pubkey>(orders.filter((o) => o.side === 'sell').map((o) => o.mint));

    // 3. Entries: decide each touched launch once, while it is still young.
    for (const mint of touched) {
      if (orders.length >= caps.max_orders_per_batch) break;
      const launch = this.launches.get(mint)!;
      if (launch.decided) continue;
      if (launch.boughtSlot >= 0) continue; // already holding it
      const age = state.slot - launch.createdSlot;
      if (age > p.maxAgeSlots) {
        launch.decided = true;
        continue;
      }
      const curve = state.curves.get(mint);
      if (!curve || curve.complete) {
        launch.decided = true;
        continue;
      }
      // Rug filters.
      if (launch.devSold) continue; // creator already sold: never buy
      if (launch.devBuy > p.maxDevBuy) continue;
      if (launch.devBuy < p.minDevBuy) continue; // creator put in nothing: skip
      if (launch.buyers.size > p.maxBuyers) continue;
      if (curve.real_quote_reserves < p.minRealSol || curve.real_quote_reserves > p.maxRealSol) continue;
      if (launch.buySol > 0n && launch.sellSol * 10000n > launch.buySol * BigInt(p.maxSellShareBps)) continue;
      if (launch.createPrice > 0) {
        const price =
          Number(curve.virtual_quote_reserves) / Number(curve.virtual_token_reserves);
        if (price > launch.createPrice * (1 + p.maxRunupBps / 10000)) continue;
      }
      const cap = state.maxBuyLamports(mint);
      if (cap < p.minBuy) continue;
      if (state.committedPositionCount() >= caps.max_open_positions) continue;
      const free = state.freeCashLamports();
      const tx = state.txFeeLamports();
      const amount = cap < p.stake ? cap : p.stake;
      if (free < amount + tx) continue;
      orders.push({
        side: 'buy',
        mint,
        quote_lamports: amount,
        max_slippage_bps: p.buySlipBps,
      });
      launch.decided = true;
      launch.boughtSlot = state.slot;
      launch.cost = amount;
    }
    void exiting;
    return orders;
  }
}

const bot = new Bot(PARAMS);

await runBot({
  onBatch(state, batch) {
    return bot.onBatch(state, batch);
  },
});
