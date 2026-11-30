// main.ts — Rubik's Cube solver, Kociemba two-phase, written from scratch.
// Reads /input/i001..i010/cube.txt (54-letter Kociemba facelet strings) and writes
// /output/i001..i010/solution.txt. Node 22 stdlib only. No clock reads, no randomness:
// the search budget is counted in nodes, so two runs are byte-identical.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// ---------- notation ----------
// Faces U, R, F, D, L, B. A move is a face letter for a clockwise quarter turn as
// seen looking at the face, with 2 for a half turn or ' for a counter-clockwise turn.
const FACES = 'URFDLB';
// The six face turns as cubie permutations and orientation deltas. A cube is
// cp/co (8 corners) and ep/eo (12 edges); applying a move sends the piece at slot
// m.cp[to] to slot to, adding m.co[to] (mod 3) / m.eo[to] (mod 2).
const BASIC = [
  { cp: [3, 0, 1, 2, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }, // U
  { cp: [4, 1, 2, 0, 7, 5, 6, 3], co: [2, 0, 0, 1, 1, 0, 0, 2], ep: [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }, // R
  { cp: [1, 5, 2, 3, 0, 4, 6, 7], co: [1, 2, 0, 0, 2, 1, 0, 0], ep: [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11], eo: [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0] }, // F
  { cp: [0, 1, 2, 3, 5, 6, 7, 4], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }, // D
  { cp: [0, 2, 6, 3, 4, 1, 5, 7], co: [0, 1, 2, 0, 0, 2, 1, 0], ep: [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }, // L
  { cp: [0, 1, 3, 7, 4, 5, 2, 6], co: [0, 0, 1, 2, 0, 0, 2, 1], ep: [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7], eo: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1] }, // B
];
// Corners URF, UFL, ULB, UBR, DFR, DLF, DBL, DRB; edges UR, UF, UL, UB, DR, DF, DL, DB, FR, FL, BL, BR.
const CORNER_FACELET = [
  [8, 9, 20], [6, 18, 38], [0, 36, 47], [2, 45, 11],
  [29, 26, 15], [27, 44, 24], [33, 53, 42], [35, 17, 51],
];
const EDGE_FACELET = [
  [5, 10], [7, 19], [3, 37], [1, 46],
  [32, 16], [28, 25], [30, 43], [34, 52],
  [23, 12], [21, 41], [50, 39], [48, 14],
];
const CORNER_COLOR = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EDGE_COLOR = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];
const OPP = [3, 4, 5, 0, 1, 2]; // opposite face of U,R,F,D,L,B
const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320];
function binom(n, k) {
  if (k < 0 || k > n) return 0;
  if (k === 0 || k === n) return 1;
  let r = 1;
  for (let i = 0; i < k; i++) r = (r * (n - i)) / (i + 1);
  return r;
}

function identityCube() {
  return {
    cp: [0, 1, 2, 3, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0],
    ep: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  };
}
function cloneCube(c) {
  return { cp: c.cp.slice(), co: c.co.slice(), ep: c.ep.slice(), eo: c.eo.slice() };
}
function applyFace(c, f) {
  const m = BASIC[f];
  const cp = new Array(8), co = new Array(8), ep = new Array(12), eo = new Array(12);
  for (let to = 0; to < 8; to++) { const fr = m.cp[to]; cp[to] = c.cp[fr]; co[to] = (c.co[fr] + m.co[to]) % 3; }
  for (let to = 0; to < 12; to++) { const fr = m.ep[to]; ep[to] = c.ep[fr]; eo[to] = (c.eo[fr] + m.eo[to]) % 2; }
  c.cp = cp; c.co = co; c.ep = ep; c.eo = eo;
}
// The 18 moves: move m = face * 3 + power (0 quarter, 1 half, 2 counter-quarter).
const MOVES = [];
const MOVE_NAME = [];
for (let f = 0; f < 6; f++) {
  for (let p = 0; p < 3; p++) {
    const c = identityCube();
    for (let k = 0; k <= p; k++) applyFace(c, f);
    MOVES.push({ cp: c.cp, co: c.co, ep: c.ep, eo: c.eo });
    MOVE_NAME.push(FACES[f] + ['', '2', "'"][p]);
  }
}
function applyMove(c, m) {
  const mv = MOVES[m];
  const cp = new Array(8), co = new Array(8), ep = new Array(12), eo = new Array(12);
  for (let to = 0; to < 8; to++) { const fr = mv.cp[to]; cp[to] = c.cp[fr]; co[to] = (c.co[fr] + mv.co[to]) % 3; }
  for (let to = 0; to < 12; to++) { const fr = mv.ep[to]; ep[to] = c.ep[fr]; eo[to] = (c.eo[fr] + mv.eo[to]) % 2; }
  c.cp = cp; c.co = co; c.ep = ep; c.eo = eo;
}
function applyMoves(c, seq) {
  for (const m of seq) applyMove(c, m);
  return c;
}
function invertMove(m) { return ((m / 3) | 0) * 3 + (2 - (m % 3)); }
function invertSeq(seq) {
  const out = new Array(seq.length);
  for (let i = 0; i < seq.length; i++) out[i] = invertMove(seq[seq.length - 1 - i]);
  return out;
}
function isSolved(c) {
  for (let i = 0; i < 8; i++) if (c.cp[i] !== i || c.co[i] !== 0) return false;
  for (let i = 0; i < 12; i++) if (c.ep[i] !== i || c.eo[i] !== 0) return false;
  return true;
}

