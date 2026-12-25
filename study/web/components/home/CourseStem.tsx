"use client";

import Link from "next/link";
import { Flower } from "./Flower";
import { LeafShape, LeafSpark, SparkGlow } from "./LeafShape";
import { Stem } from "./Stem";
import { useLeafBrush } from "./useLeafBrush";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { berryLook as berryLookOf, courseStates, hrefOf, lastOpen, leafStates, leavesOf, useLoadedProgress, type ChapterInfo, type ChapterState } from "@/lib/progress";
import { bridgeSpots, growthDelay, LEAF_COUNT, NARROW_STEM, reachPast, spacedLeaves, STEM_GROW, STEM_START, stemTip, WIDE_STEM, type Leaf, type StemCurves } from "@/lib/stem";

const wide = spacedLeaves(WIDE_STEM, LEAF_COUNT);
// The crown at the stem's end, placed like a leaf so a spark can open on it.
const tipOf = (curves: StemCurves) => {
  const { x, y, angle } = stemTip(curves);
  return { x, y, angle };
};
const narrow = spacedLeaves(NARROW_STEM, LEAF_COUNT, 0.05, 0.98);

// A leaf is finished, the one to grow next, or not yet open. Nothing in between gets its own look.
const looks = (state: ChapterState): ChapterState => (state === "read" ? "done" : state === "ahead" ? "locked" : state);

const STATE_WORDS: Record<ChapterState, string> = { done: ", done", read: ", read", here: ", you are here", ahead: "", locked: ", locked until the chapter before it is read" };
const WIDE_SIZE: Record<ChapterState, number> = { done: 92, read: 92, here: 118, ahead: 84, locked: 58 };
const NARROW_SIZE: Record<ChapterState, number> = { done: 46, read: 46, here: 58, ahead: 42, locked: 28 };
// A review's berry is drawn smaller than a leaf, so it reads as a blossom on the stem and not as a chapter.
const BERRY_WIDE: Record<ChapterState, number> = { done: 62, read: 62, here: 78, ahead: 56, locked: 42 };
const BERRY_NARROW: Record<ChapterState, number> = { done: 32, read: 32, here: 40, ahead: 28, locked: 22 };
const BERRY_WORDS: Record<ChapterState, string> = { done: ", done", read: ", done", here: ", you are here", ahead: ", optional", locked: ", locked until the chapter before it is finished" };
// A regrowth, in ms from when it starts: sap climbs to the leaf just finished, that leaf ripens, then the stem grows on.
// SURGE_AT and REGROW_MS match .gh-surge and .is-regrowing .gh-stem-alive-line in motion.css.
const SURGE_AT = 200;
const RIPEN_AT = 950;
const GROW_AT = 1250;
const REGROW_MS = 1400;

type Phase = "rest" | "surge" | "ripe" | "growing";

// The plant remembers how far it had grown, so a chapter opened since the last visit grows in while you watch.
// It runs before paint, so the stem is never seen at full length first and then shrinking back to where it starts.
// `since` says where to grow from instead (the chapter just finished); then it plays even when nothing new opened, for the last chapter.
function useRegrowth(courseId: string, open: number | null, since?: number) {
  const [from, setFrom] = useState<number | null>(null);
  const [phase, setPhase] = useState<Phase>("rest");
  useLayoutEffect(() => {
    if (open === null) return;
    const key = `study:${courseId}:grown-to`;
    let before: number | null = null;
    try {
      const raw = localStorage.getItem(key);
      before = raw === null ? null : Number(raw);
    } catch {}
    // Saved a beat later, so an effect that runs twice in a row still sees where the plant was.
    const timers = [setTimeout(() => {
      try {
        localStorage.setItem(key, String(open));
      } catch {}
    })];
    const start = since ?? before;
    // On the first home visit of a browser session the whole plant grows in anyway.
    const grows = since === undefined ? before !== null && before < open && document.documentElement.dataset.grown : since <= open;
    if (start === null || !grows) return () => timers.forEach(clearTimeout);
    setFrom(start);
    setPhase("surge");
    timers.push(setTimeout(() => setPhase("ripe"), RIPEN_AT), setTimeout(() => setPhase("growing"), GROW_AT));
    return () => timers.forEach(clearTimeout);
  }, [courseId, open, since]);
  return { from, phase, shown: from !== null && phase !== "growing" ? from : open };
}

