import * as THREE from 'three';
import { HEX_COLS, HEX_ROWS, hexSymbol } from '../core/HexGrid';
import { landing } from '../core/Raid';
import { MAP } from '../core/maps';
import type { PlayerColor } from '../types/GameTypes';
import { currentPlayer, useGame } from '../state/game';
import { BOARD_X, BOARD_Z, CASTLES, CASTLE_HALF } from './map';
import { TEAM_LIGHT, uTime } from './materials';

/**
 * The board drawn as light on the ground: who holds which tile, and which
 * tiles a tap can act on. Two small pictures, one texel per tile, carry the
 * state; the shader works out the hexagons.
 */
const owners = new Uint8Array(HEX_COLS * HEX_ROWS * 4);
const marks = new Uint8Array(HEX_COLS * HEX_ROWS * 4);
const picture = (data: Uint8Array) => {
  const t = new THREE.DataTexture(data, HEX_COLS, HEX_ROWS, THREE.RGBAFormat);
  t.minFilter = t.magFilter = THREE.NearestFilter;
  t.needsUpdate = true;
  return t;
};
/** Per castle: where it stands, whether it stands at all (1) or can be struck now (2), and whether the pointer is on it. */
const castles = CASTLES.map((c) => new THREE.Vector4(c.x, c.z, 1, 0));
const castleTones = CASTLES.map(() => new THREE.Color());
export const hexUniforms = {
  uCastles: { value: castles },
  uCastleTones: { value: castleTones },
  uOwners: { value: picture(owners) },
  uMarks: { value: picture(marks) },
  uTurn: { value: new THREE.Color(TEAM_LIGHT.blue) },
  uDoom: { value: new THREE.Color(MAP.hazard === 'ice' ? '#7fd4ff' : '#ff5a1e') },
  /** 1 while the player picks a tile: the lines between the tiles come forward. */
  uPick: { value: 0 },
  uTime,
};

const tint = new THREE.Color();
const LIGHT_BYTES = Object.fromEntries(
  (Object.keys(TEAM_LIGHT) as PlayerColor[]).map((k) => {
    tint.set(TEAM_LIGHT[k]);
    return [k, [tint.r, tint.g, tint.b].map((v) => Math.round(v * 255))];
  }),
) as Record<PlayerColor, number[]>;

/** Copies the match into the two pictures. Called whenever the store changes. */
export function syncHexState() {
  const s = useGame.getState();
  // What is coming when this round ends: the tiles the land will strike, and those where barbarians ride in.
  const doomed = new Set((s.gs.hazard?.cells ?? []).map((c) => `${c.x},${c.y}`));
  const gate = new Set(s.gs.raid && s.gs.raid.turn === s.gs.currentTurn ? landing(s.grid, s.gs.raid).map((c) => `${c.x},${c.y}`) : []);
  for (let y = 0; y < HEX_ROWS; y++) {
    for (let x = 0; x < HEX_COLS; x++) {
      const o = (y * HEX_COLS + x) * 4;
      const cell = s.grid[y][x];
      const symbol = hexSymbol(x, y);
      const team = cell.ownerId ? s.gs.players[cell.ownerId]?.color : undefined;
      const [r, g, b] = team ? LIGHT_BYTES[team] : [0, 0, 0];
      owners[o] = r;
      owners[o + 1] = g;
      owners[o + 2] = b;
      // Held, under a castle, open, not to be entered, or not on the board at all.
      owners[o + 3] = cell.isCastle ? 240 : team ? 255 : symbol === ' ' ? 0 : 'fmt~'.includes(symbol) ? 64 : 128;
      const key = `${x},${y}`;
      marks[o] = s.phase === 'placing' && s.valid.has(key) ? 255 : gate.has(key) ? 96 : 0;
      marks[o + 1] = s.phase === 'attacking' ? (s.selected === key ? 255 : s.attackers.has(key) ? 128 : 0) : 0;
      marks[o + 2] = s.phase === 'attacking' && s.targets.has(key) ? 255 : 0;
      marks[o + 3] = (s.hover === key && s.tappable.has(key) ? 160 : 0) + (doomed.has(key) ? 80 : 0);
    }
  }
  castles.forEach((k, i) => {
    const p = s.gs.players[`player${i + 1}`];
    const struck = [...s.targets].some((key) => {
      const [x, y] = key.split(',').map(Number);
      return s.grid[y][x].isCastle && s.grid[y][x].ownerId === p.id;
    });
    k.z = !p?.isAlive ? 0 : s.phase === 'attacking' && struck ? 2 : 1;
    k.w = struck && s.hover !== null && s.targets.has(s.hover) && s.grid[+s.hover.split(',')[1]][+s.hover.split(',')[0]].ownerId === p.id ? 1 : 0;
    if (p) castleTones[i].set(TEAM_LIGHT[p.color]);
  });
  hexUniforms.uTurn.value.set(TEAM_LIGHT[currentPlayer(s.gs).color]);
  hexUniforms.uOwners.value.needsUpdate = true;
  hexUniforms.uMarks.value.needsUpdate = true;
}