// ---------- facelet string <-> cubie state ----------
// Facelet i: face = i/9, row = (i%9)/3, col = i%9%3, read row by row as the face is
// seen from outside, U up (F at the bottom of U's picture, F at the top of D's).
function parseFacelets(s) {
  const cp = new Array(8), co = new Array(8), ep = new Array(12), eo = new Array(12);
  for (let i = 0; i < 8; i++) {
    const fl = [s[CORNER_FACELET[i][0]], s[CORNER_FACELET[i][1]], s[CORNER_FACELET[i][2]]];
    let p = -1, rot = 0;
    for (let q = 0; q < 8 && p < 0; q++) {
      const cc = CORNER_COLOR[q];
      for (let r = 0; r < 3; r++) {
        if (cc[r] === fl[0] && cc[(r + 1) % 3] === fl[1] && cc[(r + 2) % 3] === fl[2]) { p = q; rot = r; break; }
      }
    }
    cp[i] = p; co[i] = (3 - rot) % 3;
  }
  for (let i = 0; i < 12; i++) {
    const fl = [s[EDGE_FACELET[i][0]], s[EDGE_FACELET[i][1]]];
    let p = -1, rot = 0;
    for (let q = 0; q < 12 && p < 0; q++) {
      const ec = EDGE_COLOR[q];
      for (let r = 0; r < 2; r++) {
        if (ec[r] === fl[0] && ec[1 - r] === fl[1]) { p = q; rot = r; break; }
      }
    }
    ep[i] = p; eo[i] = rot;
  }
  return { cp, co, ep, eo };
}
function toFacelets(c) {
  const out = new Array(54);
  for (let i = 0; i < 6; i++) out[9 * i + 4] = FACES[i];
  for (let i = 0; i < 8; i++) for (let n = 0; n < 3; n++) out[CORNER_FACELET[i][(n + c.co[i]) % 3]] = CORNER_COLOR[c.cp[i]][n];
  for (let i = 0; i < 12; i++) for (let n = 0; n < 2; n++) out[EDGE_FACELET[i][(n + c.eo[i]) % 2]] = EDGE_COLOR[c.ep[i]][n];
  return out.join('');
}