// What a part's name must keep clear of: every leaf's blade, and the stem between the leaves.
function obstacles(leaves: Leaf[], berries: { x: number; y: number; angle: number }[]) {
  const points: { x: number; y: number }[] = [];
  for (const berry of berries) {
    const radians = (berry.angle * Math.PI) / 180;
    for (const t of [0, 0.25, 0.5, 0.75, 1, 1.25]) points.push({ x: berry.x + Math.cos(radians) * 48 * t, y: berry.y + Math.sin(radians) * 48 * t });
  }
  leaves.forEach((leaf, index) => {
    const radians = (leaf.angle * Math.PI) / 180;
    for (const t of [0, 0.35, 0.7, 1]) points.push({ x: leaf.x + Math.cos(radians) * 76 * t, y: leaf.y + Math.sin(radians) * 76 * t });
    const next = leaves[index + 1];
    if (next) points.push({ x: (leaf.x + next.x) / 2, y: (leaf.y + next.y) / 2 });
  });
  return points;
}

const LABEL_SPOTS = Array.from({ length: 12 }, (_, step) => (step * Math.PI) / 6);
// The name sits close to its leaf, or one ring further out when the plant is crowded there.
const LABEL_RINGS = [64, 100];

// A thin tendril ties a part's name to the leaf where that part begins. The name goes wherever around the leaf is emptiest.
function PartLabel({ label, leaf, leaves, berries, first, delay, locked }: { label: string; leaf: Leaf; leaves: Leaf[]; berries: { x: number; y: number; angle: number }[]; first: boolean; delay: number; locked: boolean }) {
  const { x, y } = leaf;
  const width = label.length * 13.5;
  const spots = LABEL_RINGS.flatMap((ring) => LABEL_SPOTS.map((angle) => ({ ring, angle }))).map(({ ring, angle }) => {
    const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
    const anchor: "start" | "end" | "middle" = cos > 0.35 ? "start" : cos < -0.35 ? "end" : "middle";
    const [ax, ay] = [x + cos * ring, y + sin * ring];
    const left = anchor === "start" ? ax : anchor === "end" ? ax - width : ax - width / 2;
    const top = sin > 0.35 ? ay : sin < -0.35 ? ay - 26 : ay - 13;
    const clear = Math.min(...obstacles(leaves, berries).map((point) => Math.hypot(Math.max(left - point.x, 0, point.x - (left + width)), Math.max(top - point.y, 0, point.y - (top + 26)))));
    const inside = left > 500 && left + width < 1420 && top > 70;
    return { ax, ay, anchor, top, clear: inside ? clear : -1 };
  });
  // Prefer the near ring: a farther spot has to be clearly emptier to win.
  const best = first ? spots[9] : spots.reduce((a, b, index) => ((index >= LABEL_SPOTS.length ? b.clear - 14 : b.clear) > a.clear ? b : a));
  const tendril = `M${x} ${y}Q${Math.round((x + best.ax) / 2 + (best.ay - y) * 0.2)} ${Math.round((y + best.ay) / 2 - (best.ax - x) * 0.2)} ${Math.round(best.ax)} ${Math.round(best.ay)}`;
  return (
    <g aria-hidden="true" className={locked ? "is-locked" : undefined} style={{ "--d": `${delay}ms` } as React.CSSProperties}>
      <path className="gh-tendril" d={tendril} pathLength={1} />
      <text className="gh-part-label" x={Math.round(best.ax) + (best.anchor === "start" ? 6 : best.anchor === "end" ? -6 : 0)} y={Math.round(best.top + 20)} textAnchor={best.anchor}>{label}</text>
    </g>
  );
}

