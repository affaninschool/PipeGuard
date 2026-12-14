import * as THREE from 'three';
import { PipeSimTextures } from './pipeSimTextures';

export type SimViewMode = 'simulation' | 'xray';

export interface UndergroundPipeSceneRig {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  defaultCameraPos: THREE.Vector3;
  defaultTarget: THREE.Vector3;
  update: (elapsed: number, delta: number, isLeaking: boolean, mode: SimViewMode) => void;
  dispose: () => void;
}

// Reusable scratch math objects (Zero GC in render loop)
const _dummy = new THREE.Object3D();
const _color = new THREE.Color();
const _simBgColor = new THREE.Color(0x0c192c);
const _xrayBgColor = new THREE.Color(0x050c18);
const _normalBeaconColor = new THREE.Color(0x10b981);
const _leakBeaconColor = new THREE.Color(0xef4444);
const _normalWaveColor = new THREE.Color(0x22d3ee);
const _leakWaveColor = new THREE.Color(0xf97316);
const _pipeSimTint = new THREE.Color(0x6c8299);
const _pipeXrayTint = new THREE.Color(0x38bdf8);

interface DropParticle {
  t: number;
  speed: number;
  vx: number;
  vy: number;
  vz: number;
  scale: number;
}

interface FlowParticle {
  x: number;
  angle: number;
  radius: number;
  speed: number;
  scale: number;
}

