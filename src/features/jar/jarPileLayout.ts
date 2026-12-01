/**
 * Pure layout helpers for JarPile. No DOM, no module-level mutable state.
 *
 * Coordinates are jar SVG user units (the JarScene viewBox space).
 */
import { computePacking } from '../../utils/packingLayout';
import type { Candy } from '../candy/candyTypes';
import type { Celebration } from '../desk/celebrations';
import { fitDesk, type DeskReason } from '../desk/fitDesk';
import { ALL_JARS_ID } from '../jars/jarTypes';
import { splitByCapacity, type DeskSelection } from '../desk/selectDesk';
import type { PileCandy } from './pileCandy';
import {
  JAR_CANDY_RADIUS,
  JAR_CAPACITY,
  JAR_EDGE_INSET,
  JAR_PACK_BOX,
  JAR_REST_OVERLAP,
} from './jarGeometry';

/** A candy within this many units of a jar wall gets the glass refraction tint. */
export const NEAR_WALL_DISTANCE = 14;

/**
 * Desk band for spilled candies (centre y, jar user units, viewBox y 0 is the
 * jar top, the jar body bottom is y 684 and the glass base is about 656).
 *
 * Derivation. The background is object-fit: cover on a 1672x941 image, centred
 * vertically, so scale s = max(W / 1672, H / 941) and the image top sits at
 * y0 = (H - 941 s) / 2 on screen. The desk top is at 74% and the front lip at
 * 87% of the image height: deskTop = y0 + 0.74 * 941 s, lip = y0 + 0.87 * 941 s.
 * The jar slot bottom (user y 684) is 18% (20% under 768px) above the viewport
 * bottom, and one user unit is u = jarWidth / 400 px, where
 * jarWidth = min(480, 0.9 W, (0.78 H - 140) * 400 / 748) (0.76 H under 600px
 * wide; 140 px is kept for the title and the jar switcher). So a screen y
 * maps to user y = 684 - (slotBottom - screenY) / u.
 * Worked out:
 *   1280x800:  u 0.647, desk top y 585, lip y 746
 *   1920x1080: u 0.939, desk top y 592, lip y 742
 *   390x844:   u 0.670, desk top y 609, lip y 772
 * The common band is therefore y 609 to 742. A spilled candy has radius
 * 32 * 0.85 = 27.2, so its bottom (y + 27.2) must stay above the lip:
 * y <= 714. The centre must also sit well below the desk top so it reads as
 * resting on the surface: y >= 672 (bottom at 699 at the lowest). Bounds are
 * deliberately conservative. (Same 30 unit band as before the jar grew, moved
 * down by the 124 units the jar body gained.)
 *
 * Assumptions: 74% and 87% are the desk top and lip fractions documented in
 * DeskBackground.css (not re-measured here); the jar is not cropped by an
 * extremely wide and short viewport (for example 1920x600 the desk top falls
 * below the jar base and no band in jar units is reliable).
 */
export const SPILL_Y_MIN = 672;
export const SPILL_Y_MAX = 702;

/** Spilled candies are drawn at this fraction of the in-jar candy size. */
export const SPILL_SIZE_FACTOR = 0.85;

/** Rotation limit for spilled candies, degrees. */
export const SPILL_MAX_ROTATION = 25;

/** Jar centre x. */
export const SPILL_CENTER_X = 200;

/** Right side, x range. Desktop reaches 520 (320 units, about 220 px at 1280 wide). */
export const SPILL_RIGHT_MIN = 244;
export const SPILL_RIGHT_MAX = 520;

/**
 * Compact (mobile, under 768px) right side. The jar is about 90vw wide there,
 * so 372 is the jar's right edge (400) minus a candy radius and a small
 * margin, and the candy stays on screen (at 390 wide, 195 px is 229 units from
 * the centre).
 */
export const SPILL_RIGHT_MAX_COMPACT = 372;

/**
 * Compact right side starts a little left of the desktop 244 (candy edge at
 * 224 - 27 = 197, still clear of the jar centre line, in front of the jar base).
 */
export const SPILL_RIGHT_MIN_COMPACT = 224;

/** Left side, x range (same on both layouts; 40 keeps the candy edge inside the jar's left edge). */
export const SPILL_LEFT_MIN = 40;
export const SPILL_LEFT_MAX = 150;

/** Radius of a spilled candy (32 * 0.85 = 27.2 units). */
export const SPILL_RADIUS = JAR_CANDY_RADIUS * SPILL_SIZE_FACTOR;

