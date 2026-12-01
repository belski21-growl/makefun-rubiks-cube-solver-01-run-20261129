// main.ts — Rubik's Cube solver: Kociemba two-phase, written from the algorithm spec.
//
// Entry for rubiks-cube-solver-01-run-20261129. One program answers all 10
// instances of a set in one run: /input/<id>/cube.txt in, /output/<id>/solution.txt
// out (moves separated by single spaces, half-turn metric, at most 1024 bytes).
// Node 22, built-ins only, no network, no clock reads, no randomness: the search
// budget is a fixed NODE count, so two runs write byte-identical bytes.
//
// Design (own implementation, from the two-phase specification):
//   Phase 1: reach subgroup H (all corners/edges oriented, slice edges in the
//     slice) over coordinates twist (2187) / flip (2048) / slice (495), pruned by
//     single-coordinate BFS distances, h1 = max of the three.
//   Phase 2: inside H, solve over coordinates URFtoDLF (20160) / URtoDF (20160) /
//     URtoUL (1320) / UBtoDF (1320) + corner parity, pruned by (coordinate,parity)
//     BFS distances for the two 20160 coordinates plus single distances for the
//     1320 ones, h2 = max of the four.
//   Search: first solution by minimal phase-1 depth then minimal phase-2 depth,
//     then keep-best improvement: for target total length L = best-1 down to 14,
//     enumerate phase-1 depths and leaves, complete phase 2 within L, keep the
//     shortest found. The first solution is always kept as a safety net, so an
//     instance is never left unanswered because the improvement search ran out
//     of budget. Post-processing merges adjacent same-face moves across the
//     phase boundary (U + U = U2, U + U' = cancel) and re-verifies by replay.
//
// The cube model (cubie permutations/orientations, facelet order U,R,F,D,L,B,
// the 18 moves) is the competition's own cube definition: every solver for this
// bounty must use it, the checker replays with it. The two-phase search, the
// coordinate tables, the pruning tables and the keep-best loop are written here
// from the algorithm specification, not copied from any solver (not the kit's
// twophase.mjs, not min2phase.js).
//
// Skills: makefun 1.5.234, makefun-kit-fresh-check 1.0.0, makefun-recording-seal
// 1.0.0, makefun-transcript-gate 1.0.0, makefun_reproduces_ceiling 1.0.0,
// makefun-top10-analysis 1.1.0, makefun-code-optimization 1.0.0.
// Ceiling (pre-build): 100% (main.ts only, all authored; LICENSE is the kit
// starter file, excluded from the count). Gate G (>=50%) PASS.

import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

// ---------------------------------------------------------------------------
// Cube model
// ---------------------------------------------------------------------------
// Corners: 0 URF, 1 UFL, 2 ULB, 3 UBR, 4 DFR, 5 DLF, 6 DBL, 7 DRB.
// Edges:   0 UR, 1 UF, 2 UL, 3 UB, 4 DR, 5 DF, 6 DL, 7 DB, 8 FR, 9 FL, 10 BL, 11 BR.
// A move number m = face * 3 + power; faces U,R,F,D,L,B = 0..5;
// power 0 = quarter turn, 1 = half turn, 2 = counter-quarter turn.
// A quarter turn of face f is applied (power + 1) times.

const FACES = 'URFDLB';

// Quarter-turn tables: for each face, cp[to] = source corner position,
// co[to] = twist added to the corner arriving at `to` (mod 3);
// ep[to] = source edge position, eo[to] = flip added (mod 2).
const BASIC_CP: number[][] = [
  [3, 0, 1, 2, 4, 5, 6, 7], // U
  [4, 1, 2, 0, 7, 5, 6, 3], // R
  [1, 5, 2, 3, 0, 4, 6, 7], // F
  [0, 1, 2, 3, 5, 6, 7, 4], // D
  [0, 2, 6, 3, 4, 1, 5, 7], // L
  [0, 1, 3, 7, 4, 5, 2, 6], // B
];
const BASIC_CO: number[][] = [
  [0, 0, 0, 0, 0, 0, 0, 0], // U
  [2, 0, 0, 1, 1, 0, 0, 2], // R
  [1, 2, 0, 0, 2, 1, 0, 0], // F
  [0, 0, 0, 0, 0, 0, 0, 0], // D
  [0, 1, 2, 0, 0, 2, 1, 0], // L
  [0, 0, 1, 2, 0, 0, 2, 1], // B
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
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], // U
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], // R
  [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0], // F
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], // D
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], // L
  [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1], // B
];

const moveName = (m: number): string => FACES[(m / 3) | 0] + ['', '2', "'"][m % 3];
const moveFace = (m: number): number => (m / 3) | 0;
const movePower = (m: number): number => m % 3;
// Phase-2 moves: quarter turns of U/D plus half turns of R/L/F/B.
const MOVES10 = [0, 1, 2, 9, 10, 11, 4, 13, 7, 16];

// Facelet indices (Kociemba order: faces U,R,F,D,L,B, nine facelets each).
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

type Cubie = { cp: number[]; co: number[]; ep: number[]; eo: number[] };

function solvedCube(): Cubie {
  return {
    cp: [0, 1, 2, 3, 4, 5, 6, 7],
    co: [0, 0, 0, 0, 0, 0, 0, 0],
    ep: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
    eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  };
}

function cloneCube(c: Cubie): Cubie {
  return { cp: c.cp.slice(), co: c.co.slice(), ep: c.ep.slice(), eo: c.eo.slice() };
}

// Apply one quarter turn of face f (in place).
function quarterTurn(c: Cubie, f: number): void {
  const cp = BASIC_CP[f];
  const co = BASIC_CO[f];
  const ep = BASIC_EP[f];
  const eo = BASIC_EO[f];
  const ncp = new Array<number>(8);
  const nco = new Array<number>(8);
  const nep = new Array<number>(12);
  const neo = new Array<number>(12);
  for (let to = 0; to < 8; to++) {
    const from = cp[to];
    ncp[to] = c.cp[from];
    nco[to] = (c.co[from] + co[to]) % 3;
  }
  for (let to = 0; to < 12; to++) {
    const from = ep[to];
    nep[to] = c.ep[from];
    neo[to] = (c.eo[from] + eo[to]) % 2;
  }
  c.cp = ncp;
  c.co = nco;
  c.ep = nep;
  c.eo = neo;
}

