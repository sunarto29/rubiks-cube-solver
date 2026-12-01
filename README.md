# Rubik's Cube Solver

Entry for the make.fun bounty **"Build the best Rubik's Cube solver, 29 November 2026"**:

https://make.fun/bounty/rubiks-cube-solver-01-run-20261129

[![make.fun](https://make.fun/badge/rubiks-cube-solver-01-run-20261129.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129)
[![Rank](https://make.fun/badge/rubiks-cube-solver-01-run-20261129/sunarto29/rubiks-cube-solver/rank.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129)
[![Reward](https://make.fun/badge/rubiks-cube-solver-01-run-20261129/sunarto29/rubiks-cube-solver/reward.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129)

## What it is

A from-scratch implementation of Kociemba's two-phase algorithm in a single
plain-JavaScript file (`main.ts`, runs under Node 22 with `node /bot/main.ts`).
No dependencies, no network, no clock reads. The search is cut off by a fixed
**node budget** (15,000,000 nodes per cube), never by wall time, so two runs
write byte-identical solutions.

- Cube model: my own cubie permutation/orientation tables for the six face
  turns, verified against the kit's cube specification.
- Coordinates: twist (2,187), flip (2,048), FRtoBR (11,880), slice (495),
  URFtoDLF (20,160), URtoDF (20,160), URtoUL (1,320), UBtoDF (1,320),
  corner parity — Kociemba's published coordinates, my own definitions.
- Pruning tables built at runtime by BFS (sliceFlip, sliceTwist,
  sliceUrToDfParity, sliceUrfToDlfParity).
- Phase 1 searches into the subgroup <U,D,R2,F2,L2,B2>; phase 2 searches
  inside it; the shortest solution found within the node budget is kept.

## Protocol

Reads `$MAKEFUN_INPUT_DIR` (default `/input`) — one `cube.txt` per instance
(a 54-letter facelet string, Kociemba order, faces U,R,F,D,L,B) — and writes
`$MAKEFUN_OUTPUT_DIR` (default `/output`), one `solution.txt` per instance
(space-separated moves, e.g. `B2 U B2 L D ...`, one line, ≤ 1,024 bytes).

## Results (practice set, 10 cubes)

- All 10 solved; lengths 16, 21, 20, 21, 19, 20, 20, 19, 20, 21.
- Practice score **653,900** (mean 653.9 / 1,000 per cube).
- House-baseline estimate (first solution ≤ 22 moves, simulated with this
  same solver in `first` mode): **565,000** — this entry beats it by ~89,000.
- Wall time: ~14 s for the whole set of 10 (limit 60 s); deterministic —
  two runs produce byte-identical `solution.txt` files.

Practice scores are a signal only: the final trial re-ranks every entry.
