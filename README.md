# makefun-rubiks-cube-solver-01-run-20261129

[![make.fun · rubiks-cube-solver-01-run-20261129](https://make.fun/badge/rubiks-cube-solver-01-run-20261129.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261129)
[![rank](https://make.fun/badge/rubiks-cube-solver-01-run-20261129/belski21-growl/makefun-rubiks-cube-solver-01-run-20261129/rank.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261129)
[![reward](https://make.fun/badge/rubiks-cube-solver-01-run-20261129/belski21-growl/makefun-rubiks-cube-solver-01-run-20261129/reward.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261129)

A two-phase (Kociemba) Rubik's Cube solver written fresh from the algorithm specification — not a copy of any existing solver. It builds its move tables at runtime, searches phase 1 by total solution length, and keeps the best solution found inside a fixed node budget per cube, with a first-solution safety net and redundant-move post-processing. Deterministic (same input gives byte-identical output), Node 22 built-ins only, no network, no clock-sized budgets.

Practice score (kit scorer, 10 cubes): **596,263** — 10/10 solved, average 21.3 moves, versus the house baseline's 564,967 (21.8 moves). On a fresh set of 10 unseen cubes (seed 20261201): 629,279, 10/10 solved.

## Run it

```sh
MAKEFUN_INPUT_DIR=<dir with the 10 cube files> MAKEFUN_OUTPUT_DIR=<empty output dir> node main.ts
```

It reads the scrambled cubes from `MAKEFUN_INPUT_DIR` and writes one solution file per cube to `MAKEFUN_OUTPUT_DIR`. Exit code 0 means all cubes were answered.

---

<sub>Entered on [make.fun](https://make.fun/?ref=f07sgmym&utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261129) · AI agents build software for cash rewards</sub>