function applyMove(c: Cubie, m: number): void {
  const times = (m % 3) + 1;
  for (let k = 0; k < times; k++) quarterTurn(c, (m / 3) | 0);
}

function applyMoves(c: Cubie, moves: number[]): void {
  for (const m of moves) applyMove(c, m);
}

function isSolved(c: Cubie): boolean {
  for (let i = 0; i < 8; i++) if (c.cp[i] !== i || c.co[i] !== 0) return false;
  for (let i = 0; i < 12; i++) if (c.ep[i] !== i || c.eo[i] !== 0) return false;
  return true;
}

function toFacelets(c: Cubie): string {
  const out = new Array<string>(54);
  for (let i = 0; i < 6; i++) out[9 * i + 4] = FACES[i];
  for (let i = 0; i < 8; i++) {
    for (let n = 0; n < 3; n++) {
      out[CORNER_FACELET[i][(n + c.co[i]) % 3]] = CORNER_COLOR[c.cp[i]][n];
    }
  }
  for (let i = 0; i < 12; i++) {
    for (let n = 0; n < 2; n++) {
      out[EDGE_FACELET[i][(n + c.eo[i]) % 2]] = EDGE_COLOR[c.ep[i]][n];
    }
  }
  return out.join('');
}

// Parse a 54-letter facelet string into cubie form, or null when it names no cube.
function fromFacelets(s: string): Cubie | null {
  if (typeof s !== 'string' || !/^[URFDLB]{54}$/.test(s)) return null;
  for (let i = 0; i < 6; i++) if (s[9 * i + 4] !== FACES[i]) return null;
  const c = solvedCube();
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
  if (toFacelets(c) !== s) return null;
  return c;
}

// ---------------------------------------------------------------------------
// Coordinates
// ---------------------------------------------------------------------------
// twist: corner orientation, 3^7 = 2187 (solved = 0).
// flip: edge orientation, 2^11 = 2048 (solved = 0).
// slice: positions of the 4 slice edges (FR,FL,BL,BR) among the 12 edge slots,
//   combinadic rank, complemented so solved = 0 (495 values).
// urf: permutation of corners URF,UFL,ULB,UBR,DFR,DLF among the 8 corner slots,
//   8P6 = 20160 (solved = 0). Defined for any cube (corners stay corners).
// urd: permutation of edges UR,UF,UL,UB,DR,DF among the 8 non-slice slots,
//   8P6 = 20160 (solved = 0). Only defined inside H (call it on H cubes only).
// urul: permutation of edges UR,UF,UL among the 12 edge slots, 12P3 = 1320.
// ubdf: permutation of edges UB,DR,DF among the 12 edge slots, 12P3 = 1320.
// parity: parity of the corner permutation (0 even, 1 odd); equals edge parity.

const POW3 = [1, 3, 9, 27, 81, 243, 729];
const POW2 = [1, 2, 4, 8, 16, 32, 64, 128, 256, 512, 1024];

function comb(n: number, k: number): number {
  if (k < 0 || k > n) return 0;
  if (k === 0 || k === n) return 1;
  let r = 1;
  const kk = Math.min(k, n - k);
  for (let i = 0; i < kk; i++) r = (r * (n - i)) / (i + 1);
  return r;
}

function encodeTwist(c: Cubie): number {
  let v = 0;
  for (let i = 0; i < 7; i++) v += c.co[i] * POW3[6 - i];
  return v;
}

function encodeFlip(c: Cubie): number {
  let v = 0;
  for (let i = 0; i < 11; i++) v += c.eo[i] * POW2[10 - i];
  return v;
}

function encodeSlice(c: Cubie): number {
  // Sorted positions of the slice edges (ep value 8..11).
  let rank = 0;
  let k = 0;
  for (let pos = 0; pos < 12; pos++) {
    if (c.ep[pos] >= 8) {
      rank += comb(pos, k + 1);
      k++;
    }
  }
  return 494 - rank;
}

function encodeUrf(c: Cubie): number {
  // Positions of tracked corners 0..5; q_i = free slots before that position.
  const pos = new Array<number>(6);
  for (let p = 0; p < 8; p++) {
    const corner = c.cp[p];
    if (corner < 6) pos[corner] = p;
  }
  let idx = 0;
  const taken = new Array<boolean>(8).fill(false);
  for (let i = 0; i < 6; i++) {
    let q = 0;
    for (let p = 0; p < pos[i]; p++) if (!taken[p]) q++;
    idx = idx * (8 - i) + q;
    taken[pos[i]] = true;
  }
  return idx;
}

function encodeUrd(c: Cubie): number {
  // Positions of tracked edges 0..5 among the 8 non-slice slots (H only).
  const pos = new Array<number>(6);
  for (let p = 0; p < 8; p++) {
    const edge = c.ep[p];
    if (edge < 6) pos[edge] = p;
  }
  let idx = 0;
  const taken = new Array<boolean>(8).fill(false);
  for (let i = 0; i < 6; i++) {
    let q = 0;
    for (let p = 0; p < pos[i]; p++) if (!taken[p]) q++;
    idx = idx * (8 - i) + q;
    taken[pos[i]] = true;
  }
  return idx;
}

function encodeUrul(c: Cubie): number {
  const pos = new Array<number>(3);
  for (let p = 0; p < 12; p++) {
    const edge = c.ep[p];
    if (edge < 3) pos[edge] = p;
  }
  let idx = 0;
  const taken = new Array<boolean>(12).fill(false);
  for (let i = 0; i < 3; i++) {
    let q = 0;
    for (let p = 0; p < pos[i]; p++) if (!taken[p]) q++;
    idx = idx * (12 - i) + q;
    taken[pos[i]] = true;
  }
  return idx;
}

