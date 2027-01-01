/**
 * How baked things are lit. The mask picture of a prop says, per point, what
 * carries the kingdom's colour, where torchlight falls, how rough it is and
 * what glows; one clock drives every flame.
 */
import * as THREE from 'three';
import type { Maps } from './assets';
import { LAND } from './land';

/** Shared by every material that moves: the clock, and the slow breathing of torchlight. */
export const uTime = { value: 0 };

/** The kingdoms' colours as cloth and roof tiles wear them, deeper than the HUD's. */
export const TEAM_CLOTH = { blue: '#2c62d6', yellow: '#d99a22', green: '#23803c', red: '#b9221d', purple: '#6a2fa8' } as const;
/** The same colours as light, for borders and glows. */
export const TEAM_LIGHT = { blue: '#3f9bff', yellow: '#ffb52e', green: '#4fdc6a', red: '#ff4a33', purple: '#c065ff' } as const;

/**
 * How the armies move. Every copy brings its movement along: x a flash (up to 1),
 * or from 1 to 2 how far it has burnt away; y how hard it gallops; z where in
 * the stride it is; w how far the lance is lowered. `aPart` tells the legs, the
 * lance and the loose cloth from the rest; the numbers are those of rider.py,
 * foot.py and siege.py.
 */
export type Troop = 'horse' | 'archer' | 'guard' | 'raider' | 'engine';
const SWING = /* glsl */ `
  attribute vec4 aMove;
  attribute float aPart;
  void ddSwing(inout vec3 p, inout vec3 n, vec2 pivot, float a) {
    float c = cos(a);
    float s = sin(a);
    vec2 q = p.yz - pivot;
    p.yz = pivot + vec2(c * q.x - s * q.y, s * q.x + c * q.y);
    n.yz = vec2(c * n.y - s * n.z, s * n.y + c * n.z);
  }`;
/** What the arms do on foot, by w: an archer raises and aims the bow, a guard levels the spear, a raider swings the axe. */
const ARMS: Record<'archer' | 'guard' | 'raider', string> = {
  archer: 'ddSwing(p, n, vec2(0.5, 0.0), (1.0 - aMove.w) * 0.85);',
  guard: 'if (aPart < 3.5) ddSwing(p, n, vec2(0.49, 0.0), aMove.w * 1.25 - 0.12 * aMove.y * sin(aMove.z));\n      else p += vec3(0.02, 0.05, 0.05) * aMove.w;',
  raider: 'if (aPart < 3.5) ddSwing(p, n, vec2(0.52, 0.0), aMove.w * 1.9 + 0.2 * aMove.y * sin(aMove.z));\n      else ddSwing(p, n, vec2(0.52, 0.0), -aMove.w * 0.5 + 0.6 * aMove.y * sin(aMove.z));',
};
const onFoot = (kind: 'archer' | 'guard' | 'raider') => /* glsl */ `
  void ddMove(inout vec3 p, inout vec3 n) {
    if (aPart < 0.5) return;
    if (aPart < 2.5) {
      float beat = aMove.z + (aPart > 1.5 ? 3.1416 : 0.0);
      if (p.y < 0.17) ddSwing(p, n, vec2(0.165, 0.0), max(0.0, cos(beat)) * 1.1 * aMove.y);
      ddSwing(p, n, vec2(0.29, 0.0), -sin(beat) * 0.8 * aMove.y);
    } else if (aPart < 4.5) {
      ${ARMS[kind]}
    } else {
      float loose = aPart - 6.0;
      p.z -= loose * aMove.y * 0.16;
      p.y += loose * aMove.y * (0.06 + 0.04 * sin(aMove.z + p.x * 11.0 + p.y * 9.0));
    }
  }`;
