import { useEffect, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { Bloom, EffectComposer, HueSaturation, ToneMapping, Vignette } from '@react-three/postprocessing';
import { ToneMappingMode } from 'postprocessing';
import * as THREE from 'three';
import { POST_FX } from '../config';
import { MAP } from '../core/maps';
import { Effects, Shaker } from '../scene/Fx';
import { ReadySignal } from '../scene/ReadySignal';
import { COARSE_POINTER } from '../scene/view';
import { BattleFx } from './BattleFx';
import { Castles } from './Castles';
import { Cavalry } from './Cavalry';
import { Dice } from './Dice';
import { Ground } from './Ground';
import { HexCamera } from './HexCamera';
import { Aim, Bridges, Marks, Prizes, Tower } from './Landmarks';
import { LAND } from './land';
import { uTime } from './materials';
import { Dragon } from './Dragon';
import { Weather } from './Weather';
import { Rocks, Woods } from './Nature';
import { River } from './River';
import { Backdrop } from './Sky';

/** An evening sky for polished things to mirror: dim blue overhead, a warm band low in the back. */
function Mirror() {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  useEffect(() => {
    const sky = new THREE.Scene();
    const material = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      vertexShader: 'varying vec3 vDir; void main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vec3 d = normalize(vDir);
          vec3 c = mix(vec3(0.05, 0.06, 0.06), vec3(0.32, 0.42, 0.58), smoothstep(-0.2, 0.7, d.y));
          float back = max(0.0, dot(d, normalize(vec3(0.5, 0.25, -0.8))));
          c += vec3(3.2, 1.7, 0.8) * pow(back, 9.0) + vec3(1.1, 1.2, 1.4) * pow(max(0.0, dot(d, normalize(vec3(-0.5, 0.7, 0.5)))), 22.0);
          gl_FragColor = vec4(c, 1.0);
        }`,
    });
    sky.add(new THREE.Mesh(new THREE.SphereGeometry(10, 24, 12), material));
    const pmrem = new THREE.PMREMGenerator(gl);
    const target = pmrem.fromScene(sky, 0.02);
    scene.environment = target.texture;
    scene.environmentIntensity = 0.42;
    return () => {
      scene.environment = null;
      target.dispose();
      pmrem.dispose();
      material.dispose();
    };
  }, [gl, scene]);
  return null;
}

function Lights() {
  return (
    <>
      <hemisphereLight args={[LAND.round.sky, LAND.round.ground, LAND.round.power]} />
      <directionalLight
        position={[13, 15, -15]}
        intensity={LAND.sun.power}
        color={LAND.sun.color}
        castShadow
        shadow-mapSize={COARSE_POINTER ? [1792, 1792] : [3328, 3328]}
        shadow-bias={-0.0005}
        shadow-normalBias={0.03}
        shadow-radius={3}
      >
        <orthographicCamera attach="shadow-camera" args={[-20.8, 20.8, 16, -16, 1, 64]} />
      </directionalLight>
      <directionalLight position={[-5, 12, 16]} intensity={LAND.fill.power} color={LAND.fill.color} />
    </>
  );
}

export function HexScene({ onReady }: { onReady: () => void }) {
  const world = useRef<THREE.Group>(null);
  const three = useThree();
  // Development aid: inspect the renderer and scene graph from the browser console.
  if (import.meta.env.DEV) (window as unknown as { __dd: unknown }).__dd = three;
  useFrame(({ clock }) => {
    uTime.value = clock.elapsedTime;
  }, -1);

  return (
    <>
      <Mirror />
      <Lights />
      <Backdrop />
      <group ref={world}>
        <Ground />
        {LAND.river && <River />}
        <Rocks />
        <Woods />
        <Bridges />
        <Tower />
        <Castles />
        <Prizes />
        <BattleFx />
        <Cavalry />
        {MAP.hazard === 'dragon' && <Dragon />}
        <Weather />
        <Marks />
        <Aim />
        <Effects />
        <Dice />
      </group>
      <Shaker target={world} />
      <HexCamera />
      <ReadySignal onReady={onReady} />
      {POST_FX && !COARSE_POINTER && (
        <EffectComposer multisampling={4} enableNormalPass={false}>
          <Bloom mipmapBlur intensity={0.75} luminanceThreshold={0.82} luminanceSmoothing={0.3} radius={0.72} />
          <HueSaturation saturation={0.06} />
          <Vignette offset={0.28} darkness={0.62} />
          <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
        </EffectComposer>
      )}
    </>
  );
}
