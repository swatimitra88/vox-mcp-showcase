import React, {useId} from 'react';
import {AbsoluteFill} from 'remotion';
import {SERIF_FONT} from '../../fonts';
import type {BoardCue, TreeCue} from '../../overlays';
import type {Theme} from '../../types';
import {
  Backdrop,
  BoardTitle,
  Footnote,
  OVERLAY,
  SHADOW,
  SquareTile,
  boardTitleLayout,
  footnoteTop,
  life,
  longestWord,
  ramp,
  rowY,
  rowsBelowTitle,
  tileLabelHeight,
  tileScale,
  useOverlayFrame,
} from './shared';

type P<C> = {cue: C; theme: Theme};
type Pt = [number, number];
type Rect = {l: number; t: number; r: number; b: number};

/** SVG path along `pts`, drawn to fraction p of its total length. */
const partialPath = (pts: Pt[], p: number): string => {
  const segs = pts.slice(1).map((q, j) => Math.hypot(q[0] - pts[j][0], q[1] - pts[j][1]));
  let rem = segs.reduce((s, v) => s + v, 0) * p;
  let d = `M${pts[0][0]},${pts[0][1]}`;
  for (let j = 1; j < pts.length && rem > 0; j++) {
    const len = segs[j - 1];
    const f = len > 0 ? Math.min(1, rem / len) : 1;
    d += ` L${pts[j - 1][0] + (pts[j][0] - pts[j - 1][0]) * f},${pts[j - 1][1] + (pts[j][1] - pts[j - 1][1]) * f}`;
    rem -= len;
  }
  return d;
};

/** Column x for col 0..1, inset so the widest label at either edge stays inside the frame. */
const columnX = (W: number, mx: number, widestLabel: number) => {
  const padX = Math.min(W * 0.15, Math.max(W * 0.078, mx * 0.5 + widestLabel / 2));
  return (c: number) => padX + c * (W - 2 * padX);
};