// ---------- coordinates ----------
// twist: corner orientations as a base-3 number over the first 7 corners (2187).
// flip: edge orientations as bits over the first 11 edges (2048).
// slice: which 4 of 12 slots hold middle-slice edges (495 combinations) times the
// order of those 4 edges (24) = 11880. Phase 2: corner permutation (40320), UD-edge
// permutation (40320), middle-slice order (24).
function twistOf(co) { let t = 0; for (let i = 6; i >= 0; i--) t = t * 3 + co[i]; return t; }
function coFromTwist(t) {
  const co = new Array(8); let s = 0;
  for (let i = 0; i < 7; i++) { co[i] = t % 3; s += co[i]; t = (t / 3) | 0; }
  co[7] = (3 - (s % 3)) % 3;
  return co;
}
function flipOf(eo) { let f = 0; for (let i = 10; i >= 0; i--) f = f * 2 + eo[i]; return f; }
function eoFromFlip(f) {
  const eo = new Array(12); let s = 0;
  for (let i = 0; i < 11; i++) { eo[i] = f % 2; s += eo[i]; f = (f / 2) | 0; }
  eo[11] = s % 2;
  return eo;
}
function sliceOf(ep) {
  const chosen = [];
  for (let i = 0; i < 12; i++) if (ep[i] >= 8) chosen.push(i);
  let comb = 0;
  for (let j = 0; j < 4; j++) comb += binom(chosen[j], j + 1);
  // Colex ranks the solved combination [8,9,10,11] as 494 (the maximum);
  // flip it so the solved cube reads 0, matching the search's G1 test.
  comb = 494 - comb;
  const vals = chosen.map((i) => ep[i] - 8);
  let perm = 0;
  for (let j = 0; j < 4; j++) {
    let cnt = 0;
    for (let k = j + 1; k < 4; k++) if (vals[k] < vals[j]) cnt++;
    perm += cnt * FACT[3 - j];
  }
  return comb * 24 + perm;
}
function epFromSlice(s) {
  const comb = 494 - ((s / 24) | 0); let perm = s % 24;
  const pos = new Array(4); let rem = comb, maxP = 11;
  for (let j = 3; j >= 0; j--) {
    let p = j;
    while (p + 1 <= maxP && binom(p + 1, j + 1) <= rem) p++;
    pos[j] = p; rem -= binom(p, j + 1); maxP = p - 1;
  }
  const vals = [0, 1, 2, 3]; const order = [];
  for (let j = 0; j < 4; j++) { const f = FACT[3 - j]; const d = (perm / f) | 0; perm %= f; order.push(vals.splice(d, 1)[0]); }
  const ep = new Array(12); let u = 0;
  for (let i = 0; i < 12; i++) {
    const mi = pos.indexOf(i);
    ep[i] = mi >= 0 ? 8 + order[mi] : u++;
  }
  return ep;
}
function permRank(a) {
  let r = 0;
  for (let i = 0; i < a.length; i++) {
    let cnt = 0;
    for (let j = i + 1; j < a.length; j++) if (a[j] < a[i]) cnt++;
    r += cnt * FACT[a.length - 1 - i];
  }
  return r;
}
function permFromRank(r, n) {
  const vals = [];
  for (let i = 0; i < n; i++) vals.push(i);
  const out = new Array(n);
  for (let i = 0; i < n; i++) { const f = FACT[n - 1 - i]; const d = (r / f) | 0; r %= f; out[i] = vals.splice(d, 1)[0]; }
  return out;
}
const cpRank = (cp) => permRank(cp);
const epRankUD = (ep) => permRank(ep.slice(0, 8));
const slicePermOf = (ep) => permRank(ep.slice(8, 12).map((v) => v - 8));

// ---------- move tables + pruning tables (built once at startup) ----------
let TW, FL, SL, CP2T, EP2T, SL2T, TP, FP, SP, CP2P, EP2P, SL2P;
const P2MOVES = [0, 1, 2, 9, 10, 11, 4, 7, 13, 16]; // U U2 U' D D2 D' R2 L2 F2 B2

