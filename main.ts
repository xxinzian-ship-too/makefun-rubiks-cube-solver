// Rubik's Cube solver for make.fun's "Build the best Rubik's Cube solver, 6 December 2026".
//
// A from-scratch implementation of Kociemba's two-phase algorithm:
//   Phase 1 (IDA*) drives the cube into the subgroup G1 (all edges and corners
//   oriented, UD-slice edges inside the slice) using the coordinates
//   (twist, flip, slice) with combined pruning tables.
//   Phase 2 (IDA*) solves inside G1 using (corner permutation, slice permutation,
//   UD-edge permutation) with combined pruning tables.
// The search is fully deterministic: fixed move order, fixed node budgets, no
// clock reads, no randomness. Table generation happens once at startup.
//
// I/O contract (kit RULES.txt): reads /input/<id>/cube.txt (54-letter Kociemba
// facelet string, faces U, R, F, D, L, B), writes /output/<id>/solution.txt
// (moves separated by whitespace, half-turn metric). One run answers a whole
// set of 10 instances inside a 60 s wall budget.
//
// Run locally: MAKEFUN_INPUT_DIR=practice/input MAKEFUN_OUTPUT_DIR=out node main.ts

import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

// ---------------------------------------------------------------- cube model
// Faces U, R, F, D, L, B. Corners URF, UFL, ULB, UBR, DFR, DLF, DBL, DRB and
// edges UR, UF, UL, UB, DR, DF, DL, DB, FR, FL, BL, BR, numbered in that order.
// The six quarter-turns below are the cube's geometry (the same move tables the
// kit's subject model defines): applying move m to a cube c is c * m, with
//   cp'[to] = c.cp[m.cp[to]],  co'[to] = (c.co[m.cp[to]] + m.co[to]) % 3
//   ep'[to] = c.ep[m.ep[to]],  eo'[to] = (c.eo[m.ep[to]] + m.eo[to]) % 2
const FACES = 'URFDLB';
const BASIC_CP: number[][] = [
  [3, 0, 1, 2, 4, 5, 6, 7], // U
  [4, 1, 2, 0, 7, 5, 6, 3], // R
  [1, 5, 2, 3, 0, 4, 6, 7], // F
  [0, 1, 2, 3, 5, 6, 7, 4], // D
  [0, 2, 6, 3, 4, 1, 5, 7], // L
  [0, 1, 3, 7, 4, 5, 2, 6], // B
];
const BASIC_CO: number[][] = [
  [0, 0, 0, 0, 0, 0, 0, 0],
  [2, 0, 0, 1, 1, 0, 0, 2],
  [1, 2, 0, 0, 2, 1, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0],
  [0, 1, 2, 0, 0, 2, 1, 0],
  [0, 0, 1, 2, 0, 0, 2, 1],
];
const BASIC_EP: number[][] = [
  [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11], // U
  [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0], // R
  [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11], // F
  [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11], // D
  [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11], // L
  [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7], // B
];
const BASIC_EO: number[][] = [
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1],
];

// Facelet positions (0-based) of each corner / edge, in Kociemba's facelet order.
const CORNER_FACELET: number[][] = [
  [8, 9, 20], [6, 18, 38], [0, 36, 47], [2, 45, 11],
  [29, 26, 15], [27, 44, 24], [33, 53, 42], [35, 17, 51],
];
const EDGE_FACELET: number[][] = [
  [5, 10], [7, 19], [3, 37], [1, 46],
  [32, 16], [28, 25], [30, 43], [34, 52],
  [23, 12], [21, 41], [50, 39], [48, 14],
];
const CORNER_COLOR = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EDGE_COLOR = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];

interface Cubie { cp: number[]; co: number[]; ep: number[]; eo: number[] }

function solvedCubie(): Cubie {
  return {
    cp: [0, 1, 2, 3, 4, 5, 6, 7],
    co: [0, 0, 0, 0, 0, 0, 0, 0],
    ep: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
    eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  };
}

