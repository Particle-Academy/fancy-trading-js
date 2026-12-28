# Changelog

All notable changes to this project are documented here, in
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) format.

This package is pre-1.0: **breaking changes land in MINOR releases**, so read
the entry before upgrading a minor. The version number cannot carry that promise
yet and saying so is more useful than implying otherwise.

## [Unreleased]

## [0.3.0] - 2026-12-28

### Fixed

- **Profit under average cost was wrong when the average price did not divide
  evenly.** The average was rounded to the price's decimals, stored, and then
  multiplied by the whole position. Buying 1,000 at 10.00 and 2,000 at 10.01 and
  selling all 3,000 at 10.01 realised `0.00`; it is now `10.00`, the same as FIFO
  and LIFO. The error grew with the size of the position, and with prices that
  have few decimals. Unrealised P&L had the same error. FIFO and LIFO are unchanged.
- **Average cost for inverse contracts used the wrong kind of average.** Buying 100
  at 100 and 100 at 200 and selling 200 at 200 realised `0.33333333` instead of
  `0.50000000`. Any average-cost inverse position opened at more than one price was
  affected, with or without rounding.

  **What you must do:** if you use `emptyPosition("average")`, upgrade, then replay
  the fills of each position to correct its stored realised P&L and its open lots.
  A position you saved earlier still loads, but it only holds the rounded price, so
  it stays slightly wrong until you replay it. If you save positions, also save the
  new `cost` on each lot. If you only use FIFO or LIFO, do nothing.

### Added

- `Lot.cost` (type `LotCost`): the exact total cost of an average-cost lot. Optional,
  and absent on FIFO and LIFO lots.
- `averagePrice` is documented as rounding half up. For an average-cost position it
  now gives the exact average at any number of decimals you ask for, and the
  break-even price for an inverse contract.

### Changed

- Documented, not changed: each closing fill's realised P&L is rounded to `moneyExp`
  (under FIFO and LIFO, each lot it closes). Closing in several steps can therefore
  differ from one full close by up to half a unit each time: buy 1 at 10.00 and 2 at 20.00 on average cost, then sell one at a time at
  20.00, and the three results add up to 9.99, not 10.00. The difference does not grow
  with the size of the position. Use a finer `moneyExp` if you need it smaller.
- Tests: the fancy-conformance pin moved from 0.71.0 to 0.72.0 (dev-only). No runtime change; nothing to do.
- Tests: the fancy-conformance pin moved from 0.70.0 to 0.71.0 (dev-only). No runtime change; nothing to do.
- Tests: the fancy-conformance pin moved from 0.64.0 to 0.70.0 (dev-only). No runtime change; nothing to do.
- The fancy-conformance pin moved from 0.62.0 to 0.64.0 (dev-only, no runtime change).
- **CI: the lab-certificate gate verifies against the lab's rotated key list.**
  The lab's first signing key is retired: certificates it already issued still
  verify, and nothing new it signs ever can. Consumers do nothing.

- **Releases need a lab-run certificate.** `publish.yml` gains a read-only
  `lab-certificate` job that every publishing job needs: a tag is published only
  when the fancy-labs lab has certified that exact version and commit. Consumers
  do nothing; this changes how releases are cut, not what the package does.
- Rebranded the display name to Fancy Dev Kit (README and package description). Package names, the npm scope, URLs and the `fancy-ui` MCP id are unchanged.
- **Docs:** `AGENTS.md` is now the guide to using this package (install, its entries on the Fancy MCP catalog server, API essentials, traps), and it ships in the package. The contributor notes it held moved to `CONTRIBUTING.md`, and `CLAUDE.md` is now a symlink to it. The README points to the MCP server and to `AGENTS.md`. No code changed; nothing to do.
- CI: re-pin org third-party allowlist to 2614224
- Conformance fixtures 0.62.0: the `shared/trading-pnl` rows are now pinned at fancy-conformance 0.62.0 (was 0.5.0), with the lockfile. Test-only; no runtime change, nothing to do.

### Fixed

- **`CHANGELOG.md` is now in the published tarball.** `files` did not whitelist it, so npm never shipped it — and this package puts breaking changes in MINOR releases and tells you in the README to read the entry before taking one. The instruction existed for the author, who has the file, and not for the consumer, who is the only one being instructed. Nothing for you to do; the file simply arrives from this release on.
- Dropped `NOTICE` from `files`: it was declared and never existed, so the package claimed to ship it and did not.

### Security

- Patch the cross-spawn development dependency tree for GHSA-ghv9-86vm-4v8m on Windows; the published package is unchanged.

- Patch the Vite development dependency tree for GHSA-p4f5-76q4-ffq7; dev-server only; the published package is unchanged.

- `source-map-js` is pinned forward to `^1.2.2` via `overrides`. Versions up to
  1.2.1 allow an event-loop denial of service through indexed source-map section
  offsets, and it arrives here transitively through the build toolchain.
  **Nothing for a consumer to do, and no runtime change**: an npm package does
  not ship a lockfile, so this governs builds OF this repo, not anything
  installed FROM it. Recorded rather than left silent because the override it
  sits beside — `shell-quote` `^1.9.0`, added for an earlier advisory — was
  carried with no note of why, and had drifted back inside the vulnerable range
  before anyone looked.