/** The stone-thrower: y turns the wheels, w throws the arm; the stone is gone once it has left the cup. */
const ENGINE = /* glsl */ `
  void ddMove(inout vec3 p, inout vec3 n) {
    if (aPart < 0.5) return;
    if (aPart < 1.5) ddSwing(p, n, vec2(0.15, p.z > 0.0 ? 0.33 : -0.33), aMove.y);
    else if (aPart < 5.5 || aPart > 7.5) {
      if (aPart > 7.5 && aMove.w > 0.7) p = vec3(0.0, 0.32, -0.6);
      ddSwing(p, n, vec2(0.27, -0.05), aMove.w * 1.3);
    }
  }`;
const HORSE = /* glsl */ `
  void ddMove(inout vec3 p, inout vec3 n) {
    if (aPart < 0.5) return;
    if (aPart < 4.5) {
      // Legs: 1 and 2 in front, 3 and 4 behind.
      bool front = aPart < 2.5;
      float beat = aMove.z + (front ? 2.7 : 0.0) + (mod(aPart, 2.0) < 0.5 ? 0.55 : 0.0);
      float hip = front ? 0.2 : -0.2;
      float bend = max(0.0, cos(beat)) * (front ? 1.0 : 1.25) * aMove.y;
      if (p.y < 0.2) ddSwing(p, n, vec2(0.2, hip + (front ? 0.01 : 0.0)), bend);
      ddSwing(p, n, vec2(0.36, hip), -sin(beat) * 0.85 * aMove.y);
    } else if (aPart < 5.5) {
      // The lance comes down over the horse's head.
      ddSwing(p, n, vec2(0.56, 0.115), aMove.w * 1.46);
      p.z += aMove.w * 0.1;
    } else {
      // Tail, cape and hem stream behind.
      float loose = aPart - 6.0;
      p.z -= loose * aMove.y * 0.07;
      p.y += loose * aMove.y * (0.05 + 0.035 * sin(aMove.z * 1.0 + p.x * 9.0 + p.z * 12.0));
    }
  }`;
const MOVES: Record<Troop, string> = { horse: HORSE, archer: onFoot('archer'), guard: onFoot('guard'), raider: onFoot('raider'), engine: ENGINE };
const DISSOLVE = /* glsl */ `
  float ddHash(vec3 p) { return fract(sin(dot(p, vec3(41.3, 289.1, 113.7))) * 43758.5453); }
  float ddNoise(vec3 p) {
    vec3 i = floor(p);
    vec3 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    vec4 a = vec4(ddHash(i), ddHash(i + vec3(1, 0, 0)), ddHash(i + vec3(0, 1, 0)), ddHash(i + vec3(1, 1, 0)));
    vec4 b = vec4(ddHash(i + vec3(0, 0, 1)), ddHash(i + vec3(1, 0, 1)), ddHash(i + vec3(0, 1, 1)), ddHash(i + vec3(1, 1, 1)));
    vec4 c = mix(a, b, f.z);
    vec2 d = mix(c.xy, c.zw, f.y);
    return mix(d.x, d.y, f.x);
  }`;

interface PropLook {
  /** Colour for cloth and roofs; leave out when instances bring their own. */
  team?: string;
  /** The armies: each copy brings its kingdom's colour and its movement. */
  troop?: Troop;
  /** The mask's blue channel means metal rather than glow. */
  metal?: boolean;
  glow?: string;
  glowPower?: number;
  fire?: number;
  brighten?: number;
}