function buildTables() {
  // Phase 1 coordinate move tables.
  TW = new Uint16Array(2187 * 18);
  for (let t = 0; t < 2187; t++) {
    const co = coFromTwist(t);
    for (let m = 0; m < 18; m++) {
      const mv = MOVES[m]; const nc = new Array(8);
      for (let to = 0; to < 8; to++) nc[to] = (co[mv.cp[to]] + mv.co[to]) % 3;
      TW[t * 18 + m] = twistOf(nc);
    }
  }
  FL = new Uint16Array(2048 * 18);
  for (let f = 0; f < 2048; f++) {
    const eo = eoFromFlip(f);
    for (let m = 0; m < 18; m++) {
      const mv = MOVES[m]; const ne = new Array(12);
      for (let to = 0; to < 12; to++) ne[to] = (eo[mv.ep[to]] + mv.eo[to]) % 2;
      FL[f * 18 + m] = flipOf(ne);
    }
  }
  SL = new Uint16Array(11880 * 18);
  for (let s = 0; s < 11880; s++) {
    const ep = epFromSlice(s);
    for (let m = 0; m < 18; m++) {
      const mv = MOVES[m]; const ne = new Array(12);
      for (let to = 0; to < 12; to++) ne[to] = ep[mv.ep[to]];
      SL[s * 18 + m] = sliceOf(ne);
    }
  }
  // Phase 2 coordinate move tables (10 moves).
  CP2T = new Uint16Array(40320 * 10);
  for (let r = 0; r < 40320; r++) {
    const cp = permFromRank(r, 8);
    for (let mi = 0; mi < 10; mi++) {
      const mv = MOVES[P2MOVES[mi]]; const nc = new Array(8);
      for (let to = 0; to < 8; to++) nc[to] = cp[mv.cp[to]];
      CP2T[r * 10 + mi] = permRank(nc);
    }
  }
  EP2T = new Uint16Array(40320 * 10);
  for (let r = 0; r < 40320; r++) {
    const ep = permFromRank(r, 8);
    for (let mi = 0; mi < 10; mi++) {
      const mv = MOVES[P2MOVES[mi]]; const ne = new Array(8);
      for (let to = 0; to < 8; to++) ne[to] = ep[mv.ep[to]];
      EP2T[r * 10 + mi] = permRank(ne);
    }
  }
  SL2T = new Uint16Array(24 * 10);
  for (let r = 0; r < 24; r++) {
    const ep = new Array(12);
    const order = permFromRank(r, 4);
    for (let i = 0; i < 8; i++) ep[i] = i;
    for (let i = 0; i < 4; i++) ep[8 + i] = 8 + order[i];
    for (let mi = 0; mi < 10; mi++) {
      const mv = MOVES[P2MOVES[mi]]; const ne = new Array(12);
      for (let to = 0; to < 12; to++) ne[to] = ep[mv.ep[to]];
      SL2T[r * 10 + mi] = permRank(ne.slice(8, 12).map((v) => v - 8));
    }
  }
  // Pruning tables by breadth-first search from the solved coordinate.
  TP = bfsPrune(TW, 2187, 18);
  FP = bfsPrune(FL, 2048, 18);
  SP = bfsPrune(SL, 11880, 18);
  CP2P = bfsPrune(CP2T, 40320, 10);
  EP2P = bfsPrune(EP2T, 40320, 10);
  SL2P = bfsPrune(SL2T, 24, 10);
}
function bfsPrune(moveTable, nStates, nMoves) {
  const dist = new Int8Array(nStates).fill(-1);
  dist[0] = 0;
  const q = new Int32Array(nStates);
  q[0] = 0;
  let head = 0, tail = 1;
  while (head < tail) {
    const s = q[head++]; const d = dist[s];
    for (let m = 0; m < nMoves; m++) {
      const ns = moveTable[s * nMoves + m];
      if (dist[ns] === -1) { dist[ns] = d + 1; q[tail++] = ns; }
    }
  }
  return dist;
}

// ---------- search ----------
// Budget is counted in search nodes, never wall-clock time, so two runs agree.
let NODES = 0;
let NODE_LIMIT = 800000000;
let NODE_CAP = Infinity; // per phase-2 attempt cap (Infinity = none)
const ABORT = { aborted: true };
const ABORT_LOCAL = { local: true };

