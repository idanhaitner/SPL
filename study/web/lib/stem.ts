// The course stem's shape, computed without a browser so its leaves are in the static HTML.

type Point = { x: number; y: number };
type Curve = [Point, Point, Point, Point];
export type StemCurves = Curve[];
export type Leaf = { x: number; y: number; angle: number; along: number; side: 1 | -1 };

function at([a, b, c, d]: Curve, t: number): Point {
  const u = 1 - t;
  const w = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t];
  return { x: w[0] * a.x + w[1] * b.x + w[2] * c.x + w[3] * d.x, y: w[0] * a.y + w[1] * b.y + w[2] * c.y + w[3] * d.y };
}

// Rounded, so the server's HTML and the browser's render agree to the digit.
const tidy = (value: number) => Math.round(value * 100) / 100;

export function curvePath(curves: Curve[], lead: Point | null = null) {
  const [first] = curves;
  const start = lead ? `M${lead.x} ${lead.y}L${first[0].x} ${first[0].y}` : `M${first[0].x} ${first[0].y}`;
  return start + curves.map(([, b, c, d]) => `C${b.x} ${b.y} ${c.x} ${c.y} ${d.x} ${d.y}`).join("");
}

function sampled(curves: Curve[]) {
  const samples: { point: Point; length: number }[] = [];
  let length = 0;
  let previous: Point | null = null;
  for (const curve of curves) {
    for (let step = 0; step <= 200; step += 1) {
      const point = at(curve, step / 200);
      if (previous) length += Math.hypot(point.x - previous.x, point.y - previous.y);
      samples.push({ point, length });
      previous = point;
    }
  }
  return { samples, length };
}

// The point `along` units up the stem, and which way it is heading there: where a stem that has grown that far ends.
export function pointAlong(curves: Curve[], along: number) {
  const { samples } = sampled(curves);
  const position = samples.findIndex((sample) => sample.length >= along);
  const index = position < 0 ? samples.length - 1 : position;
  const here = samples[index].point;
  const before = samples[Math.max(0, index - 3)].point;
  return { x: tidy(here.x), y: tidy(here.y), angle: tidy((Math.atan2(here.y - before.y, here.x - before.x) * 180) / Math.PI) };
}

// One leaf per chapter of the course, reviews not counted. A test checks it against course.yml.
export const LEAF_COUNT = 17;

// Spaces `count` points evenly by length along the curves, each with the direction the stem is growing there.
export function spacedLeaves(curves: Curve[], count: number, from = 0.04, to = 0.97): { leaves: Leaf[]; length: number } {
  const { samples, length } = sampled(curves);
  const leaves = Array.from({ length: count }, (_, index) => {
    const along = length * (from + ((to - from) * index) / Math.max(1, count - 1));
    const position = samples.findIndex((sample) => sample.length >= along);
    const here = samples[Math.max(0, position)];
    const ahead = samples[Math.min(samples.length - 1, Math.max(0, position) + 3)];
    const base = (Math.atan2(ahead.point.y - here.point.y, ahead.point.x - here.point.x) * 180) / Math.PI;
    const side = index % 2 ? 1 : -1;
    // Leaves alternate sides, each a few degrees off the last, because a plant is never ruled.
    const lean = 50 + ((index * 7) % 5) * 2 - 4;
    return { x: tidy(here.point.x), y: tidy(here.point.y), angle: tidy(base + side * lean), along: tidy(along), side } as const;
  });
  return { leaves, length: tidy(length) };
}

// A review hangs from the stem between two leaves, as a berry. `heading` is the way the stem grows there, `angle` the way the berry points.
export type BridgeSpot = { x: number; y: number; heading: number; angle: number; side: 1 | -1; along: number };

// `afters` lists, for each bridge in order, the index of the leaf just before it.
export function bridgeSpots(curves: Curve[], leaves: Leaf[], afters: number[]): BridgeSpot[] {
  const { length } = sampled(curves);
  return afters.map((after) => {
    const before = leaves[after];
    const next = leaves[after + 1];
    const along = next ? (before.along + next.along) / 2 : Math.min(length, before.along + 70);
    const { x, y, angle: heading } = pointAlong(curves, along);
    // A leaf's blade reaches forward past the middle of the gap, so the berry takes the other side, where the next leaf grows.
    const side = (next ? next.side : -before.side) as 1 | -1;
    return { x, y, heading, angle: tidy(heading + side * 90), side, along: tidy(along) };
  });
}

