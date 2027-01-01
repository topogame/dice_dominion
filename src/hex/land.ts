/**
 * How each land looks: its light, its soil, its river and what hangs in the
 * air. Chosen once, with the page (core/maps.ts), so the shaders can carry the
 * numbers as plain constants.
 */
import { MAP, type MapId } from '../core/maps';

type Rgb = [number, number, number];
/** The middle of the board's first row of tiles, as in map.ts. */
const BOARD_BACK = ((MAP.rows.length - 1) / 2) * 1.38564;

interface Look {
  /** The picture behind everything, in public/hex. */
  far: string;
  /** Running water, ice that carries squads, molten rock, or no river at all. */
  river: 'water' | 'ice' | 'lava' | null;
  sun: { color: string; power: number };
  /** Light from the sky, and what the ground throws back. */
  round: { sky: string; ground: string; power: number };
  fill: { color: string; power: number };
  /** The mist the land rises from: its depth and height, and its banks from thin to thick. */
  mist: { deep: Rgb; high: Rgb; thin: Rgb; thick: Rgb };
  /** Rock: its own tone, and what lies on it where it faces the sky. */
  rock: Rgb;
  cover: { tone: string; strength: number };
  /** Leaves of broad trees, pines and shrubs; `bare` is the share of trees with nothing left on them. */
  leaves: { broad: [string, string]; pine: [string, string]; shrub: string; bare: number };
  /** GLSL that turns the meadow into this land's soil; works on \`land\`, \`dirtC\`, \`dirtK\` and \`tilt\`. */
  soil: string;
  /** The same for bare rock, \`rockC\`. */
  cliff: string;
  /** Light of its own, added to \`totalEmissiveRadiance\`. */
  glow: string;
  /** Snow on roofs and walls. */
  snow: boolean;
  weather: 'snow' | 'embers' | 'dust' | null;
}