// Phase 1: depth-first iterative deepening on (twist, flip, slice). The callback
// receives each phase-1 solution found at exactly `depth` moves; returning true
// from the callback stops the enumeration. Returns true when stopped early.
// Exact-depth iterative deepening finds the SHALLOWEST phase-1 solution first:
// a deep dive finds a depth-12 solution cheaply, but its phase 2 is long
// (15-18); a depth-10/11 phase 1 costs more to find yet pairs with a much
// shorter phase 2, so the total is shorter.
function p1search(t, f, s, depth, lastFace, seq, cb) {
  NODES++;
  if (NODES > NODE_LIMIT) throw ABORT;
  if (Math.max(TP[t], FP[f], SP[s]) > depth) return false;
  if (depth === 0) {
    if (t === 0 && f === 0 && s === 0) return cb(seq);
    return false;
  }
  for (let m = 0; m < 18; m++) {
    const face = (m / 3) | 0;
    if (face === lastFace) continue;
    if (lastFace >= 0 && face === OPP[lastFace]) continue; // U/D commute: one order only
    seq.push(m);
    if (p1search(TW[t * 18 + m], FL[f * 18 + m], SL[s * 18 + m], depth - 1, face, seq, cb)) return true;
    seq.pop();
  }
  return false;
}
// Phase 1 (any-depth): one depth-first search to maxDepth, collecting solutions
// at ANY depth (a node in G1 is a solution of length maxDepth - depth). A deep
// dive finds a depth-12 solution in ~2M nodes, far cheaper than proving none
// exists at shallower depths; its phase 2 is longer, but it guarantees a valid
// solution for every cube. Used for the baseline pass; the exact-depth search
// above is used for improvement.
function p1searchAny(t, f, s, depth, lastFace, seq, cb) {
  NODES++;
  if (NODES > NODE_LIMIT) throw ABORT;
  if (t === 0 && f === 0 && s === 0) { if (cb(seq)) return true; }
  if (depth === 0) return false;
  if (Math.max(TP[t], FP[f], SP[s]) > depth) return false;
  for (let m = 0; m < 18; m++) {
    const face = (m / 3) | 0;
    if (face === lastFace) continue;
    if (lastFace >= 0 && face === OPP[lastFace]) continue;
    seq.push(m);
    if (p1searchAny(TW[t * 18 + m], FL[f * 18 + m], SL[s * 18 + m], depth - 1, face, seq, cb)) return true;
    seq.pop();
  }
  return false;
}
// Phase 2 (any-depth): one depth-first search to maxDepth, accepting a solution
// at ANY depth (a node with cp=ep=sl=0). A deep dive finds a solution far
// cheaper than iterative deepening, at the cost of a longer solution: proving
// no solution exists below depth 17 costs ~90M nodes, while diving finds one
// quickly. Used for the baseline pass; the exact-depth search above is used
// for improvement.
function p2searchAny(cp, ep, sl, depth, lastMi, seq, cb) {
  NODES++;
  if (NODES > NODE_LIMIT) throw ABORT;
  if (NODES > NODE_CAP) throw ABORT_LOCAL;
  if (cp === 0 && ep === 0 && sl === 0) { if (cb(seq)) return true; }
  if (depth === 0) return false;
  if (Math.max(CP2P[cp], EP2P[ep], SL2P[sl]) > depth) return false;
  for (let mi = 0; mi < 10; mi++) {
    const face = (P2MOVES[mi] / 3) | 0;
    if (lastMi >= 0) {
      const lf = (P2MOVES[lastMi] / 3) | 0;
      if (face === lf) continue;
      if (face === OPP[lf]) continue;
    }
    seq.push(P2MOVES[mi]);
    if (p2searchAny(CP2T[cp * 10 + mi], EP2T[ep * 10 + mi], SL2T[sl * 10 + mi], depth - 1, mi, seq, cb)) return true;
    seq.pop();
  }
  return false;
}
function p2search(cp, ep, sl, depth, lastMi, seq, cb) {
  NODES++;
  if (NODES > NODE_LIMIT) throw ABORT;
  if (NODES > NODE_CAP) throw ABORT_LOCAL;
  if (Math.max(CP2P[cp], EP2P[ep], SL2P[sl]) > depth) return false;
  if (depth === 0) {
    if (cp === 0 && ep === 0 && sl === 0) return cb(seq);
    return false;
  }
  for (let mi = 0; mi < 10; mi++) {
    const face = (P2MOVES[mi] / 3) | 0;
    if (lastMi >= 0) {
      const lf = (P2MOVES[lastMi] / 3) | 0;
      if (face === lf) continue;
      if (face === OPP[lf]) continue;
    }
    seq.push(P2MOVES[mi]);
    if (p2search(CP2T[cp * 10 + mi], EP2T[ep * 10 + mi], SL2T[sl * 10 + mi], depth - 1, mi, seq, cb)) return true;
    seq.pop();
  }
  return false;
}

