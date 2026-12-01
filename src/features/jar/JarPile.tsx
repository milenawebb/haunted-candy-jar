import { useEffect, useMemo, useReducer, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { useActiveJar } from '../../hooks/useActiveJar';
import { isInShownJar } from '../jars/jarRules';
import { useDeskSelection } from '../../hooks/useDeskSelection';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import { CandyItem, DEFAULT_CANDY_SIZE } from '../candy/CandyItem';
import { useTaskStore } from '../tasks/taskStore';
import {
  ADDED_TO_DESK_MESSAGE,
  ADDED_TO_JAR_MESSAGE,
  CANDY_BACK_IN_JAR_MESSAGE,
  CANDY_ESCAPED_MESSAGE,
  addedToOtherJarMessage,
  useAnnounce,
} from '../undo/announce';
import { JarScene, type JarSceneProps } from './JarScene';
import { JAR_LID_PIVOT } from './jarGeometry';
import { LidAnimation, useLidSequence } from './LidAnimation';
import { SPILL_SIZE_FACTOR, layoutScene, type PileEntry } from './jarPileLayout';
import { CelebrationCandy } from '../desk/CelebrationCandy';
import { DeskMoreChip } from '../desk/DeskMoreChip';
import { diffZoneEvents, type LidEvent, type ZoneSnapshot } from './lidQueue';
import { useSound } from '../../hooks/useSound';
import { isQuiet } from '../audio/quietCandies';
import { isLiveCandy } from './pileCandy';
import { CandleTimer } from '../focus/CandleTimer';
import { BadgeLayer, createDragStore, hasBadge } from './badgeLayer';
import { FOCUS_SIZE_FACTOR, FOCUS_SPOT } from '../focus/focusSpot';
import './JarPile.css';

/** Matches the mobile breakpoint in DeskBackground.css. */
const COMPACT_QUERY = '(max-width: 767px)';

/** How long a new candy glows (two 1 s pulses). */
export const NEW_CANDY_GLOW_MS = 2000;

/** How long after a contact a remounted Person still starts with the sparkle. */
const SPARKLE_HANDOFF_MS = 1500;

/** How far above the jar mouth (units) the top of an escaping candy's hop arc sits. */
const HOP_APEX_RISE = 40;

/** True on narrow viewports, where the desk spill uses a narrower spread. False without matchMedia. */
function useCompactSpill(): boolean {
  const get = () =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia(COMPACT_QUERY).matches
      : false;
  const [compact, setCompact] = useState<boolean>(get);
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const mql = window.matchMedia(COMPACT_QUERY);
    const onChange = (e: MediaQueryListEvent) => setCompact(e.matches);
    setCompact(mql.matches);
    mql.addEventListener('change', onChange);
    return () => mql.removeEventListener('change', onChange);
  }, []);
  return compact;
}

export interface JarPileProps extends Omit<JarSceneProps, 'children' | 'overflow'> {
  /** Called when the lid starts to open, with the lid event. (The lid sounds are played here already.) */
  onLidOpen?: (event: LidEvent) => void;
  /** Called when the lid starts to close, with the lid event. */
  onLidClose?: (event: LidEvent) => void;
  /** Opens the Shelf on the "On the desk" filter from the "+N more on the Shelf" chip. Without it the chip is a label. */
  onOpenShelf?: () => void;
}

