import * as THREE from 'three';
import { BOARD_X, BOARD_Z } from './map';
import { LAND, glVec } from './land';
import { uTime } from './materials';

/**
 * What lies behind everything: the far hills and, below them, only mist, lying
 * in banks round the foot of the plateau. The backdrop paints it over the whole
 * screen, and the rock under the plateau fades into the very same picture, so
 * nobody can see where the land ends.
 */
export const depthUniforms = {
  uFar: { value: null as THREE.Texture | null },
  uTime,
  /** How much of the picture the screen covers, and how far the camera has carried it. */
  uScale: { value: new THREE.Vector2(1, 1) },
  uShift: { value: new THREE.Vector2() },
  /** Size of the drawing in real pixels. */
  uScreen: { value: new THREE.Vector2(1, 1) },
  /** The camera: where it is, and the way from it to the middle, the right edge and the upper edge of the screen. */
  uEye: { value: new THREE.Vector3() },
  uAhead: { value: new THREE.Vector3(0, 0, -1) },
  uRight: { value: new THREE.Vector3(1, 0, 0) },
  uUp: { value: new THREE.Vector3(0, 1, 0) },
};

/** Called for every picture, before anything is drawn. */
export function syncDepths(camera: THREE.PerspectiveCamera, gl: THREE.WebGLRenderer) {
  const u = depthUniforms;
  gl.getDrawingBufferSize(u.uScreen.value);
  camera.updateMatrixWorld();
  const half = Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);
  camera.matrixWorld.extractBasis(u.uRight.value, u.uUp.value, u.uAhead.value);
  u.uRight.value.multiplyScalar(half * camera.aspect);
  u.uUp.value.multiplyScalar(half);
  u.uAhead.value.negate();
  u.uEye.value.setFromMatrixPosition(camera.matrixWorld);
}

/** Expects `uniform float uTime` to have been declared. */
export const DEPTH_GLSL = /* glsl */ `
  uniform sampler2D uFar;
  uniform vec2 uScale, uShift, uScreen;
  uniform vec3 uEye, uAhead, uRight, uUp;
  float depthHash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }
  float depthNoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(depthHash(i), depthHash(i + vec2(1, 0)), f.x), mix(depthHash(i + vec2(0, 1)), depthHash(i + vec2(1, 1)), f.x), f.y);
  }
  /** The view behind the land at this pixel. */
  vec3 behind() {
    vec2 at = gl_FragCoord.xy / uScreen;
    // Below the hills there is only mist, darker the deeper it lies.
    vec2 p = at / uScale;
    float drift = depthNoise(p * vec2(3.0, 7.0) + vec2(uTime * 0.02, 0.0)) * 0.6 + depthNoise(p * vec2(8.0, 15.0) - vec2(uTime * 0.03, 0.0)) * 0.4;
    vec3 c = mix(${glVec(LAND.mist.deep)}, ${glVec(LAND.mist.high)}, smoothstep(0.15, 0.95, drift) * smoothstep(-0.1, 0.7, at.y) + at.y * 0.2);
    // Banks of mist, where the line of sight meets their level: thick at the foot of the rock, thinning outwards.
    vec3 sight = uAhead + uRight * (at.x * 2.0 - 1.0) + uUp * (at.y * 2.0 - 1.0);
    if (sight.y < -0.05) {
      vec2 g = (uEye + sight * ((-5.0 - uEye.y) / sight.y)).xz;
      vec2 q = abs(g) - vec2(${(BOARD_X - 0.5).toFixed(2)}, ${(BOARD_Z - 0.74).toFixed(2)});
      float out_ = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - 4.2;
      vec2 w = g * vec2(0.2, 0.34) + vec2(uTime * 0.018, 0.0);
      float bank = depthNoise(w) * 0.5 + depthNoise(w * 2.3 - vec2(uTime * 0.03, 4.0)) * 0.32 + depthNoise(w * 5.3 + 7.0) * 0.18;
      float thick = smoothstep(0.24, 0.76, bank) * smoothstep(10.0, 0.0, out_);
      c = mix(c, mix(${glVec(LAND.mist.thin)}, ${glVec(LAND.mist.thick)}, bank), thick * 0.62);
    }
    vec2 uv = vec2((at.x - 0.5) * uScale.x + 0.5, 1.0 - (1.0 - at.y) * uScale.y) + uShift;
    // Read at full size: inside a branch the graphics card cannot tell which smaller copy to take.
    vec4 t = textureLod(uFar, vec2(uv.x, clamp(uv.y, 0.002, 0.998)), 0.0);
    return mix(c, t.rgb * 1.25, t.a * smoothstep(0.0, 0.05, uv.y));
  }
  /** Gives way to the mist with depth, in tatters rather than along a line. */
  vec3 sink(vec3 light, vec3 land) {
    vec2 q = vec2(land.x + land.z * 0.7, land.y * 1.4);
    float torn = depthNoise(q * 0.55) * 0.65 + depthNoise(q * 1.7 + 9.0) * 0.35;
    float s = smoothstep(-4.9, -1.5, land.y + (torn - 0.5) * 1.7);
    return s > 0.999 ? light : mix(behind(), light, s);
  }
`;