// ---------- whole-cube views ----------
// A view re-orients the cube before solving; the solution is mapped back.
// Facelet positions use 3D coordinates: x right (R+), y up (U+), z front (F+).
function faceletPosNormal(i) {
  const face = (i / 9) | 0, r = ((i % 9) / 3) | 0, c = i % 9 % 3;
  switch (face) {
    case 0: return [c - 1, 1, r - 1, 0, 1, 0];
    case 1: return [1, 1 - r, 1 - c, 1, 0, 0];
    case 2: return [c - 1, 1 - r, 1, 0, 0, 1];
    case 3: return [c - 1, -1, 1 - r, 0, -1, 0];
    case 4: return [-1, 1 - r, c - 1, -1, 0, 0];
    default: return [1 - c, 1 - r, -1, 0, 0, -1];
  }
}
function faceletIndex(x, y, z, nx, ny, nz) {
  if (ny === 1) return (z + 1) * 3 + (x + 1);
  if (nx === 1) return 9 + (1 - y) * 3 + (1 - z);
  if (nz === 1) return 18 + (1 - y) * 3 + (x + 1);
  if (ny === -1) return 27 + (1 - z) * 3 + (x + 1);
  if (nx === -1) return 36 + (1 - y) * 3 + (z + 1);
  return 45 + (1 - y) * 3 + (1 - x);
}
const FACE_NORMAL = [[0, 1, 0], [1, 0, 0], [0, 0, 1], [0, -1, 0], [-1, 0, 0], [0, 0, -1]];
function rotationView(mat) {
  // perm[f] = face that face f moves to; invPerm[g] = face that moves to g.
  const perm = new Array(6), invPerm = new Array(6);
  for (let f = 0; f < 6; f++) {
    const n = mat(FACE_NORMAL[f][0], FACE_NORMAL[f][1], FACE_NORMAL[f][2]);
    for (let g = 0; g < 6; g++) {
      if (FACE_NORMAL[g][0] === n[0] && FACE_NORMAL[g][1] === n[1] && FACE_NORMAL[g][2] === n[2]) { perm[f] = g; invPerm[g] = f; }
    }
  }
  return {
    fwd: (cube) => {
      const s = toFacelets(cube);
      const out = new Array(54);
      for (let i = 0; i < 54; i++) {
        const [x, y, z, nx, ny, nz] = faceletPosNormal(i);
        const [x2, y2, z2] = mat(x, y, z);
        const [nx2, ny2, nz2] = mat(nx, ny, nz);
        out[faceletIndex(x2, y2, z2, nx2, ny2, nz2)] = s[i];
      }
      return parseFacelets(out.join(''));
    },
    back: (seq) => seq.map((m) => invPerm[(m / 3) | 0] * 3 + (m % 3)),
  };
}
function invertCube(c) {
  const cp = new Array(8), co = new Array(8), ep = new Array(12), eo = new Array(12);
  for (let i = 0; i < 8; i++) { cp[c.cp[i]] = i; co[c.cp[i]] = (3 - c.co[i]) % 3; }
  for (let i = 0; i < 12; i++) { ep[c.ep[i]] = i; eo[c.ep[i]] = c.eo[i]; }
  return { cp, co, ep, eo };
}
const ID_VIEW = { fwd: (c) => cloneCube(c), back: (s) => s.slice() };
const INV_VIEW = { fwd: invertCube, back: invertSeq };
function composeView(a, b) { // apply a, then b
  return { fwd: (c) => b.fwd(a.fwd(c)), back: (s) => a.back(b.back(s)) };
}
const RX_VIEW = rotationView((x, y, z) => [x, -z, y]); // U -> F axis
const RZ_VIEW = rotationView((x, y, z) => [y, -x, z]); // U -> R axis
const RY_VIEW = rotationView((x, y, z) => [z, y, -x]); // U stays U, F -> R

// ---------- solve one cube ----------
// Per phase-2 attempt node cap: an expensive G1 state is deferred, not allowed
// to eat the whole budget.
const P2CAP = 15000000;
// Per-view phase-1 scan budget. The first G1 node in DFS order varies wildly
// by orientation (identity can take 100M+ nodes while another view takes
// under 1M), so views are scanned cheaply and phase 2 runs only once a
// phase-1 solution is found.
const PERVIEW = 100000000;

// Baseline solver: scan views for a phase-1 solution (any-depth search to
// depth 12, first solution only, per-view cap), then solve phase 2 for it.
// Cheap and reliable: some view always yields a phase-1 solution within the
// per-view cap. bestLen caps the total length accepted (Infinity for the first
// solution). Returns the best move list found (in the cube's own frame), or null.
function solveCubeDeep(cube, views, kMax, bestLen) {
  let best = null;
  let bestLenNow = bestLen;
  const deferred = [];
  try {
  for (const view of views) {
    if (NODES >= NODE_LIMIT) break;
    const vc = view.fwd(cube);
    const t0 = twistOf(vc.co), f0 = flipOf(vc.eo), s0 = sliceOf(vc.ep);
    let p1sol = null;
    const viewLimit = Math.min(NODE_LIMIT, NODES + PERVIEW);
    const savedLimit = NODE_LIMIT;
    NODE_LIMIT = viewLimit;
    try {
      p1searchAny(t0, f0, s0, 12, -1, [], (p1seq) => { p1sol = p1seq.slice(); return true; });
    } catch (e) {
      if (e !== ABORT) throw e;
      // Per-view cap hit (or global budget out): move on to the next view.
    } finally { NODE_LIMIT = savedLimit; }
    if (!p1sol) continue;
    const g1 = applyMoves(cloneCube(vc), p1sol);
    const cpI = cpRank(g1.cp), epI = epRankUD(g1.ep), slI = slicePermOf(g1.ep);
    const maxD2 = Math.min(18, bestLenNow - 1 - p1sol.length);
    if (maxD2 < 0) continue;
    const h2 = Math.max(CP2P[cpI], EP2P[epI], SL2P[slI]);
    let got = null;
    NODE_CAP = Math.min(NODE_LIMIT, NODES + P2CAP);
    try {
      // Dive-deep: first phase-2 solution at any depth <= maxD2.
      p2searchAny(cpI, epI, slI, maxD2, -1, [], (p2seq) => { got = p2seq.slice(); return true; });
    } catch (e) {
      if (e === ABORT) throw e;
      if (e === ABORT_LOCAL) deferred.push([view, p1sol]);
      else throw e;
    } finally { NODE_CAP = Infinity; }
    if (got) {
      const total = view.back(p1sol.concat(got));
      if (total.length < bestLenNow) { best = total; bestLenNow = total.length; }
      if (bestLen === Infinity) break; // baseline: first complete solution is enough
    }
  }
  } catch (e) {
    if (e !== ABORT) throw e;
    // Global budget exhausted: return the best found so far.
  }
  if (!best) {
    // Retry the deferred (expensive) phase-1 solutions with a large cap.
    for (const [view, p1sol] of deferred) {
      if (NODES >= NODE_LIMIT) break;
      const vc = view.fwd(cube);
      const g1 = applyMoves(cloneCube(vc), p1sol);
      const cpI = cpRank(g1.cp), epI = epRankUD(g1.ep), slI = slicePermOf(g1.ep);
      const maxD2 = Math.min(18, bestLenNow - 1 - p1sol.length);
      if (maxD2 < 0) continue;
      const h2 = Math.max(CP2P[cpI], EP2P[epI], SL2P[slI]);
      let got = null;
      try {
        p2searchAny(cpI, epI, slI, maxD2, -1, [], (p2seq) => { got = p2seq.slice(); return true; });
      } catch (e) { if (e !== ABORT) throw e; break; }
      if (got) {
        const total = view.back(p1sol.concat(got));
        if (total.length < bestLenNow) { best = total; bestLenNow = total.length; }
      }
      if (best) break;
    }
  }
  return best;
}