export function propMaterial(maps: Maps, look: PropLook = {}): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ map: maps.color, normalMap: maps.normal, roughness: 1, metalness: look.metal ? 1 : 0 });
  m.normalScale.set(1, -1);
  const uniforms = {
    uMask: { value: maps.mask },
    uTeam: { value: new THREE.Color(look.team ?? '#ffffff') },
    uGlow: { value: new THREE.Color(look.glow ?? '#ffb45c').multiplyScalar(look.glowPower ?? 2.2) },
    uFire: { value: look.fire ?? 0 },
    uBright: { value: look.brighten ?? 1 },
    uTime,
  };
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    let v = shader.vertexShader;
    let f = shader.fragmentShader;
    if (look.troop) {
      v = v
        .replace('#include <common>', `#include <common>\n${SWING}${MOVES[look.troop]}\nvarying vec3 vTeam;\nvarying float vFlash;\nvarying vec3 vOwn;`)
        .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\nvec3 ddAt = position;\nddMove(ddAt, objectNormal);')
        .replace('#include <begin_vertex>', 'vec3 transformed = ddAt;')
        .replace('#include <color_vertex>', '#ifdef USE_INSTANCING_COLOR\n  vTeam = instanceColor;\n#else\n  vTeam = vec3(1.0);\n#endif\n  vFlash = aMove.x;\n  vOwn = position;\n  #ifdef USE_COLOR\n  vColor = vec3(1.0);\n  #endif');
      f = f.replace('#include <common>', `#include <common>\nvarying vec3 vTeam;\nvarying float vFlash;\nvarying vec3 vOwn;\n${DISSOLVE}`);
    }
    const snowed = LAND.snow && !look.troop;
    if (snowed) {
      v = v.replace('#include <common>', '#include <common>\nvarying vec3 vSky;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvSky = vec3(normalize(mat3(modelMatrix) * objectNormal).y, position.xz);');
      f = f.replace('#include <common>', '#include <common>\nvarying vec3 vSky;');
    }
    f = f
      .replace(
        '#include <common>',
        '#include <common>\nuniform sampler2D uMask;\nuniform vec3 uTeam;\nuniform vec3 uGlow;\nuniform float uFire;\nuniform float uBright;\nuniform float uTime;\nvec3 ddMask;',
      )
      .replace(
        '#include <color_fragment>',
        `ddMask = texture2D(uMask, vMapUv).rgb;
         ${look.troop ? 'float ddGone = clamp(vFlash - 1.0, 0.0, 1.0);\n         float ddGrain = ddNoise(vOwn * 15.0);\n         if (ddGone > 0.0 && ddGrain < ddGone) discard;' : ''}
         float ddCloth = smoothstep(0.5, 0.62, ddMask.r);
         diffuseColor.rgb *= uBright;
         diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * ${look.troop ? 'vTeam' : 'uTeam'} * 1.55, ddCloth);
         ${snowed ? 'float ddSnow = smoothstep(0.66, 0.9, vSky.x + (dot(diffuseColor.rgb, vec3(0.8)) - 0.2) * 0.3 + 0.07 * sin(vSky.y * 21.0) * sin(vSky.z * 17.0)) * (1.0 - smoothstep(0.05, 0.2, ddMask.b));\n         diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.42, 0.5, 0.63), ddSnow * 0.9);' : ''}`,
      )
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(ddMask.g, 0.2, 1.0);')
      .replace('#include <metalnessmap_fragment>', look.metal ? 'float metalnessFactor = ddMask.b * 0.9;' : 'float metalnessFactor = 0.0;')
      .replace(
        '#include <emissivemap_fragment>',
        `float ddLit = (1.0 - ddCloth) * clamp(ddMask.r / 0.45, 0.0, 1.0);
         float ddFlicker = 0.9 + 0.1 * sin(uTime * 7.3 + vMapUv.x * 40.0) * sin(uTime * 4.1 + vMapUv.y * 31.0);
         totalEmissiveRadiance += diffuseColor.rgb * vec3(1.0, 0.5, 0.16) * ddLit * ddLit * uFire * ddFlicker;
         ${look.metal ? '' : 'totalEmissiveRadiance += uGlow * ddMask.b * ddMask.b * (0.4 + 0.6 * diffuseColor.rgb);'}
         ${look.troop ? 'if (ddGone > 0.0) totalEmissiveRadiance += (vTeam * 7.0 + 0.6) * smoothstep(0.2, 0.0, ddGrain - ddGone) + vTeam * ddGone * 0.8;\n         else totalEmissiveRadiance += diffuseColor.rgb * vTeam * vFlash * 2.5 + vec3(vFlash * 0.5);' : ''}`,
      );
    shader.vertexShader = v;
    shader.fragmentShader = f;
  };
  m.customProgramCacheKey = () => `prop-${look.troop}-${!!look.metal}`;
  return m;
}
