import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { sound } from '../audio/sound';
import { fx, isPerson, useGame, type FxEvent } from '../state/game';
import { cellToWorld } from '../theme';
import {
  FIRE, FLIGHT, LITE, PILLAR, RING, SCORCH, SHIELD, SMOKE, SPARK, STAR, battle, blast, bolt, chip, chips, dropBolts, dust, embers, flash, flyBolts, glyph, glyphs, impact, light, puff, puffs, uBattle, type Vec,
} from './battle';
import { CASTLES, groundHeight } from './map';
import { TEAM_LIGHT } from './materials';

const NOISE = /* glsl */ `
  float bh(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }
  float bn(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(bh(i), bh(i + vec2(1, 0)), f.x), mix(bh(i + vec2(0, 1)), bh(i + vec2(1, 1)), f.x), f.y);
  }`;

/** Colours come out multiplied by their cover: no cover at all adds light, full cover hides what is behind. */
const blended = {
  transparent: true,
  depthWrite: false,
  blending: THREE.CustomBlending,
  blendSrc: THREE.OneFactor,
  blendDst: THREE.OneMinusSrcAlphaFactor,
} as const;

/** Smoke, fire, sparks and stars, all facing the camera. */
const puffMaterial = () =>
  new THREE.ShaderMaterial({
    ...blended,
    uniforms: { uNow: uBattle },
    vertexShader: /* glsl */ `
      attribute vec4 aFrom, aVel, aSize, aTint;
      uniform float uNow;
      varying vec2 vP;
      varying vec4 vTint;
      varying vec3 vK; // age 0..1, kind, seed
      void main() {
        float age = uNow - aFrom.w;
        float k = age / aVel.w;
        float kind = floor(aTint.w);
        gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
        vP = position.xy;
        vTint = vec4(aTint.rgb, fract(aTint.w));
        vK = vec3(k, kind, fract(aFrom.x * 7.13 + aFrom.z * 3.77 + aFrom.w * 1.31));
        if (k < 0.0 || k >= 1.0) return;
        float drag = max(aSize.z, 0.001);
        float slowed = exp(-drag * age);
        vec3 p = aFrom.xyz + aVel.xyz * (1.0 - slowed) / drag;
        p.y -= 0.5 * aSize.w * age * age;
        vec3 v = aVel.xyz * slowed - vec3(0.0, aSize.w * age, 0.0);
        if (kind > 1.5 && kind < 2.5) p.y = max(p.y, 0.04);
        float size = mix(aSize.x, aSize.y, kind < 0.5 ? 1.0 - (1.0 - k) * (1.0 - k) : k);
        vec4 at = viewMatrix * modelMatrix * vec4(p, 1.0);
        if (kind > 1.5 && kind < 2.5) {
          vec2 dir = (viewMatrix * vec4(v, 0.0)).xy;
          float speed = length(dir);
          dir = speed > 0.001 ? dir / speed : vec2(0.0, 1.0);
          at.xy += dir * position.y * (size + speed * 0.028) + vec2(-dir.y, dir.x) * position.x * size;
        } else {
          float turn = vK.z * 6.28 + (kind < 0.5 ? age * (vK.z - 0.5) * 1.2 : 0.0);
          at.xy += mat2(cos(turn), sin(turn), -sin(turn), cos(turn)) * position.xy * size;
        }
        gl_Position = projectionMatrix * at;
      }`,
    fragmentShader: /* glsl */ `
      varying vec2 vP;
      varying vec4 vTint;
      varying vec3 vK;
      ${NOISE}
      void main() {
        float k = vK.x;
        float d = length(vP);
        vec4 c;
        if (vK.y < 0.5) {
          float n = bn(vP * 1.7 + vK.z * 31.0) * 0.6 + bn(vP * 3.9 - vK.z * 17.0) * 0.4;
          float m = smoothstep(1.0, 0.25, d + (n - 0.5) * 0.95) * smoothstep(0.0, 0.1, k) * (1.0 - smoothstep(0.35, 1.0, k)) * vTint.a;
          c = vec4(vTint.rgb * (0.62 + 0.75 * n) * m, m);
        } else if (vK.y < 1.5) {
          float n = bn(vP * 2.6 + vK.z * 23.0 + vec2(0.0, k * 3.0));
          float m = pow(max(0.0, 1.0 - d), 1.4) * (0.45 + n) * (1.0 - k) * vTint.a;
          c = vec4(mix(vTint.rgb * 2.2, vTint.rgb * 3.4 + 0.6, pow(max(0.0, 1.0 - d), 3.0) * (1.0 - k)) * m, 0.0);
        } else if (vK.y < 2.5) {
          float m = (1.0 - abs(vP.x)) * smoothstep(1.0, 0.3, abs(vP.y)) * (1.0 - k * k);
          c = vec4(vTint.rgb * 3.4 * m, 0.0);
        } else {
          vec2 q = abs(vP);
          float cross = exp(-q.x * 26.0) * smoothstep(1.0, 0.0, q.y) + exp(-q.y * 26.0) * smoothstep(1.0, 0.0, q.x);
          float m = (cross * 1.1 + exp(-d * 7.0) * 1.5 * smoothstep(1.0, 0.6, d)) * (1.0 - k) * (1.0 - k) * vTint.a;
          c = vec4(vTint.rgb * 2.0 * m, 0.0);
        }
        gl_FragColor = c;
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });

/** Rings on the ground, pillars of light, scorched earth, and the shimmer of walls that hold. */
const glyphMaterial = () =>
  new THREE.ShaderMaterial({
    ...blended,
    uniforms: { uNow: uBattle },
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      attribute vec4 aFrom, aLook, aTint;
      uniform float uNow;
      varying vec2 vP;
      varying vec4 vTint;
      varying vec2 vK;
      void main() {
        float k = (uNow - aFrom.w) / aLook.z;
        gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
        vP = position.xy;
        vTint = aTint;
        vK = vec2(k, aLook.w);
        if (k < 0.0 || k >= 1.0) return;
        vec3 p = aFrom.xyz;
        vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
        if (aLook.w < 0.5 || (aLook.w > 1.5 && aLook.w < 2.5)) {
          p.xz += position.xy * mix(aLook.x, aLook.y, 1.0 - (1.0 - k) * (1.0 - k));
        } else if (aLook.w < 1.5) {
          p += normalize(vec3(right.x, 0.0, right.z)) * position.x * aLook.x + vec3(0.0, (position.y * 0.5 + 0.5) * aLook.y, 0.0);
        } else {
          vec3 up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
          p += (right * position.x + up * position.y) * aLook.x;
        }
        gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(p, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      varying vec2 vP;
      varying vec4 vTint;
      varying vec2 vK;
      uniform float uNow;
      ${NOISE}
      void main() {
        float k = vK.x;
        float d = length(vP);
        vec4 c = vec4(0.0);
        if (vK.y < 0.5) {
          float m = (smoothstep(0.16, 0.0, abs(d - 0.8)) + smoothstep(0.9, 0.2, d) * 0.16) * step(d, 1.0) * (1.0 - k) * (1.0 - k) * vTint.a;
          c = vec4(vTint.rgb * 2.2 * m, 0.0);
        } else if (vK.y < 1.5) {
          float h = vP.y * 0.5 + 0.5;
          float x = abs(vP.x);
          float rays = 0.55 + 0.75 * bn(vec2(vP.x * 7.0, h * 1.5 - uNow * 1.6));
          float m = (smoothstep(1.0, 0.0, x) * 0.5 + exp(-x * x * 26.0)) * pow(1.0 - h, 1.5) * smoothstep(0.0, 0.03, h) * rays * smoothstep(0.0, 0.12, k) * (1.0 - smoothstep(0.45, 1.0, k)) * vTint.a;
          c = vec4(vTint.rgb * 1.8 * m, 0.0);
        } else if (vK.y < 2.5) {
          float n = bn(vP * 3.0 + 5.0) * 0.6 + bn(vP * 8.0) * 0.4;
          float m = smoothstep(1.0, 0.1, d + (n - 0.5) * 0.8) * (1.0 - smoothstep(0.6, 1.0, k)) * smoothstep(0.0, 0.01, k) * vTint.a;
          c = vec4(vTint.rgb * m, m);
        } else {
          float rim = smoothstep(0.55, 0.97, d) * step(d, 1.0) * smoothstep(1.0, 0.97, d);
          vec2 q = vP * 7.0;
          q.x += floor(q.y / 0.866) * 0.5;
          float cells = smoothstep(0.32, 0.5, max(abs(fract(q.x) - 0.5), abs(fract(q.y / 0.866) - 0.5)));
          float sweep = exp(-pow((d - k * 1.3) * 7.0, 2.0));
          float m = (rim * 0.8 + cells * sweep * 0.9 + sweep * 0.2) * step(d, 1.0) * (1.0 - k) * vTint.a;
          c = vec4(vTint.rgb * 1.8 * m, 0.0);
        }
        gl_FragColor = c;
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });

/** Splinters and stones: they fly, bounce once and lie there a moment. */
function chipMaterial() {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.85 });
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uNow = uBattle;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
         attribute vec4 aFrom, aVel, aShape, aTint;
         uniform float uNow;
         varying vec3 vChip;
         vec3 ddTurn(vec3 v, vec3 axis, float a) {
           return v * cos(a) + cross(axis, v) * sin(a) + axis * dot(axis, v) * (1.0 - cos(a));
         }`,
      )
      .replace(
        '#include <beginnormal_vertex>',
        `float age = uNow - aFrom.w;
         float life = age / aVel.w;
         const float G = 9.0;
         float drop = max(0.0, aFrom.y - aTint.w);
         float hit = (aVel.y + sqrt(max(0.0, aVel.y * aVel.y + 2.0 * G * drop))) / G;
         float bounce = 0.32 * (G * hit - aVel.y);
         float hop = 2.0 * bounce / G;
         float after = clamp(age - hit, 0.0, hop);
         float air = min(age, hit);
         vec3 axis = normalize(vec3(sin(aShape.w * 40.0), cos(aShape.w * 91.0), sin(aShape.w * 63.0 + 1.0)) + 0.001);
         float angle = (air + after * 0.6) * (6.0 + aShape.w * 15.0);
         vec3 objectNormal = ddTurn(normal, axis, angle);
         #ifdef USE_TANGENT
           vec3 objectTangent = vec3(tangent.xyz);
         #endif`,
      )
      .replace(
        '#include <begin_vertex>',
        `float shown = life >= 0.0 && life < 1.0 ? smoothstep(1.0, 0.8, life) : 0.0;
         vec3 transformed = ddTurn(position * aShape.xyz * shown, axis, angle);
         transformed.xz += aFrom.xz + aVel.xz * (air + after * 0.45);
         transformed.y += age < hit ? aFrom.y + aVel.y * age - 0.5 * G * age * age : aTint.w + bounce * after - 0.5 * G * after * after;
         transformed.y += 0.02;
         vChip = aTint.rgb;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vChip;')
      .replace('#include <color_fragment>', 'diffuseColor.rgb *= vChip;');
  };
  m.customProgramCacheKey = () => 'battle-chip';
  return m;
}

const rand = (a: number, b: number) => a + Math.random() * (b - a);
const cell = (c: { x: number; y: number }): Vec => {
  const [x, z] = cellToWorld(c.x, c.y);
  return [x, groundHeight(x, z), z];
};
const placeOf = (id: string) => CASTLES[Number(id.slice(-1)) - 1];

/** A castle's wall as seen from a tile: where bolts strike it, and where its archers stand. */
function wall(castle: { x: number; z: number }, from: Vec, high: boolean): Vec {
  const a = Math.atan2(from[2] - castle.z, from[0] - castle.x) + rand(-0.55, 0.55);
  const r = high ? rand(1.2, 1.7) : rand(1.5, 2.1);
  return [castle.x + Math.cos(a) * r, high ? rand(1.5, 2.3) : rand(0.6, 2), castle.z + Math.sin(a) * r];
}

/** Where one arrow or stone of a shot at a squad comes down. */
const near = (c: Vec, spread: number): Vec => [c[0] + rand(-spread, spread), c[1] + rand(0.05, 0.45), c[2] + rand(-spread, spread)];

/** Arrows with burning heads, in two volleys; `hit` says whether they find their mark. */
function arrows(from: Vec, aim: () => Vec, n: number, impactAt: number, hit: boolean, brief: boolean) {
  const time = FLIGHT.archer;
  for (let wave = 0; wave < (brief ? 1 : 2); wave++)
    for (let i = 0; i < n; i++) {
      const to = aim();
      if (!hit) for (const k of [0, 2] as const) to[k] += rand(-0.55, 0.55);
      const start = Math.max(0, impactAt - time) + wave * 0.16 + i * 0.02;
      bolt([from[0] + rand(-0.5, 0.5), from[1] + 0.72, from[2] + rand(-0.3, 0.3)], to, start, time, rand(0.9, 1.5), '#ffcf8a', () => {
        puff({ kind: STAR, at: to, life: 0.16, size: [0.05, 0.42], color: '#ffd9a0', alpha: 0.7 });
        for (let q = 0; q < (brief ? 2 : 4); q++) puff({ kind: SPARK, at: to, v: [rand(-1.6, 1.6), rand(0.6, 2.6), rand(-1.6, 1.6)], life: rand(0.25, 0.5), size: [0.018, 0.006], color: '#ffb347', drag: 1, fall: 8 });
        if (i % 2) chip(to, [rand(-0.6, 0.6), rand(0.8, 2), rand(-0.6, 0.6)], [0.014, rand(0.14, 0.24), 0.014], '#b98a52', rand(0.9, 1.4), 0.05);
      }, 0.5);
    }
}

/** A burning stone, thrown high. */
function stone(from: Vec, to: Vec, impactAt: number, land: () => void) {
  const time = FLIGHT.siege;
  battle.after(Math.max(0, impactAt - time), () => {
    for (let i = 0; i < 4; i++) dust(from[0] + rand(-0.4, 0.4), from[1], from[2] + rand(-0.4, 0.4), rand(-0.6, 0.6), rand(-0.6, 0.6));
  });
  bolt([from[0], from[1] + 1.1, from[2]], to, Math.max(0, impactAt - time), time, 1.9, '#ff8a32', land, 2.3);
}

/** The land strikes one tile. */
function strike(kind: 'ice' | 'fire' | 'dragon', at: Vec, i: number, impactAt: number) {
  const [x, y, z] = at;
  if (kind === 'ice') {
    // Cracks run through the ice, then it gives way.
    battle.after(impactAt * 0.35 + i * 0.03, () => {
      glyph(RING, [x, y + 0.06, z], [0.15, 0.9], 0.5, '#bfe8ff', 0.9);
      for (let q = 0; q < 5; q++) chip([x + rand(-0.4, 0.4), y + 0.05, z + rand(-0.4, 0.4)], [rand(-0.3, 0.3), rand(0.5, 1.4), rand(-0.3, 0.3)], [rand(0.03, 0.07), 0.02, rand(0.03, 0.08)], '#dff2ff', 0.7, y);
    });
    battle.after(impactAt + i * 0.05, () => {
      light([x, y + 1, z], '#8fd0ff', 12, 4);
      for (let q = LITE ? 9 : 16; q--; ) {
        const s = rand(0.07, 0.2);
        chip([x + rand(-0.5, 0.5), y + 0.05, z + rand(-0.5, 0.5)], [rand(-1.2, 1.2), rand(1.8, 4.2), rand(-1.2, 1.2)], [s, 0.05, s * rand(0.6, 1.4)], q % 3 ? '#d4ecfa' : '#9cc9e6', rand(1, 1.6), y - 0.1);
      }
      for (let q = LITE ? 10 : 18; q--; ) puff({ kind: SMOKE, at: [x + rand(-0.35, 0.35), y, z + rand(-0.35, 0.35)], v: [rand(-0.7, 0.7), rand(1.4, 3.6), rand(-0.7, 0.7)], life: rand(0.5, 1), size: [0.1, rand(0.25, 0.5)], color: '#c9e6f5', alpha: 0.6, drag: 1, fall: 4 });
      glyph(RING, [x, y + 0.07, z], [0.2, 1.5], 0.8, '#9fdcff', 0.9);
    });
  } else if (kind === 'fire') {
    // Burning rock out of the sky.
    const from: Vec = [x + rand(-2, 1), 8, z - 7];
    bolt(from, [x, y + 0.1, z], i * 0.12, impactAt, 2.5, '#ff6a1c', () => {
      blast([x, y + 0.2, z], 0.85, y, '#4a3a34');
      glyph(SCORCH, [x, y + 0.05, z], [0.7, 1.05], 14, '#140806', 0.8);
      glyph(RING, [x, y + 0.08, z], [0.2, 1.7], 0.6, '#ff9a4a', 0.9);
      fx.emit({ type: 'shake', strength: 0.45 });
    }, 2.6);
  } else {
    // The dragon's breath sets the tile alight; the flames last a little.
    const late = impactAt + i * 0.13;
    battle.after(late, () => {
      light([x, y + 1, z], '#ff8a3c', 20, 3);
      glyph(SCORCH, [x, y + 0.05, z], [0.8, 1.1], 14, '#120a05', 0.75);
      for (let q = LITE ? 14 : 26; q--; ) puff({ kind: FIRE, at: [x + rand(-0.6, 0.6), y + rand(0, 0.3), z + rand(-0.6, 0.6)], v: [rand(-0.4, 0.4), rand(0.6, 2.4), rand(-0.4, 0.4)], life: rand(0.4, 1.1), size: [0.3, rand(0.05, 0.14)], color: q % 3 ? '#ff7a22' : '#ffc866', drag: 1.2, delay: rand(0, 0.7) });
      for (let q = LITE ? 4 : 8; q--; ) puff({ kind: SMOKE, at: [x + rand(-0.5, 0.5), y + 0.3, z + rand(-0.5, 0.5)], v: [rand(-0.3, 0.3), rand(0.7, 1.5), rand(-0.3, 0.3)], life: rand(1.2, 2.2), size: [0.25, rand(0.6, 1)], color: '#3a302a', alpha: 0.5, drag: 0.8, fall: -0.2, delay: rand(0.1, 0.8) });
    });
  }
}

function onEvent(e: FxEvent) {
  switch (e.type) {
    case 'land': {
      const [x, y, z] = cell(e);
      for (let i = 0; i < 5; i++) dust(x + rand(-0.4, 0.4), y, z + rand(-0.4, 0.4), rand(-0.5, 0.5), rand(-0.5, 0.5));
      break;
    }
    case 'dieBreak': {
      const at: Vec = [e.at[0], 1.9, e.at[1]];
      puff({ kind: 3, at, life: 0.2, size: [0.2, 0.9], color: e.color });
      for (let i = 0; i < (LITE ? 12 : 22); i++) {
        const s = rand(0.04, 0.11);
        chip([at[0] + rand(-0.2, 0.2), at[1] + rand(-0.2, 0.2), at[2] + rand(-0.2, 0.2)], [rand(-1.7, 1.7), rand(0.2, 2.6), rand(-1.7, 1.7)], [s, s * rand(0.5, 1), s * rand(0.4, 1)], i % 4 ? e.color : '#e8b856', rand(0.9, 1.5), 0.05);
      }
      break;
    }
    case 'attack': {
      if (e.arm === 'archer' || e.arm === 'siege') {
        const from = cell(e.from);
        const castle = e.castle ? placeOf(e.castle) : null;
        const to = cell(e.to);
        if (e.arm === 'archer') arrows(from, () => (castle ? wall(castle, from, Math.random() < 0.4) : near(to, 0.42)), e.brief ? 4 : LITE ? 6 : 8, e.impact, e.won, e.brief);
        else {
          const aim = castle ? wall(castle, from, false) : near(to, 0.15);
          stone(from, aim, e.impact, () => {
            if (e.won || !castle) blast(aim, e.brief ? 0.7 : 1, 0.05);
            else impact(aim, 0, 0, 0.05, ['#888', '#888'], false);
          });
        }
        if (castle && !e.won) battle.after(e.impact, () => glyph(SHIELD, [castle.x, 1.5, castle.z], [3.4, 3.4], 0.75, e.colors[1], 0.9));
        break;
      }
      if (!e.castle) break;
      // Flaming bolts from the saddle, over the heads of the front rank.
      const from = cell(e.from);
      const castle = placeOf(e.castle);
      const n = e.brief ? 4 : LITE ? 6 : 9;
      const time = e.impact - 0.2;
      for (let i = 0; i < n; i++) {
        const to = wall(castle, from, false);
        bolt([from[0] + rand(-0.4, 0.4), from[1] + 0.75, from[2] + rand(-0.4, 0.4)], to, 0.12 + (i / n) * 0.2, time, rand(0.7, 1.5), '#ff9a3c', () => {
          if (e.won) blast(to, e.brief ? 0.45 : 0.55, 0.05);
          else impact(to, 0, 0, 0.05, ['#888', '#888'], false);
        });
      }
      if (!e.won) {
        // The walls hold, and answer.
        battle.after(e.impact, () => {
          glyph(SHIELD, [castle.x, 1.5, castle.z], [3.4, 3.4], 0.75, e.colors[1], 0.9);
          light([castle.x, 2, castle.z], e.colors[1], 14, 4);
          for (let i = 0; i < n; i++) bolt(wall(castle, from, true), [from[0] + rand(-0.35, 0.35), from[1] + 0.15, from[2] + rand(-0.35, 0.35)], rand(0, 0.12), Math.max(0.12, e.verdict - 0.1), rand(0.3, 0.8), e.colors[1], () => {});
        });
      }
      break;
    }
    case 'clash': {
      if (e.castle || !e.from || !e.to || !e.colors || e.arm === 'archer') break;
      if (e.arm === 'siege') {
        if (!e.brief) battle.slow(0.14, 0.35);
        break;
      }
      const a = cell(e.from);
      const b = cell(e.to);
      const len = Math.hypot(b[0] - a[0], b[2] - a[2]) || 1;
      const dx = (b[0] - a[0]) / len;
      const dz = (b[2] - a[2]) / len;
      const ground = (a[1] + b[1]) / 2;
      // Three lances, one after the other, a little apart.
      [0, 0.42, -0.42].forEach((side, i) =>
        battle.after(i * 0.05, () => {
          const at: Vec = [a[0] + dx * 1.24 - dz * side, ground + 0.52, a[2] + dz * 1.24 + dx * side];
          impact(at, dx, dz, ground, e.colors!, !e.brief);
          if (!i) light([at[0], at[1] + 1.1, at[2]], '#ff9a3c', e.brief ? 1.6 : 2.6, 6);
        }),
      );
      if (!e.brief) {
        glyph(RING, [a[0] + dx * 1.2, ground + 0.09, a[2] + dz * 1.2], [0.2, 1.9], 0.5, '#ffd9a0', 0.8);
        battle.slow(0.3, 0.2);
      }
      break;
    }
    case 'capture': {
      const at = cell(e);
      const color = e.color ?? '#ffffff';
      glyph(PILLAR, at, [0.75, 4.4], 1.25, color, 0.9, 0.25);
      glyph(RING, [at[0], at[1] + 0.09, at[2]], [0.2, 1.25], 0.8, color, 0.9, 0.25);
      battle.after(0.25, () => {
        embers(at, color, 34, 0.55, 1.8);
        light([at[0], at[1] + 1, at[2]], color, 13, 2.6);
      });
      break;
    }
    case 'burst': {
      // A prize is claimed.
      embers(e.at, e.color, 40, 0.5, 2);
      glyph(PILLAR, [e.at[0], 0.05, e.at[2]], [0.6, 3.6], 1.2, e.color, 0.8);
      glyph(RING, [e.at[0], 0.12, e.at[2]], [0.2, 1.4], 0.8, e.color, 0.9);
      break;
    }
    case 'castleHit': {
      const c = placeOf(e.playerId);
      const from: Vec = e.from ? cell(e.from) : [0, 0, 0];
      const at = wall(c, from, false);
      blast(at, 1, 0.05);
      glyph(RING, [at[0], 0.1, at[2]], [0.3, 3], 0.7, '#ffb878', 0.7);
      battle.slow(0.16, 0.35);
      break;
    }
    case 'hazard':
      e.cells.forEach((c, i) => strike(e.kind, cell(c), i, e.impact));
      break;
    case 'band':
      // Barbarians come over the edge of the map in a cloud of dust.
      for (const c of e.cells) {
        const at = cell(c);
        glyph(PILLAR, at, [0.7, 4.4], 1.5, TEAM_LIGHT.purple, 0.9);
        glyph(RING, [at[0], at[1] + 0.09, at[2]], [0.2, 1.4], 0.9, TEAM_LIGHT.purple, 0.9);
        embers(at, TEAM_LIGHT.purple, 26, 0.5, 1.8);
        for (let i = 0; i < 10; i++) dust(at[0] + rand(-0.6, 0.6), at[1], at[2] + rand(-0.6, 0.6), rand(-1, 1), rand(-1, 1));
      }
      break;
    case 'castleFall': {
      const c = placeOf(e.playerId);
      blast([c.x, 1.6, c.z], 1.5, 0.05);
      battle.slow(0.35, 0.25);
      glyph(SCORCH, [c.x, 0.07, c.z], [2.4, 3.1], 60, '#0d0a08', 0.75);
      // Dust pours out from under the walls all the while they go down.
      for (let i = 0; i < (LITE ? 11 : 20); i++)
        battle.after(0.1 + i * (LITE ? 0.13 : 0.075), () => {
          for (let q = 0; q < 3; q++) {
            const a = rand(0, 6.283);
            puff({ kind: SMOKE, at: [c.x + Math.cos(a) * 1.7, 0.35, c.z + Math.sin(a) * 1.7], v: [Math.cos(a) * rand(0.3, 1.3), rand(0.4, 1.7), Math.sin(a) * rand(0.3, 1.3)], life: rand(1.5, 2.6), size: [0.6, rand(1.1, 1.7)], color: q ? '#6d604f' : '#3b332b', alpha: 0.72, drag: 1.4, fall: -0.15 });
          }
        });
      for (let i = 0; i < (LITE ? 7 : 12); i++)
        battle.after(0.12 + i * 0.12, () => {
          const a = rand(0, 6.283);
          const r = rand(0.3, 1.9);
          blast([c.x + Math.cos(a) * r, rand(0.4, 2.6), c.z + Math.sin(a) * r], rand(0.75, 1.15), 0.05);
          fx.emit({ type: 'shake', strength: 0.5 });
        });
      battle.after(1.35, () => {
        blast([c.x, 0.7, c.z], 2, 0.05);
        fx.emit({ type: 'shake', strength: 1 });
        glyph(RING, [c.x, 0.12, c.z], [0.5, 7], 1.1, '#ffcf98', 1);
        glyph(PILLAR, [c.x, 0, c.z], [1.7, 9], 2.2, e.color, 1);
        embers([c.x, 0.4, c.z], e.color, 70, 2, 3);
        // A wall of dust rolls outwards.
        for (let i = 0; i < (LITE ? 22 : 44); i++) {
          const a = (i / (LITE ? 22 : 44)) * 6.283 + rand(-0.1, 0.1);
          puff({ kind: SMOKE, at: [c.x + Math.cos(a) * 1.2, 0.3, c.z + Math.sin(a) * 1.2], v: [Math.cos(a) * rand(2.4, 4.4), rand(0.3, 1), Math.sin(a) * rand(2.4, 4.4)], life: rand(1.1, 2), size: [0.45, rand(1.1, 1.7)], color: '#7d6f5e', alpha: 0.34, drag: 1.3, fall: -0.1 });
        }
      });
      break;
    }
  }
}

/** Rockets over the land of the player who has won. */
function fireworks(id: string) {
  const color = TEAM_LIGHT[useGame.getState().gs.players[id].color];
  const c = placeOf(id);
  for (let i = 0; i < 30; i++)
    battle.after(0.1 + i * 0.2 + (i > 11 ? (i - 11) * 0.15 : 0), () => {
      const near = i % 3 === 0;
      const from: Vec = near ? [c.x + rand(-1, 1), 1.5, c.z + rand(-1, 1)] : [rand(-11, 11), 0.2, rand(-5, 2)];
      const to: Vec = [from[0] + rand(-1, 1), rand(3.6, 7), from[2] + rand(-0.6, 0.6)];
      const tone = i % 2 ? '#ffd27a' : color;
      bolt(from, to, 0, 0.5, 0, '#ffd9a0', () => {
        sound.play('firework', { strength: rand(0.5, 1) });
        light(to, tone, 20, 2.4);
        const big = rand(0.8, 1.25);
        puff({ kind: STAR, at: to, life: 0.35, size: [1, 4.4 * big], color: '#fff0cc' });
        for (let q = LITE ? 42 : 74; q--; ) {
          // Evenly over a ball.
          const up = rand(-1, 1);
          const a = rand(0, 6.283);
          const flat = Math.sqrt(1 - up * up);
          const v = rand(4.6, 5.8) * big;
          puff({ kind: FIRE, at: to, v: [Math.cos(a) * flat * v, up * v, Math.sin(a) * flat * v], life: rand(1, 1.8), size: [0.17, 0.03], color: q % 5 ? tone : '#fff3d6', drag: 1.9, fall: 1.4 });
        }
      });
    });
}

/** Draws everything in battle.ts and starts it when the game says so. Mount before what moves by battle time. */
export function BattleFx() {
  const lamp = useRef<THREE.PointLight>(null!);
  const look = useMemo(() => ({ puff: puffMaterial(), chip: chipMaterial(), glyph: glyphMaterial() }), []);
  const grid = useGame((s) => s.grid);

  const won = useGame((s) => (s.phase === 'over' && s.winner && isPerson(s.gs, s.winner) ? s.winner : null));

  useEffect(() => fx.on(onEvent), []);
  // Another match has begun.
  useEffect(() => {
    battle.clear();
    dropBolts();
  }, [grid]);
  useEffect(() => {
    if (won) fireworks(won);
  }, [won]);

  useFrame((_, delta) => {
    battle.tick(delta);
    flyBolts();
    flash.power = flash.power > 0.05 ? flash.power * Math.exp(-delta * flash.fade) : 0;
    lamp.current.position.copy(flash.at);
    lamp.current.color.copy(flash.color);
    lamp.current.intensity = flash.power;
  }, -1);

  return (
    <>
      <pointLight ref={lamp} intensity={0} distance={9} decay={1.6} />
      <mesh geometry={glyphs.geometry} material={look.glyph} frustumCulled={false} renderOrder={9} />
      <mesh geometry={chips.geometry} material={look.chip} frustumCulled={false} />
      <mesh geometry={puffs.geometry} material={look.puff} frustumCulled={false} renderOrder={10} />
    </>
  );
}