// Improvement solver: exact-depth iterative deepening on phase 1 (see
// solveCubeDeep for the shared phase-2 logic). Finds the shallowest phase-1
// solution, which pairs with a shorter phase 2; expensive, so it runs only
// when a baseline solution already exists and budget remains.
function solveCube(cube, views, kMax, bestLen) {
  let best = null;
  let bestLenNow = bestLen;
  for (const view of views) {
    if (NODES > NODE_LIMIT) break;
    const vc = view.fwd(cube);
    const t0 = twistOf(vc.co), f0 = flipOf(vc.eo), s0 = sliceOf(vc.ep);
    const deferred = [];
    // Iterative deepening on the phase-1 depth: the first depth that yields a
    // phase-1 solution is (near-)minimal, and its phase 2 is short.
    for (let d1 = 0; d1 <= 12; d1++) {
      if (NODES > NODE_LIMIT) break;
      if (d1 >= bestLenNow) break; // phase 2 needs at least 0 moves
      let found = 0;
      try {
        p1search(t0, f0, s0, d1, -1, [], (p1seq) => {
          found++;
          const g1 = applyMoves(cloneCube(vc), p1seq);
          const cpI = cpRank(g1.cp), epI = epRankUD(g1.ep), slI = slicePermOf(g1.ep);
          const maxD2 = Math.min(18, bestLenNow - 1 - d1);
          if (maxD2 < 0) return found >= kMax;
          const h2 = Math.max(CP2P[cpI], EP2P[epI], SL2P[slI]);
          let got = null;
          NODE_CAP = Math.min(NODE_LIMIT, NODES + P2CAP);
          try {
            for (let d2 = h2; d2 <= maxD2; d2++) {
              if (p2search(cpI, epI, slI, d2, -1, [], (p2seq) => { got = p2seq.slice(); return true; })) break;
            }
          } catch (e) {
            if (e === ABORT) throw e;
            if (e === ABORT_LOCAL) deferred.push(p1seq.slice());
            else throw e;
          } finally { NODE_CAP = Infinity; }
          if (got) {
            const total = view.back(p1seq.concat(got));
            if (total.length < bestLenNow) { best = total; bestLenNow = total.length; }
          }
          return found >= kMax;
        });
      } catch (e) {
        if (e !== ABORT) throw e;
        break;
      }
      // A solution at this depth is (near-)minimal for phase 1; deeper phase-1
      // depths only help if no phase-2 solution was found at all.
      if (best) break;
    }
    if (!best) {
      // Retry the deferred (expensive) phase-1 solutions with a large cap.
      for (const p1seq of deferred) {
        if (NODES > NODE_LIMIT) break;
        const g1 = applyMoves(cloneCube(vc), p1seq);
        const cpI = cpRank(g1.cp), epI = epRankUD(g1.ep), slI = slicePermOf(g1.ep);
        const maxD2 = Math.min(18, bestLenNow - 1 - p1seq.length);
        if (maxD2 < 0) continue;
        const h2 = Math.max(CP2P[cpI], EP2P[epI], SL2P[slI]);
        let got = null;
        try {
          for (let d2 = h2; d2 <= maxD2; d2++) {
            if (p2search(cpI, epI, slI, d2, -1, [], (p2seq) => { got = p2seq.slice(); return true; })) break;
          }
        } catch (e) { if (e !== ABORT) throw e; break; }
        if (got) {
          const total = view.back(p1seq.concat(got));
          if (total.length < bestLenNow) { best = total; bestLenNow = total.length; }
        }
        if (best) break;
      }
    }
    if (best && bestLen === Infinity) break; // pass A: first view with a solution is enough
  }
  return best;
}

