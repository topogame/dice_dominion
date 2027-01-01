import { useEffect, useMemo, useRef } from 'react';
import { useFrame, type ThreeEvent } from '@react-three/fiber';
import * as THREE from 'three';
import { buzz } from '../audio/buzz';
import { COARSE_POINTER } from '../scene/view';
import { currentPlayer, fx, useGame } from '../state/game';
import { cellToWorld } from '../theme';
import { useMaps } from './assets';
import { battle } from './battle';
import { POSTS } from './Castles';
import { DEPTH_GLSL, depthUniforms } from './depths';
import { HEX_GLSL, hexUniforms, syncHexState } from './hexGlsl';
import { BRIDGES, CASTLES, CASTLE_SCALE, DECK_Y, PATHS, TOWER, TREES, fbm, groundHeight, inland, riverDistance, step, worldToCell, type Tile } from './map';
import { LAND, uThaw } from './land';
import { uTime } from './materials';

/** The stretch of land the ground mesh covers, from its middle outwards. */
const HALF_X = 20;
const HALF_Z = 14;

/** The worn paths, painted once: white where feet and wheels have been. */
function pathPicture(): THREE.CanvasTexture {
  const W = 1720;
  const H = Math.round((W * HALF_Z) / HALF_X);
  const k = W / (HALF_X * 2);
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, W, H);
  ctx.lineCap = ctx.lineJoin = 'round';
  const at = (x: number, z: number) => [(x + HALF_X) * k, (z + HALF_Z) * k] as const;
  for (const [width, alpha] of [[0.95, 0.16], [0.66, 0.24], [0.42, 0.42], [0.2, 0.3]]) {
    ctx.strokeStyle = `rgba(255,255,255,${alpha})`;
    ctx.lineWidth = width * k;
    for (const path of PATHS) {
      ctx.beginPath();
      path.forEach((p, i) => (i ? ctx.lineTo(...at(p.x, p.y)) : ctx.moveTo(...at(p.x, p.y))));
      ctx.stroke();
    }
  }
  // Trodden ground in front of the gates and round the tower.
  const spot = (x: number, z: number, r: number, a: number) => {
    const [cx, cz] = at(x, z);
    const g = ctx.createRadialGradient(cx, cz, 0, cx, cz, r * k);
    g.addColorStop(0, `rgba(255,255,255,${a})`);
    g.addColorStop(0.55, `rgba(255,255,255,${a * 0.6})`);
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(cx - r * k, cz - r * k, r * 2 * k, r * 2 * k);
  };
  CASTLES.forEach((c) => spot(c.x, c.z, 3.4, 0.75));
  spot(TOWER.x, TOWER.z, 1.75, 0.95);
  const t = new THREE.CanvasTexture(canvas);
  t.flipY = false;
  t.anisotropy = 4;
  return t;
}