/** a * b: the cube reached by applying a, then b. */
function multiply(a: Cubie, b: Cubie): Cubie {
  const cp = new Array<number>(8);
  const co = new Array<number>(8);
  const ep = new Array<number>(12);
  const eo = new Array<number>(12);
  for (let to = 0; to < 8; to++) {
    const from = b.cp[to];
    cp[to] = a.cp[from];
    co[to] = (a.co[from] + b.co[to]) % 3;
  }
  for (let to = 0; to < 12; to++) {
    const from = b.ep[to];
    ep[to] = a.ep[from];
    eo[to] = (a.eo[from] + b.eo[to]) % 2;
  }
  return { cp, co, ep, eo };
}

function basicMove(face: number): Cubie {
  return { cp: BASIC_CP[face].slice(), co: BASIC_CO[face].slice(), ep: BASIC_EP[face].slice(), eo: BASIC_EO[face].slice() };
}

// The 18 moves: move m = face * 3 + power, power 0 = quarter turn, 1 = half, 2 = counter-quarter.
const MOVES: Cubie[] = [];
for (let f = 0; f < 6; f++) {
  let cur = solvedCubie();
  for (let p = 0; p < 3; p++) {
    cur = multiply(cur, basicMove(f));
    MOVES.push(cur);
  }
}
const moveName = (m: number): string => FACES[(m / 3) | 0] + ['', '2', "'"][m % 3];

/** The cubie a 54-letter facelet string names, or null when it names no cube. */
function fromFacelets(s: string): Cubie | null {
  if (!/^[URFDLB]{54}$/.test(s)) return null;
  for (let i = 0; i < 6; i++) if (s[9 * i + 4] !== FACES[i]) return null;
  const c = solvedCubie();
  const seenC = new Set<number>();
  for (let i = 0; i < 8; i++) {
    let ori = 0;
    while (ori < 3 && s[CORNER_FACELET[i][ori]] !== 'U' && s[CORNER_FACELET[i][ori]] !== 'D') ori++;
    if (ori === 3) return null;
    const col1 = s[CORNER_FACELET[i][(ori + 1) % 3]];
    const col2 = s[CORNER_FACELET[i][(ori + 2) % 3]];
    const j = CORNER_COLOR.findIndex(
      (cc) => cc[0] === s[CORNER_FACELET[i][ori]] && cc[1] === col1 && cc[2] === col2,
    );
    if (j < 0 || seenC.has(j)) return null;
    seenC.add(j);
    c.cp[i] = j;
    c.co[i] = ori;
  }
  const seenE = new Set<number>();
  for (let i = 0; i < 12; i++) {
    const a = s[EDGE_FACELET[i][0]];
    const b = s[EDGE_FACELET[i][1]];
    let j = EDGE_COLOR.findIndex((ec) => ec[0] === a && ec[1] === b);
    let o = 0;
    if (j < 0) {
      j = EDGE_COLOR.findIndex((ec) => ec[0] === b && ec[1] === a);
      o = 1;
    }
    if (j < 0 || seenE.has(j)) return null;
    seenE.add(j);
    c.ep[i] = j;
    c.eo[i] = o;
  }
  return c;
}

/** The facelet string of a cubie (used by the local test harness, not by search). */
function toFacelets(c: Cubie): string {
  const out = new Array<string>(54);
  for (let i = 0; i < 6; i++) out[9 * i + 4] = FACES[i];
  for (let i = 0; i < 8; i++) {
    for (let n = 0; n < 3; n++) out[CORNER_FACELET[i][(n + c.co[i]) % 3]] = CORNER_COLOR[c.cp[i]][n];
  }
  for (let i = 0; i < 12; i++) {
    for (let n = 0; n < 2; n++) out[EDGE_FACELET[i][(n + c.eo[i]) % 2]] = EDGE_COLOR[c.ep[i]][n];
  }
  return out.join('');
}

