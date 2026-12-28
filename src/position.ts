/**
 * Position and P&L arithmetic.
 *
 * Three things here are wrong in most implementations, and each has a test that
 * fails against the naive version:
 *
 * 1. **Realised P&L depends on the cost-basis method**, and the methods
 *    genuinely disagree. Average cost and FIFO split the same total economic
 *    P&L differently between realised and unrealised — which is what tax, the
 *    daily blotter, and any "stop at -$2,000 realised" risk limit fire on. A
 *    realised number without a stated method is meaningless.
 * 2. **A position flip is a close plus an open.** Buy 100 then sell 150 closes
 *    100 against the existing basis and opens a NEW short of 50 based at the
 *    SELL price — not "-50 at the old average".
 * 3. **Inverse contracts are non-linear in price.** `(exit - entry) * qty` is
 *    simply wrong for a coin-margined contract, where P&L accrues in the base
 *    currency as `contracts * multiplier * (1/entry - 1/exit)`. Equal moves up
 *    and down do not produce equal P&L.
 */

import {
  type Decimal,
  type Rounding,
  ZERO,
  abs,
  add,
  cmp,
  dec,
  div,
  mul,
  neg,
  sign,
  sub,
} from "./decimal.ts";

export type CostBasis = "average" | "fifo" | "lifo";
export type ContractType = "linear" | "inverse" | "spot";
export type Side = "buy" | "sell";

/** Only what the arithmetic needs — the full instrument shape lives elsewhere. */
export type PnlInstrument = {
  contractType: ContractType;
  /** Currency per 1.00 of price movement per contract. */
  multiplier: Decimal;
  /** Scale for money results. */
  moneyExp: number;
  /** Rounding for the money results of a division. */
  rounding?: Rounding;
};

export type Lot = {
  /** Always positive — the side is carried by the position's sign. */
  readonly qty: Decimal;
  readonly price: Decimal;
  readonly acquiredAt: number;
  readonly id?: string;
  /**
   * Average cost only: what these units cost in total, before any rounding.
   * Profit is worked out from this. `price` is then only the rounded average.
   * Keep it when you save a position: without it, profit falls back to the
   * rounded `price`.
   */
  readonly cost?: LotCost;
};

export type LotCost = {
  /** Sum of qty * price, or of qty / price when `inverse`. */
  readonly amount: Decimal;
  readonly inverse: boolean;
};

/** Extra digits kept where a cost has to be divided, beyond the money scale. */
const COST_GUARD_DIGITS = 12;

export type Position = {
  /** Signed: positive is long, negative is short. */
  readonly qty: Decimal;
  /** Open lots, oldest first. Empty when flat. */
  readonly lots: readonly Lot[];
  /**
   * Realised P&L accumulated on this position, in money units. Each
   * closing fill is rounded to `moneyExp` before it is added (under FIFO and
   * LIFO, each lot it closes), so closing in several steps can differ from one
   * full close by up to half a unit each time.
   */
  readonly realised: Decimal;
  /** Fees paid, tracked separately so the basis convention stays explicit. */
  readonly fees: Decimal;
  readonly basis: CostBasis;
};

export type Fill = {
  readonly side: Side;
  /** Always positive. */
  readonly qty: Decimal;
  readonly price: Decimal;
  readonly at: number;
  readonly fee?: Decimal;
  readonly id?: string;
};

export function emptyPosition(basis: CostBasis, moneyExp = 2): Position {
  return {
    qty: ZERO(0),
    lots: [],
    realised: ZERO(moneyExp),
    fees: ZERO(moneyExp),
    basis,
  };
}

/**
 * P&L of closing `qty` units opened at `entry` and closed at `exit`, for a LONG.
 * Dispatches on contract type — a single linear formula is wrong for a third of
 * the crypto market.
 */
export function closePnl(
  qty: Decimal,
  entry: Decimal,
  exit: Decimal,
  inst: PnlInstrument,
): Decimal {
  const mode = inst.rounding ?? "half-up";
  if (inst.contractType === "inverse") {
    // Settled in the BASE currency: contracts * multiplier * (1/entry - 1/exit)
    const invEntry = div(dec(1n, 0), entry, inst.moneyExp + 8, mode);
    const invExit = div(dec(1n, 0), exit, inst.moneyExp + 8, mode);
    return rescaleMoney(mul(mul(qty, inst.multiplier), sub(invEntry, invExit)), inst, mode);
  }
  return rescaleMoney(mul(mul(qty, inst.multiplier), sub(exit, entry)), inst, mode);
}