export function buildUndergroundPipeScene(
  textures: PipeSimTextures,
  isSoftwareGl: boolean
): UndergroundPipeSceneRig {
  const disposables: Array<{ dispose: () => void }> = [];
  const track = <T extends { dispose: () => void }>(item: T): T => {
    disposables.push(item);
    return item;
  };

  const scene = new THREE.Scene();
  scene.background = _simBgColor.clone();
  const fog = new THREE.FogExp2(0x0c192c, 0.032);
  scene.fog = fog;

  const camera = new THREE.PerspectiveCamera(40, 16 / 10, 0.1, 80);
  const defaultCameraPos = new THREE.Vector3(3.15, 2.35, 6.25);
  const defaultTarget = new THREE.Vector3(0.15, 0.05, 0.0);
  camera.position.copy(defaultCameraPos);

  // =========================================================================
  // 1. STUDIO & NATURAL DAYLIGHT LIGHTING RIG
  // =========================================================================
  const hemiLight = new THREE.HemisphereLight(0xcbe8ff, 0x453121, 0.95);
  hemiLight.position.set(0, 8, 0);
  scene.add(hemiLight);

  const keyLight = new THREE.DirectionalLight(0xfff1d6, 2.1);
  keyLight.position.set(5.5, 8.5, 6.0);
  if (!isSoftwareGl) {
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.width = 1024;
    keyLight.shadow.mapSize.height = 1024;
    keyLight.shadow.camera.near = 1;
    keyLight.shadow.camera.far = 24;
    const d = 5.5;
    keyLight.shadow.camera.left = -d;
    keyLight.shadow.camera.right = d;
    keyLight.shadow.camera.top = d;
    keyLight.shadow.camera.bottom = -d;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
  }
  scene.add(keyLight);

  const rimLight = new THREE.DirectionalLight(0x38bdf8, 0.95);
  rimLight.position.set(-5.5, 3.0, -5.0);
  scene.add(rimLight);

  const leakGlowLight = new THREE.PointLight(0xff5a1f, 0, 3.5, 2);
  leakGlowLight.position.set(1.45, -0.35, 0.45);
  scene.add(leakGlowLight);

  // =========================================================================
  // 2. X-RAY REFERENCE GRID & CONTACT SHADOW GROUNDING
  // =========================================================================
  const xrayGrid = new THREE.GridHelper(12, 24, 0x0ea5e9, 0x1e3a5f);
  xrayGrid.position.y = -1.65;
  const xrayGridMats = Array.isArray(xrayGrid.material)
    ? xrayGrid.material
    : [xrayGrid.material];
  xrayGridMats.forEach((m) => {
    m.transparent = true;
    m.opacity = 0.14;
    m.depthWrite = false;
  });
  scene.add(xrayGrid);

  const contactShadowGeo = track(new THREE.PlaneGeometry(10.5, 5.8));
  const contactShadowMat = track(
    new THREE.MeshBasicMaterial({
      map: textures.contactShadow,
      transparent: true,
      opacity: 0.45,
      depthWrite: false,
    })
  );
  const contactShadow = new THREE.Mesh(contactShadowGeo, contactShadowMat);
  contactShadow.rotation.x = -Math.PI / 2;
  contactShadow.position.set(0, -1.63, 0);
  scene.add(contactShadow);

  // =========================================================================
  // 3. UNDERGROUND SOIL CUTAWAY DIORAMA (HIDDEN SMOOTHLY IN X-RAY MODE)
  // =========================================================================
  const soilGroup = new THREE.Group();
  scene.add(soilGroup);

  const soilMaterials: Array<{ mat: THREE.Material; baseOpacity: number }> = [];
  const registerSoilMat = <T extends THREE.Material>(mat: T, baseOpacity = 1): T => {
    mat.transparent = true;
    mat.opacity = baseOpacity;
    soilMaterials.push({ mat, baseOpacity });
    return track(mat);
  };

  // Back & Under-trench cutaway soil profile (U-shaped geological cradle so the front of the pipe is cleanly visible in cross-section)
  const earthMat = registerSoilMat(
    new THREE.MeshStandardMaterial({
      map: textures.soilStrataColor,
      bumpMap: textures.soilBump,
      bumpScale: 0.045,
      roughness: 0.92,
      metalness: 0.02,
    })
  );

  // Lower bedding trench block beneath pipe (y: -1.62 to -0.45, full z: -2.0 to +1.85)
  const lowerBedGeo = track(new THREE.BoxGeometry(8.2, 1.15, 3.85, 28, 6, 12));
  const lowerPos = lowerBedGeo.attributes.position;
  for (let i = 0; i < lowerPos.count; i++) {
    const px = lowerPos.getX(i);
    const py = lowerPos.getY(i);
    const pz = lowerPos.getZ(i);
    // Subtle organic edge undulation on cutaway face & top trench cradle
    const wave =
      Math.sin(px * 1.4 + pz * 1.9) * 0.035 +
      Math.cos(px * 3.1 - py * 2.4) * 0.02;
    // Slight cylindrical cradle depression directly under the pipe along Z=0
    const distFromPipeZ = Math.abs(pz);
    let cradleDip = 0;
    if (py > 0.45 && distFromPipeZ < 0.6) {
      cradleDip = -0.14 * (1 - distFromPipeZ / 0.6);
    }
    lowerPos.setY(i, py + wave * 0.5 + cradleDip);
    if (pz > 1.7) {
      lowerPos.setZ(i, pz + wave * 0.6);
    }
  }
  lowerBedGeo.computeVertexNormals();
  const lowerBedMesh = new THREE.Mesh(lowerBedGeo, earthMat);
  lowerBedMesh.position.set(0, -1.04, -0.08);
  lowerBedMesh.receiveShadow = true;
  lowerBedMesh.castShadow = true;
  soilGroup.add(lowerBedMesh);

  // Rear overburden soil wall behind pipe (y: -0.46 to +1.18, z: -2.0 to -0.32)
  const rearWallGeo = track(new THREE.BoxGeometry(8.2, 1.66, 1.68, 28, 10, 6));
  const rearPos = rearWallGeo.attributes.position;
  for (let i = 0; i < rearPos.count; i++) {
    const px = rearPos.getX(i);
    const py = rearPos.getY(i);
    const pz = rearPos.getZ(i);
    if (pz > 0.72) {
      // Organic cutaway earth face behind the pipe
      const organic =
        Math.sin(px * 1.8 + py * 2.5) * 0.045 +
        Math.cos(px * 4.2 - py * 3.0) * 0.02;
      rearPos.setZ(i, pz + organic);
    }
  }
  rearWallGeo.computeVertexNormals();
  const rearWallMesh = new THREE.Mesh(rearWallGeo, earthMat);
  rearWallMesh.position.set(0, 0.36, -1.16);
  rearWallMesh.receiveShadow = true;
  rearWallMesh.castShadow = true;
  soilGroup.add(rearWallMesh);

  // Upper overburden soil arch above the pipe on the left and right flanks (leaves a natural cross-section window in the center-front while clearly showing the pipe is buried beneath soil)
  const topSoilBodyGeo = track(new THREE.BoxGeometry(8.2, 0.58, 3.85, 32, 4, 14));
  const topPos = topSoilBodyGeo.attributes.position;
  for (let i = 0; i < topPos.count; i++) {
    const px = topPos.getX(i);
    const py = topPos.getY(i);
    const pz = topPos.getZ(i);
    // Natural rolling ground surface on top
    const hill =
      Math.sin(px * 0.75 + 0.5) * 0.06 +
      Math.cos(pz * 1.1 + px * 0.4) * 0.035;
    if (py > 0.2) {
      topPos.setY(i, py + hill);
    } else {
      topPos.setY(i, py + Math.sin(px * 2.3 + pz * 2.0) * 0.025);
    }
    // Cut back the front half of the upper soil block into a clean stepped inspection cutaway so the sensor & pipe are clearly visible from the front
    if (pz > 0.05 && px > -2.65 && px < 2.9) {
      const taper = Math.min(1, Math.min(px + 2.65, 2.9 - px) * 1.3);
      topPos.setZ(i, pz - taper * 0.52);
    }
  }
  topSoilBodyGeo.computeVertexNormals();
  const topSoilBody = new THREE.Mesh(topSoilBodyGeo, earthMat);
  topSoilBody.position.set(0, 0.92, -0.08);
  topSoilBody.receiveShadow = true;
  topSoilBody.castShadow = true;
  soilGroup.add(topSoilBody);

  // Lush Green Turf Top Cap
  const turfGeo = track(new THREE.BoxGeometry(8.24, 0.14, 3.88, 32, 1, 14));
  const turfPos = turfGeo.attributes.position;
  for (let i = 0; i < turfPos.count; i++) {
    const px = turfPos.getX(i);
    const py = turfPos.getY(i);
    const pz = turfPos.getZ(i);
    const hill =
      Math.sin(px * 0.75 + 0.5) * 0.06 +
      Math.cos(pz * 1.1 + px * 0.4) * 0.035;
    turfPos.setY(i, py + hill);
    if (pz > 0.05 && px > -2.65 && px < 2.9) {
      const taper = Math.min(1, Math.min(px + 2.65, 2.9 - px) * 1.3);
      turfPos.setZ(i, pz - taper * 0.52);
    }
  }
  turfGeo.computeVertexNormals();
  const turfMat = registerSoilMat(
    new THREE.MeshStandardMaterial({
      map: textures.turfColor,
      roughness: 0.88,
      metalness: 0.0,
    })
  );
  const turfMesh = new THREE.Mesh(turfGeo, turfMat);
  turfMesh.position.set(0, 1.23, -0.08);
  turfMesh.receiveShadow = true;
  turfMesh.castShadow = true;
  soilGroup.add(turfMesh);

  // Instanced Grass Blades swaying on the turf surface
  const grassCount = 420;
  const bladeGeo = track(new THREE.ConeGeometry(0.022, 0.19, 3));
  bladeGeo.translate(0, 0.095, 0);
  const bladeMat = registerSoilMat(
    new THREE.MeshStandardMaterial({
      color: 0x5da135,
      roughness: 0.75,
      metalness: 0.0,
    })
  );
  const grassInstanced = new THREE.InstancedMesh(bladeGeo, bladeMat, grassCount);
  grassInstanced.receiveShadow = true;
  const grassMeta: Array<{ x: number; y: number; z: number; scale: number; phase: number; rotY: number }> = [];
  for (let i = 0; i < grassCount; i++) {
    const gx = ((i * 73) % 780) / 100 - 3.9;
    let gz = ((i * 197) % 340) / 100 - 1.9;
    // Keep grass behind the cutaway zone
    if (gz > -0.15 && gx > -2.55 && gx < 2.8) {
      gz -= 0.75;
    }
    const gy = 1.28 + Math.sin(gx * 0.75 + 0.5) * 0.06 + Math.cos(gz * 1.1 + gx * 0.4) * 0.035;
    const scale = 0.7 + ((i * 29) % 10) * 0.065;
    const phase = i * 0.37;
    const rotY = (i * 1.13) % (Math.PI * 2);
    grassMeta.push({ x: gx, y: gy, z: gz, scale, phase, rotY });

    _dummy.position.set(gx, gy, gz);
    _dummy.rotation.set(0, rotY, 0);
    _dummy.scale.set(1, scale, 1);
    _dummy.updateMatrix();
    grassInstanced.setMatrixAt(i, _dummy.matrix);
    _color.setHSL(0.27 + ((i % 7) - 3) * 0.012, 0.52, 0.35 + (i % 5) * 0.03);
    grassInstanced.setColorAt(i, _color);
  }
  grassInstanced.instanceMatrix.needsUpdate = true;
  if (grassInstanced.instanceColor) grassInstanced.instanceColor.needsUpdate = true;
  grassInstanced.computeBoundingSphere();
  soilGroup.add(grassInstanced);

  // Embedded Subterranean Stones & Gravel along the cutaway wall & trench bed (InstancedMesh)
  const stoneCount = 64;
  const stoneGeo = track(new THREE.DodecahedronGeometry(0.085, 0));
  const stoneMat = registerSoilMat(
    new THREE.MeshStandardMaterial({
      color: 0x8b8175,
      roughness: 0.9,
      metalness: 0.05,
    })
  );
  const stoneInstanced = new THREE.InstancedMesh(stoneGeo, stoneMat, stoneCount);
  stoneInstanced.castShadow = true;
  stoneInstanced.receiveShadow = true;
  for (let i = 0; i < stoneCount; i++) {
    const sx = ((i * 137) % 760) / 100 - 3.8;
    const onTrench = i % 2 === 0;
    const sy = onTrench ? -0.46 - ((i * 17) % 5) * 0.05 : -0.15 + ((i * 31) % 11) * 0.08;
    const sz = onTrench ? 0.55 + ((i * 23) % 11) * 0.1 : -0.3 + ((i * 13) % 4) * 0.05;
    _dummy.position.set(sx, sy, sz);
    _dummy.rotation.set(i * 0.7, i * 1.1, i * 0.4);
    const sc = 0.65 + (i % 6) * 0.18;
    _dummy.scale.set(sc * 1.2, sc * 0.75, sc);
    _dummy.updateMatrix();
    stoneInstanced.setMatrixAt(i, _dummy.matrix);
    _color.setHSL(0.08, 0.1, 0.38 + (i % 5) * 0.06);
    stoneInstanced.setColorAt(i, _color);
  }
  stoneInstanced.instanceMatrix.needsUpdate = true;
  if (stoneInstanced.instanceColor) stoneInstanced.instanceColor.needsUpdate = true;
  stoneInstanced.computeBoundingSphere();
  soilGroup.add(stoneInstanced);

  // Damp saturated soil stain & puddle under leak point (visible in Simulation mode when leaking)
  const puddleGeo = track(new THREE.CircleGeometry(0.75, 32));
  const puddleMat = track(
    new THREE.MeshPhysicalMaterial({
      color: 0x0c4a6e,
      roughness: 0.08,
      metalness: 0.15,
      clearcoat: 1.0,
      clearcoatRoughness: 0.05,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    })
  );
  const puddleMesh = new THREE.Mesh(puddleGeo, puddleMat);
  puddleMesh.rotation.x = -Math.PI / 2;
  puddleMesh.position.set(1.55, -0.475, 0.62);
  soilGroup.add(puddleMesh);

  // Surface Municipal Valve / Telemetry Post on Top Turf
  const surfacePostGroup = new THREE.Group();
  surfacePostGroup.position.set(-0.55, 1.32, -1.05);
  const postBaseMat = track(
    new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.55, metalness: 0.65 })
  );
  const postAccentMat = track(
    new THREE.MeshStandardMaterial({ color: 0x0ea5e9, roughness: 0.35, metalness: 0.45 })
  );
  const postStem = new THREE.Mesh(track(new THREE.CylinderGeometry(0.05, 0.06, 0.48, 16)), postBaseMat);
  postStem.position.y = 0.24;
  postStem.castShadow = true;
  const postCap = new THREE.Mesh(track(new THREE.BoxGeometry(0.24, 0.18, 0.18)), postBaseMat);
  postCap.position.y = 0.52;
  postCap.castShadow = true;
  const postBand = new THREE.Mesh(track(new THREE.BoxGeometry(0.25, 0.04, 0.19)), postAccentMat);
  postBand.position.y = 0.55;
  const postAntenna = new THREE.Mesh(track(new THREE.CylinderGeometry(0.01, 0.012, 0.24, 8)), postBaseMat);
  postAntenna.position.set(0.06, 0.71, 0);
  surfacePostGroup.add(postStem, postCap, postBand, postAntenna);
  scene.add(surfacePostGroup);

  // =========================================================================
  // 4. COMPOSITE UNDERGROUND PIPELINE & PRESSURIZED WATER FLOW
  // =========================================================================
  const pipeGroup = new THREE.Group();
  pipeGroup.position.set(0, -0.02, 0.08);
  scene.add(pipeGroup);

  // Outer Pipe Shell (transitions from opaque brushed ductile iron to translucent X-Ray glass)
  const outerPipeGeo = track(new THREE.CylinderGeometry(0.42, 0.42, 8.6, 48, 1, true));
  outerPipeGeo.rotateZ(Math.PI / 2);
  const outerPipeMat = track(
    new THREE.MeshPhysicalMaterial({
      color: _pipeSimTint.clone(),
      map: textures.pipeColor,
      roughnessMap: textures.pipeRoughness,
      roughness: 0.42,
      metalness: 0.62,
      clearcoat: 0.25,
      clearcoatRoughness: 0.35,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 1.0,
      depthWrite: true,
    })
  );
  const outerPipeMesh = new THREE.Mesh(outerPipeGeo, outerPipeMat);
  outerPipeMesh.castShadow = true;
  outerPipeMesh.receiveShadow = true;
  outerPipeMesh.renderOrder = 2;
  pipeGroup.add(outerPipeMesh);

  // Inner Pipe Wall Rings & End Flanges (Bolted municipal joints)
  const flangeMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x334155,
      roughness: 0.35,
      metalness: 0.8,
    })
  );
  const flangePositions = [-3.9, -2.55, 2.55, 3.9];
  const flangeRingGeo = track(new THREE.CylinderGeometry(0.51, 0.51, 0.14, 36));
  flangeRingGeo.rotateZ(Math.PI / 2);
  const boltGeo = track(new THREE.CylinderGeometry(0.024, 0.024, 0.18, 6));
  boltGeo.rotateZ(Math.PI / 2);
  const boltMat = track(
    new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.25, metalness: 0.9 })
  );

  const totalBolts = flangePositions.length * 10;
  const boltInstanced = new THREE.InstancedMesh(boltGeo, boltMat, totalBolts);
  let boltIdx = 0;

  flangePositions.forEach((fx) => {
    const flange = new THREE.Mesh(flangeRingGeo, flangeMat);
    flange.position.x = fx;
    flange.castShadow = true;
    flange.receiveShadow = true;
    pipeGroup.add(flange);

    for (let b = 0; b < 10; b++) {
      const angle = (b / 10) * Math.PI * 2;
      _dummy.position.set(fx, Math.cos(angle) * 0.465, Math.sin(angle) * 0.465);
      _dummy.rotation.set(0, 0, 0);
      _dummy.scale.set(1, 1, 1);
      _dummy.updateMatrix();
      boltInstanced.setMatrixAt(boltIdx++, _dummy.matrix);
    }
  });
  boltInstanced.instanceMatrix.needsUpdate = true;
  boltInstanced.computeBoundingSphere();
  pipeGroup.add(boltInstanced);

  // Pressurized Inner Water Flow Core (Visible in X-Ray mode and at the ends of the pipe)
  const waterCoreGeo = track(new THREE.CylinderGeometry(0.35, 0.35, 8.5, 36, 1, false));
  waterCoreGeo.rotateZ(Math.PI / 2);
  const waterCoreMat = track(
    new THREE.MeshPhysicalMaterial({
      color: 0x38bdf8,
      map: textures.waterFlow,
      emissive: 0x0284c7,
      emissiveIntensity: 0.38,
      roughness: 0.15,
      metalness: 0.05,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
    })
  );
  const waterCoreMesh = new THREE.Mesh(waterCoreGeo, waterCoreMat);
  waterCoreMesh.renderOrder = 1;
  pipeGroup.add(waterCoreMesh);

  // Flowing Internal Water Bubbles / Velocity Particles (InstancedMesh)
  const flowCount = 160;
  const flowGeo = track(new THREE.SphereGeometry(0.026, 8, 8));
  const flowMat = track(
    new THREE.MeshBasicMaterial({
      color: 0xe0f2fe,
      transparent: true,
      opacity: 0.85,
    })
  );
  const flowInstanced = new THREE.InstancedMesh(flowGeo, flowMat, flowCount);
  flowInstanced.frustumCulled = false;
  const flowParticles: FlowParticle[] = [];
  for (let i = 0; i < flowCount; i++) {
    flowParticles.push({
      x: ((i / flowCount) * 8.2) - 4.1,
      angle: (i * 2.39996) % (Math.PI * 2),
      radius: 0.08 + ((i * 19) % 10) * 0.024,
      speed: 1.5 + ((i * 7) % 10) * 0.14,
      scale: 0.65 + ((i * 13) % 7) * 0.12,
    });
  }
  pipeGroup.add(flowInstanced);

  // =========================================================================
  // 5. PIPEGUARD COMPOSITE CLAMP-ON SENSOR (8-PART GROUP AT x = -0.55)
  // =========================================================================
  const sensorGroup = new THREE.Group();
  sensorGroup.position.set(-0.55, 0, 0);
  pipeGroup.add(sensorGroup);

  const clampMat = track(
    new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.45, metalness: 0.75 })
  );
  const siliconeMat = track(
    new THREE.MeshPhysicalMaterial({
      color: 0x06b6d4,
      roughness: 0.25,
      metalness: 0.05,
      clearcoat: 0.8,
      transparent: true,
      opacity: 0.9,
    })
  );
  const waveguideMat = track(
    new THREE.MeshStandardMaterial({ color: 0xd97706, roughness: 0.22, metalness: 0.88 })
  );
  const housingMat = track(
    new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.35, metalness: 0.72 })
  );
  const faceplateMat = track(
    new THREE.MeshStandardMaterial({ color: 0x38bdf8, roughness: 0.3, metalness: 0.55 })
  );
  const beaconMat = track(
    new THREE.MeshStandardMaterial({
      color: _normalBeaconColor.clone(),
      emissive: _normalBeaconColor.clone(),
      emissiveIntensity: 1.8,
      roughness: 0.15,
    })
  );

  // 1) Clamp Collar Band around pipe
  const clampCollar = new THREE.Mesh(
    track(new THREE.CylinderGeometry(0.455, 0.455, 0.32, 36, 1, false)),
    clampMat
  );
  clampCollar.rotation.z = Math.PI / 2;
  clampCollar.castShadow = true;
  sensorGroup.add(clampCollar);

  // 2) Top & Bottom Clamp Lugs with Bolts
  const lugGeo = track(new THREE.BoxGeometry(0.28, 0.08, 0.98));
  const lug = new THREE.Mesh(lugGeo, clampMat);
  lug.position.y = 0.0;
  sensorGroup.add(lug);

  // 3) Silicone Acoustic Coupling Pad
  const padMesh = new THREE.Mesh(track(new THREE.CylinderGeometry(0.14, 0.16, 0.06, 24)), siliconeMat);
  padMesh.position.y = 0.45;
  sensorGroup.add(padMesh);

  // 4) Brass Acoustic Waveguide Shank (Lathe/tapered cylinder)
  const shankMesh = new THREE.Mesh(track(new THREE.CylinderGeometry(0.065, 0.095, 0.24, 24)), waveguideMat);
  shankMesh.position.y = 0.58;
  shankMesh.castShadow = true;
  sensorGroup.add(shankMesh);

  // 5) Piezoelectric Transducer & Electronics Enclosure
  const enclosureShape = new THREE.Shape();
  const ew = 0.38;
  const eh = 0.28;
  const er = 0.05;
  enclosureShape.moveTo(-ew + er, -eh);
  enclosureShape.lineTo(ew - er, -eh);
  enclosureShape.quadraticCurveTo(ew, -eh, ew, -eh + er);
  enclosureShape.lineTo(ew, eh - er);
  enclosureShape.quadraticCurveTo(ew, eh, ew - er, eh);
  enclosureShape.lineTo(-ew + er, eh);
  enclosureShape.quadraticCurveTo(-ew, eh, -ew, eh - er);
  enclosureShape.lineTo(-ew, -eh + er);
  enclosureShape.quadraticCurveTo(-ew, -eh, -ew + er, -eh);

  const enclosureGeo = track(
    new THREE.ExtrudeGeometry(enclosureShape, {
      depth: 0.32,
      bevelEnabled: true,
      bevelThickness: 0.025,
      bevelSize: 0.025,
      bevelSegments: 3,
    })
  );
  enclosureGeo.center();
  const enclosureMesh = new THREE.Mesh(enclosureGeo, housingMat);
  enclosureMesh.position.y = 0.88;
  enclosureMesh.castShadow = true;
  sensorGroup.add(enclosureMesh);

  // 6) Cyan Front Trim Bar & Status LED Lens
  const trimMesh = new THREE.Mesh(track(new THREE.BoxGeometry(0.64, 0.05, 0.03)), faceplateMat);
  trimMesh.position.set(0, 0.99, 0.185);
  sensorGroup.add(trimMesh);

  const beaconMesh = new THREE.Mesh(track(new THREE.SphereGeometry(0.045, 16, 16)), beaconMat);
  beaconMesh.position.set(0, 1.18, 0);
  sensorGroup.add(beaconMesh);

  // 7) Armored Acoustic Conduit snaking from underground sensor up to surface telemetry box
  const conduitCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.55, 1.0, -0.08),
    new THREE.Vector3(-0.55, 1.12, -0.45),
    new THREE.Vector3(-0.55, 1.25, -0.92),
    new THREE.Vector3(-0.55, 1.48, -1.13),
  ]);
  const conduitGeo = track(new THREE.TubeGeometry(conduitCurve, 24, 0.024, 8, false));
  const conduitMesh = new THREE.Mesh(conduitGeo, clampMat);
  conduitMesh.castShadow = true;
  pipeGroup.add(conduitMesh);

  // =========================================================================
  // 6. HIDDEN LEAK ORIFICE, TURBULENT WATER JET SPRAY & ACOUSTIC WAVES
  // =========================================================================
  const leakAnchorX = 1.55;
  const leakGroup = new THREE.Group();
  leakGroup.position.set(leakAnchorX, -0.34, 0.25);
  pipeGroup.add(leakGroup);

  // Glowing crack fissure indicator
  const fissureMat = track(
    new THREE.MeshBasicMaterial({
      color: 0xef4444,
      transparent: true,
      opacity: 0,
    })
  );
  const fissureMesh = new THREE.Mesh(track(new THREE.TorusGeometry(0.075, 0.02, 10, 24)), fissureMat);
  fissureMesh.rotation.x = Math.PI / 3;
  leakGroup.add(fissureMesh);

  // Spray droplets (InstancedMesh)
  const dropCount = 130;
  const dropGeo = track(new THREE.SphereGeometry(0.022, 8, 8));
  const dropMat = track(
    new THREE.MeshPhysicalMaterial({
      color: 0x7dd3fc,
      emissive: 0x0284c7,
      emissiveIntensity: 0.45,
      roughness: 0.1,
      metalness: 0.05,
      transparent: true,
      opacity: 0.85,
    })
  );
  const dropInstanced = new THREE.InstancedMesh(dropGeo, dropMat, dropCount);
  dropInstanced.frustumCulled = false;
  const drops: DropParticle[] = [];
  for (let i = 0; i < dropCount; i++) {
    const angle = ((i * 53) % 360) * (Math.PI / 180);
    const spread = 0.22 + ((i * 19) % 10) * 0.055;
    drops.push({
      t: (i / dropCount),
      speed: 1.2 + ((i * 11) % 10) * 0.11,
      vx: Math.cos(angle) * spread * 0.9,
      vy: -0.25 - ((i * 7) % 10) * 0.06,
      vz: 0.45 + Math.sin(angle) * spread * 0.55,
      scale: 0.65 + ((i * 13) % 8) * 0.13,
    });
  }
  leakGroup.add(dropInstanced);

  // Acoustic Vibration Wave Rings propagating along pipe toward sensor
  const waveRingCount = 6;
  const waveRings: Array<{ mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial; phaseOffset: number }> = [];
  const waveGeo = track(new THREE.TorusGeometry(0.47, 0.015, 10, 40));
  waveGeo.rotateY(Math.PI / 2);

  for (let i = 0; i < waveRingCount; i++) {
    const mat = track(
      new THREE.MeshBasicMaterial({
        color: _normalWaveColor.clone(),
        transparent: true,
        opacity: 0,
        depthWrite: false,
      })
    );
    const ring = new THREE.Mesh(waveGeo, mat);
    pipeGroup.add(ring);
    waveRings.push({ mesh: ring, mat, phaseOffset: i / waveRingCount });
  }

  // =========================================================================
  // 7. SMOOTH STATE DAMPING & ANIMATION UPDATE LOOP
  // =========================================================================
  let xrayMix = 0; // 0 = Simulation Mode, 1 = X-Ray Mode
  let leakMix = 0; // 0 = Normal Laminar, 1 = Active Hidden Leak

  const update = (elapsed: number, delta: number, isLeaking: boolean, mode: SimViewMode) => {
    const dt = Math.min(delta, 0.05);
    const targetXray = mode === 'xray' ? 1 : 0;
    const targetLeak = isLeaking ? 1 : 0;

    xrayMix = THREE.MathUtils.damp(xrayMix, targetXray, 6.5, dt);
    leakMix = THREE.MathUtils.damp(leakMix, targetLeak, 5.5, dt);

    // 1) Background & Fog smooth transition
    _color.copy(_simBgColor).lerp(_xrayBgColor, xrayMix);
    if (scene.background instanceof THREE.Color) {
      scene.background.copy(_color);
    }
    fog.color.copy(_color);
    fog.density = THREE.MathUtils.lerp(0.032, 0.02, xrayMix);

    // 2) Soil Visibility & Opacity (Hides cleanly in X-Ray mode)
    const soilOpacityFactor = Math.max(0, 1 - xrayMix * 1.15);
    soilGroup.visible = soilOpacityFactor > 0.015;
    if (soilGroup.visible) {
      for (let i = 0; i < soilMaterials.length; i++) {
        const entry = soilMaterials[i];
        entry.mat.opacity = entry.baseOpacity * soilOpacityFactor;
      }
      // Gentle breeze swaying on grass tufts
      for (let i = 0; i < grassCount; i++) {
        const g = grassMeta[i];
        const sway = Math.sin(elapsed * 2.1 + g.phase + g.x * 0.6) * 0.14;
        _dummy.position.set(g.x, g.y, g.z);
        _dummy.rotation.set(sway, g.rotY, sway * 0.5);
        _dummy.scale.set(1, g.scale, 1);
        _dummy.updateMatrix();
        grassInstanced.setMatrixAt(i, _dummy.matrix);
      }
      grassInstanced.instanceMatrix.needsUpdate = true;
    }

    // X-Ray grid prominence
    xrayGridMats.forEach((m) => {
      m.opacity = THREE.MathUtils.lerp(0.12, 0.42, xrayMix);
    });
    contactShadowMat.opacity = THREE.MathUtils.lerp(0.45, 0.22, xrayMix);

    // 3) Pipe Shell X-Ray translucency & tint
    outerPipeMat.opacity = THREE.MathUtils.lerp(1.0, 0.26, xrayMix);
    outerPipeMat.depthWrite = xrayMix < 0.15;
    outerPipeMat.color.copy(_pipeSimTint).lerp(_pipeXrayTint, xrayMix);
    outerPipeMat.emissive.setHex(0x0ea5e9);
    outerPipeMat.emissiveIntensity = xrayMix * 0.18;

    waterCoreMat.opacity = THREE.MathUtils.lerp(0.55, 0.84, xrayMix);
    waterCoreMat.emissiveIntensity = THREE.MathUtils.lerp(0.28, 0.58, xrayMix);

    // 4) Scrolling pressurized water texture & internal flow tracer particles
    const flowVelocity = THREE.MathUtils.lerp(0.55, 1.35, leakMix);
    textures.waterFlow.offset.x -= dt * flowVelocity;

    for (let i = 0; i < flowCount; i++) {
      const fp = flowParticles[i];
      fp.x += dt * fp.speed * (1 + leakMix * 0.85);
      if (fp.x > 4.15) fp.x = -4.15;

      // Turbulence swirl near leak point (x = 1.55) when leaking
      const distToLeak = Math.abs(fp.x - leakAnchorX);
      const turbulence = leakMix * Math.max(0, 1 - distToLeak / 1.4);
      const swirlAngle = fp.angle + elapsed * (0.4 + turbulence * 5.0);
      const rad = fp.radius + Math.sin(elapsed * 8 + i) * 0.04 * turbulence;

      _dummy.position.set(fp.x, Math.sin(swirlAngle) * rad, Math.cos(swirlAngle) * rad);
      _dummy.rotation.set(0, 0, 0);
      _dummy.scale.set(fp.scale * (1 + leakMix * 0.35), fp.scale * 0.75, fp.scale * 0.75);
      _dummy.updateMatrix();
      flowInstanced.setMatrixAt(i, _dummy.matrix);
    }
    flowInstanced.instanceMatrix.needsUpdate = true;

    // 5) Hidden Leak Spray Jet & Puddle Seepage
    fissureMat.opacity = leakMix * (0.65 + Math.sin(elapsed * 12) * 0.3);
    leakGlowLight.intensity = leakMix * (1.8 + Math.sin(elapsed * 10) * 0.45);
    puddleMat.opacity = leakMix * soilOpacityFactor * 0.88;
    const puddleScale = 0.45 + leakMix * (0.65 + Math.sin(elapsed * 2.5) * 0.04);
    puddleMesh.scale.set(puddleScale, puddleScale, 1);

    dropInstanced.visible = leakMix > 0.02;
    if (dropInstanced.visible) {
      for (let i = 0; i < dropCount; i++) {
        const dr = drops[i];
        dr.t = (dr.t + dt * dr.speed * (0.6 + leakMix * 0.8)) % 1;
        const life = dr.t;
        const px = dr.vx * life * 1.15;
        const py = dr.vy * life - 0.5 * 2.6 * life * life;
        const pz = dr.vz * life * 0.95;
        const s = dr.scale * leakMix * (1 - life * 0.55);

        _dummy.position.set(px, py, pz);
        _dummy.rotation.set(0, 0, 0);
        _dummy.scale.setScalar(Math.max(0.001, s));
        _dummy.updateMatrix();
        dropInstanced.setMatrixAt(i, _dummy.matrix);
      }
      dropInstanced.instanceMatrix.needsUpdate = true;
    }

    // 6) PipeGuard Sensor Beacon & Micro-Vibration Response
    _color.copy(_normalBeaconColor).lerp(_leakBeaconColor, leakMix);
    beaconMat.color.copy(_color);
    beaconMat.emissive.copy(_color);
    beaconMat.emissiveIntensity =
      1.2 + Math.sin(elapsed * THREE.MathUtils.lerp(2.5, 11.0, leakMix)) * 0.75;

    // Subtle mechanical vibration on sensor housing during leak
    const vibAmp = leakMix * 0.009;
    sensorGroup.position.y = Math.sin(elapsed * 48) * vibAmp;
    sensorGroup.rotation.z = Math.cos(elapsed * 37) * vibAmp * 0.8;

    // 7) Acoustic Wave Rings traveling along the pipe toward the sensor
    const waveSpeed = THREE.MathUtils.lerp(0.35, 1.15, leakMix);
    _color.copy(_normalWaveColor).lerp(_leakWaveColor, leakMix);

    for (let i = 0; i < waveRingCount; i++) {
      const wr = waveRings[i];
      const prog = (elapsed * waveSpeed + wr.phaseOffset) % 1;
      // In leak mode: waves travel from leak (x = 1.55) past sensor (x = -0.55) to x = -2.2
      // In normal mode: gentle baseline ripples spread gently around the sensor
      const startX = THREE.MathUtils.lerp(-0.55, leakAnchorX, leakMix);
      const travelDist = THREE.MathUtils.lerp(1.4, 3.6, leakMix);
      const dir = leakMix > 0.3 ? -1 : i % 2 === 0 ? -1 : 1;

      wr.mesh.position.x = startX + dir * prog * travelDist;
      const ringScale = 0.96 + prog * THREE.MathUtils.lerp(0.22, 0.45, leakMix);
      wr.mesh.scale.set(1, ringScale, ringScale);

      const envelope = Math.sin(prog * Math.PI);
      const maxOp = THREE.MathUtils.lerp(0.26, 0.82, leakMix) * THREE.MathUtils.lerp(0.8, 1.0, xrayMix);
      wr.mat.opacity = envelope * maxOp;
      wr.mat.color.copy(_color);
    }
  };

  const dispose = () => {
    disposables.forEach((d) => d.dispose());
    xrayGridMats.forEach((m) => m.dispose());
  };

  return {
    scene,
    camera,
    defaultCameraPos,
    defaultTarget,
    update,
    dispose,
  };
}