// ---------------------------------------------------------------- coordinates
const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320];
const COMB: number[][] = [];
for (let n = 0; n <= 12; n++) {
  COMB[n] = [];
  for (let k = 0; k <= 12; k++) {
    if (k === 0 || k === n) COMB[n][k] = 1;
    else if (k > n) COMB[n][k] = 0;
    else COMB[n][k] = COMB[n - 1][k - 1] + COMB[n - 1][k];
  }
}

/** Factorial number system index of a permutation of 0..n-1. */
function permIndex(a: number[]): number {
  const n = a.length;
  let idx = 0;
  for (let i = 0; i < n; i++) {
    let smaller = 0;
    for (let j = i + 1; j < n; j++) if (a[j] < a[i]) smaller++;
    idx += smaller * FACT[n - 1 - i];
  }
  return idx;
}

/** Inverse of permIndex: fills out with the permutation of 0..n-1 at idx. */
function permFromIndex(idx: number, n: number, out: number[]): void {
  const avail: number[] = [];
  for (let i = 0; i < n; i++) avail.push(i);
  for (let i = 0; i < n; i++) {
    const f = FACT[n - 1 - i];
    const d = (idx / f) | 0;
    out[i] = avail[d];
    avail.splice(d, 1);
    idx %= f;
  }
}

function twistOf(co: number[]): number {
  let t = 0;
  for (let i = 0; i < 7; i++) t = t * 3 + co[i];
  return t;
}

function twistToCo(t: number, co: number[]): void {
  let sum = 0;
  for (let i = 6; i >= 0; i--) {
    co[i] = t % 3;
    sum += co[i];
    t = (t / 3) | 0;
  }
  co[7] = (3 - (sum % 3)) % 3;
}

function flipOf(eo: number[]): number {
  let f = 0;
  for (let i = 0; i < 11; i++) f = f * 2 + eo[i];
  return f;
}

function flipToEo(f: number, eo: number[]): void {
  let sum = 0;
  for (let i = 10; i >= 0; i--) {
    eo[i] = f % 2;
    sum += eo[i];
    f >>= 1;
  }
  eo[11] = sum % 2;
}

// Slice coordinate: the 4 UD-slice edges (FR=8, FL=9, BL=10, BR=11) sit in 4 of
// the 12 edge positions. With their sorted positions p0<p1<p2<p3 and
// q[k] = 11 - p[3-k], the index is C(q0,1)+C(q1,2)+C(q2,3)+C(q3,4); solved is 0.
function sliceOf(ep: number[]): number {
  const p: number[] = [];
  for (let i = 0; i < 12; i++) if (ep[i] >= 8) p.push(i);
  // q[k] = 11 - p[3-k] counts from the far end, so the solved set maps to 0.
  return (
    COMB[11 - p[3]][1] + COMB[11 - p[2]][2] + COMB[11 - p[1]][3] + COMB[11 - p[0]][4]
  );
}

function sliceToEp(s: number, ep: number[]): void {
  const q = [0, 0, 0, 0];
  let rest = s;
  for (let k = 3; k >= 0; k--) {
    let n = k;
    while (COMB[n + 1][k + 1] <= rest) n++;
    q[k] = n;
    rest -= COMB[n][k + 1];
  }
  const p = [11 - q[3], 11 - q[2], 11 - q[1], 11 - q[0]];
  const isSlice = new Array<boolean>(12).fill(false);
  for (const pos of p) isSlice[pos] = true;
  let ud = 0;
  let sl = 0;
  for (let i = 0; i < 12; i++) {
    if (isSlice[i]) {
      ep[i] = 8 + sl;
      sl++;
    } else {
      ep[i] = ud;
      ud++;
    }
  }
}

