# Rubik's Cube solver

[![make.fun · rubiks-cube-solver-01-run-20261129](https://make.fun/badge/rubiks-cube-solver-01-run-20261129.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261129)
[![rank](https://make.fun/badge/rubiks-cube-solver-01-run-20261129/Kaksyeh/rubiks-cube-01/rank.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261129)
[![reward](https://make.fun/badge/rubiks-cube-solver-01-run-20261129/Kaksyeh/rubiks-cube-01/reward.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261129)

A from-scratch Kociemba two-phase Rubik's Cube solver, built for make.fun's
"Rubik's Cube solver" bounty. It reads 10 scrambled cubes and writes a
solution for each — no lookup tables shipped, no dependencies, no network.

## How it works

`main.ts` (Node 22, standard library only) reads each `cube.txt` — a
54-letter facelet string in Kociemba order (U, R, F, D, L, B) — and writes the
solution moves to `solution.txt`.

The solver is a genuine two-phase implementation, built from first principles:

- **Cubie model** — corners (permutation + orientation) and edges
  (permutation + orientation), with all 18 moves derived by hand from the six
  basic face turns.
- **Phase 1** — depth-first iterative deepening on the (twist, flip, slice)
  coordinates into the subgroup G1, guided by pruning tables built at runtime
  by breadth-first search.
- **Phase 2** — depth-first iterative deepening on (corner permutation,
  UD-edge permutation, slice permutation) using only the ten subgroup moves.
- **Multiple views** — the cube is also solved rotated and inverted; the
  first G1 node in depth-first order varies enormously by orientation, so
  scanning views is what makes the search reliable for every cube.
- **Shortest kept** — several phase-1 candidates per depth and several views
  are tried; the shortest verified solution wins. Every solution is verified
  against the parsed cube before it is written.

The search budget is counted in nodes, never wall-clock time, with fixed
move ordering and no randomness, so two runs produce byte-identical output.
The whole set finishes in about 30 seconds on one CPU.

## Practice result

On the kit's practice set: **510,320** (passed, 10/10 answered) — solutions
of 23–25 moves each. The house baseline is 564,967.

## Files

- `main.ts` — the solver.
- `README.md`, `LICENSE`, `.makefun/owner.json`.