/**
 * The jar with its candies, wired to the task store.
 *
 * Layers (see jarPileLayout.ts for the pure math):
 * - In the clip group: the oldest 40 non-cursed candies, each at its packed slot.
 * - In the overflow layer (unclipped, above the glass): every Cursed candy
 *   (they escape the jar however empty it is, and do not count toward the 40)
 *   plus non-cursed candies beyond 40, scattered loosely on the desk around
 *   the jar base (mostly to the right, a few to the left), at 85% size, sorted
 *   by y so lower candies draw on top. Escaped candies take the first desk
 *   slots, overflow follows. The desk spill is drawn inside the same SVG as
 *   the jar (JarScene sets overflow visible), so the viewBox is unchanged and
 *   the jar body never moves. The vertical band and horizontal spread
 *   (narrower under 768px) are documented in jarPileLayout.ts. Desk candies
 *   can be dragged or nudged (CandyItem `desk` prop); a saved task.deskPos
 *   overrides the scatter spot.
 * - The selected candy is drawn last, in the overflow layer, so its lift is
 *   not cut off by the jar clip. It keeps its slot in the layout and returns
 *   there on deselect.
 *
 * Which candies are Cursed comes from the haunt clock, so Haunt Speed moves
 * candies out of the jar sooner.
 *
 * Completed tasks stay in the store during the undo window, so they keep their
 * slot while CandyItem fades and shows the ghost, then unmounts itself.
 *
 * Drop-in: a candy that was not present on first render drops from the lid to
 * its slot with a bouncy CSS transition. Under prefers-reduced-motion it only
 * fades in (150 ms), with no movement.
 *
 * Escape: a candy that was in the jar on the previous render and is Cursed now
 * waits for the lid to open (the same lid queue as adds and removes, event
 * kind 'escape'), then hops up through the jar mouth and down to its desk spot
 * (about 800 ms) and is announced ("A candy escaped!"). Under reduced motion
 * the lid stays shut and the candy just fades in on the desk (150 ms), still
 * announced. The first render, imports and demo seeding place cursed candies
 * on the desk silently.
 *
 * Imports: the store bumps `importGeneration` on every IMPORT_TASKS. When it
 * changes, the previous zone snapshot is dropped and no escape, return, lid,
 * glow or announcement happens, even for candies whose id is unchanged but
 * whose due date now makes them Cursed (or no longer Cursed). They simply
 * appear where the new list puts them.
 *
 * Return: a candy that stops being Cursed (due date edited later, Haunt Speed
 * lowered) goes back into the jar when there is room, with the normal drop-in
 * and an announcement ("Back in the jar"). With no room it stays on the desk
 * as overflow.
 *
 * New candy feedback: a single newly added candy (same detection as the
 * drop-in) is announced to screen readers (jar or desk) when its id appears,
 * and glows for about 2 s once it is visible (after the lid releases it).
 * Several candies appearing at once (import, demo seeding) get no feedback.
 * An escaped candy glows too.
 *
 * Persons: they are drawn together with the Tasks, from every jar, and
 * follow the same rules (capacity 40, Cursed Persons escape to the desk, the
 * new-candy lid, glow and announcement).
 *
 * Validates: Requirements 1.2, 1.6, 13.1, 13.2, 13.3
 */