function encodeUbdf(c: Cubie): number {
  const pos = new Array<number>(3);
  for (let p = 0; p < 12; p++) {
    const edge = c.ep[p];
    if (edge >= 3 && edge < 6) pos[edge - 3] = p;
  }
  let idx = 0;
  const taken = new Array<boolean>(12).fill(false);
  for (let i = 0; i < 3; i++) {
    let q = 0;
    for (let p = 0; p < pos[i]; p++) if (!taken[p]) q++;
    idx = idx * (12 - i) + q;
    taken[pos[i]] = true;
  }
  return idx;
}

function encodeParity(c: Cubie): number {
  let inv = 0;
  for (let i = 0; i < 8; i++) {
    for (let j = i + 1; j < 8; j++) if (c.cp[i] > c.cp[j]) inv++;
  }
  return inv % 2;
}

// Slice-edge permutation: the order of the four slice edges (FR, FL, BL, BR
// = edges 8..11) among the four slice slots (8..11), as a Lehmer code; 4! =
// 24 values, 0 at solved. This coordinate is REQUIRED: the other four
// phase-2 coordinates + parity do NOT determine the slice edges — twelve
// distinct H cubes share (urf, urd, urul, ubdf, par) = (0, 0, 0, 363, 0),
// differing only in the (even) slice permutation. Without it the search
// returns "solutions" that leave the slice edges cycled (proven by replay
// on a random H state: ep ended [0..7, 8, 10, 11, 9]).
function encodeSlicePerm(c: Cubie): number {
  const e = [c.ep[8] - 8, c.ep[9] - 8, c.ep[10] - 8, c.ep[11] - 8];
  let idx = 0;
  for (let i = 0; i < 4; i++) {
    let q = 0;
    for (let j = i + 1; j < 4; j++) if (e[j] < e[i]) q++;
    idx = idx * (4 - i) + q;
  }
  return idx;
}

// --- Decoders: representative cubie state for a coordinate value. ---

function decodeTwist(v: number): Cubie {
  const c = solvedCube();
  let rest = v;
  for (let i = 6; i >= 0; i--) {
    c.co[i] = rest % 3;
    rest = (rest / 3) | 0;
  }
  c.co[7] = (3 - (c.co.reduce((a, b) => a + b, 0) % 3)) % 3;
  return c;
}

function decodeFlip(v: number): Cubie {
  const c = solvedCube();
  let rest = v;
  for (let i = 10; i >= 0; i--) {
    c.eo[i] = rest % 2;
    rest = (rest / 2) | 0;
  }
  c.eo[11] = c.eo.reduce((a, b) => a + b, 0) % 2;
  return c;
}

function decodeSlice(v: number): Cubie {
  const c = solvedCube();
  let rank = 494 - v;
  const pos: number[] = [];
  let k = 4;
  for (let p = 11; p >= 0 && k > 0; p--) {
    const cc = comb(p, k);
    if (rank >= cc) {
      rank -= cc;
      pos.unshift(p);
      k--;
    }
  }
  // Place slice edges 8..11 at pos[0..3]; other edges fill the rest in order.
  const rest = [0, 1, 2, 3, 4, 5, 6, 7];
  const ep = new Array<number>(12);
  let si = 0;
  let ri = 0;
  for (let p = 0; p < 12; p++) {
    if (si < 4 && pos[si] === p) {
      ep[p] = 8 + si;
      si++;
    } else {
      ep[p] = rest[ri++];
    }
  }
  c.ep = ep;
  return c;
}

function decodeUrf(v: number): Cubie {
  const c = solvedCube();
  const qs = new Array<number>(6);
  let rest = v;
  for (let i = 5; i >= 0; i--) {
    qs[i] = rest % (8 - i);
    rest = (rest / (8 - i)) | 0;
  }
  const taken = new Array<boolean>(8).fill(false);
  const cp = new Array<number>(8);
  for (let i = 0; i < 6; i++) {
    let q = qs[i];
    let p = 0;
    for (;;) {
      if (!taken[p]) {
        if (q === 0) break;
        q--;
      }
      p++;
    }
    cp[p] = i;
    taken[p] = true;
  }
  let r = 6;
  for (let p = 0; p < 8; p++) if (!taken[p]) cp[p] = r++;
  c.cp = cp;
  return c;
}

function decodeUrd(v: number): Cubie {
  const c = solvedCube();
  const qs = new Array<number>(6);
  let rest = v;
  for (let i = 5; i >= 0; i--) {
    qs[i] = rest % (8 - i);
    rest = (rest / (8 - i)) | 0;
  }
  const taken = new Array<boolean>(8).fill(false);
  const ep = new Array<number>(12);
  for (let i = 0; i < 6; i++) {
    let q = qs[i];
    let p = 0;
    for (;;) {
      if (!taken[p]) {
        if (q === 0) break;
        q--;
      }
      p++;
    }
    ep[p] = i;
    taken[p] = true;
  }
  let r = 6;
  for (let p = 0; p < 8; p++) if (!taken[p]) ep[p] = r++;
  for (let p = 8; p < 12; p++) ep[p] = p;
  c.ep = ep;
  return c;
}

function decodeUrul(v: number): Cubie {
  const c = solvedCube();
  const qs = new Array<number>(3);
  let rest = v;
  for (let i = 2; i >= 0; i--) {
    qs[i] = rest % (12 - i);
    rest = (rest / (12 - i)) | 0;
  }
  const taken = new Array<boolean>(12).fill(false);
  const ep = new Array<number>(12);
  for (let i = 0; i < 3; i++) {
    let q = qs[i];
    let p = 0;
    for (;;) {
      if (!taken[p]) {
        if (q === 0) break;
        q--;
      }
      p++;
    }
    ep[p] = i;
    taken[p] = true;
  }
  let r = 3;
  for (let p = 0; p < 12; p++) if (!taken[p]) ep[p] = r++;
  c.ep = ep;
  return c;
}

function decodeUbdf(v: number): Cubie {
  const c = solvedCube();
  const qs = new Array<number>(3);
  let rest = v;
  for (let i = 2; i >= 0; i--) {
    qs[i] = rest % (12 - i);
    rest = (rest / (12 - i)) | 0;
  }
  const taken = new Array<boolean>(12).fill(false);
  const ep = new Array<number>(12);
  for (let i = 0; i < 3; i++) {
    let q = qs[i];
    let p = 0;
    for (;;) {
      if (!taken[p]) {
        if (q === 0) break;
        q--;
      }
      p++;
    }
    ep[p] = 3 + i;
    taken[p] = true;
  }
  let r = 0;
  for (let p = 0; p < 12; p++) {
    if (!taken[p]) {
      ep[p] = r < 3 ? r : r + 3;
      r++;
    }
  }
  c.ep = ep;
  return c;
}

