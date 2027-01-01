import { useMemo } from 'react';
import * as THREE from 'three';
import { COARSE_POINTER } from '../scene/view';
import { LAND } from './land';
import { uTime } from './materials';

/** What falls or rises all over the board: how many, how it moves, and how it looks. */
const KINDS = {
  snow: { count: 420, size: 0.055, glow: false, color: '#dfeaf7', alpha: 0.75, move: 'p.y = fract(p.y - uTime * (0.055 + s * 0.05));\n p.x += sin(uTime * 0.5 + s * 40.0) * 0.012 + uTime * 0.006;' },
  embers: { count: 150, size: 0.055, glow: true, color: '#ff7a26', alpha: 1, move: 'p.y = fract(p.y + uTime * (0.03 + s * 0.05));\n p.x += sin(uTime * 0.7 + s * 50.0) * 0.016 + p.y * 0.03;' },
  dust: { count: 130, size: 0.045, glow: true, color: '#ffce7a', alpha: 0.5, move: 'p.y = fract(p.y + sin(uTime * 0.13 + s * 30.0) * 0.04) * 0.6;\n p.x += uTime * (0.006 + s * 0.008);' },
} as const;

/** Snow, embers or golden dust in the air, all moved by the graphics card. */
export function Weather() {
  const made = useMemo(() => {
    if (!LAND.weather) return null;
    const k = KINDS[LAND.weather];
    const count = COARSE_POINTER ? k.count : Math.round(k.count * 1.7);
    const seeds = new Float32Array(count * 4);
    for (let i = 0; i < seeds.length; i++) seeds[i] = Math.random();
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
    geometry.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 4));
    const material = new THREE.ShaderMaterial({
      uniforms: { uTime, uColor: { value: new THREE.Color(k.color).multiplyScalar(k.glow ? 2.2 : 1) } },
      transparent: true,
      depthWrite: false,
      blending: k.glow ? THREE.AdditiveBlending : THREE.NormalBlending,
      vertexShader: /* glsl */ `
        attribute vec4 aSeed;
        uniform float uTime;
        varying float vFade;
        void main() {
          vec3 p = aSeed.xyz;
          float s = aSeed.w;
          ${k.move}
          p.x = fract(p.x);
          vFade = smoothstep(0.0, 0.1, p.y) * smoothstep(1.0, 0.75, p.y) * ${k.glow ? '(0.55 + 0.45 * sin(uTime * 3.0 + s * 60.0))' : '1.0'};
          vec4 mv = viewMatrix * vec4((p.x - 0.5) * 38.0, p.y * 8.5 - 0.6, (p.z - 0.5) * 26.0, 1.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = max(1.5, ${k.size.toFixed(3)} * (0.6 + s * 0.8) * projectionMatrix[1][1] * 900.0 / -mv.z);
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor;
        varying float vFade;
        void main() {
          float d = length(gl_PointCoord - 0.5) * 2.0;
          float a = smoothstep(1.0, ${k.glow ? '0.1' : '0.35'}, d) * vFade * ${k.alpha.toFixed(2)};
          gl_FragColor = ${k.glow ? 'vec4(uColor * a, 1.0)' : 'vec4(uColor, a)'};
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    return { geometry, material };
  }, []);
  return made && <points geometry={made.geometry} material={made.material} frustumCulled={false} renderOrder={7} />;
}