export function JarPile({ onLidOpen, onLidClose, onOpenShelf, ...sceneProps }: JarPileProps) {
  const { state } = useTaskStore();
  const reduced = useReducedMotion();
  const compact = useCompactSpill();
  const { announce } = useAnnounce();

  // The jar shows only the active jar's candies (capacity 40, overflow to the
  // desk). The desk pulls due Persons, Cursed Tasks and celebrations from
  // every jar (Req 6.7 to 6.9).
  const { extra } = state;
  const activeJar = useActiveJar();
  // One selection feeds the layout, the menu, and later the badge and stats.
  const { candies: allCandies, selection } = useDeskSelection();
  // The desk is fitted to its slots (fitDesk): on a crowded desk the last slot
  // is the "+N more on the Shelf" chip. Celebrations are drawn by
  // CelebrationCandy, everything else by CandyItem.
  const scene = useMemo(
    () => layoutScene(allCandies, selection, compact, activeJar ?? undefined),
    [allCandies, selection, compact, activeJar],
  );
  // The candies the lid cares about: those in the shown jar and the desk-bound
  // ones. Adding or removing a candy in another jar never opens this lid.
  const visibleCandies = useMemo(() => {
    const desk = new Set([...selection.personDesk, ...selection.cursedTasks].map((c) => c.id));
    return allCandies.filter((c) => isInShownJar(c.jarId, activeJar) || desk.has(c.id));
  }, [allCandies, selection, activeJar]);
  // Focus: the focused task leaves its slot for the focus spot on the desk. It counts as
  // escaped there, so the lid opens and it hops out (and drops back in when focus ends).
  // While its ghost cheers after "Yes, crack it", it stays on the spot.
  const session = state.focusSession;
  const liveFocusId =
    session && state.tasks.some((t) => t.id === session.taskId && t.completedAt === null) ? session.taskId : null;
  const heldFocus = useRef<string | null>(null);
  if (liveFocusId) heldFocus.current = liveFocusId;
  else if (heldFocus.current) {
    const held = state.tasks.find((t) => t.id === heldFocus.current);
    if (!held || held.completedAt === null) heldFocus.current = null;
  }
  const spotId = liveFocusId ?? heldFocus.current;
  const entries = useMemo(() => {
    const list = scene.entries.filter((e) => e.reason !== 'celebration');
    if (!spotId) return list;
    const onSpot = (e: PileEntry): PileEntry => ({
      ...e,
      zone: 'desk',
      escaped: true,
      nearWall: false,
      x: FOCUS_SPOT.x,
      y: FOCUS_SPOT.y,
      rotation: 0,
      sizeFactor: FOCUS_SIZE_FACTOR,
    });
    const found = list.find((e) => e.task.id === spotId);
    if (found) return list.map((e) => (e === found ? onSpot(e) : e));
    // Not in this view's layout (another jar is shown, or a crowded desk hides it): add it.
    const task = allCandies.find((c) => c.id === spotId);
    if (!task) return list;
    return [...list, onSpot({ task, key: task.id, zone: 'desk', reason: null, nearWall: false, sizeFactor: 1, escaped: true, x: 0, y: 0, rotation: 0 })];
  }, [scene, spotId, allCandies]);
  const celebrations = useMemo(() => scene.entries.filter((e) => e.reason === 'celebration'), [scene]);

  // Zone and escape state of every live candy, for escape and return events.
  const snapshot = useMemo<ZoneSnapshot>(
    () =>
      new Map(
        entries
          .filter((e) => isLiveCandy(e.task))
          .map((e) => [e.task.id, { zone: e.zone, escaped: e.escaped }] as const),
      ),
    [entries],
  );

  // Lid sequence (see LidAnimation.tsx). A newly added or escaping candy stays
  // hidden until the lid is open, then its animation starts. Under reduced
  // motion nothing waits: the candy just fades in.
  // A silent reset (no lid, escape, return, glow or announcement) follows an
  // import or a jar switch. The counter goes up whenever either changes.
  const silence = useRef({ importGeneration: state.importGeneration, jar: activeJar, n: 0 });
  if (silence.current.importGeneration !== state.importGeneration || silence.current.jar !== activeJar) {
    silence.current = { importGeneration: state.importGeneration, jar: activeJar, n: silence.current.n + 1 };
  }
  const generation = silence.current.n;
  // Sounds for lid events (the lid already skips first renders, imports and jar switches):
  // a candy the user just added creaks the lid open and clinks into the jar; a candy that escapes
  // to the desk squeaks. Returns to the jar, focus hops and changes from other members (they get
  // their own "pop" in SharedSyncProvider) stay quiet.
  const play = useSound();
  const newForSound = useRef<Set<string>>(new Set());
  const focusMoves = useRef<Set<string>>(new Set());
  const onOpen = (ev: LidEvent) => {
    onLidOpen?.(ev);
    if (isQuiet(ev.id) || focusMoves.current.has(ev.id)) return;
    if (ev.kind === 'add' && newForSound.current.has(ev.id)) play('lidCreak');
    else if (ev.kind === 'escape') play('squeak');
  };
  const onClose = (ev: LidEvent) => {
    onLidClose?.(ev);
    focusMoves.current.delete(ev.id);
    if (ev.kind === 'add' && newForSound.current.delete(ev.id) && !isQuiet(ev.id)) play('glassClink');
  };
  const lid = useLidSequence({ tasks: visibleCandies, snapshot, generation, onLidOpen: onOpen, onLidClose: onClose });

  const selectedId = state.selectedTaskId;
  const [dragStore] = useState(createDragStore);

  // Track which candies are new since first render. Ids are pruned when a task
  // goes away, so an undone delete drops in again.
  const seen = useRef<Set<string> | null>(null);
  const dropping = useRef<Set<string>>(new Set());
  // Zone of a new candy waiting to be announced, and ids waiting to glow.
  const toAnnounce = useRef<string | null>(null);
  const toGlow = useRef<Set<string>>(new Set());
  const glowTimers = useRef<Map<string, number>>(new Map());
  const [glowing, setGlowing] = useState<ReadonlySet<string>>(new Set());
  const [, rerender] = useReducer((n: number) => n + 1, 0);

  // Escape and return tracking: last seen snapshot, last jar slot of each
  // candy (where a hop starts), hops in progress, and a message to announce.
  const prevSnapshot = useRef<ZoneSnapshot | null>(null);
  const prevGeneration = useRef(generation);
  const jarSlots = useRef<Map<string, { x: number; y: number }>>(new Map());
  const hopFrom = useRef<Map<string, { x: number; y: number }>>(new Map());
  const toAnnounceMove = useRef<string | null>(null);

  // A Person whose Last_Contact moved forward just got Reached out. If it also
  // changes zone it remounts, so remember when, and hand the sparkle to the new
  // CandyItem for a moment (see `sparkleOnMount`). The first render sets the
  // baseline, and undo (an older time) never counts.
  const contactSeen = useRef<Map<string, number | null> | null>(null);
  const contactStamp = useRef<Map<string, number>>(new Map());
  if (contactSeen.current === null) {
    contactSeen.current = new Map(extra.persons.map((p) => [p.id, p.lastContactAt] as const));
  } else {
    for (const p of extra.persons) {
      const before = contactSeen.current.get(p.id);
      if (before !== undefined && p.lastContactAt !== null && (before === null || p.lastContactAt > before)) {
        contactStamp.current.set(p.id, Date.now());
      }
      contactSeen.current.set(p.id, p.lastContactAt);
    }
  }

  // True on the render that follows an import or a jar switch: a silent reset.
  const imported = prevGeneration.current !== generation;
  prevGeneration.current = generation;

  // New means new to the store, not new on screen: a candy hidden by a
  // crowded desk that comes back into view is not an add.
  const currentIds = new Set(allCandies.map((c) => c.id));
  const entryById = new Map(entries.map((e) => [e.task.id, e] as const));
  if (seen.current === null) {
    seen.current = new Set(currentIds);
  } else {
    const added: { id: string; message: string }[] = [];
    for (const c of allCandies) {
      if (seen.current.has(c.id)) continue;
      seen.current.add(c.id);
      const entry = entryById.get(c.id);
      if (entry) dropping.current.add(c.id);
      const otherJar = !entry && !isInShownJar(c.jarId, activeJar) ? extra.jars.find((j) => j.id === c.jarId) : undefined;
      added.push({
        id: c.id,
        message: otherJar
          ? addedToOtherJarMessage(otherJar.name)
          : // In the jar, or on the desk (also when a crowded desk hides it).
            entry?.zone === 'jar'
            ? ADDED_TO_JAR_MESSAGE
            : ADDED_TO_DESK_MESSAGE,
      });
    }
    // Only a single add (or an undo restore) gets feedback. A batch at once is
    // an import or demo seeding, which would light up the whole jar.
    const [only] = added;
    if (only && added.length === 1 && !imported) {
      toAnnounce.current = only.message;
      if (entryById.has(only.id)) toGlow.current.add(only.id);
      newForSound.current.add(only.id);
    }
    for (const id of seen.current) {
      if (!currentIds.has(id)) {
        seen.current.delete(id);
        dropping.current.delete(id);
        hopFrom.current.delete(id);
        toGlow.current.delete(id);
      }
    }
  }

  // Escapes and returns (same detection as the lid queue, so they line up).
  // An import skips the diff, so same-id candies change zone silently.
  if (prevSnapshot.current !== snapshot) {
    if (prevSnapshot.current && !imported) {
      for (const ev of diffZoneEvents(prevSnapshot.current, snapshot)) {
        dropping.current.add(ev.id);
        if (ev.kind === 'escape') {
          hopFrom.current.set(ev.id, jarSlots.current.get(ev.id) ?? JAR_LID_PIVOT);
          toGlow.current.add(ev.id);
          toAnnounceMove.current = CANDY_ESCAPED_MESSAGE;
        } else {
          toAnnounceMove.current ??= CANDY_BACK_IN_JAR_MESSAGE;
        }
      }
    }
    prevSnapshot.current = snapshot;
    jarSlots.current = new Map(
      entries.filter((e) => e.zone === 'jar').map((e) => [e.task.id, { x: e.x, y: e.y }] as const),
    );
  }
  // A candy that goes to or leaves the focus spot without a lid event (it was already on the
  // desk) fades in at its new place instead of jumping there.
  const prevSpot = useRef(spotId);
  if (prevSpot.current !== spotId) {
    if (!imported) for (const id of [prevSpot.current, spotId]) if (id) dropping.current.add(id);
    // Hopping to or from the focus spot is not an escape or a new candy: no squeak, no creak.
    for (const id of [prevSpot.current, spotId]) if (id) focusMoves.current.add(id);
    prevSpot.current = spotId;
  }

  // Announce at add time; start each glow once its candy is visible.
  useEffect(() => {
    if (toAnnounce.current) {
      announce(toAnnounce.current);
      toAnnounce.current = null;
    }
    if (toAnnounceMove.current) {
      announce(toAnnounceMove.current);
      toAnnounceMove.current = null;
    }
    for (const id of [...toGlow.current]) {
      if (lid.isWaiting(id)) continue;
      toGlow.current.delete(id);
      setGlowing((prev) => new Set(prev).add(id));
      glowTimers.current.set(
        id,
        window.setTimeout(() => {
          glowTimers.current.delete(id);
          setGlowing((prev) => {
            const next = new Set(prev);
            next.delete(id);
            return next;
          });
        }, NEW_CANDY_GLOW_MS),
      );
    }
  });

  useEffect(() => {
    const timers = glowTimers.current;
    return () => {
      for (const t of timers.values()) window.clearTimeout(t);
      timers.clear();
    };
  }, []);

  // Letter badges of resting candies go in the badge layer above every candy. A candy that is
  // moving (drop, hop, fade in), lifted (selected) or on the focus spot keeps its own badge.
  const layered = new Set(
    entries
      .filter((e) => hasBadge(e) && e.task.id !== selectedId && e.task.id !== spotId && !dropping.current.has(e.task.id))
      .map((e) => e.task.id),
  );
  const renderEntry = (entry: PileEntry) => {
    const id = entry.task.id;
    const isDropping = dropping.current.has(id);
    const classes = ['jar-pile__candy'];
    const style: Record<string, string> = {};
    if (entry.nearWall) classes.push('jar-pile__candy--near-wall');
    if (isDropping && lid.isWaiting(id)) {
      // Not released yet: keep it out of sight (and out of the animation).
      style['visibility'] = 'hidden';
    } else if (isDropping) {
      const from = hopFrom.current.get(id);
      if (reduced) {
        classes.push('jar-pile__candy--fade');
      } else if (from && entry.zone === 'desk') {
        // Arc from the old jar slot up through the mouth and down to the desk spot.
        classes.push('jar-pile__candy--hop');
        style['--hop-sx'] = `${from.x - entry.x}px`;
        style['--hop-sy'] = `${from.y - entry.y}px`;
        style['--hop-mx'] = `${JAR_LID_PIVOT.x - entry.x}px`;
        style['--hop-my'] = `${JAR_LID_PIVOT.y - HOP_APEX_RISE - entry.y}px`;
      } else if (entry.zone === 'desk') {
        classes.push('jar-pile__candy--fade');
      } else {
        classes.push('jar-pile__candy--drop');
        style['--drop-x'] = `${JAR_LID_PIVOT.x - entry.x}px`;
        style['--drop-y'] = `${JAR_LID_PIVOT.y - entry.y}px`;
      }
    }
    // A separate nested group carries the glow filter, so it never clobbers
    // the near-wall tint filter on the wrapper. Always rendered so toggling
    // the glow does not remount the candy.
    const glowClass = glowing.has(id)
      ? reduced
        ? 'jar-pile__glow-static'
        : 'jar-pile__glow'
      : undefined;
    return (
      <g
        key={id}
        className={classes.join(' ')}
        style={style as CSSProperties}
        data-testid="jar-pile-candy"
        data-zone={entry.zone}
        data-escaped={entry.escaped ? 'true' : 'false'}
        data-near-wall={entry.nearWall ? 'true' : 'false'}
        onAnimationEnd={(e) => {
          if (e.target !== e.currentTarget) return;
          hopFrom.current.delete(id);
          if (dropping.current.delete(id)) rerender();
        }}
      >
        <g className={glowClass} data-testid="jar-pile-glow">
          <CandyItem
            task={entry.task}
            x={entry.x}
            y={entry.y}
            rotation={entry.rotation}
            size={DEFAULT_CANDY_SIZE * entry.sizeFactor}
            desk={entry.zone === 'desk' ? { compact } : undefined}
            sparkleOnMount={Date.now() - (contactStamp.current.get(id) ?? -Infinity) < SPARKLE_HANDOFF_MS}
            ownBadge={!layered.has(id)}
            onDragPos={entry.zone === 'desk' ? (pos) => dragStore.set(id, pos) : undefined}
          />
        </g>
      </g>
    );
  };

  const inJar = entries.filter((e) => e.zone === 'jar' && e.task.id !== selectedId);
  // Lower (closer) desk candies draw on top of higher ones.
  const desk = entries
    .filter((e) => e.zone === 'desk' && e.task.id !== selectedId && e.task.id !== spotId)
    .sort((a, b) => a.y - b.y);
  const selected = entries.find((e) => e.task.id === selectedId && e.task.id !== spotId);
  const focused = spotId ? entries.find((e) => e.task.id === spotId) : undefined;

  const { overlay, ...restScene } = sceneProps;
  const chip = scene.chip;
  const deskCandySize = DEFAULT_CANDY_SIZE * SPILL_SIZE_FACTOR;

  return (
    <JarScene
      lid={<LidAnimation phase={lid.phase} />}
      {...restScene}
      overlay={
        <>
          {overlay}
          {chip && (
            <DeskMoreChip
              hidden={chip.hidden}
              x={chip.x}
              y={chip.y}
              size={deskCandySize}
              onOpenShelf={onOpenShelf}
            />
          )}
        </>
      }
      overflow={
        <g data-testid="jar-overflow">
          {celebrations.map((e) =>
            e.celebration && e.task.kind === 'person' ? (
              <CelebrationCandy
                key={e.key}
                celebration={e.celebration}
                person={e.task}
                x={e.x}
                y={e.y}
                size={deskCandySize}
                compact={compact}
              />
            ) : null,
          )}
          {desk.map(renderEntry)}
          <BadgeLayer entries={desk.filter((e) => layered.has(e.task.id))} candySize={DEFAULT_CANDY_SIZE} store={dragStore} />
          {selected && renderEntry(selected)}
          {session && liveFocusId && (
            <>
              {/* Dims the jar, the desk and the room behind the focused candy (and takes their taps). */}
              <rect
                className="focus-dim"
                data-testid="focus-dim"
                x={-4000}
                y={-4000}
                width={8400}
                height={8800}
                fill="#07020f"
                fillOpacity={0.8}
              />
              <CandleTimer session={session} />
            </>
          )}
          {focused && renderEntry(focused)}
        </g>
      }
    >
      {inJar.map(renderEntry)}
      <BadgeLayer entries={inJar.filter((e) => layered.has(e.task.id))} candySize={DEFAULT_CANDY_SIZE} store={dragStore} />
    </JarScene>
  );
}