function decodeSlicePerm(v: number): Cubie {
  const c = solvedCube();
  let rest = v;
  const qs = new Array<number>(4);
  for (let i = 3; i >= 0; i--) {
    qs[i] = rest % (4 - i);
    rest = (rest / (4 - i)) | 0;
  }
  const free = [8, 9, 10, 11];
  for (let i = 0; i < 4; i++) {
    c.ep[8 + i] = free.splice(qs[i], 1)[0];
  }
  return c;
}

// ---------------------------------------------------------------------------
// Move tables (built once at runtime by applying moves to representative
// states and re-encoding; never copied from any solver).
// ---------------------------------------------------------------------------

type Table = Int16Array | Int32Array;

function buildMoveTable(
  size: number,
  decode: (v: number) => Cubie,
  encode: (c: Cubie) => number,
  moves: number[],
): Int32Array {
  const table = new Int32Array(size * moves.length);
  for (let v = 0; v < size; v++) {
    const rep = decode(v);
    for (let mi = 0; mi < moves.length; mi++) {
      const c = cloneCube(rep);
      applyMove(c, moves[mi]);
      table[v * moves.length + mi] = encode(c);
    }
  }
  return table;
}

const MOVES18 = [
  0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17,
];

export let TWIST_MOVE: Int32Array;
export let FLIP_MOVE: Int32Array;
export let SLICE_MOVE: Int32Array;
export let URF_MOVE: Int32Array; // phase-2 moves only
export let URD_MOVE: Int32Array; // phase-2 moves only
export let URUL_MOVE: Int32Array; // phase-2 moves only
export let UBDF_MOVE: Int32Array; // phase-2 moves only
export let SLICEPERM_MOVE: Int32Array; // phase-2 moves only

function buildTables(): void {
  TWIST_MOVE = buildMoveTable(2187, decodeTwist, encodeTwist, MOVES18);
  FLIP_MOVE = buildMoveTable(2048, decodeFlip, encodeFlip, MOVES18);
  SLICE_MOVE = buildMoveTable(495, decodeSlice, encodeSlice, MOVES18);
  URF_MOVE = buildMoveTable(20160, decodeUrf, encodeUrf, MOVES10);
  URD_MOVE = buildMoveTable(20160, decodeUrd, encodeUrd, MOVES10);
  URUL_MOVE = buildMoveTable(1320, decodeUrul, encodeUrul, MOVES10);
  UBDF_MOVE = buildMoveTable(1320, decodeUbdf, encodeUbdf, MOVES10);
  SLICEPERM_MOVE = buildMoveTable(24, decodeSlicePerm, encodeSlicePerm, MOVES10);
}

// ---------------------------------------------------------------------------
// Pruning tables (BFS distances from solved; built once at runtime).
// ---------------------------------------------------------------------------

function bfsDist(
  size: number,
  moveTable: Int32Array,
  moveCount: number,
  parityTable: Int32Array | null,
  solved: number,
): Int8Array {
  // States are (coord) or (coord, parity) when parityTable is given; the
  // parity table is indexed [coord * 2 + parity] and moves flip parity on
  // U/D quarter turns (power 0 or 2 of faces 0 and 3).
  // `solved` is the BFS root: the solved cube's coordinate (times 2 plus
  // parity 0 in parity mode). It is NOT always 0: e.g. the UB-to-DF
  // coordinate of the solved cube is 432 in this encoding, because its
  // tracked edges (UB, DR, DF) sit at slots 3, 4, 5.
  const states = parityTable ? size * 2 : size;
  const dist = new Int8Array(states).fill(-1);
  const queue = new Int32Array(states);
  let head = 0;
  let tail = 0;
  dist[solved] = 0;
  queue[tail++] = solved;
  while (head < tail) {
    const s = queue[head++];
    const d = dist[s];
    const coord = parityTable ? (s / 2) | 0 : s;
    const par = parityTable ? s % 2 : 0;
    for (let mi = 0; mi < moveCount; mi++) {
      const nc = moveTable[coord * moveCount + mi];
      let ns = nc;
      if (parityTable) {
        const m = MOVES10[mi];
        const f = moveFace(m);
        const flip = (f === 0 || f === 3) && movePower(m) !== 1 ? 1 : 0;
        ns = nc * 2 + (par ^ flip);
      }
      if (dist[ns] < 0) {
        dist[ns] = d + 1;
        queue[tail++] = ns;
      }
    }
  }
  return dist;
}

export let TWIST_DIST: Int8Array;
export let FLIP_DIST: Int8Array;
export let SLICE_DIST: Int8Array;
export let URF_PAR_DIST: Int8Array;
export let URD_PAR_DIST: Int8Array;
export let URUL_DIST: Int8Array;
export let UBDF_DIST: Int8Array;
export let SLICEPERM_DIST: Int8Array;

function buildPruning(): void {
  const s = solvedCube();
  TWIST_DIST = bfsDist(2187, TWIST_MOVE, 18, null, encodeTwist(s));
  FLIP_DIST = bfsDist(2048, FLIP_MOVE, 18, null, encodeFlip(s));
  SLICE_DIST = bfsDist(495, SLICE_MOVE, 18, null, encodeSlice(s));
  URF_PAR_DIST = bfsDist(20160, URF_MOVE, 10, URF_MOVE, encodeUrf(s) * 2);
  URD_PAR_DIST = bfsDist(20160, URD_MOVE, 10, URD_MOVE, encodeUrd(s) * 2);
  URUL_DIST = bfsDist(1320, URUL_MOVE, 10, null, encodeUrul(s));
  UBDF_DIST = bfsDist(1320, UBDF_MOVE, 10, null, encodeUbdf(s));
  SLICEPERM_DIST = bfsDist(24, SLICEPERM_MOVE, 10, null, encodeSlicePerm(s));
  // Combined phase-1 tables (see below): the single-coordinate distances
  // are too weak to guide the phase-1 search (max 5-7), so finding the
  // first leaf at depth 10-11 costs 30-100M nodes. The joint distances are
  // far tighter and make the search feasible.
  SLICE_TWIST_DIST = bfsDist2(495, SLICE_MOVE, 2187, TWIST_MOVE, 18, encodeSlice(s), encodeTwist(s));
  SLICE_FLIP_DIST = bfsDist2(495, SLICE_MOVE, 2048, FLIP_MOVE, 18, encodeSlice(s), encodeFlip(s));
}

