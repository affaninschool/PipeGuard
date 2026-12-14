import * as THREE from 'three';

function seededRand(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

export interface PipeSimTextures {
  turfColor: THREE.CanvasTexture;
  soilStrataColor: THREE.CanvasTexture;
  soilBump: THREE.CanvasTexture;
  pipeColor: THREE.CanvasTexture;
  pipeRoughness: THREE.CanvasTexture;
  waterFlow: THREE.CanvasTexture;
  contactShadow: THREE.CanvasTexture;
  dispose: () => void;
}

export function createPipeSimTextures(maxAnisotropy: number): PipeSimTextures {
  const aniso = Math.min(Math.max(maxAnisotropy, 1), 8);

  // 1. Lush natural grass turf top texture
  const turfCanvas = document.createElement('canvas');
  turfCanvas.width = 512;
  turfCanvas.height = 512;
  const tCtx = turfCanvas.getContext('2d')!;
  const randTurf = seededRand(101);

  const turfGrad = tCtx.createLinearGradient(0, 0, 512, 512);
  turfGrad.addColorStop(0, '#3a6b2c');
  turfGrad.addColorStop(0.5, '#467a34');
  turfGrad.addColorStop(1, '#325f26');
  tCtx.fillStyle = turfGrad;
  tCtx.fillRect(0, 0, 512, 512);

  // Subtle earth patches and organic grass strokes
  for (let i = 0; i < 6500; i++) {
    const x = randTurf() * 512;
    const y = randTurf() * 512;
    const len = 3 + randTurf() * 8;
    const angle = (randTurf() - 0.5) * 0.9 - Math.PI / 2;
    const shade = randTurf();
    tCtx.strokeStyle =
      shade > 0.72
        ? 'rgba(134, 194, 82, 0.35)'
        : shade > 0.35
          ? 'rgba(54, 102, 38, 0.45)'
          : 'rgba(82, 65, 42, 0.22)';
    tCtx.lineWidth = 1 + randTurf() * 1.4;
    tCtx.beginPath();
    tCtx.moveTo(x, y);
    tCtx.lineTo(x + Math.cos(angle) * len, y + Math.sin(angle) * len);
    tCtx.stroke();
  }

  const turfColor = new THREE.CanvasTexture(turfCanvas);
  turfColor.colorSpace = THREE.SRGBColorSpace;
  turfColor.wrapS = THREE.RepeatWrapping;
  turfColor.wrapT = THREE.RepeatWrapping;
  turfColor.repeat.set(2, 2);
  turfColor.anisotropy = aniso;

  // 2. Stratified underground soil cross-section texture (Topsoil -> Loam/Clay -> Gravel Subsoil)
  const soilCanvas = document.createElement('canvas');
  soilCanvas.width = 512;
  soilCanvas.height = 512;
  const sCtx = soilCanvas.getContext('2d')!;
  const randSoil = seededRand(202);

  const strataGrad = sCtx.createLinearGradient(0, 0, 0, 512);
  strataGrad.addColorStop(0.0, '#3b2818'); // Dark organic topsoil
  strataGrad.addColorStop(0.18, '#533822'); // Rich loam
  strataGrad.addColorStop(0.45, '#6e492c'); // Clayey mid-layer
  strataGrad.addColorStop(0.75, '#5b3f2b'); // Compacted sub-earth
  strataGrad.addColorStop(1.0, '#443328'); // Deep rocky trench bed
  sCtx.fillStyle = strataGrad;
  sCtx.fillRect(0, 0, 512, 512);

  // Horizontal sedimentary bands with organic waviness
  for (let band = 0; band < 18; band++) {
    const baseY = (band / 18) * 512;
    sCtx.beginPath();
    sCtx.moveTo(0, baseY);
    for (let x = 0; x <= 512; x += 16) {
      const wave = Math.sin(x * 0.025 + band * 1.7) * 6 + (randSoil() - 0.5) * 4;
      sCtx.lineTo(x, baseY + wave);
    }
    sCtx.strokeStyle =
      band < 5
        ? 'rgba(30, 20, 12, 0.22)'
        : band < 12
          ? 'rgba(135, 92, 55, 0.16)'
          : 'rgba(90, 82, 76, 0.22)';
    sCtx.lineWidth = 4 + randSoil() * 6;
    sCtx.stroke();
  }

  // Soil granules, mineral flecks, and small stones
  for (let i = 0; i < 4200; i++) {
    const x = randSoil() * 512;
    const y = randSoil() * 512;
    const depthRatio = y / 512;
    const r = (0.7 + randSoil() * 2.4) * (0.7 + depthRatio * 0.8);
    const tone = randSoil();
    if (depthRatio > 0.65 && tone > 0.6) {
      // Gravel / stone flecks deeper down
      sCtx.fillStyle = `rgba(148, 140, 130, ${0.25 + randSoil() * 0.35})`;
    } else if (tone > 0.5) {
      sCtx.fillStyle = `rgba(128, 88, 52, ${0.18 + randSoil() * 0.25})`;
    } else {
      sCtx.fillStyle = `rgba(34, 22, 14, ${0.2 + randSoil() * 0.3})`;
    }
    sCtx.beginPath();
    sCtx.arc(x, y, r, 0, Math.PI * 2);
    sCtx.fill();
  }

  // Subtle fine root fibers in topsoil (top 22%)
  for (let i = 0; i < 65; i++) {
    let rx = randSoil() * 512;
    let ry = randSoil() * 90;
    sCtx.beginPath();
    sCtx.moveTo(rx, ry);
    for (let seg = 0; seg < 4; seg++) {
      rx += (randSoil() - 0.5) * 16;
      ry += 6 + randSoil() * 12;
      sCtx.lineTo(rx, ry);
    }
    sCtx.strokeStyle = 'rgba(178, 146, 98, 0.28)';
    sCtx.lineWidth = 1;
    sCtx.stroke();
  }

  const soilStrataColor = new THREE.CanvasTexture(soilCanvas);
  soilStrataColor.colorSpace = THREE.SRGBColorSpace;
  soilStrataColor.wrapS = THREE.RepeatWrapping;
  soilStrataColor.wrapT = THREE.ClampToEdgeWrapping;
  soilStrataColor.anisotropy = aniso;

  // 3. Soil Bump Map (linear space)
  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = 256;
  bumpCanvas.height = 256;
  const bCtx = bumpCanvas.getContext('2d')!;
  const randBump = seededRand(303);
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, 256, 256);

  for (let i = 0; i < 3000; i++) {
    const x = randBump() * 256;
    const y = randBump() * 256;
    const v = Math.floor(70 + randBump() * 140);
    bCtx.fillStyle = `rgb(${v},${v},${v})`;
    bCtx.beginPath();
    bCtx.arc(x, y, 0.8 + randBump() * 2.2, 0, Math.PI * 2);
    bCtx.fill();
  }

  const soilBump = new THREE.CanvasTexture(bumpCanvas);
  soilBump.colorSpace = THREE.NoColorSpace;
  soilBump.wrapS = THREE.RepeatWrapping;
  soilBump.wrapT = THREE.RepeatWrapping;
  soilBump.anisotropy = aniso;

  // 4. Pipe Ductile Iron / Industrial Polymer Albedo & Roughness
  const pipeCanvas = document.createElement('canvas');
  pipeCanvas.width = 512;
  pipeCanvas.height = 256;
  const pCtx = pipeCanvas.getContext('2d')!;
  const randPipe = seededRand(404);

  pCtx.fillStyle = '#4a6074';
  pCtx.fillRect(0, 0, 512, 256);

  // Subtle brushed circumferential lines & mineral mottling
  for (let i = 0; i < 320; i++) {
    const x = randPipe() * 512;
    const y = randPipe() * 256;
    const w = 12 + randPipe() * 60;
    pCtx.fillStyle =
      randPipe() > 0.5 ? 'rgba(148, 163, 184, 0.08)' : 'rgba(15, 23, 42, 0.09)';
    pCtx.fillRect(x, y, w, 1.5);
  }
  for (let i = 0; i < 160; i++) {
    const x = randPipe() * 512;
    const y = randPipe() * 256;
    pCtx.fillStyle = 'rgba(30, 41, 59, 0.1)';
    pCtx.beginPath();
    pCtx.arc(x, y, 2 + randPipe() * 6, 0, Math.PI * 2);
    pCtx.fill();
  }

  const pipeColor = new THREE.CanvasTexture(pipeCanvas);
  pipeColor.colorSpace = THREE.SRGBColorSpace;
  pipeColor.wrapS = THREE.RepeatWrapping;
  pipeColor.wrapT = THREE.RepeatWrapping;
  pipeColor.anisotropy = aniso;

  const pipeRoughCanvas = document.createElement('canvas');
  pipeRoughCanvas.width = 256;
  pipeRoughCanvas.height = 128;
  const prCtx = pipeRoughCanvas.getContext('2d')!;
  const randPR = seededRand(505);
  prCtx.fillStyle = '#787878';
  prCtx.fillRect(0, 0, 256, 128);
  for (let i = 0; i < 200; i++) {
    const v = Math.floor(90 + randPR() * 80);
    prCtx.fillStyle = `rgb(${v},${v},${v})`;
    prCtx.fillRect(randPR() * 256, randPR() * 128, 10 + randPR() * 30, 2);
  }
  const pipeRoughness = new THREE.CanvasTexture(pipeRoughCanvas);
  pipeRoughness.colorSpace = THREE.NoColorSpace;
  pipeRoughness.wrapS = THREE.RepeatWrapping;
  pipeRoughness.wrapT = THREE.RepeatWrapping;
  pipeRoughness.anisotropy = aniso;

  // 5. Flowing pressurized water caustic streak texture
  const waterCanvas = document.createElement('canvas');
  waterCanvas.width = 512;
  waterCanvas.height = 256;
  const wCtx = waterCanvas.getContext('2d')!;
  const randWater = seededRand(606);

  const waterBase = wCtx.createLinearGradient(0, 0, 0, 256);
  waterBase.addColorStop(0, '#0284c7');
  waterBase.addColorStop(0.5, '#0ea5e9');
  waterBase.addColorStop(1, '#0369a1');
  wCtx.fillStyle = waterBase;
  wCtx.fillRect(0, 0, 512, 256);

  // Seamless horizontal flow ribbons & micro-bubbles
  for (let i = 0; i < 95; i++) {
    const x = randWater() * 512;
    const y = randWater() * 256;
    const len = 30 + randWater() * 90;
    const alpha = 0.12 + randWater() * 0.28;
    const grad = wCtx.createLinearGradient(x, y, x + len, y);
    grad.addColorStop(0, 'rgba(186, 230, 253, 0)');
    grad.addColorStop(0.5, `rgba(224, 242, 254, ${alpha})`);
    grad.addColorStop(1, 'rgba(186, 230, 253, 0)');
    wCtx.strokeStyle = grad;
    wCtx.lineWidth = 1.5 + randWater() * 3;
    wCtx.beginPath();
    wCtx.moveTo(x, y);
    wCtx.bezierCurveTo(
      x + len * 0.33,
      y + (randWater() - 0.5) * 10,
      x + len * 0.66,
      y + (randWater() - 0.5) * 10,
      x + len,
      y
    );
    wCtx.stroke();
  }

  for (let i = 0; i < 140; i++) {
    const x = randWater() * 512;
    const y = randWater() * 256;
    wCtx.fillStyle = `rgba(240, 249, 255, ${0.18 + randWater() * 0.32})`;
    wCtx.beginPath();
    wCtx.arc(x, y, 0.8 + randWater() * 2.2, 0, Math.PI * 2);
    wCtx.fill();
  }

  const waterFlow = new THREE.CanvasTexture(waterCanvas);
  waterFlow.colorSpace = THREE.SRGBColorSpace;
  waterFlow.wrapS = THREE.RepeatWrapping;
  waterFlow.wrapT = THREE.RepeatWrapping;
  waterFlow.repeat.set(3, 1);
  waterFlow.anisotropy = aniso;

  // 6. Soft radial contact shadow
  const shadowCanvas = document.createElement('canvas');
  shadowCanvas.width = 256;
  shadowCanvas.height = 256;
  const shCtx = shadowCanvas.getContext('2d')!;
  const shGrad = shCtx.createRadialGradient(128, 128, 12, 128, 128, 128);
  shGrad.addColorStop(0, 'rgba(2, 6, 23, 0.65)');
  shGrad.addColorStop(0.45, 'rgba(2, 6, 23, 0.32)');
  shGrad.addColorStop(1, 'rgba(2, 6, 23, 0)');
  shCtx.fillStyle = shGrad;
  shCtx.fillRect(0, 0, 256, 256);

  const contactShadow = new THREE.CanvasTexture(shadowCanvas);
  contactShadow.colorSpace = THREE.SRGBColorSpace;

  return {
    turfColor,
    soilStrataColor,
    soilBump,
    pipeColor,
    pipeRoughness,
    waterFlow,
    contactShadow,
    dispose: () => {
      turfColor.dispose();
      soilStrataColor.dispose();
      soilBump.dispose();
      pipeColor.dispose();
      pipeRoughness.dispose();
      waterFlow.dispose();
      contactShadow.dispose();
    },
  };
}