function groundGeometry(): THREE.BufferGeometry {
  const nx = COARSE_POINTER ? 188 : 254;
  const nz = Math.round((nx * HALF_Z) / HALF_X);
  const position = new Float32Array((nx + 1) * (nz + 1) * 3);
  /** Per point: torchlight, the tower's blue light, shade under trees, wet bank. */
  const field = new Float32Array((nx + 1) * (nz + 1) * 4);
  const torches = CASTLES.flatMap((c) => POSTS.map(([px, py]) => [c.x + px * CASTLE_SCALE * 1.12, c.z - py * CASTLE_SCALE * 1.12]));
  let i = 0;
  for (let b = 0; b <= nz; b++) {
    for (let a = 0; a <= nx; a++, i++) {
      const x = (a / nx) * 2 * HALF_X - HALF_X;
      const z = (b / nz) * 2 * HALF_Z - HALF_Z;
      position[i * 3] = x;
      position[i * 3 + 1] = Math.max(-9, groundHeight(x, z));
      position[i * 3 + 2] = z;
      if (inland(x, z) < -1.6) continue;
      let warm = 0;
      for (const [tx, tz] of torches) warm += Math.exp(-((x - tx) ** 2 + (z - tz) ** 2) * 2.1);
      let shade = 0;
      for (const t of TREES) {
        const d = (x - t.x) ** 2 + (z - t.z) ** 2;
        if (d < 1) shade += Math.exp(-d * 9) * 0.55;
      }
      field[i * 4] = Math.min(1.2, warm);
      field[i * 4 + 1] = Math.exp(-((x - TOWER.x) ** 2 + (z - TOWER.z) ** 2) * 0.42);
      field[i * 4 + 2] = Math.min(1, shade);
      field[i * 4 + 3] = 1 - step(0.75, 1.35, riverDistance(x, z) + (fbm(x * 2, z * 2, 2) - 0.5) * 0.7);
    }
  }
  const index: number[] = [];
  for (let b = 0; b < nz; b++) {
    for (let a = 0; a < nx; a++) {
      const p = b * (nx + 1) + a;
      const q = p + nx + 1;
      // Nothing is drawn once the land has dropped into the mist.
      if (Math.max(position[p * 3 + 1], position[p * 3 + 4], position[q * 3 + 1], position[q * 3 + 4]) < -7.5) continue;
      index.push(p, q, p + 1, p + 1, q, q + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(position, 3));
  g.setAttribute('aField', new THREE.BufferAttribute(field, 4));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

function useGroundMaterial() {
  const grass = useMaps('grass');
  const dirt = useMaps('dirt');
  const rock = useMaps('rock');
  return useMemo(() => {
    const m = new THREE.MeshStandardMaterial({ roughness: 0.96 });
    const path = pathPicture();
    m.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, hexUniforms, depthUniforms, {
        uGrass: { value: grass.color },
        uGrassN: { value: grass.normal },
        uDirt: { value: dirt.color },
        uDirtN: { value: dirt.normal },
        uRock: { value: rock.color },
        uRockN: { value: rock.normal },
        uPath: { value: path },
        uThaw,
        uTime,
      });
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute vec4 aField;\nvarying vec4 vField;\nvarying vec3 vLand;\nvarying vec3 vLandN;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvField = aField;\nvLand = position;\nvLandN = normal;');
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
          uniform float uTime;
          uniform sampler2D uGrass, uGrassN, uDirt, uDirtN, uRock, uRockN, uPath;
          varying vec4 vField;
          varying vec3 vLand;
          varying vec3 vLandN;
          uniform float uThaw;
          vec3 landTilt;
          vec3 landLight;
          float landSheen = 0.0;
          ${DEPTH_GLSL}
          ${HEX_GLSL}`,
        )
        .replace(
          '#include <color_fragment>',
          `vec2 lp = vLand.xz;
          vec3 ln = normalize(vLandN);
          // Grass, in two sizes laid over each other so its repeats cannot be seen.
          vec3 near = texture2D(uGrass, lp * 0.21).rgb;
          vec3 wide = texture2D(uGrass, lp * 0.047 + 0.37).rgb;
          float patches = dot(wide, vec3(0.4, 0.5, 0.1));
          vec3 land = mix(vec3(dot(near, vec3(0.3, 0.6, 0.1))), near, 0.8) * vec3(1.1, 1.08, 1.3) * (0.72 + patches * 10.5);
          land = mix(land, land * vec3(1.35, 1.05, 0.62), smoothstep(0.045, 0.09, wide.r) * 0.4);
          vec3 tilt = texture2D(uGrassN, lp * 0.21).xyz * 2.0 - 1.0;

          vec3 dirtC = texture2D(uDirt, lp * 0.33).rgb;
          float worn = texture2D(uPath, (lp + vec2(${HALF_X}.0, ${HALF_Z}.0)) / vec2(${HALF_X * 2}.0, ${HALF_Z * 2}.0)).r;
          float ragged = dot(near, vec3(2.4)) + texture2D(uDirt, lp * 0.09).r * 0.7;
          float dirtK = smoothstep(0.3, 0.62, worn * 1.25 - (ragged - 0.45) * 0.55);
          dirtK = max(dirtK, vField.w * 0.85);
          land = mix(land, dirtC * vec3(0.92, 0.84, 0.74) * (0.75 + patches * 4.0), dirtK);
          tilt = mix(tilt, texture2D(uDirtN, lp * 0.33).xyz * 2.0 - 1.0, dirtK);

          ${LAND.soil}
          // Bare rock where the ground is too steep to hold any soil.
          float steep = 1.0 - smoothstep(0.62, 0.86, ln.y + (near.g - 0.06) * 1.2);
          vec3 w = pow(abs(ln), vec3(3.0));
          w /= w.x + w.y + w.z;
          vec3 rockC = texture2D(uRock, vLand.zy * 0.27).rgb * w.x + texture2D(uRock, lp * 0.27).rgb * w.y + texture2D(uRock, vLand.xy * 0.27).rgb * w.z;
          ${LAND.cliff}
          land = mix(land, rockC * vec3(0.5, 0.52, 0.56), steep);
          tilt = mix(tilt, texture2D(uRockN, vLand.xy * 0.27).xyz * 2.0 - 1.0, steep);
          land *= 1.0 - vField.z * 0.55;
          land *= mix(1.0, 0.5, vField.w * smoothstep(-0.02, -0.2, vLand.y));
          land *= mix(0.6, 1.0, smoothstep(-4.0, -0.6, vLand.y));
          diffuseColor.rgb = land;
          landTilt = tilt;
          landLight = hexLight(lp, uTime) * (1.0 - steep);`,
        )
        .replace(
          '#include <normal_fragment_maps>',
          'normal = normalize((viewMatrix * vec4(normalize(normalize(vLandN) + vec3(landTilt.x, 0.0, -landTilt.y) * 0.55), 0.0)).xyz);',
        )
        .replace(
          '#include <emissivemap_fragment>',
          `float flick = 0.9 + 0.1 * sin(uTime * 6.1 + lp.x * 1.7) * sin(uTime * 3.7 + lp.y * 2.1);
          totalEmissiveRadiance += diffuseColor.rgb * vec3(1.0, 0.47, 0.13) * vField.x * ${LAND.snow ? '1.7' : '4.4'} * flick * smoothstep(-0.9, 0.0, vLand.y);
          totalEmissiveRadiance += diffuseColor.rgb * vec3(0.2, 0.52, 1.0) * vField.y * 5.0;
          ${LAND.glow}
          totalEmissiveRadiance += landLight * (0.62 + min(0.5, dot(diffuseColor.rgb, vec3(2.4))));`,
        )
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(roughness, 0.3, landSheen);')
        .replace('#include <opaque_fragment>', 'outgoingLight = sink(outgoingLight, vLand);\n#include <opaque_fragment>');
    };
    m.customProgramCacheKey = () => 'hex-ground';
    return m;
  }, [grass, dirt, rock]);
}

/** The same board light over the bridges, whose decks stand clear of the ground. */
function BridgeLight() {
  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms: hexUniforms,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        vertexShader: 'varying vec2 vLand; void main() { vec4 w = modelMatrix * vec4(position, 1.0); vLand = w.xz; gl_Position = projectionMatrix * viewMatrix * w; }',
        fragmentShader: `uniform float uTime; varying vec2 vLand; uniform vec2 uCell;
          ${HEX_GLSL}
          void main() {
            vec4 me = hexAt(uOwners, hexCell(vLand));
            vec4 mk = hexAt(uMarks, hexCell(vLand));
            if (me.a < 0.9 && mk.r + mk.g + mk.b < 0.3) discard;
            gl_FragColor = vec4(hexLight(vLand, uTime) * 0.8, 1.0);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }`,
      }),
    [],
  );
  const hex = useMemo(() => new THREE.CircleGeometry(0.9238, 6).rotateX(-Math.PI / 2), []);
  return (
    <>
      {BRIDGES.map((b) => {
        const [wx, wz] = cellToWorld(b.x, b.y);
        return <mesh key={`${b.x},${b.y}`} geometry={hex} material={material} rotation-y={Math.PI / 6} position={[wx, DECK_Y + 0.05, wz]} renderOrder={3} />;
      })}
    </>
  );
}

/** Roughly the body of each castle, for a pointer that is on its walls rather than on a tile. */
const BODIES = CASTLES.map((c) => new THREE.Box3(new THREE.Vector3(c.x - 2.3, 0, c.z - 1.7), new THREE.Vector3(c.x + 2.3, 2.5, c.z + 2.1)));
const entry = new THREE.Vector3();
/** How long the name of a squad stays after the finger has let go of it. */
const LINGER = 1400;

/** Finds the tile under the pointer. One flat sheet catches everything. */
function Picker() {
  const handlers = useMemo(() => {
    const cellOf = (e: ThreeEvent<PointerEvent | MouseEvent>): Tile | null => {
      const c = worldToCell(e.point.x, e.point.z);
      const { grid, gs, targets, tappable } = useGame.getState();
      if (!targets.size || (c && tappable.has(`${c.x},${c.y}`))) return c;
      // A castle that can be struck is meant wherever on it the pointer is.
      const owner = c && grid[c.y][c.x].isCastle ? grid[c.y][c.x].ownerId : null;
      for (const key of targets) {
        const [x, y] = key.split(',').map(Number);
        const cell = grid[y][x];
        if (!cell.isCastle || cell.ownerId === currentPlayer(gs).id) continue;
        if (cell.ownerId === owner || e.ray.intersectBox(BODIES[Number(cell.ownerId!.slice(-1)) - 1], entry)) return { x, y };
      }
      return c;
    };
    /** A finger covers more than one tile: the nearest one it can mean. */
    const meant = (e: ThreeEvent<PointerEvent>): Tile | null => {
      const { tappable } = useGame.getState();
      let c = cellOf(e);
      if (c && tappable.has(`${c.x},${c.y}`)) return c;
      let best = 1.35;
      let found: Tile | null = null;
      for (const key of tappable) {
        const [x, y] = key.split(',').map(Number);
        const [wx, wz] = cellToWorld(x, y);
        const d = Math.hypot(wx - e.point.x, wz - e.point.z);
        if (d < best) {
          best = d;
          found = { x, y };
        }
      }
      return found ?? c;
    };
    const point = (c: Tile | null) => {
      const key = c && `${c.x},${c.y}`;
      const { hover, tappable, setHover } = useGame.getState();
      if (key === hover) return false;
      setHover(key);
      return !!key && tappable.has(key);
    };
    if (!COARSE_POINTER)
      return {
        onPointerMove: (e: ThreeEvent<PointerEvent>) => void point(cellOf(e)),
        onPointerOut: () => useGame.getState().setHover(null),
        onClick: (e: ThreeEvent<MouseEvent>) => {
          const c = e.delta > 10 ? null : cellOf(e);
          if (c) useGame.getState().tapCell(c.x, c.y);
        },
      };
    // A finger lights up the tile it means and may slide on to another; letting go chooses it.
    let finger = -1;
    let later: ReturnType<typeof setTimeout> | undefined;
    const release = (wait: number) => {
      finger = -1;
      clearTimeout(later);
      later = setTimeout(() => useGame.getState().setHover(null), wait);
    };
    return {
      onPointerDown: (e: ThreeEvent<PointerEvent>) => {
        if (!e.isPrimary) return;
        clearTimeout(later);
        finger = e.pointerId;
        if (point(meant(e))) buzz('light');
      },
      onPointerMove: (e: ThreeEvent<PointerEvent>) => {
        if (e.pointerId === finger && point(meant(e))) buzz('light');
      },
      onPointerUp: (e: ThreeEvent<PointerEvent>) => {
        if (e.pointerId !== finger) return;
        const c = meant(e);
        const { tappable, tapCell } = useGame.getState();
        const acts = !!c && tappable.has(`${c.x},${c.y}`);
        release(acts ? 0 : LINGER);
        if (acts) tapCell(c.x, c.y);
      },
      onPointerOut: () => finger >= 0 && release(0),
      onPointerCancel: () => release(0),
    };
  }, []);
  return (
    <mesh rotation-x={-Math.PI / 2} {...handlers}>
      <planeGeometry args={[46, 34]} />
      <meshBasicMaterial transparent opacity={0} depthWrite={false} colorWrite={false} />
    </mesh>
  );
}

/** The ice: hairline cracks while it is about to break, floes once it has, and then it freezes over again. */
function Ice() {
  const broke = useRef(-99);
  useEffect(
    () =>
      fx.on((e) => {
        if (e.type === 'hazard' && e.kind === 'ice') broke.current = battle.time + e.impact;
      }),
    [],
  );
  useFrame((_, delta) => {
    const since = battle.time - broke.current;
    const warned = !!useGame.getState().gs.hazard?.cells.length;
    const goal = since > 0 && since < 2.5 ? 1 : since >= 2.5 && since < 9 ? 1 - (since - 2.5) / 6.5 : warned ? 0.16 : 0;
    uThaw.value += (goal - uThaw.value) * (1 - Math.exp(-delta * (goal > uThaw.value ? 9 : 2)));
  });
  return null;
}

export function Ground() {
  const geometry = useMemo(groundGeometry, []);
  const material = useGroundMaterial();

  useEffect(() => {
    syncHexState();
    return useGame.subscribe(syncHexState);
  }, []);
  useFrame((_, delta) => {
    const { phase, tappable } = useGame.getState();
    const goal = (phase === 'placing' || phase === 'attacking') && tappable.size ? 1 : 0;
    hexUniforms.uPick.value += (goal - hexUniforms.uPick.value) * (1 - Math.exp(-delta * 4));
  });

  return (
    <>
      <mesh geometry={geometry} material={material} receiveShadow />
      {BRIDGES.length > 0 && <BridgeLight />}
      {LAND.river === 'ice' && <Ice />}
      <Picker />
    </>
  );
}