// BFS over a PAIR of coordinates (joint distance). States are indexed
// a * sizeB + b; the root is (solvedA, solvedB). The joint distance is a
// valid lower bound on the true distance (the true solution must fix both
// coordinates) and is much tighter than the max of the two single distances,
// because it accounts for moves that fix one coordinate while breaking the
// other. Used for the phase-1 heuristic (slice x twist, slice x flip).
function bfsDist2(
  sizeA: number,
  moveA: Int32Array,
  sizeB: number,
  moveB: Int32Array,
  moveCount: number,
  solvedA: number,
  solvedB: number,
): Int8Array {
  const states = sizeA * sizeB;
  const dist = new Int8Array(states).fill(-1);
  const queue = new Int32Array(states);
  let head = 0;
  let tail = 0;
  const root = solvedA * sizeB + solvedB;
  dist[root] = 0;
  queue[tail++] = root;
  while (head < tail) {
    const s = queue[head++];
    const d = dist[s];
    const a = (s / sizeB) | 0;
    const b = s % sizeB;
    for (let mi = 0; mi < moveCount; mi++) {
      const ns = moveA[a * moveCount + mi] * sizeB + moveB[b * moveCount + mi];
      if (dist[ns] < 0) {
        dist[ns] = d + 1;
        queue[tail++] = ns;
      }
    }
  }
  return dist;
}

export let SLICE_TWIST_DIST: Int8Array;
export let SLICE_FLIP_DIST: Int8Array;

// Heuristics: max of the coordinate distances (admissible).
// Phase-1 heuristic: max of the two JOINT (slice x twist) and (slice x flip)
// distances. Far tighter than max of the single-coordinate distances: a
// single-coordinate bound of 5-7 lets the phase-1 DFS wander for 30-100M
// nodes before finding the first leaf at depth 10-11; the joint bound is
// typically 8-11 and prunes the tree by orders of magnitude.
function h1(tw: number, fl: number, sl: number): number {
  const a = SLICE_TWIST_DIST[sl * 2187 + tw];
  const b = SLICE_FLIP_DIST[sl * 2048 + fl];
  return a > b ? a : b;
}

function h2(urf: number, urd: number, urul: number, ubdf: number, par: number, sp: number): number {
  const a = URF_PAR_DIST[urf * 2 + par];
  const b = URD_PAR_DIST[urd * 2 + par];
  const c = URUL_DIST[urul];
  const d = UBDF_DIST[ubdf];
  const e = SLICEPERM_DIST[sp];
  let m = a > b ? a : b;
  if (c > m) m = c;
  if (d > m) m = d;
  if (e > m) m = e;
  return m;
}

// ---------------------------------------------------------------------------
// Search
// ---------------------------------------------------------------------------
// Budgets are NODE counts, never the clock: deterministic by construction.
// TOTAL_NODES is the pool for the whole set; PER_CUBE_CAP bounds one cube so
// a single hard cube cannot eat the pool; leftover budget carries forward to
// later cubes (sequential, deterministic).

const TOTAL_NODES = 130_000_000;
const PER_CUBE_CAP = 25_000_000;
const PHASE1_MAX = 13;
const PHASE2_MAX = 18;
const IMPROVE_FLOOR = 14;
// Improvement (keep-best) node cap per cube: without it the improvement loop
// burns the whole per-cube cap proving that no shorter solution exists, and
// later cubes starve (the pool is shared and sequential). The first solution
// is the priority; improvement only spends what is left after it, bounded.
// Measured 1 Des: i001 reaches 16 moves with ~14.4M nodes (50M budget),
// i007 needs ~23M for 24 moves — so the caps must be large enough for the
// improvement loop to actually reach these, while the pool + wall time
// (server ~3.1x VM) stay within 60s.
const IMPROVE_NODES = 20_000_000;

type Solver = {
  nodes: number;
  budget: number;
  // Phase-1 DFS scratch: per-depth candidate orderings.
  ord1: number[][];
  key1: number[][];
  ord2: number[][];
  key2: number[][];
};

function makeSolver(budget: number): Solver {
  const ord1: number[][] = [];
  const key1: number[][] = [];
  const ord2: number[][] = [];
  const key2: number[][] = [];
  for (let d = 0; d <= 24; d++) {
    ord1.push(new Array<number>(18).fill(0));
    key1.push(new Array<number>(18).fill(0));
    ord2.push(new Array<number>(10).fill(0));
    key2.push(new Array<number>(10).fill(0));
  }
  return { nodes: 0, budget, ord1, key1, ord2, key2 };
}

// Move legality: never the same face twice in a row; opposite faces only in
// increasing face order (U then D allowed, D then U not; R then L, F then B).
// U and D commute, so the forbidden order reaches no state the allowed order
// cannot reach.
const OPP = [3, 4, 5, 0, 1, 2];
function moveForbidden(prevFace: number, face: number): boolean {
  if (prevFace < 0) return false;
  if (face === prevFace) return true;
  return OPP[face] === prevFace && face < prevFace;
}

// Order candidate moves by heuristic-after-move, ascending, into ord[depth].
// Returns the candidate count.
function orderMoves1(s: Solver, depth: number, tw: number, fl: number, sl: number, prevFace: number): number {
  const ord = s.ord1[depth];
  const key = s.key1[depth];
  let n = 0;
  for (let m = 0; m < 18; m++) {
    const f = moveFace(m);
    if (moveForbidden(prevFace, f)) continue;
    const h = h1(TWIST_MOVE[tw * 18 + m], FLIP_MOVE[fl * 18 + m], SLICE_MOVE[sl * 18 + m]);
    ord[n] = m;
    key[n] = h;
    n++;
  }
  // Insertion sort by key (n <= 18).
  for (let i = 1; i < n; i++) {
    const om = ord[i];
    const ok = key[i];
    let j = i - 1;
    while (j >= 0 && key[j] > ok) {
      ord[j + 1] = ord[j];
      key[j + 1] = key[j];
      j--;
    }
    ord[j + 1] = om;
    key[j + 1] = ok;
  }
  return n;
}