/** Minimum distance between two spilled candy centres: a full spilled candy width (2 x radius, 54.4 units). */
export const SPILL_MIN_DISTANCE = 2 * SPILL_RADIUS;

/**
 * The band is only 30 units tall, less than the minimum distance, so the
 * desk is one row of candies at the front row (y 702), SPILL_MIN_DISTANCE
 * apart. The slot lattice is anchored at the right limit and counted inward,
 * which packs the row with no wasted gap (a lattice anchored at the jar base
 * strands space at the compact left edge). Slots are then ordered by use, see
 * deskSlotPositions.
 *
 * Beyond the last slot, extra candies take the grid spot with the largest
 * minimum distance (they overlap a little, but never throw). The
 * haunted-contacts spec shows a "+N more on the Shelf" chip there.
 */
const GRID_STEP_X = 2;
const GRID_STEP_Y = 2;
const EPS = 1e-9;

/**
 * Where a user may drop a desk candy (centre, jar units). The y range is the
 * spill band above. The x range is the whole desk width, 40 to 520 on desktop
 * and 40 to 372 on compact. The gap between the left and right spill sides
 * (x 150 to 244) is allowed here: the band lies below the glass base (y 656),
 * so a candy there rests on the desk in front of the jar and never inside the
 * jar body. 40 and the compact 372 keep the candy on screen. The automatic
 * layout uses the gap last.
 */
export function deskBandBounds(compact: boolean): { xMin: number; xMax: number; yMin: number; yMax: number } {
  return {
    xMin: SPILL_LEFT_MIN,
    xMax: compact ? SPILL_RIGHT_MAX_COMPACT : SPILL_RIGHT_MAX,
    yMin: SPILL_Y_MIN,
    yMax: SPILL_Y_MAX,
  };
}

/** Clamps a candy centre into the desk band. Idempotent. Non-finite input falls to the band minimum. */
export function clampToDeskBand(
  pos: { x: number; y: number },
  compact: boolean,
): { x: number; y: number } {
  const b = deskBandBounds(compact);
  const clamp = (v: number, lo: number, hi: number) =>
    Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : lo;
  return { x: clamp(pos.x, b.xMin, b.xMax), y: clamp(pos.y, b.yMin, b.yMax) };
}

export interface Placement {
  x: number;
  y: number;
  /** Degrees, within +/-SPILL_MAX_ROTATION (+/-15 for in-jar candies). */
  rotation: number;
}

export interface PileEntry<T extends PileCandy = PileCandy> extends Placement {
  /** The candy (a Task or a Person; the field keeps its original name). For a celebration, the Person it celebrates. */
  task: T;
  /** Unique per entry: the candy id, or the celebration id (a Person can have both). */
  key: string;
  zone: 'jar' | 'desk';
  /** Why a desk entry is on the desk. Null for a candy in the jar. */
  reason: DeskReason | null;
  /** The celebration, for an entry whose reason is 'celebration'. */
  celebration?: Celebration;
  /** True when an in-jar candy sits within NEAR_WALL_DISTANCE of the glass. */
  nearWall: boolean;
  /** Candy size relative to the in-jar size (1 in the jar, SPILL_SIZE_FACTOR on the desk). */
  sizeFactor: number;
  /** True when the candy is on the desk because it escaped (a due Person or a Cursed Task), not because the jar is full. */
  escaped: boolean;
}

/** Oldest first. Ties break on id so the order is total and stable. */
export function sortByAge<T extends PileCandy>(tasks: readonly T[]): T[] {
  return tasks.slice().sort((a, b) => {
    if (a.createdAt !== b.createdAt) return a.createdAt - b.createdAt;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });
}

/** One thing on the desk, before it gets a position. */
export type SpilledItem =
  | { reason: 'person' | 'cursed' | 'overflow'; candy: Candy }
  | { reason: 'celebration'; celebration: Celebration };

export interface JarPartition {
  /** Candies that stay in the jar (oldest first, at most `capacity`). */
  inJar: Candy[];
  /**
   * Everything on the desk, in spill order: celebrations, due Persons,
   * Cursed Tasks, then overflow. Spill order drives the slot index (see
   * spillPositions), so an item's spot depends only on the items before it.
   */
  spilled: SpilledItem[];
}