export const HEX_GLSL = /* glsl */ `
  uniform sampler2D uOwners;
  uniform sampler2D uMarks;
  uniform vec3 uTurn;
  uniform vec3 uDoom;
  uniform float uPick;
  uniform vec4 uCastles[4];
  uniform vec3 uCastleTones[4];
  const vec2 CASTLE_HALF = vec2(${CASTLE_HALF[0].toFixed(3)}, ${CASTLE_HALF[1].toFixed(3)});
  const vec2 HEX_SIZE = vec2(${HEX_COLS}.0, ${HEX_ROWS}.0);
  const float HEX_W = 1.6;
  const float HEX_ROW = 1.38564;

  vec2 hexCentre(vec2 c) {
    return vec2((c.x + mod(c.y, 2.0) * 0.5 - (HEX_SIZE.x - 1.0) * 0.5) * HEX_W, (c.y - (HEX_SIZE.y - 1.0) * 0.5) * HEX_ROW);
  }
  vec2 hexCell(vec2 p) {
    float gy = p.y / HEX_ROW + (HEX_SIZE.y - 1.0) * 0.5;
    float gx = p.x / HEX_W + (HEX_SIZE.x - 1.0) * 0.5;
    float r0 = floor(gy);
    vec2 a = vec2(floor(gx - mod(r0, 2.0) * 0.5 + 0.5), r0);
    vec2 b = vec2(floor(gx - mod(r0 + 1.0, 2.0) * 0.5 + 0.5), r0 + 1.0);
    vec2 da = p - hexCentre(a);
    vec2 db = p - hexCentre(b);
    return dot(da, da) < dot(db, db) ? a : b;
  }
  vec4 hexAt(sampler2D t, vec2 c) {
    if (c.x < 0.0 || c.y < 0.0 || c.x >= HEX_SIZE.x || c.y >= HEX_SIZE.y) return vec4(0.0);
    return texelFetch(t, ivec2(c + 0.5), 0);
  }

  /** A ring in its kingdom's colour round each castle, red-hot while it can be struck. */
  vec3 castleLight(vec2 p, float time) {
    vec3 light = vec3(0.0);
    for (int i = 0; i < 4; i++) {
      vec4 k = uCastles[i];
      if (k.z < 0.5) continue;
      vec2 e = abs(p - k.xy) / CASTLE_HALF;
      if (max(e.x, e.y) > 1.5) continue;
      // A rounded box: its walls are straight, its corners are not.
      float d = (pow(pow(e.x, 3.2) + pow(e.y, 3.2), 0.3125) - 1.0) * 2.3;
      float ring = smoothstep(0.045, 0.014, abs(d));
      float glow = exp(-abs(d) * 6.0);
      if (k.z > 1.5) {
        float beat = 0.5 + 0.5 * sin(time * 3.4);
        light += vec3(1.0, 0.13, 0.03) * (smoothstep(0.085, 0.03, abs(d)) * (1.5 + beat * 0.8) + exp(-abs(d) * 2.6) * (0.5 + beat * 0.35)) + vec3(1.0, 0.9, 0.7) * ring * k.w;
      } else {
        light += uCastleTones[i] * (ring * 1.5 + glow * 0.36 * (0.9 + 0.1 * sin(time * 1.7 + k.x)));
      }
    }
    return light;
  }

  /** The light the board casts on the ground at p. */
  vec3 hexLight(vec2 p, float time) {
    float grain = max(length(dFdx(p)), length(dFdy(p)));
    vec3 round = castleLight(p, time);
    if (abs(p.x) > ${(BOARD_X + 2.4).toFixed(2)} || abs(p.y) > ${(BOARD_Z + 2.2).toFixed(2)}) return round;
    vec2 c = hexCell(p);
    vec2 q = p - hexCentre(c);
    vec4 me = hexAt(uOwners, c);
    // Under a castle there are no tiles to see.
    if (me.a > 0.9 && me.a < 0.97) return round;
    vec4 mark = hexAt(uMarks, c);
    bool held = me.a > 0.9;
    // No line is thinner than what the screen can show; otherwise it breaks into dots.
    float fine = grain * 0.75;
    float edge = 10.0;
    vec3 light = vec3(0.0);
    float line = 0.0;
    float halo = 0.0;
    float inner = 0.0;
    float open = 0.0;
    for (int k = 0; k < 6; k++) {
      float a = float(k) * 1.0471976;
      vec2 n = vec2(cos(a), sin(a));
      float d = HEX_W * 0.5 - dot(q, n);
      edge = min(edge, d);
      if (d > 0.75) continue;
      vec4 o = hexAt(uOwners, hexCell(hexCentre(c) + n * HEX_W));
      bool other = o.a > 0.9;
      bool wall = other && o.a < 0.97;
      bool same = held && other && distance(o.rgb, me.rgb) < 0.02;
      if (held && !same) {
        line = max(line, smoothstep(0.024 + fine, 0.008 + fine * 0.3, abs(d - 0.04)));
        halo += exp(-d * 6.5);
      } else if (same) {
        if (!wall) inner = max(inner, smoothstep(0.02 + fine, 0.0, d));
      }
      if (other && !same && !wall) light += o.rgb * exp(-d * 11.0) * 0.42;
      if (!held && (!other || wall) && (me.a > 0.4 || o.a > 0.4)) open = max(open, smoothstep(0.012 + fine, 0.004, d));
    }
    float breathe = 0.88 + 0.12 * sin(time * 1.7 + p.x * 0.6 + p.y * 0.4);
    if (held) light += me.rgb * (line * 1.7 + halo * 0.5 * breathe + inner * (0.3 + 0.25 * uPick) + 0.055);
    light += vec3(0.42, 0.44, 0.34) * open * (0.2 + 0.3 * uPick);

    // Tiles a tap can act on.
    float beat = 0.5 + 0.5 * sin(time * 3.4 - length(q) * 2.0);
    float ring = smoothstep(0.045, 0.012, abs(edge - 0.085));
    float fade = exp(-(edge - 0.085) * 4.0) * step(0.085, edge);
    if (mark.r > 0.5) light += mix(uTurn, vec3(1.0), 0.16) * (ring * (0.9 + beat * 0.5) + fade * 0.34 + 0.1 + beat * 0.07);
    if (mark.g > 0.4) {
      float chosen = step(0.9, mark.g);
      light += vec3(1.0, 0.72, 0.25) * (ring * (0.8 + chosen) + fade * (0.25 + chosen * 0.35));
    }
    if (mark.b > 0.5) light += vec3(1.0, 0.27, 0.06) * (ring * (1.5 + beat) + fade * 0.62 + 0.12 + beat * 0.14);
    // Purple where barbarians will come from; a warning, and slanting stripes that run, where the land will strike.
    if (mark.r > 0.25 && mark.r < 0.5) light += vec3(0.62, 0.2, 1.0) * (ring * (0.6 + beat) + fade * 0.4 + 0.07 + beat * 0.08);
    if ((mark.a > 0.2 && mark.a < 0.5) || mark.a > 0.8) {
      float stripe = smoothstep(0.35, 0.5, abs(fract((p.x + p.y) * 1.1 - time * 0.35) - 0.5) * 1.4) * step(0.085, edge);
      light += uDoom * (ring * (1.0 + beat * 0.8) + fade * 0.35 + stripe * 0.3 + 0.06);
    }
    if (mark.a > 0.5) light += vec3(1.0, 0.95, 0.8) * (ring * 1.5 + fade * 0.35 + 0.3);
    return light + round;
  }
`;