const LOOKS: Record<MapId, Look> = {
  vale: {
    far: 'far.webp',
    river: 'water',
    // The sun is going down behind the right-hand mountains.
    sun: { color: '#ffc58a', power: 3.1 },
    round: { sky: '#9db6da', ground: '#332d20', power: 1.2 },
    fill: { color: '#b9cdf0', power: 1.15 },
    mist: { deep: [0.0052, 0.0088, 0.0135], high: [0.016, 0.028, 0.04], thin: [0.035, 0.056, 0.076], thick: [0.12, 0.162, 0.196] },
    rock: [1.22, 1.24, 1.32],
    cover: { tone: 'vec3(0.075, 0.105, 0.028) * (0.6 + diffuseColor.g * 2.6)', strength: 1 },
    leaves: { broad: ['#c2cf9a', '#d7dfae'], pine: ['#a4bda6', '#b9cdb4'], shrub: '#c9d29a', bare: 0 },
    soil: '',
    cliff: '',
    glow: '',
    snow: false,
    weather: null,
  },
  frost: {
    far: 'far-frost.webp',
    river: 'ice',
    sun: { color: '#ffc9a4', power: 2.5 },
    round: { sky: '#8fb0e6', ground: '#3a4458', power: 1.15 },
    fill: { color: '#a8c4f4', power: 1.0 },
    mist: { deep: [0.01, 0.018, 0.034], high: [0.03, 0.05, 0.085], thin: [0.06, 0.092, 0.14], thick: [0.2, 0.26, 0.35] },
    rock: [1.05, 1.15, 1.35],
    cover: { tone: 'vec3(0.38, 0.45, 0.57)', strength: 1.6 },
    leaves: { broad: ['#7d9488', '#8aa092'], pine: ['#7d9f92', '#8fb0a0'], shrub: '#7f9488', bare: 0.35 },
    soil: /* glsl */ `
      float drift = depthNoise(lp * 0.55) * 0.6 + depthNoise(lp * 1.7 + 4.0) * 0.28 + depthNoise(lp * 6.1) * 0.12;
      vec3 snow = vec3(0.215, 0.268, 0.365) * (0.7 + 0.5 * drift);
      // Grass stands out of it where it lies thin, and feet have worn it down to dirty ice.
      float tufts = smoothstep(0.06, 0.16, near.g) * smoothstep(0.52, 0.34, drift);
      snow = mix(snow, land * vec3(1.5, 1.35, 1.2), tufts * 0.8);
      land = mix(snow, dirtC * 1.5 + vec3(0.055, 0.062, 0.078), dirtK * (1.0 - vField.w) * 0.72);
      tilt *= mix(0.3, 0.8, max(dirtK, tufts));
      float ice = smoothstep(0.3, 0.6, vField.w) * smoothstep(-${(BOARD_BACK + 2).toFixed(2)}, -${(BOARD_BACK + 1).toFixed(2)}, lp.y);
      if (ice > 0.0) {
        // Ice: cloudy, with long cracks. It opens when the land breaks it, and closes again.
        vec2 at = lp * 1.15;
        vec2 cellAt = floor(at);
        float d1 = 9.0;
        float d2 = 9.0;
        for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
          vec2 q = cellAt + vec2(i, j);
          vec2 o = q + 0.5 + 0.42 * sin(vec2(depthHash(q), depthHash(q + 7.3)) * 6.28);
          float d = distance(at, o);
          if (d < d1) { d2 = d1; d1 = d; } else d2 = min(d2, d);
        }
        float gap = d2 - d1;
        float open = uThaw * (0.55 + 0.45 * depthNoise(lp * 2.0));
        vec3 sheet = mix(vec3(0.022, 0.085, 0.15), vec3(0.075, 0.185, 0.27), smoothstep(0.25, 0.75, depthNoise(lp * 1.3 + 2.0) * 0.6 + depthNoise(lp * 4.0) * 0.4));
        sheet += vec3(0.16, 0.24, 0.28) * smoothstep(0.055, 0.01, gap) * (0.3 + 0.7 * depthNoise(lp * 3.0));
        sheet = mix(sheet, snow, smoothstep(0.66, 0.86, drift) * 0.5 + (1.0 - smoothstep(0.45, 0.85, vField.w)) * 0.45);
        sheet = mix(vec3(0.008, 0.03, 0.05), sheet, smoothstep(open * 0.55 - 0.03, open * 0.55 + 0.03, gap));
        land = mix(land, sheet, ice);
        tilt *= 1.0 - ice * 0.9;
        landSheen = ice;
      }`,
    cliff: 'rockC = mix(rockC * vec3(0.95, 1.05, 1.3), vec3(0.5, 0.6, 0.78), smoothstep(0.35, 0.75, ln.y + depthNoise(lp * 2.2) * 0.35 - 0.1) * 0.8);',
    glow: '',
    snow: true,
    weather: 'snow',
  },
  ash: {
    far: 'far-ash.webp',
    river: 'lava',
    sun: { color: '#ff9c5e', power: 2.9 },
    round: { sky: '#b08a86', ground: '#40201a', power: 1.1 },
    fill: { color: '#d8b4ae', power: 1.05 },
    mist: { deep: [0.012, 0.0062, 0.0058], high: [0.04, 0.02, 0.017], thin: [0.072, 0.035, 0.03], thick: [0.21, 0.105, 0.078] },
    rock: [0.86, 0.78, 0.8],
    cover: { tone: 'vec3(0.06, 0.053, 0.052)', strength: 0.9 },
    leaves: { broad: ['#8a5836', '#9c613a'], pine: ['#6b584c', '#786253'], shrub: '#84583c', bare: 0.7 },
    soil: /* glsl */ `
      float drift = depthNoise(lp * 0.5 + 3.0) * 0.6 + depthNoise(lp * 1.9) * 0.4;
      float lumen = dot(land, vec3(0.3, 0.6, 0.1));
      // Ash over black earth, a little dry grass left between.
      land = mix(vec3(lumen) * vec3(0.82, 0.68, 0.62) + vec3(0.012, 0.01, 0.01), vec3(0.085, 0.076, 0.075) * (0.7 + 0.6 * drift), smoothstep(0.42, 0.7, drift) * 0.75);
      land = mix(land, dirtC * vec3(0.86, 0.76, 0.7), dirtK * 0.75);
      land = mix(land, vec3(0.02, 0.014, 0.013), vField.w * 0.85);`,
    cliff: 'rockC *= vec3(0.72, 0.62, 0.62);',
    glow: /* glsl */ `
      // The river lights its banks; here and there the earth has split and glows.
      totalEmissiveRadiance += vec3(1.0, 0.26, 0.04) * vField.w * vField.w * 0.34 * smoothstep(0.12, -0.06, vLand.y) * (0.85 + 0.15 * sin(uTime * 1.3 + lp.y));
      float split = abs(depthNoise(lp * 1.25 + 1.3 * depthNoise(lp * 2.6)) - 0.5);
      float where = smoothstep(0.6, 0.78, depthNoise(lp * 0.33 + 11.0)) * (1.0 - dirtK);
      totalEmissiveRadiance += vec3(1.3, 0.3, 0.04) * (smoothstep(0.022, 0.0, split) * 1.5 + smoothstep(0.12, 0.0, split) * 0.16) * where * (0.7 + 0.3 * sin(uTime * 0.9 + lp.x * 2.0 + lp.y));`,
    snow: false,
    weather: 'embers',
  },
  steppe: {
    far: 'far-steppe.webp',
    river: null,
    sun: { color: '#ffb061', power: 3.5 },
    round: { sky: '#c9b9b4', ground: '#4a361c', power: 1.15 },
    fill: { color: '#e6cdb4', power: 1.05 },
    mist: { deep: [0.03, 0.02, 0.013], high: [0.075, 0.05, 0.034], thin: [0.13, 0.088, 0.058], thick: [0.34, 0.235, 0.15] },
    rock: [1.55, 1.24, 0.98],
    cover: { tone: 'vec3(0.17, 0.115, 0.04) * (0.6 + diffuseColor.g * 2.0)', strength: 0.9 },
    leaves: { broad: ['#d8c474', '#e2c87c'], pine: ['#a9a866', '#b5b06e'], shrub: '#dfc274', bare: 0 },
    soil: /* glsl */ `
      float drift = depthNoise(lp * 0.42 + 6.0) * 0.6 + depthNoise(lp * 1.5) * 0.4;
      // The wind runs through the dry grass in long waves.
      float wave = depthNoise(vec2(lp.x * 0.28 - uTime * 0.34, lp.y * 0.55 + uTime * 0.05));
      float lumen = dot(land, vec3(0.3, 0.6, 0.1));
      vec3 straw = mix(vec3(3.2, 2.12, 0.7), vec3(2.0, 1.55, 0.58), smoothstep(0.35, 0.7, drift));
      land = mix(lumen * straw * (0.86 + 0.34 * smoothstep(0.35, 0.75, wave)), dirtC * vec3(1.75, 1.28, 0.86), dirtK);`,
    cliff: 'rockC *= vec3(1.6, 1.2, 0.86);',
    glow: '',
    snow: false,
    weather: 'dust',
  },
};

export const LAND = LOOKS[MAP.id];
export const glVec = (c: Rgb) => `vec3(${c.map((v) => v.toFixed(4)).join(', ')})`;
/** How far the ice stands open: 0 whole, 1 broken into floes. */
export const uThaw = { value: 0 };
