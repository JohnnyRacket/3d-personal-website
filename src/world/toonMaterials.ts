import * as THREE from 'three';

const gradientCache = new Map<number, THREE.DataTexture>();

/**
 * Generates a crisp nearest-neighbor toon ramp using RGBAFormat
 * (safe across WebGL2 & SwiftShader without deprecated LuminanceFormat).
 */
export function createToonGradient(steps: 3 | 4 = 3): THREE.DataTexture {
  const cached = gradientCache.get(steps);
  if (cached) return cached;

  const stops =
    steps === 4
      ? [98, 152, 212, 255] // 4 distinct BotW bands (rich cool shadow -> bright sun)
      : [118, 186, 255];    // 3 crisp cel bands

  const data = new Uint8Array(steps * 4);
  for (let i = 0; i < steps; i++) {
    const v = stops[i];
    data[i * 4 + 0] = v;
    data[i * 4 + 1] = v;
    data[i * 4 + 2] = v;
    data[i * 4 + 3] = 255;
  }

  const texture = new THREE.DataTexture(data, steps, 1, THREE.RGBAFormat);
  texture.minFilter = THREE.NearestFilter;
  texture.magFilter = THREE.NearestFilter;
  texture.generateMipmaps = false;
  texture.needsUpdate = true;

  gradientCache.set(steps, texture);
  return texture;
}

export interface ToonMaterialOptions extends Omit<THREE.MeshToonMaterialParameters, 'color' | 'gradientMap'> {
  steps?: 3 | 4;
}

export function createToonMaterial(
  color: THREE.ColorRepresentation,
  options: ToonMaterialOptions = {}
): THREE.MeshToonMaterial {
  const { steps = 3, ...rest } = options;
  return new THREE.MeshToonMaterial({
    color,
    gradientMap: createToonGradient(steps),
    ...rest,
  });
}

const DEFAULT_OUTLINE_COLOR = 0x24302a;
const outlineMaterialCache = new Map<string, THREE.MeshBasicMaterial>();

function getOutlineMaterial(color: THREE.ColorRepresentation): THREE.MeshBasicMaterial {
  const key = new THREE.Color(color).getHexString();
  const cached = outlineMaterialCache.get(key);
  if (cached) return cached;
  const mat = new THREE.MeshBasicMaterial({
    color,
    side: THREE.BackSide,
  });
  outlineMaterialCache.set(key, mat);
  return mat;
}

/**
 * Adds a subtle inverted-hull cel ink outline child mesh for crisp hero readability.
 */
export function addInkOutline(
  mesh: THREE.Mesh,
  thickness = 1.045,
  color: THREE.ColorRepresentation = DEFAULT_OUTLINE_COLOR
): THREE.Mesh {
  const outline = new THREE.Mesh(mesh.geometry, getOutlineMaterial(color));
  outline.name = `${mesh.name || 'mesh'}_outline`;
  outline.scale.setScalar(thickness);
  outline.castShadow = false;
  outline.receiveShadow = false;
  // Inherit interactable tag so outline never steals clicks strangely
  if (mesh.userData && mesh.userData.interactable) {
    outline.userData.interactable = mesh.userData.interactable;
  }
  mesh.add(outline);
  return outline;
}

const _glowBox = new THREE.Box3();
const _glowSize = new THREE.Vector3();
const _glowCenter = new THREE.Vector3();

const DIFFUSE_SPREAD_MULT = 2.05;

const GLOW_VERTEX_SHADER = `
uniform vec3 uCenter;
uniform vec3 uScale;
varying vec3 vShellOffset;
varying vec3 vLocalNormal;
varying vec3 vViewNormal;
varying vec3 vViewDir;

void main() {
  vShellOffset = (position - uCenter) * uScale;
  vLocalNormal = normalize(normal);
  vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
  vViewNormal = normalize(normalMatrix * normal);
  vViewDir = normalize(-mvPosition.xyz);
  gl_Position = projectionMatrix * mvPosition;
}
`;

const GLOW_FRAGMENT_SHADER = `
uniform vec3 uCoreColor;
uniform vec3 uOuterColor;
uniform vec3 uHalfSize;
uniform vec3 uPad;
uniform float uOpacity;
varying vec3 vShellOffset;
varying vec3 vLocalNormal;
varying vec3 vViewNormal;
varying vec3 vViewDir;

void main() {
  vec3 an = abs(normalize(vLocalNormal));
  vec3 tangentMask = clamp(vec3(1.0) - an, 0.0, 1.0);
  vec3 over = tangentMask * max(abs(vShellOffset) - uHalfSize, vec3(0.0)) / max(uPad, vec3(0.001));
  float edgeDist = length(over);
  float t = clamp(1.0 - edgeDist, 0.0, 1.0);
  float boxFade = smoothstep(0.0, 0.82, t) * pow(t, 0.75);

  float ndotv = abs(dot(normalize(vViewNormal), normalize(vViewDir)));
  float viewFade = pow(smoothstep(0.16, 0.82, ndotv), 1.5);

  float glow = boxFade * viewFade;
  if (glow <= 0.002) discard;

  vec3 col = mix(uOuterColor, uCoreColor, smoothstep(0.14, 0.72, glow));
  gl_FragColor = vec4(col, glow * uOpacity);
  #include <colorspace_fragment>
}
`;