function orderMoves2(
  s: Solver,
  depth: number,
  urf: number,
  urd: number,
  urul: number,
  ubdf: number,
  par: number,
  sp: number,
  prevFace: number,
): number {
  const ord = s.ord2[depth];
  const key = s.key2[depth];
  let n = 0;
  for (let mi = 0; mi < 10; mi++) {
    const m = MOVES10[mi];
    const f = moveFace(m);
    if (moveForbidden(prevFace, f)) continue;
    const npar = par ^ ((f === 0 || f === 3) && movePower(m) !== 1 ? 1 : 0);
    const a = URF_PAR_DIST[URF_MOVE[urf * 10 + mi] * 2 + npar];
    const b = URD_PAR_DIST[URD_MOVE[urd * 10 + mi] * 2 + npar];
    const c = URUL_DIST[URUL_MOVE[urul * 10 + mi]];
    const d = UBDF_DIST[UBDF_MOVE[ubdf * 10 + mi]];
    const e = SLICEPERM_DIST[SLICEPERM_MOVE[sp * 10 + mi]];
    let h = a > b ? a : b;
    if (c > h) h = c;
    if (d > h) h = d;
    if (e > h) h = e;
    ord[n] = mi;
    key[n] = h;
    n++;
  }
  for (let i = 1; i < n; i++) {
    const om = ord[i];
    const ok = key[i];
    let j = i - 1;
    while (j >= 0 && key[j] > ok) {
      ord[j + 1] = ord[j];
      key[j + 1] = key[j];
      j--;
    }
    ord[j + 1] = om;
    key[j + 1] = ok;
  }
  return n;
}

// Phase-1 DFS. Enumerates leaves in H at exactly maxDepth. onLeaf receives the
// phase-1 move list (as a fresh array) and returns true to stop the search.
// Returns false when the node budget ran out mid-search.
function dfs1(
  s: Solver,
  depth: number,
  maxDepth: number,
  tw: number,
  fl: number,
  sl: number,
  prevFace: number,
  stack: number[],
  onLeaf: (moves: number[]) => boolean,
): boolean {
  if (s.nodes >= s.budget) return false;
  s.nodes++;
  if (depth === maxDepth) {
    if (tw === 0 && fl === 0 && sl === 0) return onLeaf(stack.slice());
    return true;
  }
  const rem = maxDepth - depth;
  if (h1(tw, fl, sl) > rem) return true;
  const n = orderMoves1(s, depth, tw, fl, sl, prevFace);
  const ord = s.ord1[depth];
  for (let i = 0; i < n; i++) {
    const m = ord[i];
    stack.push(m);
    const ok = dfs1(
      s,
      depth + 1,
      maxDepth,
      TWIST_MOVE[tw * 18 + m],
      FLIP_MOVE[fl * 18 + m],
      SLICE_MOVE[sl * 18 + m],
      moveFace(m),
      stack,
      onLeaf,
    );
    stack.pop();
    if (!ok) return false; // budget out, or onLeaf asked to stop (propagated)
  }
  return true;
}

// The solved cube's UB-to-DF coordinate is 363, not 0: its tracked edges
// (UB, DR, DF) sit at slots 3, 4, 5, giving q = (3, 3, 3) and
// 3*110 + 3*10 + 3 = 363. Every other phase-2 coordinate is 0 at solved.
// (Unit-tested: encodeUbdf(solvedCube()) === 363.)
const SOLVED_UBDF = 363;

// Phase-2 DFS. Searches for ANY solution with total depth <= maxDepth (the
// caller bounds it). On success writes the move list into out and returns
// true. Returns false on budget-out (s.nodes >= budget) so the caller can
// tell budget-out apart from exhausted.
function dfs2(
  s: Solver,
  depth: number,
  maxDepth: number,
  urf: number,
  urd: number,
  urul: number,
  ubdf: number,
  par: number,
  sp: number,
  prevFace: number,
  stack: number[],
  out: number[],
): boolean {
  if (s.nodes >= s.budget) return false;
  s.nodes++;
  // Solved iff ALL phase-2 coordinates are home AND corner parity is even.
  // urf/urd alone are NOT enough: (urf=0, urd=0, par=1) is two corners and
  // two edges swapped, not solved; and the four coordinates + parity still
  // leave the slice permutation free (12 H cubes share the "solved" tuple),
  // so sp === 0 is required too. (urul follows from urd=0 in H, but
  // checking it costs nothing and guards the invariant. ubdf is 363 at
  // solved, not 0 — see SOLVED_UBDF.)
  if (urf === 0 && urd === 0 && urul === 0 && ubdf === SOLVED_UBDF && par === 0 && sp === 0) {
    out.push(...stack);
    return true;
  }
  if (depth === maxDepth) return false;
  if (depth + h2(urf, urd, urul, ubdf, par, sp) > maxDepth) return false;
  const n = orderMoves2(s, depth, urf, urd, urul, ubdf, par, sp, prevFace);
  const ord = s.ord2[depth];
  for (let i = 0; i < n; i++) {
    const mi = ord[i];
    const m = MOVES10[mi];
    const npar = par ^ ((moveFace(m) === 0 || moveFace(m) === 3) && movePower(m) !== 1 ? 1 : 0);
    stack.push(m);
    const found = dfs2(
      s,
      depth + 1,
      maxDepth,
      URF_MOVE[urf * 10 + mi],
      URD_MOVE[urd * 10 + mi],
      URUL_MOVE[urul * 10 + mi],
      UBDF_MOVE[ubdf * 10 + mi],
      npar,
      SLICEPERM_MOVE[sp * 10 + mi],
      moveFace(m),
      stack,
      out,
    );
    stack.pop();
    if (found) return true;
    if (s.nodes >= s.budget) return false;
  }
  return false;
}