/* ---------------------------------------------------------------- FamilyTree */
export const FamilyTree: React.FC<P<TreeCue>> = ({cue, theme}) => {
  const {t, W, H, u, mx, my, portrait} = useOverlayFrame();
  const accent = cue.accent ?? theme.accent;
  const ink = theme.captionColor;
  const o = life(t, cue.durationInSeconds);
  const nodes = cue.nodes ?? [];
  // Every node, then the callout (+0.8s), must be up with ~1s to read before the cue fades out.
  const step = Math.max(0.05, Math.min(cue.revealEverySec ?? 0.3, (cue.durationInSeconds - 0.4 - 0.8 - 1.0) / Math.max(1, nodes.length)));
  const titleBottom = boardTitleLayout(cue.title, cue.subtitle, W, u, mx, my).bottom;
  const layout = (ts: number) => {
    const sizeOf = (s?: string) => (s === 'lg' ? 176 : s === 'sm' ? 98 : 116) * ts;
    const labelWOf = (s: number) => Math.max(s * 1.9, 220 * ts);
    const maxSize = nodes.reduce((m, n) => Math.max(m, sizeOf(n.size)), sizeOf('md'));
    // default rows step down when a long title or a subtitle would otherwise meet the first row's tiles
    const rows = cue.rowsY ?? rowsBelowTitle(portrait ? [0.25, 0.48, 0.71] : [0.25, 0.53, 0.77], (titleBottom + 20 * ts + maxSize / 2) / H);
    const X = columnX(W, mx, labelWOf(maxSize));
    const placed = nodes.map((n, i) => {
      const s = sizeOf(n.size);
      const labelW = labelWOf(s);
      return {...n, i, x: X(n.col), y: rowY(rows, n.row, H), s, labelW, labelH: tileLabelHeight(ts, n.name, n.dates, n.size === 'lg', labelW)};
    });
    // Room between each row's lowest label and the next row's highest square, for an elbow line and its label.
    const byRow = new Map<number, typeof placed>();
    placed.forEach((n) => byRow.set(n.row, [...(byRow.get(n.row) ?? []), n]));
    const order = [...byRow.keys()].sort((a, b) => a - b);
    let clearance = Infinity;
    for (let r = 1; r < order.length; r++) {
      const upper = Math.max(...byRow.get(order[r - 1])!.map((n) => n.y + n.s / 2 + n.labelH));
      const lower = Math.min(...byRow.get(order[r])!.map((n) => n.y - n.s / 2));
      clearance = Math.min(clearance, lower - upper);
    }
    return {ts, sizeOf, labelWOf, placed, clearance};
  };
  // Shrink the tiles until rows have room for their connectors (a compressed layout under a long
  // title used to run the elbow line and its label through the upper node's dates).
  const base = tileScale(W, H);
  let fit = layout(base);
  for (const f of [0.9, 0.8, 0.7, 0.6]) {
    if (fit.clearance >= 64 * fit.ts) break;
    fit = layout(base * f);
  }
  const {ts, placed} = fit;
  const at = (i: number) => 0.4 + i * step;
  const vis = (i: number) => ramp(t, at(i), at(i) + 0.35);

  type Placed = (typeof placed)[number];
  const byId = new Map<string, Placed>(placed.map((n) => [n.id, n]));
  const gap = 8 * ts;
  // where a line leaves a node going down (under its label) or arrives going up (above its square)
  const below = (n: Placed) => n.y + n.s / 2 + n.labelH + gap;
  const above = (n: Placed) => n.y - n.s / 2 - gap;
  // elbow: out of the upper node under its label, across at the midpoint, into the lower one
  const elbowPts = (a: Placed, b: Placed): Pt[] => {
    const aUp = a.y < b.y;
    const ya = aUp ? below(a) : above(a);
    const yb = aUp ? above(b) : below(b);
    const mid = (ya + yb) / 2;
    return [[a.x, ya], [a.x, mid], [b.x, mid], [b.x, yb]];
  };
  // a queen on a lower row hangs from under her king's label
  const queenDownPts = (k: Placed, q: Placed): Pt[] => {
    const y1 = below(k) - gap / 2;
    const y2 = above(q);
    const ym = (y1 + y2) / 2;
    return Math.abs(k.x - q.x) < 1 ? [[k.x, y1], [k.x, y2]] : [[k.x, y1], [k.x, ym], [q.x, ym], [q.x, y2]];
  };
  // The lines between rows (child buses and their stems), as obstacles a same-row lane and its label keep off.
  const crossSegs: [Pt, Pt][] = [
    ...(cue.edges ?? []).flatMap((e) => {
      const a = byId.get(e.from);
      const b = byId.get(e.to);
      return a && b && a.row !== b.row ? [elbowPts(a, b)] : [];
    }),
    ...placed.flatMap((q) => {
      const k = q.queenOf ? byId.get(q.queenOf) : undefined;
      return k && q.row > k.row ? [queenDownPts(k, q)] : [];
    }),
  ].flatMap((pts) => pts.slice(1).map((q, j): [Pt, Pt] => [pts[j], q]));
  // each tile's square and (estimated) label block; the empty corners beside a square whose label is
  // wider than it stay usable
  const tileParts = placed.map((m) => {
    const big = m.size === 'lg';
    const textW = Math.max(m.name.length * (big ? 38 * 0.8 : 30 * 0.55) * ts, (m.dates?.length ?? 0) * (big ? 28 : 23) * 0.52 * ts);
    const half = Math.max(m.s, Math.min(m.labelW, textW)) / 2;
    const square: Rect = {l: m.x - m.s / 2, t: m.y - m.s / 2, r: m.x + m.s / 2, b: m.y + m.s / 2};
    const label: Rect = {l: m.x - half, t: m.y + m.s / 2, r: m.x + half, b: m.y + m.s / 2 + m.labelH};
    return {m, square, label};
  });

  /** A line between two nodes on one row: straight square to square when nothing stands between them.
   *  Otherwise a straight line would run behind every tile in between and read as joining them, so it
   *  steps out beside each end's label, drops below the row's labels and runs under them. */
  const sameRowGeo = (a: Placed, b: Placed): {pts: Pt[]; laneY?: number; lo?: number; hi?: number} => {
    const dir = b.x >= a.x ? 1 : -1;
    const lo = Math.min(a.x, b.x);
    const hi = Math.max(a.x, b.x);
    const between = placed.filter((n) => n !== a && n !== b && n.row === a.row && n.x > lo + 1 && n.x < hi - 1);
    if (!between.length) return {pts: [[a.x + (dir * a.s) / 2, a.y], [b.x - (dir * b.s) / 2, b.y]]};
    const span = [a, b, ...between];
    const lowest = Math.max(...span.map(below));
    const nextTop = Math.min(H - my, ...placed.filter((n) => n.y > a.y + 1).map(above));
    const nearest = (n: Placed) => between.reduce((m, c) => (Math.abs(c.x - n.x) < Math.abs(m.x - n.x) ? c : m));
    // beside the end's label block when there is room, never past half-way to the neighbouring tile
    const off = (n: Placed) => Math.max(n.s / 2 + 12 * ts, Math.min(n.labelW / 2 + 12 * ts, Math.abs(nearest(n).x - n.x) / 2));
    const xa = a.x + dir * off(a);
    const xb = b.x - dir * off(b);
    // Just under the row's labels, and never running along (within ~20px of) a child bus it passes over,
    // nor level with the top of a child stem it passes over (a stem starting on the lane reads as hanging
    // from it, as a couple's children do): the stem must show ~8px above the lane, so it plainly crosses it.
    // The first height, top down, clear of both; else the one that best balances the two.
    const bottom = Math.max(lowest, nextTop - 10 * ts);
    const clear = (20 * Math.min(W, H)) / 1080; // ~20px on a 1080p frame, however small the tiles
    const stub = clear * 0.4;
    const [l0, l1] = [Math.min(xa, xb), Math.max(xa, xb)];
    const buses = crossSegs
      .filter(([p, q]) => Math.abs(p[1] - q[1]) < 0.5 && Math.abs(p[0] - q[0]) >= 0.5 && Math.max(p[0], q[0]) > l0 && Math.min(p[0], q[0]) < l1)
      .map(([p]) => p[1]);
    const stemTops = crossSegs
      .filter(([p, q]) => Math.abs(p[0] - q[0]) < 0.5 && Math.abs(p[1] - q[1]) >= 0.5 && p[0] > l0 && p[0] < l1)
      .map(([p, q]) => Math.min(p[1], q[1]));
    const score = (y: number) => Math.min(Infinity, ...buses.map((by) => Math.abs(by - y) / clear), ...stemTops.map((sy) => Math.abs(sy - y) / stub));
    let best = {y: lowest + 4 * ts, s: -Infinity};
    for (let y = best.y; y <= bottom; y += 1) {
      const s = score(y);
      if (s > best.s) best = {y, s};
      if (s >= 1) break;
    }
    const laneY = Math.min(best.y, bottom);
    return {pts: [[a.x + (dir * a.s) / 2, a.y], [xa, a.y], [xa, laneY], [xb, laneY], [xb, b.y], [b.x - (dir * b.s) / 2, b.y]], laneY, lo: Math.min(xa, xb), hi: Math.max(xa, xb)};
  };

  /** Where a routed lane's label goes: just above the lane, else on it (the lane breaks around it), in a
   *  stretch free of tiles, labels and lines between rows, as near the middle as it can be. */
  const laneLabelAt = (laneY: number, lo: number, hi: number, text: string, mid: number): {at: Pt; gap?: Rect} => {
    const w = text.length * 24 * ts * 0.5 + 16 * ts;
    const obstacles: Rect[] = [
      ...tileParts.flatMap((p) => [p.square, p.label]),
      ...crossSegs.map(([p, q]) => ({l: Math.min(p[0], q[0]) - 6 * ts, t: Math.min(p[1], q[1]) - 6 * ts, r: Math.max(p[0], q[0]) + 6 * ts, b: Math.max(p[1], q[1]) + 6 * ts})),
    ];
    // on the lane: set a little low, so it keeps some air under the labels just above the lane
    const inline = laneY + 10 * ts;
    const place = (at: Pt) => (at[1] === inline ? {at, gap: {l: at[0] - w / 2, t: laneY - 12 * ts, r: at[0] + w / 2, b: laneY + 12 * ts}} : {at});
    // when no stretch is wide enough, on the lane in the widest one (a line through it beats text on text)
    let widest: {at: Pt; room: number} = {at: [Math.min(hi - w / 2, Math.max(lo + w / 2, mid)), inline], room: -Infinity};
    for (const baseline of [laneY - 8 * ts, inline]) {
      const top = baseline - 18 * ts;
      const bot = baseline + 5 * ts;
      const blocked = obstacles.filter((r) => r.b > top && r.t < bot).sort((m, n) => m.l - n.l);
      const free: [number, number][] = [];
      let x = lo;
      for (const r of blocked) {
        if (Math.min(r.l, hi) > x) free.push([x, Math.min(r.l, hi)]);
        x = Math.max(x, r.r);
      }
      if (x < hi) free.push([x, hi]);
      const fits = free.filter(([l, r]) => r - l >= w).map(([l, r]): Pt => [Math.min(r - w / 2, Math.max(l + w / 2, mid)), baseline]);
      if (fits.length) return place(fits.reduce((m, p) => (Math.abs(p[0] - mid) < Math.abs(m[0] - mid) ? p : m)));
      if (baseline === inline) for (const [l, r] of free) if (r - l > widest.room + 1) widest = {at: [(l + r) / 2, baseline], room: r - l};
    }
    return place(widest.at);
  };

  // edge geometry (also used to keep the callout off the lines)
  const edgeGeo = (cue.edges ?? []).flatMap((e, k) => {
    const a = byId.get(e.from);
    const b = byId.get(e.to);
    if (!a || !b) return [];
    let pts: Pt[];
    let lx: number;
    let ly: number;
    let anchor: 'middle' | 'start' = 'middle';
    let gapRect: Rect | undefined;
    if (a.row === b.row) {
      const g = sameRowGeo(a, b);
      pts = g.pts;
      lx = (a.x + b.x) / 2;
      ly = a.y - 18 * ts;
      // routed under the row: the label goes beside its lane, off the labels and the child lines
      if (g.laneY !== undefined && e.label) {
        const spot = laneLabelAt(g.laneY, g.lo!, g.hi!, e.label, lx);
        [lx, ly] = spot.at;
        gapRect = spot.gap;
      }
    } else {
      pts = elbowPts(a, b);
      const mid = pts[1][1];
      if (Math.abs(a.x - b.x) < 1) {
        lx = a.x + 12 * ts;
        ly = mid;
        anchor = 'start';
      } else {
        lx = (a.x + b.x) / 2;
        ly = mid - 14 * ts;
      }
    }
    return [{e, k, pts, lx, ly, anchor, gapRect, start: Math.max(at(a.i), at(b.i))}];
  });

  const maskBase = `treeLane${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const edges = edgeGeo.map(({e, k, pts, lx, ly, anchor, gapRect, start}) => {
    const p = ramp(t, start, start + 0.4);
    if (p <= 0) return null;
    return (
      <g key={k}>
        {gapRect && (
          // the lane breaks around a label set on it
          <mask id={`${maskBase}-${k}`} maskUnits="userSpaceOnUse" x={0} y={0} width={W} height={H}>
            <rect x={0} y={0} width={W} height={H} fill="white" />
            <rect x={gapRect.l} y={gapRect.t} width={gapRect.r - gapRect.l} height={gapRect.b - gapRect.t} fill="black" />
          </mask>
        )}
        <path
          mask={gapRect ? `url(#${maskBase}-${k})` : undefined}
          d={partialPath(pts, p)}
          fill="none"
          stroke={e.dashed ? 'rgba(210,200,180,0.6)' : accent}
          strokeWidth={(e.dashed ? 3 : 4) * ts}
          strokeDasharray={e.dashed ? `${14 * ts} ${10 * ts}` : undefined}
        />
        {e.label && (
          <text x={lx} y={ly} textAnchor={anchor} fill={OVERLAY.mutedInk} fontSize={24 * ts} fontFamily={SERIF_FONT} fontStyle="italic" opacity={ramp(t, start + 0.32, start + 0.5)} style={{textShadow: SHADOW}}>
            {e.label}
          </text>
        )}
      </g>
    );
  });

  // queens hang under their king: a thin line from under the king's label to the queen's square
  const queenGeo = placed.flatMap((q) => {
    const k = q.queenOf ? byId.get(q.queenOf) : undefined;
    if (!k) return [];
    let pts: Pt[];
    if (q.row === k.row) {
      // Beside him: a marriage line between the squares (under the row if anyone stands between them).
      pts = sameRowGeo(k, q).pts;
    } else if (q.row < k.row) {
      // Above him: a straight line between the squares, never up through his label.
      const dir = q.x >= k.x ? 1 : -1;
      pts = [[k.x + (dir * k.s) / 2, k.y], [q.x - (dir * q.s) / 2, q.y]];
    } else {
      pts = queenDownPts(k, q);
    }
    return [{q, pts}];
  });
  const queenLines = queenGeo.map(({q, pts}) => {
    const p = vis(q.i);
    if (p <= 0) return null;
    return <path key={`q${q.id}`} d={partialPath(pts, 1)} fill="none" stroke={accent} strokeOpacity={0.7 * p} strokeWidth={2 * ts} />;
  });

  const callout = (() => {
    const c = cue.callout;
    const n = c ? byId.get(c.nodeId) : undefined;
    if (!c || !n) return null;
    const p = ramp(t, at(nodes.length) + 0.3, at(nodes.length) + 0.8);
    // Area obstacles: every tile (square + estimated label block), the title band, the footnote.
    const areas: Rect[] = [];
    const tiles: Rect[] = tileParts.flatMap((p) => [p.square, p.label]);
    if (titleBottom > 0) areas.push({l: 0, t: 0, r: W, b: titleBottom + 18 * ts}); // breathing room under the subtitle
    const footTop = footnoteTop(cue.footnote, W, H, u, mx, my);
    if (footTop < H) areas.push({l: 0, t: footTop - 8 * ts, r: W, b: H});
    // Lines (edges and queen lines) and edge labels: thin, so each one crossed costs a fixed penalty.
    const lines: Pt[][] = [...edgeGeo.map((g) => g.pts), ...queenGeo.map((g) => g.pts)];
    const labels: Rect[] = edgeGeo.flatMap((g) => {
      if (!g.e.label) return [];
      const lw = g.e.label.length * 24 * ts * 0.5;
      const l = g.anchor === 'start' ? g.lx : g.lx - lw / 2;
      return [{l: l - 6 * ts, t: g.ly - 24 * ts, r: l + lw + 6 * ts, b: g.ly + 8 * ts}];
    });
    const overlap = (a: Rect, b: Rect) => Math.max(0, Math.min(a.r, b.r) - Math.max(a.l, b.l)) * Math.max(0, Math.min(a.b, b.b) - Math.max(a.t, b.t));
    // Liang-Barsky: does segment a-b pass through rect r?
    const segHits = (a: Pt, b: Pt, r: Rect) => {
      const dx = b[0] - a[0];
      const dy = b[1] - a[1];
      let t0 = 0;
      let t1 = 1;
      const clip = (pp: number, q: number) => {
        if (pp === 0) return q >= 0;
        const v = q / pp;
        if (pp < 0) {
          if (v > t1) return false;
          t0 = Math.max(t0, v);
        } else {
          if (v < t0) return false;
          t1 = Math.min(t1, v);
        }
        return true;
      };
      return clip(-dx, a[0] - r.l) && clip(dx, r.r - a[0]) && clip(-dy, a[1] - r.t) && clip(dy, r.b - a[1]) && t0 <= t1;
    };
    const lineHits = (pts: Pt[], r: Rect) => pts.slice(1).some((q, j) => segHits(pts[j], q, r));
    // Width estimate errs wide (Source Serif runs ~0.55-0.6 em/char), so a callout never wraps early.
    const lineCount = (w: number, len: number, sz: number) => (len ? Math.max(1, Math.ceil((len * sz * 0.5 * 1.18) / w - 0.02)) : 0);
    const metrics = (k: number) => {
      // floored on the frame's type scale, so a tree shrunk to fit does not take its callout below legibility
      const textSize = Math.max(44 * ts, 36 * u) * k;
      const subSize = Math.max(28 * ts, 24 * u) * k;
      const fullW = 1.18 * Math.max(c.text.length * textSize * 0.5, (c.sub?.length ?? 0) * subSize * 0.48);
      // never narrower than the longest word (Source Serif bold runs up to ~0.6 em/char)
      const minW = Math.max(60 * ts, longestWord(c.text).length * textSize * 0.6, longestWord(c.sub ?? '').length * subSize * 0.6);
      const size = (room: number) => {
        const w = Math.min(fullW, Math.max(minW, room));
        const textLines = lineCount(w, c.text.length, textSize);
        const subLines = lineCount(w, c.sub?.length ?? 0, subSize * 0.96);
        return {w, h: textLines * textSize * 1.15 + subLines * subSize * 1.25};
      };
      return {k, textSize, subSize, fullW, size};
    };
    const full = metrics(1);
    const fullArea = full.fullW * full.size(full.fullW).h;
    type Spot = {rect: Rect; align: 'left' | 'right' | 'center'; dx: number; m: ReturnType<typeof metrics>};
    // Candidate spots, in order of preference: beside the square at several heights and distances,
    // then above / below it (centred, or flush with either side of the square).
    const spotsFor = (m: ReturnType<typeof metrics>): Spot[] => {
      const out: Spot[] = [];
      const near = n.s / 2 + 24 * ts;
      // room up to the frame edge, or only up to the next tile on the node's row (the callout then wraps)
      const rowTiles = tileParts
        .filter((p) => p.m !== n)
        .flatMap((p) => [p.square, p.label])
        .filter((tl) => tl.b > n.y - n.s / 2 && tl.t < n.y + n.s / 2);
      const beside = (side: 1 | -1, off: number, top: (h: number) => number, toNeighbour = false) => {
        let room = side > 0 ? W - mx - (n.x + off) : n.x - off - mx;
        if (toNeighbour) {
          for (const tl of rowTiles) {
            const gapTo = side > 0 ? tl.l - (n.x + off) : n.x - off - tl.r;
            if (gapTo > 0) room = Math.min(room, gapTo - 16 * ts);
          }
        }
        const {w, h} = m.size(room);
        const l = side > 0 ? n.x + off : n.x - off - w;
        out.push({rect: {l, t: top(h), r: l + w, b: top(h) + h}, align: side > 0 ? 'left' : 'right', dx: side > 0 ? -12 : 12, m});
      };
      const vertical = (isAbove: boolean, extra: number, anchor: 'center' | 'left' | 'right') => {
        const {w, h} = m.size(W - 2 * mx);
        const want = anchor === 'center' ? n.x - w / 2 : anchor === 'left' ? n.x - n.s / 2 : n.x + n.s / 2 - w;
        const l = Math.min(W - mx - w, Math.max(mx, want));
        const tp = isAbove ? n.y - n.s / 2 - 12 * ts - extra - h : n.y + n.s / 2 + n.labelH + 12 * ts + extra;
        out.push({rect: {l, t: tp, r: l + w, b: tp + h}, align: anchor, dx: 0, m});
      };
      const tops: ((h: number) => number)[] = [
        () => n.y - 40 * ts,
        () => n.y + 14 * ts,
        (h) => n.y - 10 * ts - h,
        (h) => n.y - h / 2,
        (h) => n.y - n.s / 2 - h,
        () => n.y + n.s / 2,
      ];
      // the original six first, so placements that were already clear stay where they were
      tops.slice(0, 3).forEach((top) => ([1, -1] as const).forEach((side) => beside(side, near, top)));
      vertical(true, 0, 'center');
      vertical(false, 0, 'center');
      tops.slice(3).forEach((top) => ([1, -1] as const).forEach((side) => beside(side, near, top)));
      for (const off of [near + n.s * 0.5, near + n.s]) tops.forEach((top) => ([1, -1] as const).forEach((side) => beside(side, off, top)));
      tops.forEach((top) => ([1, -1] as const).forEach((side) => beside(side, near, top, true)));
      for (const extra of [0, 36 * ts, 80 * ts]) {
        for (const anchor of ['center', 'left', 'right'] as const) {
          vertical(true, extra, anchor);
          vertical(false, extra, anchor);
        }
      }
      return out;
    };
    const frameBox: Rect = {l: mx * 0.5, t: H * 0.04, r: W - mx * 0.5, b: H * 0.96};
    // Every hard conflict (a crossed line, a covered edge label, a covered tile) costs more than the
    // full callout area, so a farther spot or smaller text always wins over a crossing.
    const score = (sp: Spot, idx: number) => {
      const r = sp.rect;
      const area = (r.r - r.l) * (r.b - r.t);
      const outside = area - overlap(r, frameBox);
      // wrapped into a narrower column: worse than smaller text, never as bad as a crossing
      const cramped = (Math.max(0, sp.m.fullW - (r.r - r.l)) / sp.m.fullW) * 1.2 * fullArea;
      const pad = 6 * ts;
      const padded: Rect = {l: r.l - pad, t: r.t - pad, r: r.r + pad, b: r.b + pad};
      let hard = 0;
      for (const pts of lines) if (lineHits(pts, padded)) hard++;
      for (const lb of labels) if (overlap(padded, lb) > 0) hard++;
      let soft = 0;
      for (const tl of tiles) {
        soft += overlap(r, tl);
        if (overlap(padded, tl) > 0) hard++;
      }
      for (const ar of areas) {
        soft += overlap(r, ar);
        if (overlap(padded, ar) > 0) hard++;
      }
      return soft + outside * 4 + cramped + hard * 1.5 * fullArea + (1 - sp.m.k) * 0.8 * fullArea + idx * 0.5;
    };
    let best: Spot | undefined;
    let bestScore = Infinity;
    for (const k of [1, 0.85, 0.72]) {
      spotsFor(metrics(k)).forEach((sp, idx) => {
        const sc = score(sp, idx);
        if (sc < bestScore) {
          best = sp;
          bestScore = sc;
        }
      });
    }
    if (!best) return null;
    const {rect, align, dx, m} = best;
    const {textSize, subSize} = m;
    return (
      <div
        style={{
          position: 'absolute',
          left: rect.l,
          top: rect.t,
          width: rect.r - rect.l,
          textAlign: align,
          opacity: p,
          transform: `translateX(${(1 - p) * dx * ts}px)`,
        }}
      >
        <div style={{fontFamily: SERIF_FONT, fontWeight: 700, fontSize: textSize, lineHeight: 1.15, color: ink, textShadow: SHADOW}}>{c.text}</div>
        {c.sub && <div style={{fontFamily: SERIF_FONT, fontSize: subSize, lineHeight: 1.25, color: ink, textShadow: SHADOW}}>{c.sub}</div>}
      </div>
    );
  })();

  return (
    <AbsoluteFill style={{pointerEvents: 'none', opacity: o}}>
      <Backdrop image={cue.background} />
      <BoardTitle text={cue.title} sub={cue.subtitle} o={ramp(t, 0, 0.4)} accent={accent} />
      <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} style={{position: 'absolute', inset: 0}}>
        {edges}
        {queenLines}
      </svg>
      {placed.map((n) => (
        <SquareTile
          key={`${n.id}-${n.i}`}
          x={n.x}
          y={n.y}
          size={n.s}
          labelW={n.labelW}
          ts={ts}
          o={vis(n.i)}
          accent={accent}
          ink={ink}
          image={n.image}
          initials={n.initials}
          name={n.name}
          sub={n.dates}
          big={n.size === 'lg'}
          highlight={n.highlight}
        />
      ))}
      {callout}
      <Footnote text={cue.footnote} />
    </AbsoluteFill>
  );
};