// ---------------------------------------------------------------- move tables
// twistMove[t*18+m], flipMove[f*18+m], sliceMove[s*18+m]: coordinate after move m.
const TWIST_N = 2187;
const FLIP_N = 2048;
const SLICE_N = 495;
const twistMove = new Uint16Array(TWIST_N * 18);
const flipMove = new Uint16Array(FLIP_N * 18);
const sliceMove = new Uint16Array(SLICE_N * 18);

function buildCoordMoveTables(): void {
  const c = solvedCubie();
  for (let t = 0; t < TWIST_N; t++) {
    twistToCo(t, c.co);
    for (let m = 0; m < 18; m++) {
      const moved = multiply(c, MOVES[m]);
      twistMove[t * 18 + m] = twistOf(moved.co);
    }
  }
  for (let f = 0; f < FLIP_N; f++) {
    flipToEo(f, c.eo);
    for (let m = 0; m < 18; m++) {
      const moved = multiply(c, MOVES[m]);
      flipMove[f * 18 + m] = flipOf(moved.eo);
    }
  }
  for (let s = 0; s < SLICE_N; s++) {
    sliceToEp(s, c.ep);
    for (let m = 0; m < 18; m++) {
      const moved = multiply(c, MOVES[m]);
      sliceMove[s * 18 + m] = sliceOf(moved.ep);
    }
  }
}

// Phase-2 moves only: U, U2, U', D, D2, D', R2, L2, F2, B2.
const P2_MOVES = [0, 1, 2, 9, 10, 11, 4, 13, 7, 16];
const P2_FACE = [0, 0, 0, 3, 3, 3, 1, 4, 2, 5];
const CP_N = 40320;
const cpMove2 = new Uint16Array(CP_N * 10);
const slicePermMove = new Uint8Array(24 * 10);
const edgeUDMove = new Uint16Array(CP_N * 10);

function buildPhase2MoveTables(): void {
  const cp = new Array<number>(8);
  const sp = new Array<number>(4);
  const eud = new Array<number>(8);
  const tmp = new Array<number>(8);
  for (let i = 0; i < CP_N; i++) {
    permFromIndex(i, 8, cp);
    for (let k = 0; k < 10; k++) {
      const mv = MOVES[P2_MOVES[k]];
      for (let to = 0; to < 8; to++) tmp[to] = cp[mv.cp[to]];
      cpMove2[i * 10 + k] = permIndex(tmp);
    }
  }
  for (let i = 0; i < 24; i++) {
    permFromIndex(i, 4, sp);
    for (let k = 0; k < 10; k++) {
      const mv = MOVES[P2_MOVES[k]];
      // slice edges live at positions 8..11; read their permutation after the move.
      const after = [0, 0, 0, 0];
      for (let pos = 0; pos < 4; pos++) {
        const fromPos = mv.ep[8 + pos];
        after[pos] = fromPos >= 8 ? sp[fromPos - 8] : -1;
      }
      slicePermMove[i * 10 + k] = permIndex(after);
    }
  }
  for (let i = 0; i < CP_N; i++) {
    permFromIndex(i, 8, eud);
    for (let k = 0; k < 10; k++) {
      const mv = MOVES[P2_MOVES[k]];
      for (let to = 0; to < 8; to++) tmp[to] = eud[mv.ep[to]];
      edgeUDMove[i * 10 + k] = permIndex(tmp);
    }
  }
}

// ---------------------------------------------------------------- pruning tables
// BFS over a combined coordinate (a, b): prun[a * sizeB + b] = exact distance.
function buildCombinedPrun(
  sizeA: number,
  sizeB: number,
  moveA: Uint16Array | Uint8Array,
  moveB: Uint16Array | Uint8Array,
  nMoves: number,
): Int8Array {
  const total = sizeA * sizeB;
  const prun = new Int8Array(total);
  prun.fill(-1);
  const qa = new Int32Array(total);
  const qb = new Int32Array(total);
  let head = 0;
  let tail = 0;
  prun[0] = 0;
  qa[tail] = 0;
  qb[tail] = 0;
  tail++;
  let depth = 0;
  while (head < tail) {
    const levelEnd = tail;
    depth++;
    while (head < levelEnd) {
      const a = qa[head];
      const b = qb[head];
      head++;
      const baseA = a * nMoves;
      const baseB = b * nMoves;
      for (let m = 0; m < nMoves; m++) {
        const na = moveA[baseA + m];
        const nb = moveB[baseB + m];
        const idx = na * sizeB + nb;
        if (prun[idx] < 0) {
          prun[idx] = depth;
          qa[tail] = na;
          qb[tail] = nb;
          tail++;
        }
      }
    }
  }
  return prun;
}