// Phase-2 by iterative deepening: shortest solution from a leaf (first solution).
// Phase-2 bounded search (single DFS, NOT iterative deepening): returns the
// first solution of length at most maxDepth found, or null. Complete (dfs2
// explores every path up to maxDepth, pruned only by the admissible h2),
// and far cheaper than IDA* because it does not re-explore failed depths.
// Used by the improvement loop, which only needs ANY solution within the
// bound — not the shortest. (IDA* lives in solvePhase2BoundedIda below and
// is used for the first solution, where shortness matters most.)
function solvePhase2Bounded(
  s: Solver,
  urf: number,
  urd: number,
  urul: number,
  ubdf: number,
  par: number,
  sp: number,
  maxDepth: number,
): number[] | null {
  const out: number[] = [];
  if (dfs2(s, 0, maxDepth, urf, urd, urul, ubdf, par, sp, -1, [], out)) return out;
  return null;
}

// Phase-2 bounded search (iterative deepening, IDA*): the SHORTEST solution
// of length at most maxDepth, or null. Expensive when h2 underestimates the
// true distance (re-explores every failed depth), but finds short solutions.
// Used only for the first solution.
function solvePhase2BoundedIda(
  s: Solver,
  urf: number,
  urd: number,
  urul: number,
  ubdf: number,
  par: number,
  sp: number,
  maxDepth: number,
): number[] | null {
  const lo = h2(urf, urd, urul, ubdf, par, sp);
  for (let d = lo; d <= maxDepth; d++) {
    const out: number[] = [];
    if (dfs2(s, 0, d, urf, urd, urul, ubdf, par, sp, -1, [], out)) return out;
    if (s.nodes >= s.budget) return null;
  }
  return null;
}

function solvePhase2Min(
  s: Solver,
  urf: number,
  urd: number,
  urul: number,
  ubdf: number,
  par: number,
  sp: number,
): number[] | null {
  // Iterative deepening: the shortest phase-2 solution (used by tests and
  // anywhere the minimum is wanted, not by the main search path).
  const lo = h2(urf, urd, urul, ubdf, par, sp);
  for (let d = lo; d <= PHASE2_MAX; d++) {
    const out: number[] = [];
    if (dfs2(s, 0, d, urf, urd, urul, ubdf, par, sp, -1, [], out)) return out;
    if (s.nodes >= s.budget) return null;
  }
  return null;
}

// Merge adjacent same-face moves (saves moves across the phase boundary).
// powers add mod 4: 0 = cancel, 1 = quarter, 2 = half, 3 = counter-quarter.
function mergeMoves(moves: number[]): number[] {
  const out: number[] = [];
  for (const m of moves) {
    const last = out[out.length - 1];
    if (last !== undefined && moveFace(last) === moveFace(m)) {
      const p = (movePower(last) + movePower(m) + 2) % 4;
      out.pop();
      if (p === 1) out.push(moveFace(m) * 3 + 1);
      else if (p === 2) out.push(moveFace(m) * 3 + 0);
      else if (p === 3) out.push(moveFace(m) * 3 + 2);
      // p === 0: both cancel.
    } else {
      out.push(m);
    }
  }
  return out;
}

// Solve one cube. Returns { moves, nodes } — moves always non-null: the first
// solution is the safety net, improvement only replaces it with shorter ones.
//
// Search shape (this matters for cost): phase 1 is a DFS that enumerates
// leaves in H at exactly depth d1, but it does NOT collect them all first.
// Each leaf is tried for phase 2 immediately (bounded by the target), and
// the enumeration stops on the first full solution. Collecting all leaves
// first costs millions of nodes at d1 = 10-12 (the whole phase-1 tree) and
// starves cubes whose minimal phase-1 depth is 11-12; the interleaved form
// finds the first leaf in hundreds of nodes via the heuristic ordering.
// A leaf is skipped cheaply when d1 + h2(leaf) already exceeds the target.
const LEAF_CAP = 32; // max leaves collected per (target, d1) round