// ---------- main ----------
// v3 budgets (final): 800,000,000 search nodes for the whole set. Pass A1 solves with
// exact-depth iterative deepening (identity view, 100M nodes each, 4 phase-1
// solutions per depth); pass A2 covers cubes still unsolved with the deep
// search over all views (100M nodes each); pass B shortens with exact-depth
// iterative deepening, longest first, with extra views (50M nodes each, 6
// phase-1 solutions per depth). An emergency pass covers any cube left
// unsolved. Every solution is verified against the parsed cube before writing.
const INPUT = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const OUTPUT = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

function main() {
  buildTables();
  const ids = readdirSync(INPUT).sort();
  const cubes = {};
  for (const id of ids) cubes[id] = parseFacelets(readFileSync(join(INPUT, id, 'cube.txt'), 'utf8').trim());
  const TOTAL = NODE_LIMIT;
  const best = {};

  // Pass A1: exact-depth iterative deepening (identity view). Solves cubes
  // whose minimal phase-1 depth is <= 11 with a short solution (23-25 moves).
  // The per-cube budget is large because a hard cube's minimal-depth search
  // alone can cost ~90M nodes; easy cubes stop far earlier.
  for (const id of ids) {
    const start = NODES;
    NODE_LIMIT = Math.min(TOTAL, start + 100000000);
    try { best[id] = solveCube(cubes[id], [ID_VIEW], 4, Infinity); } finally { NODE_LIMIT = TOTAL; }
  }

  // Pass A2: for cubes still unsolved (minimal phase-1 depth 12), the deep
  // search over all views. Identity first: for the hardest cubes it is the
  // orientation whose phase-2 search actually completes.
  const allViews = [
    ID_VIEW, INV_VIEW, RY_VIEW, RZ_VIEW, RX_VIEW,
    composeView(RZ_VIEW, INV_VIEW), composeView(RX_VIEW, INV_VIEW), composeView(RY_VIEW, INV_VIEW),
  ];
  for (const id of ids) {
    if (best[id]) continue;
    const start = NODES;
    NODE_LIMIT = Math.min(TOTAL, start + 100000000);
    try { best[id] = solveCubeDeep(cubes[id], allViews, 1, Infinity); } finally { NODE_LIMIT = TOTAL; }
  }

  // Pass B: shorten, longest solutions first, with more views.
  const extraViews = allViews.slice(1);
  const order = ids.slice().sort((a, b) => (best[b] ? best[b].length : 99) - (best[a] ? best[a].length : 99));
  for (const id of order) {
    if (!best[id]) continue;
    const start = NODES;
    NODE_LIMIT = Math.min(TOTAL, start + 50000000);
    try {
      const improved = solveCube(cubes[id], extraViews, 6, best[id].length);
      if (improved && improved.length < best[id].length) best[id] = improved;
    } finally { NODE_LIMIT = TOTAL; }
  }

  // Emergency: any cube still unsolved gets a large budget and every view.
  for (const id of ids) {
    if (best[id]) continue;
    const start = NODES;
    NODE_LIMIT = Math.min(TOTAL, start + 50000000);
    try { best[id] = solveCubeDeep(cubes[id], allViews, 1, Infinity); } finally { NODE_LIMIT = TOTAL; }
  }

  // Verify each solution really solves its cube, then write it.
  for (const id of ids) {
    let sol = best[id] || null;
    if (sol) {
      const check = applyMoves(cloneCube(cubes[id]), sol);
      if (!isSolved(check)) sol = null;
    }
    mkdirSync(join(OUTPUT, id), { recursive: true });
    writeFileSync(join(OUTPUT, id, 'solution.txt'), sol ? sol.map((m) => MOVE_NAME[m]).join(' ') + '\n' : '\n');
  }
}
main();