function buildSinglePrun(size: number, move: Uint16Array | Uint8Array, nMoves: number): Int8Array {
  const prun = new Int8Array(size);
  prun.fill(-1);
  const q = new Int32Array(size);
  let head = 0;
  let tail = 0;
  prun[0] = 0;
  q[tail++] = 0;
  let depth = 0;
  while (head < tail) {
    const levelEnd = tail;
    depth++;
    while (head < levelEnd) {
      const a = q[head++];
      const base = a * nMoves;
      for (let m = 0; m < nMoves; m++) {
        const na = move[base + m];
        if (prun[na] < 0) {
          prun[na] = depth;
          q[tail++] = na;
        }
      }
    }
  }
  return prun;
}

let sliceTwistPrun: Int8Array;
let sliceFlipPrun: Int8Array;
let twistFlipPrun: Int8Array;
let cornerSlicePrun: Int8Array;
let edgeUDPrun: Int8Array;

function buildTables(): void {
  buildCoordMoveTables();
  buildPhase2MoveTables();
  sliceTwistPrun = buildCombinedPrun(SLICE_N, TWIST_N, sliceMove, twistMove, 18);
  sliceFlipPrun = buildCombinedPrun(SLICE_N, FLIP_N, sliceMove, flipMove, 18);
  // Third pairwise table: the exact distance of the (twist, flip) pair is a
  // lower bound the two slice tables do not dominate, so taking the max of
  // all three prunes phase-1 dead branches much earlier.
  twistFlipPrun = buildCombinedPrun(TWIST_N, FLIP_N, twistMove, flipMove, 18);
  cornerSlicePrun = buildCombinedPrun(CP_N, 24, cpMove2, slicePermMove, 10);
  edgeUDPrun = buildSinglePrun(CP_N, edgeUDMove, 10);
}

// ---------------------------------------------------------------- search
const MAX_TOTAL = 24; // never return a solution longer than this
const NODE_CAP = 100_000_000; // deterministic node budget per cube (phase 1 + phase 2)
const P2_NODE_CAP = 100_000; // nodes a single phase-2 attempt may spend
const TRY_PER_D1 = 2000; // phase-2 attempts per phase-1 depth
const P2_ATTEMPT_CAP = 20000; // phase-2 attempts per cube

let nodes = 0;
let best: number[] | null = null;
let bestLen = Infinity;
let p2Attempts = 0;
let p2AttemptStart = 0;
let p2Aborted = false;

// Phase-2 memo: the same G1 coordinate triple (cp, sp, eud) is reached over
// and over again (different phase-1 paths / depths hit the same G1 state), so
// cache what phase 2 learned about it. A stored solution is optimal for the
// state (phase-2 IDA* finds the shortest completion first), so it can be
// reused for any limit >= its length. A stored fail limit is only recorded
// after a clean, exhaustive failure (no node-cap abort), so it is a proof
// that no completion of length <= failLimit exists. Both keep results
// identical, only faster.
const p2Cache = new Map<number, { sol: number[] | null; failLimit: number }>();

const OPP_FACE = [3, 4, 5, 0, 1, 2];