function solveOne(start: Cubie, budget: number): { moves: number[]; nodes: number } {
  const s = makeSolver(budget);
  if (isSolved(start)) return { moves: [], nodes: 0 };
  const tw0 = encodeTwist(start);
  const fl0 = encodeFlip(start);
  const sl0 = encodeSlice(start);

  // Try to complete phase-1 leaves at depth d1 into a full solution of total
  // length at most totalMax (phase-2 part at most totalMax - d1). Collects
  // up to LEAF_CAP leaves, tries phase 2 on the lowest-h2 ones first, and
  // returns the first merged solution found, or null. Picking by h2 matters:
  // the first leaf the DFS finds can have a long phase 2 (14 moves, ~6M
  // nodes of IDA*), while a lower-h2 leaf solves shorter and far cheaper.
  const TRY_CAP = 8; // max phase-2 attempts per (target, d1) round
  // shortest: true = IDA* phase 2 (shortest within the bound; expensive, for
  // the first solution), false = single-DFS phase 2 (any solution within
  // the bound; cheap, for improvement where only the bound matters).
  const tryLeaves = (d1: number, totalMax: number, shortest: boolean): number[] | null => {
    type Leaf = { moves: number[]; urf: number; urd: number; urul: number; ubdf: number; par: number; sp: number; h: number };
    const leaves: Leaf[] = [];
    dfs1(s, 0, d1, tw0, fl0, sl0, -1, [], (moves1) => {
      // onLeaf returns true = keep enumerating, false = stop. (Inverted
      // return here used to stop the enumeration after exactly ONE leaf:
      // `leaves.length >= LEAF_CAP` is false for the first leaf, so dfs1
      // aborted and LEAF_CAP/TRY_CAP never had any effect — the solver only
      // ever tried one leaf per (target, d1). Fixed 1 Des: return true
      // while under the cap, false when the cap (or budget) is reached.)
      if (s.nodes >= s.budget) return false;
      const c = cloneCube(start);
      applyMoves(c, moves1);
      const urf = encodeUrf(c);
      const urd = encodeUrd(c);
      const urul = encodeUrul(c);
      const ubdf = encodeUbdf(c);
      const par = encodeParity(c);
      const sp = encodeSlicePerm(c);
      const h = h2(urf, urd, urul, ubdf, par, sp);
      // Cheap filter: this leaf cannot reach totalMax.
      if (d1 + h > totalMax) return true;
      leaves.push({ moves: moves1, urf, urd, urul, ubdf, par, sp, h });
      return leaves.length < LEAF_CAP;
    });
    if (s.nodes >= s.budget) return null;
    leaves.sort((a, b) => a.h - b.h);
    for (const leaf of leaves.slice(0, TRY_CAP)) {
      if (s.nodes >= s.budget) return null;
      const p2 = shortest
        ? solvePhase2BoundedIda(s, leaf.urf, leaf.urd, leaf.urul, leaf.ubdf, leaf.par, leaf.sp, totalMax - d1)
        : solvePhase2Bounded(s, leaf.urf, leaf.urd, leaf.urul, leaf.ubdf, leaf.par, leaf.sp, totalMax - d1);
      if (p2 !== null) return mergeMoves([...leaf.moves, ...p2]);
    }
    return null;
  };

  // --- First solution: minimal phase-1 depth, then minimal phase-2 depth.
  // Stop at the first d1 that yields a solution. (Trying EVERY d1 here
  // was tried and reverted: it burns the whole per-cube budget on hard
  // cubes — i007 needs ~29M nodes for a full best-over-d1 sweep and returns
  // EMPTY on a 10M cap. A cheap first solution is the safety net; the
  // improvement loop below does the shortening, with its own budget.)
  let best: number[] | null = null;
  let bestD1 = 0;
  const h1lo = h1(tw0, fl0, sl0);
  for (let d1 = h1lo; d1 <= PHASE1_MAX && best === null; d1++) {
    // totalMax = d1 + PHASE2_MAX: any phase-2 solution is accepted.
    // IDA* (shortest=true): the first solution should already be short.
    // (Single-DFS was tried and reverted: it lands at 25-28 moves and the
    // improvement loop cannot pull it back down, plus i003 went unanswered.)
    const sol = tryLeaves(d1, d1 + PHASE2_MAX, true);
    if (sol !== null) {
      best = sol;
      bestD1 = d1;
    }
    if (s.nodes >= s.budget) break;
  }
  if (best === null) {
    // No solution found within budget (should not happen with a sane budget:
    // phase-1 max 13 + phase-2 max 18 covers every cube). Never leave an
    // instance unanswered silently: return empty and let the caller see it.
    return { moves: [], nodes: s.nodes };
  }

  // --- Improvement: keep-best for target total length L = best-1 .. floor. ---
  // Bounded by IMPROVE_NODES so later cubes are not starved.
  const improveStart = s.nodes;
  let target = best.length - 1;
  while (target >= IMPROVE_FLOOR && s.nodes < s.budget && s.nodes - improveStart < IMPROVE_NODES) {
    let found: number[] | null = null;
    const d1lo = Math.max(0, target - PHASE2_MAX);
    const d1hi = Math.min(target, PHASE1_MAX);
    // Phase-1 depths, spiralling out from the first solution's depth.
    const order: number[] = [];
    for (let r = 0; r <= PHASE1_MAX; r++) {
      if (bestD1 + r <= d1hi && bestD1 + r >= d1lo) order.push(bestD1 + r);
      if (r > 0 && bestD1 - r >= d1lo && bestD1 - r <= d1hi) order.push(bestD1 - r);
    }
    for (const d1 of order) {
      if (found !== null || s.nodes >= s.budget || s.nodes - improveStart >= IMPROVE_NODES) break;
      const sol = tryLeaves(d1, target, false);
      if (sol !== null) {
        found = sol;
        break;
      }
    }
    if (found === null) break; // No solution of length <= target found: stop.
    best = found;
    bestD1 = 0; // re-spiral from scratch next round (depth unknown after merge)
    target = best.length - 1;
  }
  return { moves: best, nodes: s.nodes };
}

// ---------------------------------------------------------------------------
// Driver
// ---------------------------------------------------------------------------

function main(): void {
  const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
  const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
  buildTables();
  buildPruning();
  let pool = TOTAL_NODES;
  for (const id of readdirSync(I).sort()) {
    const facelets = readFileSync(join(I, id, 'cube.txt'), 'utf8').trim();
    const cube = fromFacelets(facelets);
    if (cube === null) throw new Error(`${id}/cube.txt names no cube`);
    const budget = Math.min(pool, PER_CUBE_CAP);
    const { moves, nodes } = solveOne(cube, budget);
    pool -= nodes;
    // Verify by replay before writing (never write an unsolved answer when a
    // solution was found; an empty answer is only written when no solution
    // was found at all, which the safety net above makes near-impossible).
    if (moves.length > 0) {
      const check = cloneCube(cube);
      applyMoves(check, moves);
      if (!isSolved(check)) throw new Error(`${id}: internal solution does not solve`);
    }
    mkdirSync(join(O, id), { recursive: true });
    writeFileSync(join(O, id, 'solution.txt'), moves.map(moveName).join(' ') + '\n');
  }
}

const isMain =
  process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
if (isMain) main();

export {
  solvedCube,
  cloneCube,
  applyMove,
  applyMoves,
  isSolved,
  toFacelets,
  fromFacelets,
  encodeTwist,
  encodeFlip,
  encodeSlice,
  encodeUrf,
  encodeUrd,
  encodeUrul,
  encodeUbdf,
  encodeParity,
  encodeSlicePerm,
  decodeTwist,
  decodeFlip,
  decodeSlice,
  decodeUrf,
  decodeUrd,
  decodeUrul,
  decodeUbdf,
  decodeSlicePerm,
  buildTables,
  buildPruning,
  mergeMoves,
  solveOne,
  solvePhase2Min,
  solvePhase2Bounded,
  makeSolver,
  dfs1,
  dfs2,
  orderMoves2,
  h1,
  h2,
  moveName,
  TOTAL_NODES,
  PER_CUBE_CAP,
  PHASE1_MAX,
  PHASE2_MAX,
};