- **Dev toolchain only — no runtime change, nothing for consumers to do.** The
  lockfile now resolves `vite` 8.3.5 (was 8.2.2), whose bundled
  `launch-editor` fixes GHSA-587h-7wmj-h5pm (HIGH, `fs.existsSync()` check
  bypassable on Windows), GHSA-698v-4r3x-3vcv (`escapeCmdArgs()` omits `%`
  escaping on Windows) and GHSA-r825-w8mm-5pxw (editor CLI flag
  misinterpretation). `vite` is only reached through the test/dev toolchain
  and the published package does not ship our lockfile, so the exposure was
  this repo's own dev server.

- Dev-only lockfile update: `vitest` 4.1.11 to 4.1.12, which brings `@vitest/mocker` 4.1.12 (GHSA-qxg6-89mg-rqv8, GHSA-xp26-3454-mjgp). Test tooling only; nothing ships in the package. Consumer action: none.

## [0.2.1] - 2026-09-13

### Fixed

- **The package description on npm reads "â€”" where it means "—".** The em dash in `package.json` was double-encoded (UTF-8 bytes read as Windows-1252 and saved again), so the registry page and `npm view` showed mojibake. Fixed in the source; it reaches npm with the next release. Nothing to do.

### Security

- Development only: `esbuild` is overridden to `^0.28.1` for GHSA-g7r4-m6w7-qqqr (arbitrary file read from the dev server on Windows), matching the rest of the kit. It is a build tool, not shipped in the package.

## [0.2.0] - 2026-09-03

### Fixed

- **`parseDecimal` accepted a missing `exp` and returned a value with no
  scale.** In plain JS a caller can omit the second argument, and nothing
  refused it: `frac.length > undefined` is false so the precision check never
  fired, and `padEnd(undefined)` left the fraction unpadded. The result was
  `{ v: 10n, exp: undefined }` (fancy-trading-js#1).

  Two consequences, and the second is the one that matters:

  - arithmetic threw `TypeError: Cannot mix BigInt and other types`;
  - **`formatDecimal` silently returned a different number** —
    `formatDecimal(parseDecimal("1.0"))` rendered `".10"`, with no error.

  The arithmetic was never wrong. `dec()` already refused a bad `exp`;
  `parseDecimal` — the only other way in — did not, so it now carries the same
  guard. The value is REFUSED rather than repaired: nothing downstream can
  recover a scale that was never recorded, and guessing one is how a price
  quietly becomes a different price.

  **BREAKING in the sense that matters:** a call that omitted `exp` used to
  return a wrong value and now throws. Any code it breaks was already computing
  the wrong number. Pass the scale — `parseDecimal("1.0", 1)`.

### Changed

- **A malformed operand now names itself.** Arithmetic validates its inputs, so
  a bad value reports `left operand is not a Decimal: expected { v: bigint,
  exp: integer }` instead of surfacing as a BigInt mixing error from inside
  `align`. The old message pointed at the arithmetic rather than at whatever
  produced the input; the reporter said that misdirection cost them a while.

  `ZERO` is a function taking an exp and reads like a constant, so
  `add(ZERO, x)` — passing the function itself — is called out by name with the
  fix: `did you mean ZERO(exp)?`

## [0.1.0] - 2026-08-19

### Added

- **Exact decimal arithmetic** (`src/decimal.ts`) on `{ v: bigint, exp: number }`
  scaled integers, with `parseDecimal` / `formatDecimal` round-tripping exactly.
  `div` requires an explicit target scale AND rounding mode — there is no correct
  default, and hiding the choice is how a fee and a share count end up rounded
  the same way. Five rounding modes including `half-even`.
- **`roundToTick`, where tick size is a FUNCTION of price**, not a scalar —
  Kalshi's `price_level_structure` gives different steps in different price
  ranges and a scalar tick cannot express it. Constant-tick venues pass
  `() => tick`.
- **Position and P&L** (`src/position.ts`) with **average-cost, FIFO and LIFO**
  bases, correct position-flip handling, short positions, futures multipliers,
  and **inverse (coin-margined) contracts**, whose P&L is non-linear in price.
- **The order model and lifecycle** (`src/order.ts`): the FIX-derived
  `OrdStatus` / `ExecType` pair, a validated transition table, cumulative-state
  events, cancel/replace-reject handling that returns the order to its prior
  state, and `ExecType.OrderStatus` as the reconnect repair path.
- **`submittable()` — the trust-but-verify gate.** Human-origin intents pass
  through; agent-origin intents require a branded `Approval` obtainable only
  from `approve()`. Not defeatable by any option.
- **`isReconciliationBreak()`** — surfaces a disagreement between our view and
  the venue's rather than letting it diverge silently.
- **`Order.receivedAt` and `Order.becameExecutableAt`**, plus an idempotent
  `markExecutable()`. SEC Rule 605 measures time-to-execution from the moment an
  order became EXECUTABLE — not from receipt — for every non-marketable limit and
  stop order. That moment is driven by market data, so no venue event carries it:
  **if it is not stamped as it happens it cannot be reconstructed**, and the
  report becomes impossible to produce. `markExecutable` is idempotent so a
  re-triggering stop does not reset the clock.

- **A `shared/trading-pnl` conformance table** in `fancy-conformance`, wired up
  in `tests/conformance.test.ts`. 11 rows covering the three-way cost-basis
  disagreement, position flips, inverse-contract non-linearity and the futures
  multiplier — so the eventual PHP and Python twins are checked against the same
  table rather than trusted.

### Notes

- **Zero RUNTIME dependencies**, and that is a maintained property rather than a
  current fact — `dependencies` is empty and the allowlist gate keeps it honest.
- Tests run on **vitest**, matching every sibling package.