/** Phase-2 IDA*: shortest completion of a G1 state within maxD, or null. */
function phase2(cp: number, sp: number, eud: number, maxD: number): number[] | null {
  const key = (cp * 24 + sp) * CP_N + eud;
  const hit = p2Cache.get(key);
  if (hit !== undefined) {
    if (hit.sol !== null && hit.sol.length <= maxD) return hit.sol;
    if (hit.sol === null && hit.failLimit >= maxD) return null;
  }
  const h0 = Math.max(cornerSlicePrun[cp * 24 + sp], edgeUDPrun[eud]);
  if (h0 > maxD) {
    p2Cache.set(key, { sol: null, failLimit: maxD });
    return null;
  }
  const path = new Array<number>(maxD);
  p2AttemptStart = nodes;
  p2Aborted = false;
  for (let limit = h0; limit <= maxD; limit++) {
    const found = dfs2(0, limit, cp, sp, eud, -1, -1, path);
    if (found >= 0) {
      const sol = path.slice(0, found);
      p2Cache.set(key, { sol, failLimit: -1 });
      return sol;
    }
    if (p2Aborted) return null; // this G1 state is too hard; try another one
    if (nodes > NODE_CAP) return null;
  }
  // Clean exhaustive failure: no completion of length <= maxD exists.
  p2Cache.set(key, { sol: null, failLimit: maxD });
  return null;
}

/** Returns the depth at which the cube is solved, or -1 when not found. */
function dfs2(
  depth: number,
  limit: number,
  cp: number,
  sp: number,
  eud: number,
  prevFace: number,
  prevPrevFace: number,
  path: number[],
): number {
  nodes++;
  if (nodes > NODE_CAP || nodes - p2AttemptStart > P2_NODE_CAP) {
    if (nodes - p2AttemptStart > P2_NODE_CAP) p2Aborted = true;
    return -1;
  }
  const h = Math.max(cornerSlicePrun[cp * 24 + sp], edgeUDPrun[eud]);
  if (h === 0) return depth;
  if (depth + h > limit) return -1;
  for (let k = 0; k < 10; k++) {
    const face = P2_FACE[k];
    if (face === prevFace) continue;
    if (face === OPP_FACE[prevFace] && face === prevPrevFace) continue;
    path[depth] = P2_MOVES[k];
    const found = dfs2(
      depth + 1,
      limit,
      cpMove2[cp * 10 + k],
      slicePermMove[sp * 10 + k],
      edgeUDMove[eud * 10 + k],
      face,
      prevFace,
      path,
    );
    if (found >= 0) return found;
    if (p2Aborted || nodes > NODE_CAP) return -1;
  }
  return -1;
}

/** Try phase 2 from a G1 state reached after `depth1` phase-1 moves. */
function tryPhase2(cube: Cubie, depth1: number, path1: number[]): void {
  if (p2Attempts >= P2_ATTEMPT_CAP) return;
  if (nodes > NODE_CAP) return;
  const limit = Math.min(MAX_TOTAL - depth1, bestLen - 1 - depth1);
  if (limit < 0) return;
  const cp = permIndex(cube.cp);
  const sp = permIndex([cube.ep[8] - 8, cube.ep[9] - 8, cube.ep[10] - 8, cube.ep[11] - 8]);
  const eud = permIndex(cube.ep.slice(0, 8));
  p2Attempts++;
  const sol2 = phase2(cp, sp, eud, limit);
  if (sol2 !== null) {
    const total = path1.slice(0, depth1).concat(sol2);
    if (total.length < bestLen) {
      best = total;
      bestLen = total.length;
    }
  }
}

/** Phase-1 IDA* to depth `maxD`; calls tryPhase2 on every G1 state found.
 * Only coordinates travel down the search; the G1 cubie is rebuilt from the
 * move path when one is reached, so no cube is allocated per node. */