/* ---------------------------------------------------------------- Board (evidence board) */
export const Board: React.FC<P<BoardCue>> = ({cue, theme}) => {
  const {t, W, H, u, mx, my, portrait} = useOverlayFrame();
  const accent = cue.accent ?? theme.accent;
  const o = life(t, cue.durationInSeconds);
  const squares = cue.squares ?? [];
  const titleBottom = boardTitleLayout(cue.title, undefined, W, u, mx, my).bottom;
  const footTop = footnoteTop(cue.footnote, W, H, u, mx, my);
  // Squares without x or col are laid out as a centred grid, in order (rows of 4 / 3 square / 2 portrait,
  // more per row when the rows would not otherwise fit between the title and the footnote).
  const auto = squares.map((s, i) => ({s, i})).filter(({s}) => s.x === undefined && s.col === undefined);
  const defaultPerRow = Math.max(1, Math.min(auto.length, portrait ? 2 : W / H < 1.3 ? 3 : 4));
  const layout = (ts: number, perRowWanted: number) => {
    const sizeOf = (s: (typeof squares)[number]) => (s.emphasis ? 200 : s.dotted ? 150 : 156) * ts;
    const labelWOf = (s: number) => Math.max(s * 1.6, 230 * ts);
    const maxSize = squares.reduce((m, s) => Math.max(m, sizeOf(s)), 156 * ts);
    const widest = labelWOf(maxSize);
    const X = columnX(W, mx, widest);
    const perRow = Math.max(1, Math.min(auto.length, perRowWanted));
    const spacing = perRow > 1 ? 1 / (perRow - 1) : 0;
    // neighbouring grid columns must leave the widest label its own width
    const wide = perRow < 2 || X(spacing) - X(0) >= widest + 12 * ts;
    const autoPos = new Map<number, {col: number; row: number}>();
    auto.forEach(({i}, k) => {
      const row = Math.floor(k / perRow);
      const inRow = Math.min(perRow, auto.length - row * perRow);
      autoPos.set(i, {row, col: 0.5 + ((k % perRow) - (inRow - 1) / 2) * spacing});
    });
    const tiles = squares.map((s, i) => {
      const size = sizeOf(s);
      const labelW = labelWOf(size);
      const row = Math.max(0, Math.floor(s.row ?? autoPos.get(i)?.row ?? 0));
      return {s, i, size, labelW, row, x: s.x !== undefined ? s.x * W : X(s.col ?? autoPos.get(i)?.col ?? 0.5), labelH: tileLabelHeight(ts, s.name, s.note, !!s.emphasis, labelW)};
    });
    if (cue.rowsY) {
      const rowsY = cue.rowsY;
      return {ts, tiles, fits: true, wide, rowCentre: (r: number) => rowY(rowsY, r, H)};
    }
    // Rows built from their content: each row as tall as its tallest tile (square + label block),
    // kept between the title band and the footnote.
    const inRows = tiles.filter((tl) => tl.s.y === undefined);
    const nRows = inRows.reduce((m, tl) => Math.max(m, tl.row + 1), 0);
    const ext = Array.from({length: nRows}, (_, r) => {
      const m = inRows.filter((tl) => tl.row === r);
      return m.length
        ? {top: Math.max(...m.map((tl) => tl.size / 2)), bot: Math.max(...m.map((tl) => tl.size / 2 + tl.labelH))}
        : {top: maxSize / 2, bot: maxSize / 2};
    });
    const bandTop = titleBottom > 0 ? titleBottom + 20 * ts : my;
    const bandBottom = footTop < H ? footTop - 16 * ts : H - my;
    const minGap = 36 * ts;
    // the classic rows, when the content fits them
    const defaults = rowsBelowTitle(portrait ? [0.3, 0.55] : [0.278, 0.546], (titleBottom + 20 * ts + maxSize / 2) / H).map((f) => f * H);
    const defaultsFit =
      nRows <= defaults.length &&
      ext.every((e, r) => (r === 0 ? defaults[0] - e.top >= bandTop - 1 : defaults[r] - e.top >= defaults[r - 1] + ext[r - 1].bot + minGap)) &&
      (nRows === 0 || defaults[nRows - 1] + ext[nRows - 1].bot <= bandBottom);
    let centres: number[];
    let fits = wide;
    if (defaultsFit) centres = defaults.slice(0, nRows);
    else {
      const content = ext.reduce((sum, e) => sum + e.top + e.bot, 0);
      const free = bandBottom - bandTop - content;
      fits = fits && free >= (nRows - 1) * minGap;
      const gap = nRows > 1 ? Math.min(0.08 * H, Math.max(minGap, free / (nRows + 1))) : 0;
      let y = bandTop + Math.max(0, (free - (nRows - 1) * gap) / 2);
      centres = ext.map((e) => {
        const c = y + e.top;
        y = c + e.bot + gap;
        return c;
      });
    }
    return {ts, tiles, fits, wide, rowCentre: (r: number) => centres[r] ?? rowY(defaults.map((d) => d / H), r, H)};
  };
  // Prefer full-size tiles with more squares per row; shrink the tiles only when that is not enough.
  const base = tileScale(W, H);
  let fit = layout(base, defaultPerRow);
  search: for (const f of [1, 0.9, 0.8, 0.7, 0.6, 0.5]) {
    for (let pr = defaultPerRow; pr <= Math.max(defaultPerRow, auto.length); pr++) {
      const l = layout(base * f, pr);
      if (pr === defaultPerRow || l.wide) fit = l;
      if (l.fits) break search;
      if (!l.wide) break;
    }
  }
  const {ts, tiles, rowCentre} = fit;
  // Like the tree: the default step shrinks so the last scheduled square (0.4s ramp) is up ~1s before
  // the cue fades out. A square's own atSec is left as given.
  const lastScheduled = squares.reduce((m, s, i) => (s.atSec === undefined ? i : m), 0);
  const step = Math.max(0.05, Math.min(cue.revealEverySec ?? 0.35, (cue.durationInSeconds - 0.5 - 0.4 - 1.0) / Math.max(1, lastScheduled)));
  return (
    <AbsoluteFill style={{pointerEvents: 'none', opacity: o}}>
      <Backdrop image={cue.background} />
      <BoardTitle text={cue.title} o={ramp(t, 0, 0.4)} accent={accent} />
      {tiles.map(({s, i, size, labelW, x, row}) => {
        const at = s.atSec ?? 0.5 + i * step;
        return (
          <SquareTile
            key={i}
            x={x}
            y={s.y !== undefined ? s.y * H : rowCentre(row)}
            size={size}
            labelW={labelW}
            ts={ts}
            o={ramp(t, at, at + 0.4)}
            accent={accent}
            ink={theme.captionColor}
            image={s.image}
            initials={s.blank ? (s.emphasis ? '?' : '—') : s.initials}
            name={s.name}
            sub={s.note}
            emphasis={s.emphasis}
            dotted={s.dotted}
            big={s.emphasis}
          />
        );
      })}
      <Footnote text={cue.footnote} />
    </AbsoluteFill>
  );
};