// The widest a line of a plate's text may be. A longer name wraps.
const TITLE_LINE_MAX = 280;
// Where the text beside the plant ends and the bar above it ends, in the drawing's units, at the narrowest window that shows the wide stem.
const TEXT_RIGHT = 870;
const BAR_BOTTOM = 112;
const TITLE_LINE_HEIGHT = 28;

// Breaks a title into lines no wider than `max`, by measuring prefixes of the one text element that holds the whole title.
function wrapTitle(measure: SVGTextElement, title: string, max: number) {
  const lines: { text: string; width: number }[] = [];
  let start = 0;
  while (start < title.length) {
    let end = title.length;
    while (measure.getSubStringLength(start, end - start) > max) {
      const space = title.lastIndexOf(" ", end - 1);
      if (space <= start) break;
      end = space;
    }
    lines.push({ text: title.slice(start, end), width: measure.getSubStringLength(start, end - start) });
    start = end + 1;
  }
  return lines;
}

// A chapter's name on a small plate, measured so the plate fits it exactly.
function LeafTitle({ title, leaf, size, delay }: { title: string; leaf: Leaf; size: number; delay?: string }) {
  const measure = useRef<SVGTextElement>(null);
  const [lines, setLines] = useState<{ text: string; width: number }[]>([]);
  useLayoutEffect(() => setLines(measure.current ? wrapTitle(measure.current, title, TITLE_LINE_MAX) : []), [title]);
  const radians = (leaf.angle * Math.PI) / 180;
  const tipX = leaf.x + Math.cos(radians) * size;
  const tipY = leaf.y + Math.sin(radians) * size;
  const plate = Math.max(0, ...lines.map((line) => line.width)) + 36;
  const height = 20 + TITLE_LINE_HEIGHT * Math.max(lines.length, 1);
  // The plate sits past the leaf's tip, on the side it points to, so it never covers the leaf it names.
  // It takes the other side when it would run off the drawing or under the headline.
  const onLeft = Math.min(leaf.x, tipX) - 14 - plate;
  const onRight = Math.max(leaf.x, tipX) + 14;
  const toLeft = onRight + plate > 1430 || (Math.cos(radians) < 0 && onLeft >= TEXT_RIGHT);
  const left = toLeft ? onLeft : onRight;
  const top = Math.max(BAR_BOTTOM, tipY - height / 2);
  return (
    <g className="gh-leaf-title" aria-hidden="true" style={{ visibility: lines.length ? "visible" : "hidden", "--title-at": delay } as React.CSSProperties}>
      <rect x={left} y={top} width={plate} height={height} rx={24} />
      <text ref={measure} visibility="hidden" x={left + 18} y={top + 32}>{title}</text>
      <text x={left + 18} y={top + 32}>
        {lines.map((line, i) => <tspan key={i} x={left + 18} dy={i === 0 ? 0 : TITLE_LINE_HEIGHT}>{line.text}</tspan>)}
      </text>
    </g>
  );
}