const FLAT_HALO_VERTEX_SHADER = `
varying vec2 vLocalXZ;
varying vec3 vViewNormal;
varying vec3 vViewDir;

void main() {
  vLocalXZ = position.xz;
  vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
  vViewNormal = normalize(normalMatrix * normal);
  vViewDir = normalize(-mvPosition.xyz);
  gl_Position = projectionMatrix * mvPosition;
}
`;

const FLAT_HALO_FRAGMENT_SHADER = `
uniform vec3 uCoreColor;
uniform vec3 uOuterColor;
uniform vec2 uRectHalf;
uniform float uCornerR;
uniform float uSpread;
uniform float uOpacity;
varying vec2 vLocalXZ;
varying vec3 vViewNormal;
varying vec3 vViewDir;

void main() {
  vec2 q = abs(vLocalXZ) - (uRectHalf - vec2(uCornerR));
  float sdf = length(max(q, vec2(0.0))) + min(max(q.x, q.y), 0.0) - uCornerR;
  float d = clamp(sdf / max(uSpread, 0.001), 0.0, 1.0);
  float t = 1.0 - d;
  float glow = smoothstep(0.0, 0.82, t) * pow(t, 0.85);

  float ndotv = abs(dot(normalize(vViewNormal), normalize(vViewDir)));
  glow *= smoothstep(0.05, 0.28, ndotv);
  if (glow <= 0.002) discard;

  vec3 col = mix(uOuterColor, uCoreColor, smoothstep(0.16, 0.76, glow));
  gl_FragColor = vec4(col, glow * uOpacity);
  #include <colorspace_fragment>
}
`;

export interface GlowShellEntry {
  mesh: THREE.Mesh;
  material: THREE.ShaderMaterial;
  basePadX: number;
  basePadY: number;
  basePadZ: number;
  sizeX: number;
  sizeY: number;
  sizeZ: number;
  centerX: number;
  centerY: number;
  centerZ: number;
}

export interface FlatHaloEntry {
  mesh: THREE.Mesh;
  material: THREE.ShaderMaterial;
  baseSpread: number;
}

export interface GlowOutlineRig {
  coreColor: THREE.Color;
  outerColor: THREE.Color;
  shells: GlowShellEntry[];
  flatHalos: FlatHaloEntry[];
}

/**
 * Shared single-shell smooth-falloff GLSL diffuse glow rig for clickable 3D objects.
 */
export function createGlowOutlineRig(color: THREE.ColorRepresentation): GlowOutlineRig {
  const coreColor = new THREE.Color(color);
  const outerColor = coreColor.clone().lerp(new THREE.Color(0xffffff), 0.38);
  return { coreColor, outerColor, shells: [], flatHalos: [] };
}

/**
 * Adds a single-shell smooth-falloff GLSL inverted-hull glow mesh to `parent` using `geometry`.
 */
export function addGlowOutlineToRig(
  parent: THREE.Object3D,
  geometry: THREE.BufferGeometry,
  rig: GlowOutlineRig,
  pad: number | [number, number, number] = 0.12,
  interactable?: string
): THREE.Mesh[] {
  geometry.computeBoundingBox();
  if (geometry.boundingBox) {
    _glowBox.copy(geometry.boundingBox);
  } else {
    _glowBox.setFromCenterAndSize(_glowCenter.set(0, 0, 0), _glowSize.set(1, 1, 1));
  }
  _glowBox.getSize(_glowSize);
  _glowBox.getCenter(_glowCenter);

  const sizeX = Math.max(_glowSize.x, 0.05);
  const sizeY = Math.max(_glowSize.y, 0.05);
  const sizeZ = Math.max(_glowSize.z, 0.05);
  const centerX = _glowCenter.x;
  const centerY = _glowCenter.y;
  const centerZ = _glowCenter.z;

  const [padX, padY, padZ] = Array.isArray(pad) ? pad : [pad, pad, pad];
  const basePadX = padX * DIFFUSE_SPREAD_MULT;
  const basePadY = padY * DIFFUSE_SPREAD_MULT;
  const basePadZ = padZ * DIFFUSE_SPREAD_MULT;
  const sX = 1 + (2 * basePadX) / sizeX;
  const sY = 1 + (2 * basePadY) / sizeY;
  const sZ = 1 + (2 * basePadZ) / sizeZ;

  const material = new THREE.ShaderMaterial({
    vertexShader: GLOW_VERTEX_SHADER,
    fragmentShader: GLOW_FRAGMENT_SHADER,
    uniforms: {
      uCoreColor: { value: rig.coreColor },
      uOuterColor: { value: rig.outerColor },
      uCenter: { value: new THREE.Vector3(centerX, centerY, centerZ) },
      uHalfSize: { value: new THREE.Vector3(sizeX * 0.5, sizeY * 0.5, sizeZ * 0.5) },
      uPad: { value: new THREE.Vector3(basePadX, basePadY, basePadZ) },
      uScale: { value: new THREE.Vector3(sX, sY, sZ) },
      uOpacity: { value: 0 },
    },
    side: THREE.BackSide,
    transparent: true,
    depthWrite: false,
    depthTest: true,
  });

  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = `${parent.name || 'mesh'}_glow_outline`;
  mesh.scale.set(sX, sY, sZ);
  mesh.position.set(centerX * (1 - sX), centerY * (1 - sY), centerZ * (1 - sZ));
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  mesh.visible = false;
  mesh.renderOrder = -1;
  if (interactable) {
    mesh.userData.interactable = interactable;
  }
  parent.add(mesh);

  rig.shells.push({
    mesh,
    material,
    basePadX,
    basePadY,
    basePadZ,
    sizeX,
    sizeY,
    sizeZ,
    centerX,
    centerY,
    centerZ,
  });

  return [mesh];
}

