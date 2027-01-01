import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { useTexture } from '@react-three/drei';
import * as THREE from 'three';
import { url } from './assets';
import { LAND } from './land';
import { DEPTH_GLSL, depthUniforms, syncDepths } from './depths';

/**
 * The evening behind the map: mountains, a far castle, mist. It is drawn
 * straight onto the screen behind everything else, and slides a little as the
 * camera travels, as far things do.
 */
export function Backdrop() {
  const far = useTexture(url(LAND.far));
  const home = useRef<THREE.Vector3 | null>(null);
  const { geometry, material } = useMemo(() => {
    far.colorSpace = THREE.SRGBColorSpace;
    far.wrapS = THREE.MirroredRepeatWrapping;
    far.anisotropy = 4;
    depthUniforms.uFar.value = far;
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    const material = new THREE.ShaderMaterial({
      uniforms: depthUniforms,
      depthTest: false,
      depthWrite: false,
      vertexShader: 'void main() { gl_Position = vec4(position.xy, 1.0, 1.0); }',
      fragmentShader: /* glsl */ `
        uniform float uTime;
        ${DEPTH_GLSL}
        void main() {
          gl_FragColor = vec4(behind(), 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    return { geometry, material };
  }, [far]);

  useFrame(({ size, camera, gl }) => {
    syncDepths(camera as THREE.PerspectiveCamera, gl);
    // Across the whole width, and never lower than half the screen.
    const aspect = size.width / size.height;
    const picture = 2048 / 640;
    const high = Math.max(0.5, aspect / picture);
    depthUniforms.uScale.value.set(aspect / (high * picture), 1 / high);
    home.current ??= camera.position.clone();
    const across = camera.position.x - home.current.x;
    // The hills slide with the camera as it travels, and turn with it in a fight.
    camera.getWorldDirection(ahead);
    depthUniforms.uShift.value.set(across * 0.0035 + Math.atan2(ahead.x, -ahead.z) * 0.32, 0);
  });
  return <mesh geometry={geometry} material={material} renderOrder={-100} frustumCulled={false} />;
}

const ahead = new THREE.Vector3();