// `name` keeps its drawing's ids apart from another plant on the page; `since` is set when a finished chapter is being celebrated.
export function CourseStem({ courseId, chapters: all, partStarts, name = "stem", since }: { courseId: string; chapters: ChapterInfo[]; partStarts: { label: string; num: number }[]; name?: string; since?: number }) {
  const loaded = useLoadedProgress(courseId);
  const [hover, setHover] = useState<number | null>(null);
  const [berryHover, setBerryHover] = useState<number | null>(null);
  const plant = useRef<SVGSVGElement>(null);
  useLeafBrush(plant);
  // Each review hangs on the stem after the leaf before it.
  const bridges = useMemo(() => all.filter((chapter) => chapter.kind === "bridge").map((chapter) => ({ chapter, after: leavesOf(all.slice(0, chapter.pos)).length - 1 })), [all]);
  const wideBerries = useMemo(() => bridgeSpots(WIDE_STEM, wide.leaves, bridges.map((bridge) => bridge.after)), [bridges]);
  const narrowBerries = useMemo(() => bridgeSpots(NARROW_STEM, narrow.leaves, bridges.map((bridge) => bridge.after)), [bridges]);

  // The plant grows once per browser session; coming back to home later, it is simply there.
  useEffect(() => {
    const settle = () => {
      try {
        sessionStorage.setItem("study:grown", "1");
      } catch {}
      document.documentElement.dataset.grown = "1";
    };
    const timer = setTimeout(settle, STEM_START + STEM_GROW + 1200);
    return () => {
      clearTimeout(timer);
      settle();
    };
  }, []);

  // One leaf per chapter: the reviews between chapters are not drawn, though each still holds the next leaf shut.
  const chapters = leavesOf(all);
  const states = leafStates(all, loaded ?? { solved: [] });
  const everyState = courseStates(all, loaded ?? { solved: [] });
  const berryLook = (index: number) => berryLookOf(everyState[bridges[index].chapter.pos], bridges[index].chapter, loaded ?? { solved: [] });
  const reachOf = (leaves: Leaf[], past: number, spots: typeof wideBerries) => reachPast(leaves, open, past, spots.filter((_, index) => berryLook(index) !== "locked").map((spot) => spot.along));
  const { from, phase, shown: openShown } = useRegrowth(courseId, loaded ? lastOpen(states) : null, since);
  const open = openShown ?? lastOpen(states);
  const growing = phase === "growing";
  const regrowing = growing ? "is-regrowing" : undefined;
  const hereIndex = states.indexOf("here");
  // Until the regrowth reaches it, the leaf just finished still looks like the one to grow next, and the plant is not yet in flower.
  const waiting = phase === "surge" && from !== null;
  const finished = !waiting && phase !== "ripe" && states.every((state) => state === "done" || state === "read");
  // The last chapter opens no leaf; finishing it opens the crown instead.
  const flowering = growing && from === open && finished;
  // When a celebrated chapter opens a new leaf, its name comes up once the stem has reached it.
  const announced = since !== undefined && growing && from !== open ? open : null;
  const titled = hover ?? announced;
  const shown = titled === null ? null : wide.leaves[titled];
  const lookOf = (index: number): ChapterState => (waiting && index === from ? "here" : looks(index > open ? "locked" : states[index]));
  const ripening = (index: number) => from !== null && index === from && (phase === "ripe" || growing);
  // A leaf that opened since the last visit unfurls when the regrowing stem reaches it.
  const sprout = (index: number, leaves: Leaf[]) => {
    if (from === null || !growing || index <= from || index > open) return undefined;
    const start = leaves[from].along;
    const share = (leaves[index].along - start) / Math.max(1, leaves[open].along - start);
    return `${Math.round(share * REGROW_MS)}ms`;
  };
  const leafStyle = (index: number, leaves: Leaf[], sizes: Record<ChapterState, number>) => {
    const delay = sprout(index, leaves);
    if (delay) return { "--sprout": delay } as React.CSSProperties;
    // A ripening leaf shrinks from its "here" size to its finished size, so it starts drawn that much larger.
    if (ripening(index)) return { "--ripen-from": Math.round((sizes.here / sizes.done) * 1000) / 1000 } as React.CSSProperties;
    return undefined;
  };
  const leafClass = (index: number, leaves: Leaf[]) => (sprout(index, leaves) ? "is-sprouting" : ripening(index) ? "is-ripening" : undefined);
  // The burst that goes with a change: on the finished leaf as it ripens, on a new leaf as its bud breaks.
  const spark = (index: number, leaves: Leaf[], sizes: Record<ChapterState, number>, glow: string) => {
    const delay = sprout(index, leaves);
    if (delay) return <LeafSpark leaf={leaves[index]} size={sizes.here} at={delay} glow={glow} />;
    return ripening(index) ? <LeafSpark leaf={leaves[index]} size={sizes.done} at="0ms" glow={glow} /> : null;
  };
  // The bud a new leaf grows out of stays until the stem reaches it, then swells and breaks.
  const bud = (index: number, leaves: Leaf[], sizes: Record<ChapterState, number>, numSize: number) =>
    sprout(index, leaves) && (
      <g className="gh-bud-burst">
        <LeafShape leaf={leaves[index]} size={sizes.locked} state="locked" num={chapters[index].num} numSize={numSize} index={index} delay={0} halo="" />
      </g>
    );
  const surge = (leaves: Leaf[], length: number) => (from !== null && phase !== "rest" ? leaves[from].along / length : undefined);
  const front = (leaves: Leaf[], length: number, past: number, spots: typeof wideBerries) => (from !== null && from < lastOpen(states) && phase !== "rest" ? reachOf(leaves, past, spots) ?? length : undefined);

  return (
    <>
      <div className="gh-stem-wide" data-ready={loaded ? "" : undefined}>
        <svg ref={plant} className={[regrowing, flowering && "is-flowering"].filter(Boolean).join(" ") || undefined} viewBox="0 0 1440 900" preserveAspectRatio="xMaxYMax meet" role="group" aria-label={`The course as one stem, with a leaf for each of its ${chapters.length} chapters. A chapter opens once the one before it is read.`}>
          {from !== null && <defs><SparkGlow id={`${name}-glow-wide`} /></defs>}
          <Stem id={`${name}-wide`} curves={WIDE_STEM} root={13} tip={5} alive={reachOf(wide.leaves, 52, wideBerries)} sapTo={hereIndex < 0 || waiting || phase === "ripe" ? undefined : wide.leaves[hereIndex].along / wide.length} surgeTo={surge(wide.leaves, wide.length)} front={front(wide.leaves, wide.length, 52, wideBerries)} tipSize={46} finished={finished} />
          {flowering && <LeafSpark leaf={{ ...wide.leaves[0], ...tipOf(WIDE_STEM), along: 0 }} size={92} at="0ms" glow={`${name}-glow-wide`} />}
          {partStarts.map(({ label, num }) => {
            const leaf = wide.leaves[num - 1];
            return <PartLabel key={label} label={label} leaf={leaf} leaves={wide.leaves} berries={wideBerries} first={num === 1} delay={growthDelay(leaf.along / wide.length) + 280} locked={looks(states[num - 1]) === "locked"} />;
          })}
          {chapters.map((chapter, index) => {
            const current = lookOf(index);
            const leaf = wide.leaves[index];
            return (
              <Link
                key={chapter.id}
                className="gh-leaf-link"
                href={`/topics/${chapter.id}`}
                aria-label={`Chapter ${chapter.num}: ${chapter.title}${STATE_WORDS[current]}`}
                onMouseEnter={() => setHover(index)}
                onMouseLeave={() => setHover(null)}
                onFocus={() => setHover(index)}
                onBlur={() => setHover(null)}
              >
                <g className={leafClass(index, wide.leaves)} style={leafStyle(index, wide.leaves, WIDE_SIZE)}>
                  {bud(index, wide.leaves, WIDE_SIZE, 17)}
                  <LeafShape leaf={leaf} size={WIDE_SIZE[current]} state={current} num={chapter.num} numSize={current === "here" ? 25 : current === "locked" ? 17 : 20} index={index} delay={growthDelay(leaf.along / wide.length)} halo={`${name}-halo-wide`} />
                  {spark(index, wide.leaves, WIDE_SIZE, `${name}-glow-wide`)}
                </g>
              </Link>
            );
          })}
          {bridges.map(({ chapter }, index) => {
            const spot = wideBerries[index];
            const current = berryLook(index);
            return (
              <Link
                key={chapter.id}
                className="gh-leaf-link"
                href={hrefOf(chapter)}
                aria-label={`${chapter.title}${BERRY_WORDS[current]}`}
                onMouseEnter={() => setBerryHover(index)}
                onMouseLeave={() => setBerryHover(null)}
                onFocus={() => setBerryHover(index)}
                onBlur={() => setBerryHover(null)}
              >
                <Flower spot={spot} size={BERRY_WIDE[current]} state={current} index={chapter.pos} delay={growthDelay(spot.along / wide.length)} />
              </Link>
            );
          })}
          {berryHover !== null && <LeafTitle key={`berry-${berryHover}`} title={berryLook(berryHover) === "locked" ? `Locked · ${bridges[berryHover].chapter.title}` : bridges[berryHover].chapter.title} leaf={{ x: wideBerries[berryHover].x, y: wideBerries[berryHover].y, angle: wideBerries[berryHover].angle, along: wideBerries[berryHover].along, side: wideBerries[berryHover].side }} size={BERRY_WIDE[berryLook(berryHover)]} />}
          {shown && titled !== null && <LeafTitle key={titled} title={lookOf(titled) === "locked" ? `Locked · ${chapters[titled].title}` : chapters[titled].title} leaf={shown} size={WIDE_SIZE[lookOf(titled)]} delay={hover === null ? `${REGROW_MS}ms` : undefined} />}
        </svg>
      </div>
      <svg className={["gh-stem-narrow", regrowing, flowering && "is-flowering"].filter(Boolean).join(" ")} viewBox="0 0 390 290" aria-hidden="true" data-ready={loaded ? "" : undefined}>
        {from !== null && <defs><SparkGlow id={`${name}-glow-narrow`} /></defs>}
        <Stem id={`${name}-narrow`} curves={NARROW_STEM} root={6} tip={3} alive={reachOf(narrow.leaves, 14, narrowBerries)} surgeTo={surge(narrow.leaves, narrow.length)} front={front(narrow.leaves, narrow.length, 14, narrowBerries)} tipSize={22} finished={finished} />
        {flowering && <LeafSpark leaf={{ ...narrow.leaves[0], ...tipOf(NARROW_STEM), along: 0 }} size={46} at="0ms" glow={`${name}-glow-narrow`} />}
        {chapters.map((chapter, index) => {
          const current = lookOf(index);
          const leaf = narrow.leaves[index];
          // A transparent disc over the leaf gives a finger at least a 44-unit target, since the drawn leaves are tiny.
          const radians = (leaf.angle * Math.PI) / 180;
          const reachSize = NARROW_SIZE[current];
          return (
            <Link
              key={chapter.id}
              className="gh-leaf-link"
              href={`/topics/${chapter.id}`}
              aria-label={`Chapter ${chapter.num}: ${chapter.title}${STATE_WORDS[current]}`}
            >
              <g className={leafClass(index, narrow.leaves)} style={leafStyle(index, narrow.leaves, NARROW_SIZE)}>
                {bud(index, narrow.leaves, NARROW_SIZE, 9)}
                <LeafShape leaf={leaf} size={reachSize} state={current} num={chapter.num} numSize={current === "here" ? 14 : current === "locked" ? 9 : 11} index={index} delay={growthDelay(leaf.along / narrow.length)} halo={`${name}-halo-narrow`} />
                {spark(index, narrow.leaves, NARROW_SIZE, `${name}-glow-narrow`)}
              </g>
              <circle cx={leaf.x + Math.cos(radians) * reachSize * 0.5} cy={leaf.y + Math.sin(radians) * reachSize * 0.5} r={Math.max(22, reachSize * 0.55)} fill="transparent" />
            </Link>
          );
        })}
        {bridges.map(({ chapter }, index) => {
          const spot = narrowBerries[index];
          const current = berryLook(index);
          const radians = (spot.angle * Math.PI) / 180;
          const reachSize = BERRY_NARROW[current];
          return (
            <Link key={chapter.id} className="gh-leaf-link" href={hrefOf(chapter)} aria-label={`${chapter.title}${BERRY_WORDS[current]}`}>
              <Flower spot={spot} size={reachSize} state={current} index={chapter.pos} delay={growthDelay(spot.along / narrow.length)} />
              <circle cx={spot.x + Math.cos(radians) * reachSize * 0.55} cy={spot.y + Math.sin(radians) * reachSize * 0.55} r={Math.max(22, reachSize * 0.6)} fill="transparent" />
            </Link>
          );
        })}
      </svg>
    </>
  );
}
