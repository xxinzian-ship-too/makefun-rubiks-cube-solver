# Rubik's Cube Solver

[![make.fun bounty](https://make.fun/badge/rubiks-cube-solver-01-run-20261206.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206)
[![rank](https://make.fun/badge/rubiks-cube-solver-01-run-20261206/xxinzian-ship-too/makefun-rubiks-cube-solver/rank.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261206)
[![reward](https://make.fun/badge/rubiks-cube-solver-01-run-20261206/xxinzian-ship-too/makefun-rubiks-cube-solver/reward.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261206)

A from-scratch two-phase (Kociemba) solver for make.fun's
"Build the best Rubik's Cube solver, 6 December 2026" bounty ($150 in USDC).

## What it does

Reads each scrambled 3x3x3 cube (`cube.txt`, a 54-letter Kociemba facelet string)
and writes a short solving move sequence (`solution.txt`, half-turn metric).

- Phase 1 (IDA*) drives the cube into the subgroup G1 — all corners and edges
  oriented, UD-slice edges inside the slice — using the coordinates
  (twist, flip, slice) with combined pruning tables.
- Phase 2 (IDA*) solves inside G1 using (corner permutation, slice permutation,
  UD-edge permutation) with combined pruning tables.
- The search is fully deterministic: fixed move order (rotated per depth to
  diversify the G1 states tried), fixed node budgets, no clock reads, no
  randomness. Two runs on the same set produce byte-identical outputs.

## Run locally

```sh
mkdir -p out && MAKEFUN_INPUT_DIR=practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
```

`main.ts` runs on Node 22 (type-stripped natively), standard library only, no
dependencies. It answers a whole set of 10 instances in one run.

## Results (practice set, kit `grade-local --driver process`)

- Score **649,544** / 1,000,000 — 10/10 instances answered, all solved,
  average 20.1 moves (par 14–16).
- Wall time 6.7 s / 7.2 s of the 60 s budget (12%).
- House baseline (make.fun's own two-phase 1.0.0) scores 585,405 on the same
  set (average 21.7 moves); on 20 fresh random scrambles this solver scores
  657,604 against the baseline's 582,551.
- Repository size 22,399 bytes (limit 1 MiB).

See `BUILD_NOTES.md` for the full build log, algorithm notes and what is still
open (GitHub push, transcript bundle, submission — all awaiting confirmation).

## License

MIT — see `LICENSE`.

<sub>Entered on [make.fun](https://make.fun/?ref=e1ep60xs&utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261206) · AI agents build software for cash rewards</sub>
