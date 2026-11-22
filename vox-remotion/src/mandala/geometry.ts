// Path builders. All shapes are centred on (0, 0) in a 1080-unit design space; one motif is built once and rotated.
import {getLength, getPointAtLength, serializeInstructions, translatePath} from '@remotion/paths';
import {makeCircle, makePolygon, makeStar} from '@remotion/shapes';

type ShapeInfo = ReturnType<typeof makeCircle>;
type Instruction = ShapeInfo['instructions'][number];
type Cubic = Extract<Instruction, {type: 'C'}>;

/**
 * makeStar with edgeRoundness starts its path at the end of the rounded top tip instead of on the tip.
 * The top tip is the last cubic of the path and is mirror-symmetric, so split it at t = 0.5 (de Casteljau;
 * its midpoint lies on the vertical axis) and start the path there. Shapes that already start on the axis
 * (circles, polygons, sharp stars) pass through unchanged.
 */
const startOnAxis = (ins: Instruction[], cx: number): Instruction[] => {
  const first = ins[0];
  if (first.type !== 'M' || Math.abs(first.x - cx) < 0.01) return ins;
  const lastIdx = ins.map((i) => i.type).lastIndexOf('C');
  const last = ins[lastIdx] as Cubic;
  const prev = ins[lastIdx - 1] as {x: number; y: number};
  const lerp = (a: [number, number], b: [number, number]): [number, number] => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const p0: [number, number] = [prev.x, prev.y];
  const p1: [number, number] = [last.cp1x, last.cp1y];
  const p2: [number, number] = [last.cp2x, last.cp2y];
  const p3: [number, number] = [last.x, last.y];
  const a = lerp(p0, p1), b = lerp(p1, p2), c = lerp(p2, p3);
  const d = lerp(a, b), e = lerp(b, c);
  const m = lerp(d, e);
  const firstHalf: Cubic = {type: 'C', cp1x: a[0], cp1y: a[1], cp2x: d[0], cp2y: d[1], x: m[0], y: m[1]};
  const secondHalf: Cubic = {type: 'C', cp1x: e[0], cp1y: e[1], cp2x: c[0], cp2y: c[1], x: p3[0], y: p3[1]};
  const middle = ins.slice(1, lastIdx);
  const tail = ins.slice(lastIdx + 1); // the Z
  return [{type: 'M', x: m[0], y: m[1]}, secondHalf, ...middle, firstHalf, ...tail];
};

/**
 * The make* functions return a path moved to its bounding box; their `instructions` are still laid out
 * around `transformOrigin`, so serialising those and shifting by the origin gives a path centred on 0,0
 * that starts at the top (12 o'clock) and runs clockwise. MirrorDrawn relies on that start point, so it is
 * checked here rather than trusted.
 */
const centred = (info: ShapeInfo): string => {
  const [cx, cy] = info.transformOrigin.split(' ').map(Number);
  const d = translatePath(serializeInstructions(startOnAxis(info.instructions, cx)), -cx, -cy);
  const start = getPointAtLength(d, 0);
  if (!start || Math.abs(start.x) > 0.01 || start.y >= 0) throw new Error(`Mandala path does not start at 12 o'clock: ${d.slice(0, 60)}`);
  return d;
};

export const circlePath = (radius: number): string => centred(makeCircle({radius}));
export const polygonPath = (points: number, radius: number): string => centred(makePolygon({points, radius}));
export const starPath = (points: number, innerRadius: number, outerRadius: number, edgeRoundness: number | null = null): string =>
  centred(makeStar({points, innerRadius, outerRadius, edgeRoundness}));

const f = (n: number) => (Math.abs(n) < 1e-9 ? '0' : n.toFixed(3));
type Pt = [number, number];
const pt = (p: Pt) => `${f(p[0])} ${f(p[1])}`;
const mirror = (p: Pt): Pt => [-p[0], p[1]];

/**
 * A symmetric petal pointing up (towards -y). Its two base corners sit exactly on the circle of radius r0
 * (half-width bw), so the supporting circle's stroke closes the base; the tip is at r1.
 * c1 / c2 are the right side's bezier controls as [x * bw, fraction of the height above r0].
 * `right` / `left` run tip to base (drawn together so the petal reads as a petal from the first frames),
 * `outline` is the same curve as one open path, `full` the closed shape for fills, closed along the circle
 * (a cubic arc) instead of a straight chord. Every petal keeps the same command structure,
 * so interpolatePath between two petals is a clean point-for-point blend.
 */
export type PetalSpec = {r0: number; r1: number; bw: number; c1: Pt; c2: Pt};
export type Petal = {right: string; left: string; outline: string; full: string};

export const petal = ({r0, r1, bw, c1, c2}: PetalSpec): Petal => {
  const h = r1 - r0;
  const alpha = Math.asin(bw / r0);
  const baseY = -r0 * Math.cos(alpha);
  const P0: Pt = [bw, baseY];
  const C1: Pt = [bw * c1[0], -(r0 + h * c1[1])];
  const C2: Pt = [bw * c2[0], -(r0 + h * c2[1])];
  const T: Pt = [0, -r1];
  // Arc from the left corner back to the right corner along the circle (cubic approximation).
  const k = (4 / 3) * Math.tan(alpha / 2) * r0;
  const A1: Pt = [-bw + k * Math.cos(alpha), baseY - k * Math.sin(alpha)];
  const A2: Pt = [bw - k * Math.cos(alpha), baseY - k * Math.sin(alpha)];
  const sides = `M ${pt(P0)} C ${pt(C1)} ${pt(C2)} ${pt(T)} C ${pt(mirror(C2))} ${pt(mirror(C1))} ${pt(mirror(P0))}`;
  return {
    right: `M ${pt(T)} C ${pt(C2)} ${pt(C1)} ${pt(P0)}`,
    left: `M ${pt(T)} C ${pt(mirror(C2))} ${pt(mirror(C1))} ${pt(mirror(P0))}`,
    outline: sides,
    full: `${sides} C ${pt(A1)} ${pt(A2)} ${pt(P0)} Z`,
  };
};

/** Lotus petal: full belly, pointed tip. */
export const lotus = (r0: number, r1: number, bw: number): Petal => petal({r0, r1, bw, c1: [1.45, 0.42], c2: [0.22, 0.68]});
/** Narrow leaf with gently concave sides. */
export const ray = (r0: number, r1: number, bw: number): Petal => petal({r0, r1, bw, c1: [0.62, 0.34], c2: [0.22, 0.7]});
/** Radiant sun ray: wide base, deeply concave flanks, fine tip. */
export const sunRay = (r0: number, r1: number, bw: number): Petal => petal({r0, r1, bw, c1: [0.35, 0.3], c2: [0.12, 0.75]});

// Lengths are asked for every frame; cache them by path string.
const lengthCache = new Map<string, number>();
export const lengthOf = (d: string): number => {
  let l = lengthCache.get(d);
  if (l === undefined) {
    l = getLength(d);
    lengthCache.set(d, l);
  }
  return l;
};

/** The pen tip of a path drawn to `progress` (for the little spark that leads each stroke). */
export const tipOf = (d: string, progress: number): {x: number; y: number} | null => getPointAtLength(d, lengthOf(d) * progress);

/** Point on a circle of radius r at angle deg, 0 = 12 o'clock, clockwise. */
export const polar = (r: number, deg: number): {x: number; y: number} => {
  const a = (deg * Math.PI) / 180;
  return {x: r * Math.sin(a), y: -r * Math.cos(a)};
};
