import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { fx } from '../state/game';
import { cellToWorld } from '../theme';
import { useMaps, useShapes } from './assets';
import { FIRE, LITE, SMOKE, battle, light, puff, rand } from './battle';
import { propMaterial } from './materials';

/** The numbers of scripts/blender/dragon.py: wings from 10 and 12, the tail from 14, the jaw 16. */
const BEND = /* glsl */ `
  attribute float _part;
  uniform vec4 uBeat;
  void ddTurn(inout vec2 p, inout vec2 n, vec2 pivot, float a) {
    float c = cos(a);
    float s = sin(a);
    p -= pivot;
    p = pivot + vec2(c * p.x - s * p.y, s * p.x + c * p.y);
    n = vec2(c * n.x - s * n.y, s * n.x + c * n.y);
  }
  /** uBeat: how far the wings are raised, how far their tips lag behind, where the tail swings, how wide the jaw stands. */
  void ddBend(inout vec3 p, inout vec3 n) {
    if (_part < 9.5) return;
    if (_part < 13.995) {
      float side = _part < 11.995 ? -1.0 : 1.0;
      float f = _part - (side < 0.0 ? 10.0 : 12.0);
      float outer = smoothstep(0.42, 1.0, f);
      ddTurn(p.xy, n.xy, vec2(side * 1.28, 0.34), side * uBeat.y * outer);
      ddTurn(p.xy, n.xy, vec2(side * 0.17, 0.16), side * uBeat.x * smoothstep(0.0, 0.16, f));
      // Folded a little on the way up.
      p.x *= 1.0 - 0.14 * max(0.0, uBeat.y);
    } else if (_part < 15.5) {
      float f = _part - 14.0;
      p.x += sin(uBeat.z - f * 2.6) * 0.42 * f * f;
      p.y += sin(uBeat.z * 0.7 - f * 2.0) * 0.2 * f * f;
    } else ddTurn(p.yz, n.yz, vec2(0.33, 1.56), uBeat.w);
  }`;
const SCALE = 1.7;
/** Tiles are set alight one after another, this many seconds apart (BattleFx.tsx). */
const PACE = 0.13;