// How far the stem reaches: a little past the last open leaf, on past any open bridge after it, or all the way once the last leaf is open.
export function reachPast(leaves: Leaf[], open: number, past: number, openBridges: number[]) {
  if (open >= leaves.length - 1) return undefined;
  const from = leaves[Math.max(0, open)].along;
  const base = from + past;
  const beyond = Math.max(0, ...openBridges.filter((along) => along > from));
  return beyond > 0 ? Math.min(Math.max(base, beyond + past * 0.5), leaves[open + 1].along - 6) : base;
}

// The stem as a filled outline, thick at the root and thin at the growing tip.
export function taperedPath(curves: Curve[], root: number, tip: number) {
  const spine = curves.flatMap((curve, index) => Array.from({ length: 41 }, (_, step) => at(curve, step / 40)).slice(index ? 1 : 0));
  const left: string[] = [];
  const right: string[] = [];
  spine.forEach((point, index) => {
    const before = spine[Math.max(0, index - 1)];
    const after = spine[Math.min(spine.length - 1, index + 1)];
    const run = Math.hypot(after.x - before.x, after.y - before.y) || 1;
    const half = (root + (tip - root) * (index / (spine.length - 1))) / 2;
    const [nx, ny] = [(-(after.y - before.y) / run) * half, ((after.x - before.x) / run) * half];
    left.push(`${tidy(point.x + nx)} ${tidy(point.y + ny)}`);
    right.unshift(`${tidy(point.x - nx)} ${tidy(point.y - ny)}`);
  });
  return `M${left.join("L")}L${right.join("L")}Z`;
}

// Where the stem ends, and which way it is heading there.
export function stemTip(curves: Curve[]) {
  const [, , c, d] = curves[curves.length - 1];
  return { x: d.x, y: d.y, angle: tidy((Math.atan2(d.y - c.y, d.x - c.x) * 180) / Math.PI) };
}

// The stem grows with a quick start that slows (STEM_EASE); this is when its tip reaches a given share of its length.
export const STEM_EASE = "cubic-bezier(0.333, 0.667, 0.667, 1)";
export const STEM_START = 420;
export const STEM_GROW = 2000;
export const growthDelay = (share: number) => Math.round(STEM_START + STEM_GROW * (1 - Math.sqrt(Math.max(0, 1 - share))));

export const WIDE_STEM: Curve[] = [
  [{ x: 420, y: 790 }, { x: 600, y: 818 }, { x: 830, y: 816 }, { x: 970, y: 722 }],
  [{ x: 970, y: 722 }, { x: 1090, y: 642 }, { x: 1310, y: 650 }, { x: 1310, y: 540 }],
  [{ x: 1310, y: 540 }, { x: 1310, y: 430 }, { x: 1070, y: 470 }, { x: 1010, y: 372 }],
  [{ x: 1010, y: 372 }, { x: 950, y: 274 }, { x: 730, y: 340 }, { x: 730, y: 250 }],
  [{ x: 730, y: 250 }, { x: 730, y: 170 }, { x: 900, y: 200 }, { x: 1050, y: 140 }],
];

export const NARROW_STEM: Curve[] = [
  [{ x: 24, y: 262 }, { x: 170, y: 282 }, { x: 330, y: 250 }, { x: 320, y: 185 }],
  [{ x: 320, y: 185 }, { x: 310, y: 130 }, { x: 90, y: 160 }, { x: 90, y: 96 }],
  [{ x: 90, y: 96 }, { x: 90, y: 50 }, { x: 230, y: 56 }, { x: 340, y: 14 }],
];

export const STRIP_STEM: Curve[] = [
  [{ x: 6, y: 118 }, { x: 180, y: 138 }, { x: 300, y: 60 }, { x: 480, y: 84 }],
  [{ x: 480, y: 84 }, { x: 660, y: 108 }, { x: 760, y: 132 }, { x: 940, y: 84 }],
  [{ x: 940, y: 84 }, { x: 1120, y: 36 }, { x: 1200, y: 26 }, { x: 1354, y: 44 }],
];

// One small upright plant on the leaderboard: a gentle S from the soil to the tip, in a 120 × 300 box.
export const PLANT_STEM: Curve[] = [
  [{ x: 60, y: 292 }, { x: 48, y: 236 }, { x: 74, y: 196 }, { x: 60, y: 150 }],
  [{ x: 60, y: 150 }, { x: 46, y: 104 }, { x: 72, y: 66 }, { x: 62, y: 26 }],
];
