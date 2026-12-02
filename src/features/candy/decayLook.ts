import type { DecayStage } from '../tasks/taskTypes';

/**
 * Pure per-stage look parameters for a candy.
 * Glow halo, wisps and crack lines are the non-color distinguishing
 * attributes between stages (Requirements 7.12 and 12.6).
 */
export interface DecayLook {
  highlightOpacity: number;
  sparkleOpacity: number;
  /** CSS filter string for the monster body. 'none' when untouched. Reference only, see bodyFx. */
  bodyFilter: string;
  /** The same look as numbers for the SVG <filter> on the body group. null when untouched (Fresh). */
  bodyFx: BodyFx | null;
  /** 0 none, 1 faint purple halo, 2 strong halo. */
  glowLevel: 0 | 1 | 2;
  /** Number of ghostly wisp paths (0, or 3 for Haunted). */
  wisps: number;
  /** Dark warning crack lines (Cursed only). */
  cracks: boolean;
  /** Sickly green halo (Cursed only). Haunted stays purple. */
  greenGlow: boolean;
  /** Brighter, wider moon-pale rim light on both edges so the silhouette reads on the dark desk (Cursed only). */
  strongRim: boolean;
  /** Darker, wider contact shadow (Cursed only). */
  strongShadow: boolean;
}

/** One soft glow: a CSS drop-shadow(0 0 blur rgba(r, g, b, opacity)). */
export interface BodyGlow {
  /** CSS blur radius in px. The SVG feDropShadow stdDeviation is half of it. */
  blur: number;
  r: number;
  g: number;
  b: number;
  opacity: number;
}
/** The body look as plain numbers, so it can drive both a CSS filter and an SVG <filter>. */
export interface BodyFx {
  saturate: number;
  brightness: number;
  glows: BodyGlow[];
}
/** The CSS filter string for a BodyFx (reference look, and what Chrome used before). */
export function bodyFxToCss(fx: BodyFx): string {
  const glows = fx.glows.map((g) => `drop-shadow(0 0 ${g.blur}px rgba(${g.r}, ${g.g}, ${g.b}, ${g.opacity}))`);
  return [`saturate(${fx.saturate})`, `brightness(${fx.brightness})`, ...glows].join(' ');
}
/**
 * Safari ignores CSS filter on SVG elements, so MonsterShape draws the body look with an SVG
 * <filter> built from this. The CSS string stays in `bodyFilter` as the reference.
 */
function fx(saturate: number, brightness: number, glows: BodyGlow[] = []) {
  const bodyFx: BodyFx = { saturate, brightness, glows };
  return { bodyFx, bodyFilter: bodyFxToCss(bodyFx) };
}
const GLOW_FAINT: BodyGlow = { blur: 3, r: 176, g: 110, b: 255, opacity: 0.55 };
const GLOW_STRONG: BodyGlow = { blur: 6, r: 190, g: 120, b: 255, opacity: 0.95 };
/**
 * Cursed glow colors (static, no animation in any motion mode):
 * - green: #9be37a (token --color-cursed-glow). Back halo in DecayOverlay:
 *   radial gradient 0.6 at the core, 0.35 at 55 percent, faint purple 0.14 at
 *   80 percent, 0 at the edge, r=70 (was 0.4, 0.2, 0.12, r=64). The halo
 *   overflows the 100x100 candy box (the candy svg has overflow visible).
 *   Body drop-shadow: 7px at 0.65 (was 5px at 0.45).
 * - purple hint: 9px at rgba(176, 110, 255, 0.35), unchanged, so Cursed still
 *   belongs to the purple haunted family.
 */
const GLOW_CURSED: BodyGlow[] = [
  { blur: 7, r: 155, g: 227, b: 122, opacity: 0.65 },
  { blur: 9, r: 176, g: 110, b: 255, opacity: 0.35 },
];
const NOT_CURSED = { greenGlow: false, strongRim: false, strongShadow: false };

const LOOKS: Record<DecayStage, DecayLook> = {
  Fresh: {
    highlightOpacity: 0.75,
    sparkleOpacity: 0.9,
    bodyFilter: 'none',
    bodyFx: null,
    glowLevel: 0,
    wisps: 0,
    cracks: false,
    ...NOT_CURSED,
  },
  Dull: {
    highlightOpacity: 0.35,
    sparkleOpacity: 0.3,
    ...fx(0.75, 0.92),
    glowLevel: 0,
    wisps: 0,
    cracks: false,
    ...NOT_CURSED,
  },
  Spooky: {
    highlightOpacity: 0.31,
    sparkleOpacity: 0.25,
    ...fx(0.7, 0.88, [GLOW_FAINT]),
    glowLevel: 1,
    wisps: 0,
    cracks: false,
    ...NOT_CURSED,
  },
  Haunted: {
    highlightOpacity: 0.26,
    sparkleOpacity: 0.2,
    ...fx(0.65, 0.85, [GLOW_STRONG]),
    glowLevel: 2,
    wisps: 3,
    cracks: false,
    ...NOT_CURSED,
  },
  Cursed: {
    highlightOpacity: 0.13,
    sparkleOpacity: 0.1,
    ...fx(0.15, 0.72, GLOW_CURSED),
    glowLevel: 2,
    wisps: 0,
    cracks: true,
    greenGlow: true,
    strongRim: true,
    strongShadow: true,
  },
};

export function decayLook(stage: DecayStage): DecayLook {
  return LOOKS[stage];
}