/** Flies over the board once, low along the tiles it burns. */
export function Dragon() {
  const [geometry] = useShapes('dragon');
  const maps = useMaps('dragon');
  const body = useRef<THREE.Group>(null!);
  const flight = useRef<{ from: THREE.Vector3; way: THREE.Vector3; speed: number; t0: number; hit: number; end: number; lean: number; last: number } | null>(null);
  const look = useMemo(() => {
    const uBeat = { value: new THREE.Vector4() };
    const material = propMaterial(maps, { metal: false, brighten: 2.1, glow: '#ffb52e', glowPower: 4 });
    material.side = THREE.DoubleSide;
    const before = material.onBeforeCompile;
    material.onBeforeCompile = (shader, gl) => {
      before(shader, gl);
      shader.uniforms.uBeat = uBeat;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>\n${BEND}`)
        .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\nvec3 ddAt = position;\nddBend(ddAt, objectNormal);')
        .replace('#include <begin_vertex>', 'vec3 transformed = ddAt;');
    };
    material.customProgramCacheKey = () => 'dragon';
    const shadow = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: THREE.DoubleSide });
    shadow.onBeforeCompile = (shader) => {
      shader.uniforms.uBeat = uBeat;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>\n${BEND}`)
        .replace('#include <begin_vertex>', 'vec3 transformed = position;\nvec3 ddN = vec3(0.0, 1.0, 0.0);\nddBend(transformed, ddN);');
    };
    return { uBeat, material, shadow };
  }, [maps]);

  useEffect(
    () =>
      fx.on((e) => {
        if (e.type !== 'hazard' || e.kind !== 'dragon' || !e.cells.length) return;
        const at = (c: { x: number; y: number }) => {
          const [x, z] = cellToWorld(c.x, c.y);
          return new THREE.Vector3(x, 0, z);
        };
        const from = at(e.cells[0]);
        const way = at(e.cells[e.cells.length - 1]).sub(from);
        const speed = way.length() / (e.cells.length * PACE);
        way.normalize();
        flight.current = { from, way, speed, t0: battle.time, hit: e.impact, end: e.impact + e.cells.length * PACE, lean: Math.sign(way.x) || 1, last: 0 };
      }),
    [],
  );

  const mouth = useMemo(() => new THREE.Vector3(), []);
  useFrame((_, delta) => {
    const f = flight.current;
    body.current.visible = !!f;
    if (!f) return;
    const t = battle.time - f.t0;
    if (t > f.end + 2.6) {
      flight.current = null;
      return;
    }
    // Where its fire falls now; the dragon itself flies some way behind and above.
    const along = (t - f.hit) * f.speed;
    const after = Math.max(0, t - f.end);
    const before = Math.max(0, f.hit - t);
    const aside = after * after * 1.5 * f.lean;
    const high = 3.1 + before * before * 1.5 + after * after * 1.35;
    const g = body.current;
    g.position.copy(f.from).addScaledVector(f.way, along - 4.3);
    g.position.x += aside;
    g.position.y = high + Math.sin(t * 5.2) * 0.12;
    // Nose along the way it is going, leaning into the turn.
    const climb = after > 0 ? after * 2.7 : -before * 3;
    const ahead = mouth.set(f.way.x * f.speed + after * 3 * f.lean, climb, f.way.z * f.speed);
    g.rotation.set(-Math.atan2(ahead.y, Math.hypot(ahead.x, ahead.z)) * 0.8 + (after ? 0 : 0.06), Math.atan2(ahead.x, ahead.z), -Math.min(0.7, after * 0.5) * f.lean, 'YXZ');
    g.scale.setScalar(SCALE);
    // It glides while it breathes, and beats hard to climb.
    const fire = t > f.hit - 0.45 && t < f.end + 0.1;
    const hard = fire ? 0.35 : 1;
    const beat = t * (fire ? 5.2 : 7.4);
    const u = look.uBeat.value;
    const ease = 1 - Math.exp(-delta * 8);
    u.x += (0.12 + Math.sin(beat) * 0.72 * hard - u.x) * ease * 2;
    u.y += (Math.cos(beat) * 0.55 * hard - 0.1 - u.y) * ease * 2;
    u.z = t * 4.6;
    u.w += ((fire ? 0.62 : t > 0.3 && t < 1.2 ? 0.5 : 0.05) - u.w) * ease;
    if (!fire) return;
    g.updateMatrixWorld();
    mouth.set(0, 0.3, 1.95).applyMatrix4(g.matrixWorld);
    // A stream of fire down to the tiles ahead.
    f.last += delta;
    const gap = LITE ? 0.022 : 0.012;
    for (; f.last > gap; f.last -= gap) {
      const time = rand(0.34, 0.46);
      const to = [f.from.x + f.way.x * (along + time * f.speed) + rand(-0.55, 0.55), rand(0, 0.3), f.from.z + f.way.z * (along + time * f.speed) + rand(-0.55, 0.55)];
      const v = [(to[0] - mouth.x) / time, (to[1] - mouth.y) / time, (to[2] - mouth.z) / time] as [number, number, number];
      const tone = Math.random();
      puff({ kind: FIRE, at: [mouth.x, mouth.y, mouth.z], v, life: time + rand(0.05, 0.2), size: [0.16, rand(0.5, 0.8)], color: tone < 0.25 ? '#ffe2a0' : tone < 0.7 ? '#ff9a36' : '#ff5a18' });
      if (Math.random() < 0.16) puff({ kind: SMOKE, at: [to[0], 0.4, to[2]], v: [rand(-0.3, 0.3), rand(0.8, 1.6), rand(-0.3, 0.3)], life: rand(1, 1.8), size: [0.3, 1], color: '#2c231f', alpha: 0.45, drag: 0.8 });
    }
    light([mouth.x + f.way.x, 1.6, mouth.z + f.way.z * 1.6], '#ff8a3c', 16, 6);
  });
  return (
    <group ref={body} visible={false}>
      <mesh geometry={geometry} material={look.material} customDepthMaterial={look.shadow} castShadow frustumCulled={false} />
    </group>
  );
}