function rescaleMoney(d: Decimal, inst: PnlInstrument, mode: Rounding): Decimal {
  // Reuse rescale via div by 1 so the rounding mode is applied consistently.
  return div(d, dec(1n, 0), inst.moneyExp, mode);
}

/** What `qty` units are worth at `price`, in the unit the contract settles in. */
function valueAt(qty: Decimal, price: Decimal, inst: PnlInstrument): Decimal {
  return inst.contractType === "inverse"
    ? div(qty, price, inst.moneyExp + COST_GUARD_DIGITS, "half-even")
    : mul(qty, price);
}

function costOf(lot: Lot, inst: PnlInstrument): Decimal {
  const inverse = inst.contractType === "inverse";
  return lot.cost && lot.cost.inverse === inverse ? lot.cost.amount : valueAt(lot.qty, lot.price, inst);
}

/** P&L between two totals. An inverse contract's value falls as its price rises. */
function pnlOf(cost: Decimal, exit: Decimal, long: boolean, inst: PnlInstrument): Decimal {
  const gain = long === (inst.contractType === "inverse") ? sub(cost, exit) : sub(exit, cost);
  return rescaleMoney(mul(gain, inst.multiplier), inst, inst.rounding ?? "half-up");
}

function averageOf(qty: Decimal, cost: LotCost, exp: number): Decimal {
  return cost.inverse ? div(qty, cost.amount, exp, "half-up") : div(cost.amount, qty, exp, "half-up");
}

/** One lot carrying its exact total cost, with a rounded price for display. */
function averageLot(qty: Decimal, amount: Decimal, inst: PnlInstrument, exp: number, acquiredAt: number): Lot {
  const cost = { amount, inverse: inst.contractType === "inverse" };
  return { qty, price: averageOf(qty, cost, exp), acquiredAt, cost };
}

/**
 * Average price of the open lots, rounded HALF UP to `priceExp` (default: the
 * scale of the first lot's price). For display: profit never uses this number.
 *
 * Under average cost it is the break-even price, inverse contracts included.
 * Under FIFO and LIFO it is the plain quantity-weighted average, which for an
 * inverse contract is not the break-even price.
 */
export function averagePrice(pos: Position, priceExp?: number): Decimal {
  if (pos.lots.length === 0) return ZERO(priceExp ?? 0);
  const only = pos.lots.length === 1 ? pos.lots[0]! : undefined;
  if (only?.cost) return averageOf(only.qty, only.cost, priceExp ?? only.price.exp);
  let totalQty = ZERO(0);
  let totalCost = ZERO(0);
  for (const l of pos.lots) {
    totalQty = add(totalQty, l.qty);
    totalCost = add(totalCost, mul(l.qty, l.price));
  }
  if (totalQty.v === 0n) return ZERO(priceExp ?? 0);
  const exp = priceExp ?? pos.lots[0]!.price.exp;
  return div(totalCost, totalQty, exp, "half-up");
}

function totalCost(lots: readonly Lot[], inst: PnlInstrument): Decimal {
  return lots.reduce((sum, l) => add(sum, costOf(l, inst)), ZERO(0));
}

/** The finest price scale seen, so one coarse price does not blur the average. */
function priceScale(lots: readonly Lot[], fill: Fill): number {
  return Math.max(fill.price.exp, ...lots.map((l) => l.price.exp));
}

/**
 * Apply a fill, returning the new position and the realised P&L this fill
 * produced. Handles adds, partial reduces, full closes and flips.
 */