/**
 * Splits one jar between the jar and the desk. Pure.
 *
 * `jarCandies` are the candies of the jar being shown. Desk-bound candies come
 * from `selection` (selectDesk), which looks at every jar, so a due Person
 * from any jar is on the desk. A desk-bound candy is not in the jar and does
 * not count toward `capacity`. Of the rest, the oldest `capacity` stay and
 * the others overflow onto the desk, after the escapes.
 */
export function partitionJar(
  jarCandies: readonly Candy[],
  selection: DeskSelection,
  capacity: number = JAR_CAPACITY,
): JarPartition {
  const deskIds = new Set<string>([...selection.personDesk, ...selection.cursedTasks].map((c) => c.id));
  const { inJar, overflow } = splitByCapacity(
    jarCandies.filter((c) => !deskIds.has(c.id)),
    capacity,
  );
  const spilled: SpilledItem[] = [
    ...selection.celebrations.map((celebration): SpilledItem => ({ reason: 'celebration', celebration })),
    ...selection.personDesk.map((candy): SpilledItem => ({ reason: 'person', candy })),
    ...selection.cursedTasks.map((candy): SpilledItem => ({ reason: 'cursed', candy })),
    ...overflow.map((candy): SpilledItem => ({ reason: 'overflow', candy })),
  ];
  return { inJar, spilled };
}

/** FNV-1a hash of `salt + id`, mapped to [0, 1). */
function hash01(id: string, salt: string): number {
  let h = 0x811c9dc5;
  const s = salt + id;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d);
  h ^= h >>> 12;
  return (h >>> 0) / 4294967296;
}

type Point = { x: number; y: number };

/** Smallest distance from (x, y) to any placed centre (Infinity when none). */
function nearest(x: number, y: number, placed: readonly Point[]): number {
  let best = Infinity;
  for (const p of placed) best = Math.min(best, Math.hypot(p.x - x, p.y - y));
  return best;
}

/**
 * Every non-overlapping slot of the desk row, in the order candies take them.
 *
 * Candidates run along the front row from the right limit inward, stepping
 * SPILL_MIN_DISTANCE, and a candidate is kept only when it is inside the band
 * and at least SPILL_MIN_DISTANCE from every kept slot (greedy). The kept slots
 * split into the right side (x >= right min), the left side (x <= 150) and the
 * gap in front of the jar (between them).
 *
 * Desktop use order: the right side outward from the jar, then the gap, then
 * the left side outward. Every prefix of that order is one unbroken run of
 * neighbouring slots, so the desk never shows an empty slot between candies.
 *
 * Compact use order: the right side outward from the jar, with every fourth
 * candy on the left side (outward from the jar, about 75 percent right) while
 * both have slots, then whichever side is left, and the gap in front of the
 * jar last.
 */
export function deskSlotPositions(compact = false): Point[] {
  const b = deskBandBounds(compact);
  const rightMin = compact ? SPILL_RIGHT_MIN_COMPACT : SPILL_RIGHT_MIN;
  const kept: Point[] = [];
  for (let x = b.xMax; x >= b.xMin - EPS; x -= SPILL_MIN_DISTANCE) {
    const c = { x, y: SPILL_Y_MAX };
    if (nearest(c.x, c.y, kept) >= SPILL_MIN_DISTANCE - EPS) kept.push(c);
  }
  const right = kept.filter((p) => p.x >= rightMin).sort((a, c) => a.x - c.x);
  const left = kept.filter((p) => p.x <= SPILL_LEFT_MAX).sort((a, c) => c.x - a.x);
  const gap = kept
    .filter((p) => p.x < rightMin && p.x > SPILL_LEFT_MAX)
    .sort((a, c) => Math.abs(a.x - SPILL_CENTER_X) - Math.abs(c.x - SPILL_CENTER_X));
  // Desktop: one unbroken row. The right side outward from the jar, then the spot in front of the
  // jar, then the left side outward, so the candies always sit side by side with no empty slot
  // between them, and the row stays mostly right of the jar.
  if (!compact) {
    const gapOutward = gap.slice().sort((a, c) => c.x - a.x);
    return [...right, ...gapOutward, ...left];
  }
  const order: Point[] = [];
  let r = 0;
  let l = 0;
  while (order.length < kept.length - gap.length) {
    const wantLeft = order.length % 4 === 3;
    if ((wantLeft && l < left.length) || r >= right.length) order.push(left[l++]!);
    else order.push(right[r++]!);
  }
  return [...order, ...gap];
}