/**
 * Adds a single-shell smooth-falloff GLSL inverted-hull glow outline around a mesh's bounding-box center.
 * Renders cleanly behind opaque geometry & ink outlines so zero front-face bleed occurs.
 */
export function addGlowOutline(
  mesh: THREE.Mesh,
  rig: GlowOutlineRig,
  pad: number | [number, number, number] = 0.12
): THREE.Mesh[] {
  return addGlowOutlineToRig(mesh, mesh.geometry, rig, pad, mesh.userData?.interactable);
}

export function addFlatRoundedGlowHalo(
  parent: THREE.Object3D,
  width: number,
  depth: number,
  cornerRadius: number,
  spread: number,
  yOffset: number,
  rig: GlowOutlineRig,
  interactable?: string
): THREE.Mesh {
  const geo = new THREE.PlaneGeometry(width + spread * 3.2, depth + spread * 3.2);
  geo.rotateX(-Math.PI / 2);

  const material = new THREE.ShaderMaterial({
    vertexShader: FLAT_HALO_VERTEX_SHADER,
    fragmentShader: FLAT_HALO_FRAGMENT_SHADER,
    uniforms: {
      uCoreColor: { value: rig.coreColor },
      uOuterColor: { value: rig.outerColor },
      uRectHalf: { value: new THREE.Vector2(width * 0.5, depth * 0.5) },
      uCornerR: { value: cornerRadius },
      uSpread: { value: spread },
      uOpacity: { value: 0 },
    },
    side: THREE.DoubleSide,
    transparent: true,
    depthWrite: false,
    depthTest: true,
  });

  const mesh = new THREE.Mesh(geo, material);
  mesh.name = `${parent.name || 'mesh'}_flat_glow_halo`;
  mesh.position.set(0, yOffset, 0);
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  mesh.visible = false;
  mesh.renderOrder = -1;
  if (interactable) {
    mesh.userData.interactable = interactable;
  }
  parent.add(mesh);
  rig.flatHalos.push({ mesh, material, baseSpread: spread });
  return mesh;
}

/**
 * Updates shader uniforms and shell breathing scales for a glow outline rig with zero allocations.
 */
export function updateGlowOutlineRig(
  rig: GlowOutlineRig,
  elapsed: number,
  phaseOffset: number,
  speed: number,
  showHints: boolean,
  hoverBlend: number
): number {
  const rawWave = 0.5 + 0.5 * Math.sin(elapsed * speed + phaseOffset);
  const pulse = Math.pow(rawWave, 1.35);
  const ambient = showHints ? 0.14 + 0.86 * pulse : 0;
  const hover = showHints ? hoverBlend * 1.0 : 0;
  const intensity = Math.min(1, Math.max(ambient, hover));
  const visible = intensity > 0.01;
  const breath = 0.78 + 0.52 * pulse + 0.18 * hoverBlend;

  for (let i = 0; i < rig.shells.length; i++) {
    const entry = rig.shells[i];
    entry.mesh.visible = visible;
    if (visible) {
      const pX = entry.basePadX * breath;
      const pY = entry.basePadY * breath;
      const pZ = entry.basePadZ * breath;
      const sX = 1 + (2 * pX) / entry.sizeX;
      const sY = 1 + (2 * pY) / entry.sizeY;
      const sZ = 1 + (2 * pZ) / entry.sizeZ;
      entry.mesh.scale.set(sX, sY, sZ);
      entry.mesh.position.set(
        entry.centerX * (1 - sX),
        entry.centerY * (1 - sY),
        entry.centerZ * (1 - sZ)
      );
      entry.material.uniforms.uPad.value.set(pX, pY, pZ);
      entry.material.uniforms.uScale.value.set(sX, sY, sZ);
      entry.material.uniforms.uOpacity.value = intensity * 0.96;
    }
  }

  for (let i = 0; i < rig.flatHalos.length; i++) {
    const halo = rig.flatHalos[i];
    halo.mesh.visible = visible;
    if (visible) {
      halo.material.uniforms.uSpread.value = halo.baseSpread * breath;
      halo.material.uniforms.uOpacity.value = intensity * 0.96;
    }
  }

  return pulse;
}