function dfs1(
  depth: number,
  maxD: number,
  tw: number,
  fl: number,
  sl: number,
  prevFace: number,
  prevPrevFace: number,
  start: Cubie,
  path: number[],
  tried: { count: number },
): void {
  nodes++;
  if (nodes > NODE_CAP) return;
  const h = Math.max(
    sliceTwistPrun[sl * TWIST_N + tw],
    sliceFlipPrun[sl * FLIP_N + fl],
    twistFlipPrun[tw * FLIP_N + fl],
  );
  if (h === 0) {
    if (tried.count < TRY_PER_D1) {
      tried.count++;
      let cube = start;
      for (let i = 0; i < depth; i++) cube = multiply(cube, MOVES[path[i]]);
      tryPhase2(cube, depth, path);
    }
    return; // extending a G1 state only makes phase 1 longer
  }
  if (depth + h > maxD) return;
  if (depth === maxD) return;
  // Rotate the move order by depth: the G1 states a fixed order finds first are
  // highly correlated (shared prefixes), so their phase-2 distances cluster.
  // Rotating per depth diversifies the states tried, still deterministically.
  const rot = (maxD * 7 + depth * 5) % 18;
  for (let k = 0; k < 18; k++) {
    const m = (rot + k) % 18;
    const face = (m / 3) | 0;
    if (face === prevFace) continue;
    if (face === OPP_FACE[prevFace] && face === prevPrevFace) continue;
    path[depth] = m;
    dfs1(
      depth + 1,
      maxD,
      twistMove[tw * 18 + m],
      flipMove[fl * 18 + m],
      sliceMove[sl * 18 + m],
      face,
      prevFace,
      start,
      path,
      tried,
    );
    if (nodes > NODE_CAP) return;
    if (tried.count >= TRY_PER_D1) return; // no more phase-2 attempts at this depth
  }
}

/** Solve one cube; returns the move list (empty when nothing was found). */
function solveCube(start: Cubie): number[] {
  nodes = 0;
  best = null;
  bestLen = Infinity;
  p2Attempts = 0;
  const tw0 = twistOf(start.co);
  const fl0 = flipOf(start.eo);
  const sl0 = sliceOf(start.ep);
  const path = new Array<number>(12);
  for (let d1 = 0; d1 <= 12; d1++) {
    if (d1 >= bestLen) break;
    if (nodes > NODE_CAP) break;
    const tried = { count: 0 };
    dfs1(0, d1, tw0, fl0, sl0, -1, -1, start, path, tried);
  }
  return best ?? [];
}

// ---------------------------------------------------------------- entry point
function main(): void {
  const inputDir = process.env.MAKEFUN_INPUT_DIR ?? '/input';
  const outputDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
  buildTables();
  const ids = readdirSync(inputDir, { withFileTypes: true })
    .filter((e) => e.isDirectory())
    .map((e) => e.name)
    .sort();
  for (const id of ids) {
    const text = readFileSync(join(inputDir, id, 'cube.txt'), 'utf8').trim();
    const cube = fromFacelets(text);
    const moves = cube === null ? [] : solveCube(cube);
    mkdirSync(join(outputDir, id), { recursive: true });
    writeFileSync(join(outputDir, id, 'solution.txt'), moves.map(moveName).join(' ') + '\n');
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main();
}

export function getSliceTwistPrun(): Int8Array { return sliceTwistPrun; }
export function getSliceFlipPrun(): Int8Array { return sliceFlipPrun; }
export function getCornerSlicePrun(): Int8Array { return cornerSlicePrun; }
export function getEdgeUDPrun(): Int8Array { return edgeUDPrun; }
/** Debug stats from the last solveCube call: nodes used, phase-2 attempts, best length. */
export function debugStats(): { nodes: number; p2Attempts: number; bestLen: number } {
  return { nodes, p2Attempts, bestLen };
}

export {
  fromFacelets, toFacelets, multiply, MOVES, solveCube, buildTables, moveName,
  twistOf, flipOf, sliceOf, permIndex, twistMove, flipMove, sliceMove,
  cpMove2, slicePermMove, edgeUDMove,
};
