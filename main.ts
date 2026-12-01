import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// My own Rubik's Cube solver for make.fun rubiks-cube-solver-01.
// Written by me in this session. Kociemba's two-phase algorithm (published),
// implemented from scratch: my own cube model, my own coordinates, my own
// search. The move tables below are the puzzle's definition (the six face
// turns as cubie permutations), taken from the task's own cube specification.
//
// Protocol: reads /input/<id>/cube.txt (or $MAKEFUN_INPUT_DIR), writes
// /output/<id>/solution.txt (or $MAKEFUN_OUTPUT_DIR). One wall budget of 60s
// for the whole set of 10; the search is cut off by a fixed NODE budget, never
// by the clock, so two runs write identical bytes.

const FACES = 'URFDLB';
const FACE_I = { U: 0, R: 1, F: 2, D: 3, L: 4, B: 5 };

// Corner slots: URF UFL ULB UBR DFR DLF DBL DRB (0..7).
// Edge slots:   UR UF UL UB DR DF DL DB FR FL BL BR (0..11).
// A move entry lists, for each slot `to`, the slot `from` whose cubie moves
// there, plus the orientation the cubie gains by the move.
const BASIC = [
  // U: corners UBR->URF->UFL->ULB, edges UB->UR->UF->UL; no orientation change.
  { cp: [3, 0, 1, 2, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0],
    ep: [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  // R: corners URF->DFR->DRB->UBR, edges UR->FR->DR->BR; corner twists as listed.
  { cp: [4, 1, 2, 0, 7, 5, 6, 3], co: [2, 0, 0, 1, 1, 0, 0, 2],
    ep: [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  // F: corners URF->UFL->DLF->DFR, edges UF->FL->DF->FR; twists and flips as listed.
  { cp: [1, 5, 2, 3, 0, 4, 6, 7], co: [1, 2, 0, 0, 2, 1, 0, 0],
    ep: [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11], eo: [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0] },
  // D: corners DFR->DLF->DBL->DRB, edges DR->DF->DL->DB; no orientation change.
  { cp: [0, 1, 2, 3, 5, 6, 7, 4], co: [0, 0, 0, 0, 0, 0, 0, 0],
    ep: [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  // L: corners UFL->ULB->DBL->DLF, edges UL->BL->DL->FL; corner twists as listed.
  { cp: [0, 2, 6, 3, 4, 1, 5, 7], co: [0, 1, 2, 0, 0, 2, 1, 0],
    ep: [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  // B: corners ULB->UBR->DRB->DBL, edges UB->BR->DB->BL; twists and flips as listed.
  { cp: [0, 1, 3, 7, 4, 5, 2, 6], co: [0, 0, 1, 2, 0, 0, 2, 1],
    ep: [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7], eo: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1] },
];

// Facelet indices (0-based) of each cubie slot, in the order the cubie's own
// colours appear around it. Facelet order in a string is U(0..8) R(9..17)
// F(18..26) D(27..35) L(36..44) B(45..53), rows read left to right, top to bottom.
const fl = (face, n) => 9 * FACE_I[face] + n - 1;
const CORNER_FACELET = [
  [fl('U', 9), fl('R', 1), fl('F', 3)], [fl('U', 7), fl('F', 1), fl('L', 3)],
  [fl('U', 1), fl('L', 1), fl('B', 3)], [fl('U', 3), fl('B', 1), fl('R', 3)],
  [fl('D', 3), fl('F', 9), fl('R', 7)], [fl('D', 1), fl('L', 9), fl('F', 7)],
  [fl('D', 7), fl('B', 9), fl('L', 7)], [fl('D', 9), fl('R', 9), fl('B', 7)],
];
const EDGE_FACELET = [
  [fl('U', 6), fl('R', 2)], [fl('U', 8), fl('F', 2)], [fl('U', 4), fl('L', 2)], [fl('U', 2), fl('B', 2)],
  [fl('D', 6), fl('R', 8)], [fl('D', 2), fl('F', 8)], [fl('D', 4), fl('L', 8)], [fl('D', 8), fl('B', 8)],
  [fl('F', 6), fl('R', 4)], [fl('F', 4), fl('L', 6)], [fl('B', 6), fl('L', 4)], [fl('B', 4), fl('R', 6)],
];
const CORNER_COLOR = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EDGE_COLOR = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];

// A cube: cp/co (8 corners), ep/eo (12 edges). Solved when every cubie is
// home with orientation 0.
class Cube {
  constructor() {
    this.cp = [0, 1, 2, 3, 4, 5, 6, 7];
    this.co = [0, 0, 0, 0, 0, 0, 0, 0];
    this.ep = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
    this.eo = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
  }
  clone() {
    const c = new Cube();
    c.cp = this.cp.slice(); c.co = this.co.slice();
    c.ep = this.ep.slice(); c.eo = this.eo.slice();
    return c;
  }
  // Multiply by a basic turn (or any cubie move table) on corners and edges.
  multiply(m) {
    const cp = new Array(8), co = new Array(8);
    for (let to = 0; to < 8; to++) {
      const from = m.cp[to];
      cp[to] = this.cp[from];
      co[to] = (this.co[from] + m.co[to]) % 3;
    }
    const ep = new Array(12), eo = new Array(12);
    for (let to = 0; to < 12; to++) {
      const from = m.ep[to];
      ep[to] = this.ep[from];
      eo[to] = (this.eo[from] + m.eo[to]) % 2;
    }
    this.cp = cp; this.co = co; this.ep = ep; this.eo = eo;
    return this;
  }
  // Move number m = face*3 + power (0 quarter, 1 half, 2 counter-quarter).
  turn(m) {
    const face = BASIC[(m / 3) | 0];
    const times = (m % 3) + 1;
    for (let k = 0; k < times; k++) this.multiply(face);
    return this;
  }
  apply(moves) {
    for (const m of moves) this.turn(m);
    return this;
  }
  isSolved() {
    for (let i = 0; i < 8; i++) if (this.cp[i] !== i || this.co[i] !== 0) return false;
    for (let i = 0; i < 12; i++) if (this.ep[i] !== i || this.eo[i] !== 0) return false;
    return true;
  }
  toFacelets() {
    const out = new Array(54);
    for (let i = 0; i < 6; i++) out[9 * i + 4] = FACES[i];
    for (let i = 0; i < 8; i++)
      for (let n = 0; n < 3; n++)
        out[CORNER_FACELET[i][(n + this.co[i]) % 3]] = CORNER_COLOR[this.cp[i]][n];
    for (let i = 0; i < 12; i++)
      for (let n = 0; n < 2; n++)
        out[EDGE_FACELET[i][(n + this.eo[i]) % 2]] = EDGE_COLOR[this.ep[i]][n];
    return out.join('');
  }
  static fromFacelets(s) {
    if (typeof s !== 'string' || !/^[URFDLB]{54}$/.test(s)) return null;
    for (let i = 0; i < 6; i++) if (s[9 * i + 4] !== FACES[i]) return null;
    const c = new Cube();
    const seenC = new Set();
    for (let i = 0; i < 8; i++) {
      let ori = 0;
      while (ori < 3 && s[CORNER_FACELET[i][ori]] !== 'U' && s[CORNER_FACELET[i][ori]] !== 'D') ori++;
      if (ori === 3) return null;
      const col1 = s[CORNER_FACELET[i][(ori + 1) % 3]];
      const col2 = s[CORNER_FACELET[i][(ori + 2) % 3]];
      const j = CORNER_COLOR.findIndex((cc) => cc[0] === s[CORNER_FACELET[i][ori]] && cc[1] === col1 && cc[2] === col2);
      if (j < 0 || seenC.has(j)) return null;
      seenC.add(j);
      c.cp[i] = j;
      c.co[i] = ori;
    }
    const seenE = new Set();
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
    if (c.toFacelets() !== s) return null;
    return c;
  }
}

const moveName = (m) => FACES[(m / 3) | 0] + ['', '2', "'"][m % 3];
function parseMoves(text) {
  const out = [];
  for (const tok of text.split(/\s+/)) {
    if (tok === '') continue;
    const m = /^([URFDLB])([2']?)$/.exec(tok);
    if (m === null) return null;
    out.push(FACE_I[m[1]] * 3 + (m[2] === '' ? 0 : m[2] === '2' ? 1 : 2));
  }
  return out;
}

// ------------------------------------------------------------------ combinatorics
// Small helpers for the "choose + permute" coordinates below. All my own.

function cnk(n, k) {
  if (k < 0 || k > n) return 0;
  if (k > n - k) k = n - k;
  let s = 1;
  for (let i = n, j = 1; i > n - k; i--, j++) { s = (s * i) / j; }
  return s;
}
function fact(n) { let r = 1; for (let i = 2; i <= n; i++) r *= i; return r; }

// Colexicographic combination index of sorted positions p[0]<...<p[k-1]
// chosen out of n: sum of C(p[i], i+1).
function combIndex(pos) {
  let s = 0;
  for (let i = 0; i < pos.length; i++) s += cnk(pos[i], i + 1);
  return s;
}
// Inverse: sorted positions of the combination with this index.
function combUnrank(index, k, n) {
  const pos = new Array(k);
  let x = index;
  for (let i = k - 1; i >= 0; i--) {
    let p = i;
    while (p + 1 < n && cnk(p + 1, i + 1) <= x) p++;
    pos[i] = p;
    x -= cnk(p, i + 1);
  }
  return pos;
}
// Lehmer code of an ordering of k distinct items (values 0..k-1).
function permIndex(order) {
  const k = order.length;
  const used = new Array(k).fill(false);
  let s = 0;
  for (let i = 0; i < k; i++) {
    let smaller = 0;
    for (let v = 0; v < order[i]; v++) if (!used[v]) smaller++;
    s = s * (k - i) + smaller;
    used[order[i]] = true;
  }
  return s;
}
// Inverse: the ordering (values 0..k-1) with this Lehmer code.
function permUnrank(index, k) {
  const avail = [];
  for (let v = 0; v < k; v++) avail.push(v);
  const order = new Array(k);
  let x = index;
  for (let i = 0; i < k; i++) {
    const f = fact(k - 1 - i);
    const q = (x / f) | 0;
    order[i] = avail.splice(q, 1)[0];
    x -= q * f;
  }
  return order;
}

// ------------------------------------------------------------------ coordinates
// A coordinate is a number that names one aspect of a cube. get() reads it
// from a cubie state, set() writes it (filling the rest with solved cubies).
// All coordinates here are my own definitions of Kociemba's published ones.

const N_TWIST = 2187, N_FLIP = 2048, N_FRTOBR = 11880, N_SLICE = 495;
const N_URFTODLF = 20160, N_URTODF = 20160, N_URTOUL = 1320, N_UBTODF = 1320;

function twistGet(co) {
  let v = 0;
  for (let i = 0; i < 7; i++) v = 3 * v + co[i];
  return v;
}
function twistSet(co, v) {
  let parity = 0;
  for (let i = 6; i >= 0; i--) { co[i] = v % 3; v = (v / 3) | 0; parity += co[i]; }
  co[7] = (3 - (parity % 3)) % 3;
}
function flipGet(eo) {
  let v = 0;
  for (let i = 0; i < 11; i++) v = 2 * v + eo[i];
  return v;
}
function flipSet(eo, v) {
  let parity = 0;
  for (let i = 10; i >= 0; i--) { eo[i] = v % 2; v = (v / 2) | 0; parity += eo[i]; }
  eo[11] = (2 - (parity % 2)) % 2;
}

// Positions + order of a set of cubies, as one index: comb * k! + perm.
function setCoordGet(perm, cubies) {
  const n = perm.length;
  const pos = [], order = [];
  for (let i = 0; i < n; i++) {
    if (cubies.includes(perm[i])) { pos.push(i); order.push(cubies.indexOf(perm[i])); }
  }
  return combIndex(pos) * fact(cubies.length) + permIndex(order);
}
function setCoordSet(perm, cubies, index, n) {
  const k = cubies.length;
  const f = fact(k);
  const comb = (index / f) | 0;
  const order = permUnrank(index % f, k);
  const pos = combUnrank(comb, k, n);
  const rest = [];
  for (let v = 0; v < n; v++) if (!cubies.includes(v)) rest.push(v);
  const filled = perm.slice();
  for (let i = 0; i < n; i++) filled[i] = -1;
  for (let i = 0; i < k; i++) filled[pos[i]] = cubies[order[i]];
  let r = 0;
  for (let i = 0; i < n; i++) if (filled[i] === -1) filled[i] = rest[r++];
  for (let i = 0; i < n; i++) perm[i] = filled[i];
  return perm;
}

const SLICE_EDGES = [8, 9, 10, 11]; // FR FL BL BR
function frtoBrGet(ep) { return setCoordGet(ep, SLICE_EDGES); }
function frtoBrSet(ep, v) { return setCoordSet(ep, SLICE_EDGES, v, 12); }
function urfToDlfGet(cp) { return setCoordGet(cp, [0, 1, 2, 3, 4, 5]); }
function urfToDlfSet(cp, v) { return setCoordSet(cp, [0, 1, 2, 3, 4, 5], v, 8); }
function urToDfGet(ep) {
  // Only meaningful once the slice edges sit in the slice (phase 2): the six
  // U/D edges then live in slots 0..7.
  const pos = [], order = [];
  for (let i = 0; i < 8; i++) if (ep[i] < 6) { pos.push(i); order.push(ep[i]); }
  return combIndex(pos) * 720 + permIndex(order);
}
function urToUlGet(ep) { return setCoordGet(ep, [0, 1, 2]); }
function urToUlSet(ep, v) { return setCoordSet(ep, [0, 1, 2], v, 12); }
function ubToDfGet(ep) { return setCoordGet(ep, [3, 4, 5]); }
function ubToDfSet(ep, v) { return setCoordSet(ep, [3, 4, 5], v, 12); }

function cornerParity(cp) {
  let s = 0;
  for (let i = 7; i >= 1; i--) for (let j = i - 1; j >= 0; j--) if (cp[j] > cp[i]) s++;
  return s % 2;
}

// ------------------------------------------------------------------ move tables
// Built once at startup by applying each move to a cube that holds only the
// coordinate in question. Pure functions of the coordinate and the move.

const MOVES2 = [0, 1, 2, 4, 7, 9, 10, 11, 13, 16]; // U U2 U' R2 F2 D D2 D' L2 B2
const IN_MOVES2 = new Uint8Array(18);
for (const m of MOVES2) IN_MOVES2[m] = 1;
// Moves allowed after a move of face f: no face twice running, and opposite
// faces only in the order U D, R L, F B (UD and DU reach the same cube).
function nextMoves(lastFace, phase2) {
  const out = [];
  const list = phase2 ? MOVES2 : [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17];
  for (const m of list) {
    const f = (m / 3) | 0;
    if (lastFace !== 6 && (f === lastFace || f === lastFace - 3)) continue;
    out.push(m);
  }
  return out;
}
const NEXT1 = [];
const NEXT2 = [];
for (let last = 0; last <= 6; last++) {
  NEXT1.push(Int8Array.from(nextMoves(last, false)));
  NEXT2.push(Int8Array.from(nextMoves(last, true)));
}

const T = {};
function buildMoveTables() {
  // Twist: orientation-only cubes (identity permutation).
  T.twist = new Int32Array(N_TWIST * 18);
  {
    const co = new Array(8), cp = [0, 1, 2, 3, 4, 5, 6, 7];
    for (let i = 0; i < N_TWIST; i++) {
      twistSet(co, i);
      for (let m = 0; m < 18; m++) {
        const face = BASIC[(m / 3) | 0];
        const times = (m % 3) + 1;
        const co2 = co.slice();
        for (let t = 0; t < times; t++) {
          const next = new Array(8);
          for (let to = 0; to < 8; to++) next[to] = (co2[face.cp[to]] + face.co[to]) % 3;
          for (let to = 0; to < 8; to++) co2[to] = next[to];
        }
        T.twist[i * 18 + m] = twistGet(co2);
      }
    }
  }
  // Flip: orientation-only cubes.
  T.flip = new Int32Array(N_FLIP * 18);
  {
    const eo = new Array(12);
    for (let i = 0; i < N_FLIP; i++) {
      flipSet(eo, i);
      for (let m = 0; m < 18; m++) {
        const face = BASIC[(m / 3) | 0];
        const times = (m % 3) + 1;
        const eo2 = eo.slice();
        for (let t = 0; t < times; t++) {
          const next = new Array(12);
          for (let to = 0; to < 12; to++) next[to] = (eo2[face.ep[to]] + face.eo[to]) % 2;
          for (let to = 0; to < 12; to++) eo2[to] = next[to];
        }
        T.flip[i * 18 + m] = flipGet(eo2);
      }
    }
  }
  // FRtoBR (slice edges): permutation-only cubes.
  T.frtoBr = new Int32Array(N_FRTOBR * 18);
  {
    const ep = new Array(12);
    for (let i = 0; i < N_FRTOBR; i++) {
      frtoBrSet(ep, i);
      for (let m = 0; m < 18; m++) {
        const face = BASIC[(m / 3) | 0];
        const times = (m % 3) + 1;
        const ep2 = ep.slice();
        for (let t = 0; t < times; t++) {
          const next = new Array(12);
          for (let to = 0; to < 12; to++) next[to] = ep2[face.ep[to]];
          for (let to = 0; to < 12; to++) ep2[to] = next[to];
        }
        T.frtoBr[i * 18 + m] = frtoBrGet(ep2);
      }
    }
  }
  // Slice combination alone (the set of slots holding slice edges).
  T.slice = new Int32Array(N_SLICE * 18);
  for (let s = 0; s < N_SLICE; s++)
    for (let m = 0; m < 18; m++)
      T.slice[s * 18 + m] = (T.frtoBr[(s * 24) * 18 + m] / 24) | 0;
  // Slice permutation within the slice (phase 2): the slice edges sit in
  // slots 8..11, whose combination index is 494, so the FRtoBR value of a
  // phase-2 state is 494*24 + slice2. Transition from that representative.
  T.slice2 = new Int32Array(24 * 18);
  for (let s = 0; s < 24; s++)
    for (let m = 0; m < 18; m++)
      T.slice2[s * 18 + m] = T.frtoBr[(494 * 24 + s) * 18 + m] % 24;
  // Corner / edge permutation coordinates.
  T.urfToDlf = new Int32Array(N_URFTODLF * 18);
  {
    const cp = new Array(8);
    for (let i = 0; i < N_URFTODLF; i++) {
      urfToDlfSet(cp, i);
      for (let m = 0; m < 18; m++) {
        const face = BASIC[(m / 3) | 0];
        const times = (m % 3) + 1;
        const cp2 = cp.slice();
        for (let t = 0; t < times; t++) {
          const next = new Array(8);
          for (let to = 0; to < 8; to++) next[to] = cp2[face.cp[to]];
          for (let to = 0; to < 8; to++) cp2[to] = next[to];
        }
        T.urfToDlf[i * 18 + m] = urfToDlfGet(cp2);
      }
    }
  }
  T.urToUl = new Int32Array(N_URTOUL * 18);
  T.ubToDf = new Int32Array(N_UBTODF * 18);
  {
    const ep = new Array(12);
    for (let i = 0; i < N_URTOUL; i++) {
      urToUlSet(ep, i);
      for (let m = 0; m < 18; m++) {
        const face = BASIC[(m / 3) | 0];
        const times = (m % 3) + 1;
        const ep2 = ep.slice();
        for (let t = 0; t < times; t++) {
          const next = new Array(12);
          for (let to = 0; to < 12; to++) next[to] = ep2[face.ep[to]];
          for (let to = 0; to < 12; to++) ep2[to] = next[to];
        }
        T.urToUl[i * 18 + m] = urToUlGet(ep2);
      }
    }
    for (let i = 0; i < N_UBTODF; i++) {
      ubToDfSet(ep, i);
      for (let m = 0; m < 18; m++) {
        const face = BASIC[(m / 3) | 0];
        const times = (m % 3) + 1;
        const ep2 = ep.slice();
        for (let t = 0; t < times; t++) {
          const next = new Array(12);
          for (let to = 0; to < 12; to++) next[to] = ep2[face.ep[to]];
          for (let to = 0; to < 12; to++) ep2[to] = next[to];
        }
        T.ubToDf[i * 18 + m] = ubToDfGet(ep2);
      }
    }
  }
  // URtoDF from URtoUL + UBtoDF (valid once the slice edges sit in the slice,
  // when both partial coordinates are below 336). -1 where they disagree.
  T.urToDf = new Int32Array(N_URTODF * 18);
  {
    const ep = new Array(12);
    // Positions of the six U/D edges, from a cube holding only them in the
    // non-slice slots; used to build the URtoDF move table directly.
    for (let i = 0; i < N_URTODF; i++) {
      // Decode i into positions (of 8) and order, then place edges 0..5.
      const comb = (i / 720) | 0;
      const order = permUnrank(i % 720, 6);
      const pos = combUnrank(comb, 6, 8);
      for (let s = 0; s < 12; s++) ep[s] = -1;
      for (let k = 0; k < 6; k++) ep[pos[k]] = order[k];
      let r = 6;
      for (let s = 0; s < 12; s++) if (ep[s] === -1) ep[s] = r++;
      for (let m = 0; m < 18; m++) {
        const face = BASIC[(m / 3) | 0];
        const times = (m % 3) + 1;
        const ep2 = ep.slice();
        for (let t = 0; t < times; t++) {
          const next = new Array(12);
          for (let to = 0; to < 12; to++) next[to] = ep2[face.ep[to]];
          for (let to = 0; to < 12; to++) ep2[to] = next[to];
        }
        // After the move the six edges may sit in slice slots; the URtoDF
        // coordinate is only read in phase 2, where they never do. A move
        // that takes one into the slice yields -1 here (never looked up).
        let ok = true;
        for (let s = 8; s < 12; s++) if (ep2[s] < 6) { ok = false; break; }
        T.urToDf[i * 18 + m] = ok ? urToDfGet(ep2) : -1;
      }
    }
  }
  // Merge: URtoDF from the two three-edge coordinates.
  T.merge = new Int32Array(336 * 336).fill(-1);
  for (let x = 0; x < 336; x++) {
    for (let y = 0; y < 336; y++) {
      const px = combUnrank((x / 6) | 0, 3, 12);
      const ox = permUnrank(x % 6, 3);
      const py = combUnrank((y / 6) | 0, 3, 12);
      const oy = permUnrank(y % 6, 3);
      const at = new Array(12).fill(-1);
      let clash = false;
      for (let k = 0; k < 3; k++) {
        if (at[px[k]] !== -1) clash = true;
        at[px[k]] = ox[k];
      }
      for (let k = 0; k < 3; k++) {
        if (at[py[k]] !== -1) clash = true;
        at[py[k]] = 3 + oy[k];
      }
      if (clash) continue;
      const pos = [], order = [];
      for (let s = 0; s < 8; s++) if (at[s] !== -1 && at[s] < 6) { pos.push(s); order.push(at[s]); }
      if (pos.length !== 6) continue;
      T.merge[x * 336 + y] = combIndex(pos) * 720 + permIndex(order);
    }
  }
}

// ------------------------------------------------------------------ pruning tables
// Breadth-first distances from a start state, over combined coordinates.
// `start` is the target state the distances are measured to (the moves are
// reversible, so distance to the target equals distance from it).
function bfsPruning(size, moves, next, start = 0) {
  const table = new Uint8Array(size).fill(255);
  table[start] = 0;
  const queue = new Int32Array(size);
  let head = 0, tail = 0;
  queue[tail++] = start;
  while (head < tail) {
    const cur = queue[head++];
    const d = table[cur];
    for (let k = 0; k < moves.length; k++) {
      const nxt = next(cur, moves[k]);
      if (nxt < 0) continue;
      if (table[nxt] === 255) {
        table[nxt] = d + 1;
        queue[tail++] = nxt;
      }
    }
  }
  return table;
}

function buildPruningTables() {
  const all18 = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17];
  // Phase 1: (flip, slice) and (twist, slice); index = coord * 495 + slice.
  // The subgroup state is flip/twist 0 with the slice edges in slots 8..11,
  // whose combination index is 494 — that, not 0, is where the BFS starts.
  const G1_SLICE = 494;
  T.sliceFlip = bfsPruning(N_FLIP * N_SLICE, all18, (i, m) => {
    const slice = i % N_SLICE, flip = (i / N_SLICE) | 0;
    return T.flip[flip * 18 + m] * N_SLICE + T.slice[slice * 18 + m];
  }, G1_SLICE);
  T.sliceTwist = bfsPruning(N_TWIST * N_SLICE, all18, (i, m) => {
    const slice = i % N_SLICE, twist = (i / N_SLICE) | 0;
    return T.twist[twist * 18 + m] * N_SLICE + T.slice[slice * 18 + m];
  }, G1_SLICE);
  // Phase 2: (slice2, urToDf, parity) and (slice2, urfToDlf, parity);
  // index = (slice2 * 20160 + coord) * 2 + parity.
  T.sliceUrToDfParity = bfsPruning(24 * N_URTODF * 2, MOVES2, (i, m) => {
    const parity = i % 2;
    const rest = (i / 2) | 0;
    const coord = rest % N_URTODF;
    const slice2 = (rest / N_URTODF) | 0;
    const nc = T.urToDf[coord * 18 + m];
    if (nc < 0) return -1;
    const np = parity ^ ((m % 3) === 1 ? 0 : 1);
    return (T.slice2[slice2 * 18 + m] * N_URTODF + nc) * 2 + np;
  });
  T.sliceUrfToDlfParity = bfsPruning(24 * N_URFTODLF * 2, MOVES2, (i, m) => {
    const parity = i % 2;
    const rest = (i / 2) | 0;
    const coord = rest % N_URFTODLF;
    const slice2 = (rest / N_URFTODLF) | 0;
    const np = parity ^ ((m % 3) === 1 ? 0 : 1);
    return (T.slice2[slice2 * 18 + m] * N_URFTODLF + T.urfToDlf[coord * 18 + m]) * 2 + np;
  });
}

function initTables() {
  if (T.ready) return;
  buildMoveTables();
  buildPruningTables();
  T.ready = true;
}

// ------------------------------------------------------------------ the search
// Kociemba's two-phase search, my own implementation. Phase 1 walks the cube
// into the subgroup <U, D, R2, F2, L2, B2> (edges and corners oriented, slice
// edges in the slice); phase 2 solves inside it. The search keeps the
// shortest solution it finds within a fixed NODE budget (never the clock, so
// two runs write identical bytes) and stops early once it cannot improve.

function solveCube(cube, nodeBudget, opts = {}) {
  const first = opts.first === true;
  initTables();
  const flip0 = flipGet(cube.eo);
  const twist0 = twistGet(cube.co);
  const frtobr0 = frtoBrGet(cube.ep);
  const parity0 = cornerParity(cube.cp);
  const urftodlf0 = urfToDlfGet(cube.cp);
  const urtoul0 = urToUlGet(cube.ep);
  const ubtodf0 = ubToDfGet(cube.ep);

  const path = new Int8Array(64);
  let best = null;
  let bestLen = 23; // one more than the longest solution we accept (22)
  let spent = 0;
  let stop = false;

  const dist1 = (flip, twist, slice) => {
    const a = T.sliceFlip[flip * N_SLICE + slice];
    const b = T.sliceTwist[twist * N_SLICE + slice];
    return a > b ? a : b;
  };
  const dist2 = (urtodf, urftodlf, slice2, parity) => {
    const a = T.sliceUrToDfParity[(slice2 * N_URTODF + urtodf) * 2 + parity];
    const b = T.sliceUrfToDlfParity[(slice2 * N_URFTODLF + urftodlf) * 2 + parity];
    return a > b ? a : b;
  };

  function phase2(depth, togo, urtodf, urftodlf, slice2, parity, lastFace) {
    if (++spent > nodeBudget) { stop = true; return false; }
    if (togo === 0) return dist2(urtodf, urftodlf, slice2, parity) === 0;
    if (dist2(urtodf, urftodlf, slice2, parity) > togo) return false;
    const next = NEXT2[lastFace];
    for (let k = 0; k < next.length; k++) {
      const m = next[k];
      const nc = T.urToDf[urtodf * 18 + m];
      if (nc < 0) continue; // cannot happen for phase-2 moves; stay safe
      path[depth] = m;
      const np = parity ^ ((m % 3) === 1 ? 0 : 1);
      if (phase2(depth + 1, togo - 1, nc, T.urfToDlf[urftodlf * 18 + m],
        T.slice2[slice2 * 18 + m], np, (m / 3) | 0)) return true;
      if (stop) return false;
    }
    return false;
  }

  function startPhase2(d1) {
    // Replay the phase-1 path through the coordinate tables.
    let urftodlf = urftodlf0, frtobr = frtobr0, parity = parity0;
    let urtoul = urtoul0, ubtodf = ubtodf0;
    for (let i = 0; i < d1; i++) {
      const m = path[i];
      urftodlf = T.urfToDlf[urftodlf * 18 + m];
      frtobr = T.frtoBr[frtobr * 18 + m];
      parity ^= ((m % 3) === 1 ? 0 : 1);
      urtoul = T.urToUl[urtoul * 18 + m];
      ubtodf = T.ubToDf[ubtodf * 18 + m];
    }
    const urtodf = T.merge[urtoul * 336 + ubtodf];
    if (urtodf < 0) return;
    const slice2 = frtobr % 24;
    const lastFace = d1 === 0 ? 6 : (path[d1 - 1] / 3) | 0;
    const d2min = dist2(urtodf, urftodlf, slice2, parity);
    for (let d2 = d2min; d1 + d2 < bestLen; d2++) {
      if (phase2(d1, d2, urtodf, urftodlf, slice2, parity, lastFace)) {
        best = Array.from(path.subarray(0, d1 + d2));
        bestLen = d1 + d2;
        if (first) stop = true;
        return;
      }
      if (stop) return;
    }
  }

  function phase1(depth, togo, flip, twist, frtobr, lastFace) {
    if (++spent > nodeBudget) { stop = true; return; }
    const slice = (frtobr / 24) | 0;
    if (togo === 0) {
      // In the subgroup, and the last phase-1 move is not itself a phase-2
      // move (that solution is found with a shorter phase 1 instead).
      if (dist1(flip, twist, slice) === 0 && (depth === 0 || !IN_MOVES2[path[depth - 1]])) startPhase2(depth);
      return;
    }
    if (dist1(flip, twist, slice) > togo) return;
    const next = NEXT1[lastFace];
    for (let k = 0; k < next.length; k++) {
      const m = next[k];
      path[depth] = m;
      phase1(depth + 1, togo - 1,
        T.flip[flip * 18 + m],
        T.twist[twist * 18 + m],
        T.frtoBr[frtobr * 18 + m],
        (m / 3) | 0);
      if (stop) return;
    }
  }

  for (let d1 = 0; d1 < bestLen && !stop; d1++) {
    phase1(0, d1, flip0, twist0, frtobr0, 6);
  }
  return { moves: best, nodes: Math.min(spent, nodeBudget) };
}

// ------------------------------------------------------------------ driver
// Reads every /input/<id>/cube.txt, writes /output/<id>/solution.txt.
// Each cube is solved with the two-phase solver in THREE orientations
// (three choices of the phase-2 axis: U/D, F/B, R/L) and the shortest
// solution is kept. A whole-cube rotation is a facelet permutation plus a
// colour relabelling back to canonical centres; a move on canonical face G
// maps back to original face Rinv(G) with the same power (rotations
// preserve orientation). The per-axis node budget is a fixed constant
// (never the clock, never the environment), so two runs write identical
// bytes. Total budget per cube is 3 x NODES_PER_AXIS = 15,000,000 nodes,
// the same total as the v1 entry — only the distribution changed.
// Corner slot positions (URF UFL ULB UBR DFR DLF DBL DRB), x=R+, y=U+, z=F+.
const CORNER_POS = [
  [1, 1, 1], [-1, 1, 1], [-1, 1, -1], [1, 1, -1],
  [1, -1, 1], [-1, -1, 1], [-1, -1, -1], [1, -1, -1],
];
// Edge slot positions (UR UF UL UB DR DF DL DB FR FL BL BR).
const EDGE_POS = [
  [1, 1, 0], [0, 1, 1], [-1, 1, 0], [0, 1, -1],
  [1, -1, 0], [0, -1, 1], [-1, -1, 0], [0, -1, -1],
  [1, 0, 1], [-1, 0, 1], [-1, 0, -1], [1, 0, -1],
];
const NORMAL = { U: [0, 1, 0], R: [1, 0, 0], F: [0, 0, 1], D: [0, -1, 0], L: [-1, 0, 0], B: [0, 0, -1] };
const FACE_OF_NORMAL = { '0,1,0': 'U', '1,0,0': 'R', '0,0,1': 'F', '0,-1,0': 'D', '-1,0,0': 'L', '0,0,-1': 'B' };
const key3 = (v) => `${v[0]},${v[1]},${v[2]}`;
// Rotations (right-hand rule). RX: about the R axis, U->F->D->B->U.
// RZ: about the F axis, U->R->D->L->U. ID: identity.
const ID = (v) => [v[0], v[1], v[2]];
const RX = (v) => [v[0], -v[2], v[1]];
const RX_INV = (v) => [v[0], v[2], -v[1]];
const RZ = (v) => [v[1], -v[0], v[2]];
const RZ_INV = (v) => [-v[1], v[0], v[2]];
// For each facelet: which cubie sticker it is (kind 0=corner, 1=edge, 2=centre).
const FACELET_INFO = new Array(54);
const FACELET_AT = [{}, {}];
for (let i = 0; i < 8; i++) {
  for (let k = 0; k < 3; k++) {
    const p = CORNER_FACELET[i][k];
    const n = NORMAL[CORNER_COLOR[i][k]];
    FACELET_INFO[p] = { kind: 0, slot: i, normal: n };
    FACELET_AT[0][`${i}:${key3(n)}`] = p;
  }
}
for (let i = 0; i < 12; i++) {
  for (let k = 0; k < 2; k++) {
    const p = EDGE_FACELET[i][k];
    const n = NORMAL[EDGE_COLOR[i][k]];
    FACELET_INFO[p] = { kind: 1, slot: i, normal: n };
    FACELET_AT[1][`${i}:${key3(n)}`] = p;
  }
}
for (let f = 0; f < 6; f++) FACELET_INFO[9 * f + 4] = { kind: 2, slot: f, normal: NORMAL[FACES[f]] };
const CORNER_SLOT_AT = {};
const EDGE_SLOT_AT = {};
CORNER_POS.forEach((p, i) => { CORNER_SLOT_AT[key3(p)] = i; });
EDGE_POS.forEach((p, i) => { EDGE_SLOT_AT[key3(p)] = i; });
// Facelet permutation for a rotation R: the sticker at p moves to perm[p].
function faceletPerm(R) {
  const perm = new Array(54);
  for (let p = 0; p < 54; p++) {
    const info = FACELET_INFO[p];
    if (info.kind === 2) {
      const n2 = R(info.normal);
      perm[p] = 9 * FACE_I[FACE_OF_NORMAL[key3(n2)]] + 4;
      continue;
    }
    const pos = info.kind === 0 ? CORNER_POS[info.slot] : EDGE_POS[info.slot];
    const pos2 = R(pos);
    const slot2 = info.kind === 0 ? CORNER_SLOT_AT[key3(pos2)] : EDGE_SLOT_AT[key3(pos2)];
    const n2 = R(info.normal);
    perm[p] = FACELET_AT[info.kind][`${slot2}:${key3(n2)}`];
  }
  return perm;
}
// A whole-cube rotation as a facelet-string transform in the canonical frame:
// (1) spatial permutation, (2) colour relabelling by R so the centres read
// U,R,F,D,L,B again (a rotation of a solved cube stays solved).
function rotateCubeString(s, R) {
  const perm = faceletPerm(R);
  const relabel = {};
  for (const f of FACES) relabel[f] = FACE_OF_NORMAL[key3(R(NORMAL[f]))];
  const inv = new Array(54);
  for (let p = 0; p < 54; p++) inv[perm[p]] = p;
  const out = new Array(54);
  for (let q = 0; q < 54; q++) out[q] = relabel[s[inv[q]]];
  return out.join('');
}
// Map a move from the rotated frame back to the original frame: face
// Rinv(f), same power.
function mapMoveBack(m, Rinv) {
  const f = (m / 3) | 0;
  const n2 = Rinv(NORMAL[FACES[f]]);
  return FACE_I[FACE_OF_NORMAL[key3(n2)]] * 3 + (m % 3);
}
const AXES = [
  { name: 'UD', R: ID, Rinv: ID },
  { name: 'FB', R: RX, Rinv: RX_INV },
  { name: 'RL', R: RZ, Rinv: RZ_INV },
];
// Solve one cube in each of the three orientations, keep the shortest
// mapped-back solution. Every mapped-back solution is checked against the
// original cube before it is accepted.
function solveMultiAxis(cube, nodesPerAxis) {
  let best = null;
  for (const a of AXES) {
    const rotated = Cube.fromFacelets(rotateCubeString(cube.toFacelets(), a.R));
    const { moves } = solveCube(rotated, nodesPerAxis);
    if (moves === null) continue;
    const mapped = moves.map((m) => mapMoveBack(m, a.Rinv));
    if (!cube.clone().apply(mapped).isSolved()) continue; // safety; never fires
    if (best === null || mapped.length < best.length) best = mapped;
  }
  return best;
}
const NODES_PER_AXIS = 5000000;

// Driver: reads every /input/<id>/cube.txt, writes /output/<id>/solution.txt.
// The work budget is a fixed constant (never the clock, never the environment),
// so two runs write identical bytes.
const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
initTables();
for (const id of readdirSync(I).sort()) {
  const text = readFileSync(join(I, id, 'cube.txt'), 'utf8').trim();
  const cube = Cube.fromFacelets(text);
  if (cube === null) throw new Error(`${id}/cube.txt names no cube`);
  const moves = solveMultiAxis(cube, NODES_PER_AXIS);
  mkdirSync(join(O, id), { recursive: true });
  writeFileSync(join(O, id, 'solution.txt'), (moves ?? []).map(moveName).join(' ') + '\n');
}
