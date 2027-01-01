import { useMemo } from 'react';
import * as THREE from 'three';
import { BOARD_Z, FALL_Z, RIVER_HALF, WATER_Y, groundHeight, inland, noise, riverX } from './map';
import { LAND } from './land';
import { uTime } from './materials';

/** Molten rock: a dark skin that tears over the glow as it creeps along. */
const LAVA = /* glsl */ `
            {
              float run = vFlow.y - uTime * mix(0.14, 0.7, fall);
              vec2 p = vec2(vFlow.x * 2.4, run * mix(1.5, 0.9, fall));
              p += vec2(n(p * 1.7 + 3.0), n(p * 1.7 + 9.0)) * 0.9;
              float skin = n(p * 1.6) * 0.5 + n(p * 3.7) * 0.32 + n(p * 8.1) * 0.18;
              float vein = 1.0 - abs(n(p * 2.3 + 5.0) - 0.5) * 2.0;
              float heat = smoothstep(0.66, 0.3, skin) * 0.7 + pow(vein, 7.0) * 0.8 + side * side * 0.12;
              heat = mix(heat, 0.35 + heat * 0.9, fall) * (0.94 + 0.06 * sin(uTime * 2.1 + vFlow.y));
              vec3 c = mix(vec3(0.028, 0.012, 0.01), vec3(1.25, 0.2, 0.02), smoothstep(0.16, 0.6, heat));
              c = mix(c, vec3(2.3, 0.95, 0.2), smoothstep(0.62, 1.15, heat));
              float sink = smoothstep(-6.6, -2.6, vAt.y);
              gl_FragColor = vec4(c * mix(0.35, 1.0, sink), smoothstep(-7.4, -4.4, vAt.y) * mix(1.0, smoothstep(1.0, 0.72, side + (skin - 0.5) * 0.5), fall));
              #include <tonemapping_fragment>
              #include <colorspace_fragment>
              return;
            }`;
/** A waterfall that froze as it fell. */
const ICE = /* glsl */ `
            {
              float rib = n(vec2(vFlow.x * 15.0, vFlow.y * 0.7)) * 0.6 + n(vec2(vFlow.x * 34.0 + 3.0, vFlow.y * 1.3)) * 0.4;
              vec3 c = mix(vec3(0.06, 0.14, 0.2), vec3(0.42, 0.55, 0.68), smoothstep(0.25, 0.8, rib));
              c += vec3(0.5, 0.42, 0.36) * smoothstep(0.72, 0.9, rib) * 0.35;
              float tip = smoothstep(-7.0 + rib * 4.5, -5.4 + rib * 4.5, vAt.y);
              gl_FragColor = vec4(c, tip * smoothstep(1.0, 0.8, side + (rib - 0.5) * 0.7));
              #include <tonemapping_fragment>
              #include <colorspace_fragment>
              return;
            }`;