/**
 * The most desk candies that fit with no overlap (centre distance >=
 * SPILL_MIN_DISTANCE) inside the band: the slot count of deskSlotPositions.
 * Candies beyond it take the largest-minimum-distance fallback and may overlap.
 */
export function deskSlots(compact = false): number {
  return deskSlotPositions(compact).length;
}

/**
 * Preferred desk position for one spilled candy, from its id (rotation only)
 * and its spill index (no collision handling, see spillPositions). The k-th
 * candy takes the k-th slot of deskSlotPositions. Past the last slot the
 * preferred spot is the last slot, which is then taken and findSpot falls
 * back to the grid point with the largest minimum distance.
 */
export function spillPosition(id: string, index: number, compact = false): Placement {
  const slots = deskSlotPositions(compact);
  const slot = slots[Math.min(index, slots.length - 1)]!;
  return {
    x: slot.x,
    y: slot.y,
    rotation: (hash01(id, 'r') * 2 - 1) * SPILL_MAX_ROTATION,
  };
}

function gridSweep(compact: boolean): Point[] {
  const b = deskBandBounds(compact);
  const out: Point[] = [];
  for (let x = b.xMin; x <= b.xMax + EPS; x += GRID_STEP_X) {
    for (let y = b.yMin; y <= b.yMax + EPS; y += GRID_STEP_Y) out.push({ x, y });
  }
  return out;
}

/**
 * Free spot for one candy: the preferred slot; else the free grid point
 * (steps of 2 units, whole band) closest to it; else (band full) the grid
 * point with the largest minimum distance. Deterministic, never throws.
 */
function findSpot(id: string, index: number, compact: boolean, placed: readonly Point[]): Point {
  const pref = spillPosition(id, index, compact);
  const free = (p: Point) => nearest(p.x, p.y, placed) >= SPILL_MIN_DISTANCE - EPS;
  if (free(pref)) return pref;
  const sweep = gridSweep(compact);
  let found: Point | null = null;
  let foundD = Infinity;
  for (const c of sweep) {
    if (!free(c)) continue;
    const d = Math.hypot(c.x - pref.x, c.y - pref.y);
    if (d < foundD - EPS) {
      foundD = d;
      found = c;
    }
  }
  if (found) return found;
  let best: Point = pref;
  let bestD = -1;
  for (const c of sweep) {
    const d = nearest(c.x, c.y, placed);
    if (d > bestD + EPS) {
      bestD = d;
      best = c;
    }
  }
  return best;
}

/**
 * Desk positions for spilled ids, in spill order (escaped first, then
 * overflow, each oldest first). Candies are placed in index order and each
 * spot depends only on earlier candies, so a spilled id keeps its spot when
 * later ids are added.
 *
 * `pins` (optional, same length as ids) holds user-dropped positions. A pinned
 * candy takes its (clamped) position as is. All pins are placed first, so the
 * unpinned candies are then placed in index order and avoid them.
 */
export function spillPositions(
  ids: readonly string[],
  compact = false,
  pins: readonly (Point | undefined)[] = [],
): Placement[] {
  const pinned: (Point | undefined)[] = ids.map((_, i) => {
    const p = pins[i];
    return p ? clampToDeskBand(p, compact) : undefined;
  });
  const placed: Point[] = pinned.filter((p): p is Point => p !== undefined);
  return ids.map((id, i) => {
    const pin = pinned[i];
    const spot = pin ?? findSpot(id, i, compact, placed);
    if (!pin) placed.push(spot);
    return {
      x: spot.x,
      y: spot.y,
      rotation: (hash01(id, 'r') * 2 - 1) * SPILL_MAX_ROTATION,
    };
  });
}

/** Where the "+N more on the Shelf" chip sits, and how many items it stands for. */
export interface DeskChip {
  x: number;
  y: number;
  hidden: number;
}

/**
 * The layout the jar actually draws: layoutPile with the desk fitted to
 * `slots` (fitDesk). When the desk is crowded, the lowest priority items are
 * left out (not in the jar either) and the chip takes the last slot. Visible
 * desk items are positioned as if the hidden ones did not exist, so a hidden
 * pinned candy never reserves a spot.
 */
export function layoutScene(
  candies: readonly Candy[],
  selection: DeskSelection,
  compact = false,
  jarId?: string,
  slots: number = deskSlots(compact),
): { entries: PileEntry<Candy>[]; chip: DeskChip | null } {
  return layoutWithFit(candies, selection, compact, jarId, slots);
}