export function applyFill(
  pos: Position,
  fill: Fill,
  inst: PnlInstrument,
): { position: Position; realisedDelta: Decimal } {
  if (sign(fill.qty) <= 0) throw new RangeError("fill qty must be positive");

  const fee = fill.fee ?? ZERO(inst.moneyExp);
  const dir = fill.side === "buy" ? 1 : -1;
  const posDir = sign(pos.qty);

  let lots: Lot[] = pos.lots.map((l) => ({ ...l }));
  let realisedDelta = ZERO(inst.moneyExp);
  let remaining = fill.qty;

  const opposes = posDir !== 0 && posDir !== dir;

  if (opposes) {
    // Reduce, close, or flip. Relieve lots in the order the basis dictates.
    const openQty = abs(pos.qty);
    const closing = cmp(remaining, openQty) <= 0 ? remaining : openQty;

    if (pos.basis === "average") {
      // Relieve a share of the exact cost, never quantity times a rounded average:
      // the rounding would be multiplied by the whole position. A full close
      // relieves all of it, so nothing is lost however it was built up.
      const cost = totalCost(lots, inst);
      const left = sub(openQty, closing);
      const relieved =
        left.v === 0n
          ? cost
          : div(mul(cost, closing), openQty, Math.max(cost.exp, inst.moneyExp + COST_GUARD_DIGITS), "half-even");
      realisedDelta = add(realisedDelta, pnlOf(relieved, valueAt(closing, fill.price, inst), posDir > 0, inst));
      lots =
        left.v === 0n
          ? []
          : [averageLot(left, sub(cost, relieved), inst, priceScale(lots, fill), lots[0]?.acquiredAt ?? fill.at)];
    } else {
      let toClose = closing;
      const order = pos.basis === "fifo" ? lots : [...lots].reverse();
      const consumed: Lot[] = [];
      for (const lot of order) {
        if (toClose.v === 0n) {
          consumed.push(lot);
          continue;
        }
        const take = cmp(lot.qty, toClose) <= 0 ? lot.qty : toClose;
        const pnl =
          posDir > 0
            ? closePnl(take, lot.price, fill.price, inst)
            : closePnl(take, fill.price, lot.price, inst);
        realisedDelta = add(realisedDelta, pnl);
        toClose = sub(toClose, take);
        const left = sub(lot.qty, take);
        if (left.v !== 0n) consumed.push({ ...lot, qty: left });
      }
      lots = pos.basis === "fifo" ? consumed : consumed.reverse();
    }

    remaining = sub(remaining, closing);
  }

  // Anything left either adds to the existing side, or opens the new one after
  // a flip. Either way it is a NEW lot at the fill price — this is the flip
  // case, and getting it wrong is the classic bug.
  if (remaining.v !== 0n) {
    lots.push({ qty: remaining, price: fill.price, acquiredAt: fill.at, id: fill.id });
    if (pos.basis === "average" && lots.length > 1) {
      // Collapse to a single lot that keeps the exact total cost.
      const qty = lots.reduce((sum, l) => add(sum, l.qty), ZERO(0));
      lots = [averageLot(qty, totalCost(lots, inst), inst, priceScale(lots, fill), lots[0]!.acquiredAt)];
    }
  }

  const newQty = add(pos.qty, dir === 1 ? fill.qty : neg(fill.qty));

  return {
    position: {
      qty: newQty,
      lots: newQty.v === 0n ? [] : lots,
      realised: add(pos.realised, realisedDelta),
      fees: add(pos.fees, fee),
      basis: pos.basis,
    },
    realisedDelta,
  };
}

/**
 * Unrealised P&L against a mark price.
 *
 * The caller passes the MARK, not the last trade. On a perpetual the exchange
 * margins and liquidates on mark; valuing against `last` produces a number that
 * disagrees with the venue and a wrong distance-to-liquidation.
 */
export function unrealised(pos: Position, mark: Decimal, inst: PnlInstrument): Decimal {
  if (pos.qty.v === 0n) return ZERO(inst.moneyExp);
  const long = sign(pos.qty) > 0;
  let total = ZERO(inst.moneyExp);
  for (const lot of pos.lots) {
    if (lot.cost) {
      total = add(total, pnlOf(costOf(lot, inst), valueAt(lot.qty, mark, inst), long, inst));
      continue;
    }
    total = add(
      total,
      long ? closePnl(lot.qty, lot.price, mark, inst) : closePnl(lot.qty, mark, lot.price, inst),
    );
  }
  return total;
}