/** One sheet of water: a list of cross-sections, each with its two banks. */
function sheet(rows: { left: THREE.Vector3; right: THREE.Vector3; along: number; fall: number }[]): THREE.BufferGeometry {
  const across = 6;
  const position: number[] = [];
  const flow: number[] = [];
  const index: number[] = [];
  const p = new THREE.Vector3();
  rows.forEach((r, i) => {
    for (let a = 0; a <= across; a++) {
      p.lerpVectors(r.left, r.right, a / across);
      // Falling water bulges in the middle.
      if (r.fall > 0) p.z += Math.sin((a / across) * Math.PI) * 0.16 * r.fall;
      position.push(p.x, p.y, p.z);
      flow.push(a / across, r.along, r.fall);
      if (i && a) {
        const q = i * (across + 1) + a;
        const o = q - across - 1;
        index.push(o - 1, q - 1, o, o, q - 1, q);
      }
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.setAttribute('aFlow', new THREE.Float32BufferAttribute(flow, 3));
  g.setIndex(index);
  return g;
}

function riverSheet() {
  const rows = [];
  let along = 0;
  // Ice is part of the ground (land.ts); only its frozen fall hangs here.
  for (let z = LAND.river === 'ice' ? FALL_Z - 0.2 : -BOARD_Z - 3.06; z <= FALL_Z; z += 0.22, along += 0.22) {
    const x = riverX(z);
    const w = RIVER_HALF + 0.4;
    rows.push({ left: new THREE.Vector3(x - w, WATER_Y, z), right: new THREE.Vector3(x + w, WATER_Y, z), along, fall: 0 });
  }
  // Over the edge: a short curl, then straight down into the mist.
  const x = riverX(FALL_Z);
  for (let d = 0.1; d < 8; d += d < 1 ? 0.12 : 0.5, along += d < 1 ? 0.12 : 0.5) {
    const w = 0.92 + Math.min(0.35, d * 0.06);
    const out = 0.85 * (1 - Math.exp(-d * 1.3));
    const down = d < 0.5 ? d * d * 1.1 : d - 0.225;
    rows.push({ left: new THREE.Vector3(x - w, WATER_Y - down, FALL_Z + out), right: new THREE.Vector3(x + w, WATER_Y - down, FALL_Z + out), along, fall: Math.min(1, d * 1.6) });
  }
  return sheet(rows);
}

/** A narrow stream that spills over the rim somewhere else. */
function spill(x: number, side: 1 | -1, width: number) {
  // Find where the ground breaks off.
  let z = 4 * side;
  while (inland(x, z) > 0.15) z += 0.05 * side;
  const top = Math.min(-0.15, groundHeight(x, z) - 0.02);
  const rows = [];
  let along = x * 3;
  for (let d = 0; d < 7.5; d += d < 1 ? 0.12 : 0.5, along += d < 1 ? 0.12 : 0.5) {
    const w = width * (1 + d * 0.08) * (0.9 + noise(d * 2, x) * 0.2);
    const out = (0.25 + 1.0 * (1 - Math.exp(-d * 1.1))) * side;
    rows.push({ left: new THREE.Vector3(x - w, top - d, z + out), right: new THREE.Vector3(x + w, top - d, z + out), along, fall: Math.min(1, 0.5 + d) });
  }
  return sheet(rows);
}

export function River() {
  const parts = useMemo(() => [riverSheet(), spill(-8.2, 1, 0.36), spill(5.6, 1, 0.42), spill(-8.8, -1, 0.3)], []);
  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: { uTime },
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        vertexShader: /* glsl */ `
          attribute vec3 aFlow;
          varying vec3 vFlow;
          varying vec3 vAt;
          void main() {
            vFlow = aFlow;
            vec4 w = modelMatrix * vec4(position, 1.0);
            vAt = w.xyz;
            gl_Position = projectionMatrix * viewMatrix * w;
          }`,
        fragmentShader: /* glsl */ `
          uniform float uTime;
          varying vec3 vFlow;
          varying vec3 vAt;
          float h(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }
          float n(vec2 p) {
            vec2 i = floor(p);
            vec2 f = fract(p);
            f = f * f * (3.0 - 2.0 * f);
            return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y);
          }
          void main() {
            float side = abs(vFlow.x - 0.5) * 2.0;
            float fall = vFlow.z;
            ${LAND.river === 'water' ? '' : LAND.river === 'lava' ? LAVA : ICE}
            // Ripples drawn out along the current.
            float run = vFlow.y - uTime * mix(0.55, 2.6, fall);
            float across = vFlow.x * mix(6.0, 9.0, fall);
            float bend = sin(vFlow.y * 1.3) * 0.5 + n(vec2(across * 0.8, run * 0.9)) * 1.4;
            float r1 = n(vec2(across * 1.6 + bend, run * mix(1.0, 1.1, fall)));
            float r2 = n(vec2(across * mix(3.4, 3.7, fall) + bend * 1.7 - 7.0, run * mix(2.1, 2.3, fall)));
            float r3 = n(vec2(across * mix(7.0, 8.0, fall) + bend * 2.6 + 3.0, run * mix(4.6, 4.1, fall)));
            float ripple = r1 * 0.5 + r2 * 0.32 + r3 * 0.18;
            vec3 deep = vec3(0.022, 0.07, 0.098);
            vec3 shallow = vec3(0.055, 0.15, 0.185);
            vec3 c = mix(deep, shallow, smoothstep(0.25, 0.8, ripple) * 0.75 + side * 0.25);
            // The evening sky, caught on the backs of the ripples.
            float glint = smoothstep(0.52, 0.86, ripple);
            c += vec3(0.3, 0.4, 0.48) * glint * 0.3;
            c += vec3(1.0, 0.72, 0.42) * smoothstep(0.72, 0.98, r2 * 0.55 + r3 * 0.5) * 0.3;
            // White water along the banks and where it falls.
            float foam = smoothstep(0.62, 0.95, side * 0.66 + r2 * 0.42) * 0.42;
            float white = smoothstep(0.28, 0.72, ripple + 0.12);
            foam = mix(foam, 0.32 + white * 0.75, fall);
            c = mix(c, mix(vec3(0.62, 0.74, 0.82), vec3(0.4, 0.55, 0.66), fall), foam);
            float alpha = mix(0.9, 0.55 + white * 0.4, fall);
            alpha *= mix(1.0, smoothstep(1.0, 0.3, side + (r3 - 0.5) * 0.7), fall);
            float sink = smoothstep(-6.2, -2.6, vAt.y);
            c = mix(vec3(0.2, 0.26, 0.31), c, sink);
            alpha *= smoothstep(-7.4, -4.4, vAt.y);
            gl_FragColor = vec4(c, alpha);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }`,
      }),
    [],
  );
  return (
    <>
      {parts.map((g, i) => (
        <mesh key={i} geometry={g} material={material} renderOrder={1} />
      ))}
    </>
  );
}