/**
 * True when a candy at (x, y), given in pack box coordinates, has its edge
 * within `threshold` units of the left wall, right wall or floor of the box.
 */
export function isNearWall(
  x: number,
  y: number,
  box: { width: number; height: number } = JAR_PACK_BOX,
  radius: number = JAR_CANDY_RADIUS,
  threshold: number = NEAR_WALL_DISTANCE,
): boolean {
  const gap = Math.min(x, box.width - x, box.height - y) - radius;
  return gap <= threshold;
}

/**
 * Full layout for the jar being shown plus the desk. In-jar candies are
 * packed from the sorted ids of the in-jar set (so when a candy escapes, the
 * rest may resettle), then offset into jar coordinates. A saved deskPos only
 * applies to desk candies; in the jar it is ignored (but stays on the candy).
 *
 * `candies` is every candy. `selection` is `selectDesk(candies, ...)`, so the
 * desk is the same one the badge and stats see. Jar entries come only from
 * `jarId` (every candy when it is omitted, the single-jar view); desk entries
 * come from all jars.
 */
export function layoutPile(
  candies: readonly Candy[],
  selection: DeskSelection,
  compact = false,
  jarId?: string,
): PileEntry<Candy>[] {
  return layoutWithFit(candies, selection, compact, jarId, Infinity).entries;
}

function layoutWithFit(
  candies: readonly Candy[],
  selection: DeskSelection,
  compact: boolean,
  jarId: string | undefined,
  slots: number,
): { entries: PileEntry<Candy>[]; chip: DeskChip | null } {
  // "All jars" packs every candy together, so the 40 capacity applies to that view.
  const jarCandies = jarId === undefined || jarId === ALL_JARS_ID ? candies : candies.filter((c) => c.jarId === jarId);
  const { inJar, spilled } = partitionJar(jarCandies, selection);
  const byId = new Map(candies.map((c) => [c.id, c] as const));
  // A celebration sits on the desk with the Person it celebrates.
  interface DeskItem {
    key: string;
    candy: Candy;
    reason: DeskReason;
    celebration: Celebration | undefined;
  }
  const items: DeskItem[] = [];
  for (const item of spilled) {
    if (item.reason !== 'celebration') {
      items.push({ key: item.candy.id, candy: item.candy, reason: item.reason, celebration: undefined });
      continue;
    }
    const person = byId.get(item.celebration.personId);
    if (person) {
      items.push({ key: item.celebration.id, candy: person, reason: 'celebration', celebration: item.celebration });
    }
  }
  const packed = computePacking(
    inJar.map((t) => t.id),
    JAR_PACK_BOX.width,
    JAR_PACK_BOX.height,
    JAR_EDGE_INSET,
    JAR_REST_OVERLAP,
  );
  const entries: PileEntry<Candy>[] = inJar.map((task, i) => {
    const p = packed[i] as Placement;
    return {
      task,
      key: task.id,
      zone: 'jar',
      reason: null,
      x: p.x + JAR_PACK_BOX.x,
      y: p.y + JAR_PACK_BOX.y,
      rotation: p.rotation,
      nearWall: isNearWall(p.x, p.y),
      sizeFactor: 1,
      escaped: false,
    };
  });
  // Crowding: items are already in priority order, fitDesk keeps the top ones.
  const fit = fitDesk(items, slots);
  const visible = fit.visible;
  // The chip is placed like one more (unpinned) desk item after the visible
  // ones, so it takes the next free slot and steers clear of pinned candies.
  const CHIP_KEY = '\u0000desk-more-chip';
  const keys = visible.map((t) => t.key);
  if (fit.showChip) keys.push(CHIP_KEY);
  const desk = spillPositions(
    keys,
    compact,
    visible.map((t) => (t.celebration ? undefined : t.candy.deskPos)),
  );
  visible.forEach((item, i) => {
    const p = desk[i] as Placement;
    entries.push({
      task: item.candy,
      key: item.key,
      zone: 'desk',
      reason: item.reason,
      ...(item.celebration ? { celebration: item.celebration } : {}),
      ...p,
      nearWall: false,
      sizeFactor: SPILL_SIZE_FACTOR,
      escaped: item.reason === 'person' || item.reason === 'cursed',
    });
  });
  const chipPos = fit.showChip ? (desk[visible.length] as Placement) : null;
  return {
    entries,
    chip: chipPos ? { x: chipPos.x, y: chipPos.y, hidden: fit.hidden } : null,
  };
}
