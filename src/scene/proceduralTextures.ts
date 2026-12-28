import * as THREE from 'three';
import type { SceneThemePalette } from './themes';

export interface ThemeTextureSet {
  plasterMap: THREE.CanvasTexture;
  plasterBump: THREE.CanvasTexture;
  woodMap: THREE.CanvasTexture;
  woodBump: THREE.CanvasTexture;
  floorMap: THREE.CanvasTexture;
  floorBump: THREE.CanvasTexture;
  shadowSprite: THREE.CanvasTexture;
  dispose: () => void;
}

function seededRand(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function configureTexture(canvas: HTMLCanvasElement, repeatX = 1, repeatY = 1): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

function createPlasterTextures(
  baseHex: string,
  noiseHex: string,
  accentHex: string,
  isLight: boolean
): {
  map: THREE.CanvasTexture;
  bump: THREE.CanvasTexture;
} {
  const size = 512;
  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = size;
  colorCanvas.height = size;
  const ctx = colorCanvas.getContext('2d')!;

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bCtx = bumpCanvas.getContext('2d')!;

  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);

  const rand = seededRand(101);
  // Subtle optical carbon/titanium ambient sheen clouds
  for (let i = 0; i < 160; i += 1) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 28 + rand() * 72;
    const grad = ctx.createRadialGradient(x, y, 2, x, y, r);
    grad.addColorStop(0, noiseHex);
    grad.addColorStop(1, 'transparent');
    ctx.globalAlpha = 0.045;
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Fine horizontal brushed micro-streaks
  ctx.globalAlpha = isLight ? 0.035 : 0.05;
  bCtx.globalAlpha = 0.09;
  for (let y = 0; y < size; y += 2) {
    ctx.fillStyle = rand() > 0.5 ? '#ffffff' : '#000000';
    ctx.fillRect(0, y, size, 1);
    const tone = Math.round(118 + rand() * 20);
    bCtx.fillStyle = `rgb(${tone},${tone},${tone})`;
    bCtx.fillRect(0, y, size, 1);
  }

  // Subtle geometric panel seams
  ctx.globalAlpha = isLight ? 0.14 : 0.18;
  ctx.strokeStyle = accentHex;
  ctx.lineWidth = 1;
  ctx.strokeRect(1, 1, size * 0.5 - 2, size * 0.5 - 2);
  ctx.strokeRect(size * 0.5 + 1, 1, size * 0.5 - 2, size * 0.5 - 2);
  ctx.strokeRect(1, size * 0.5 + 1, size * 0.5 - 2, size * 0.5 - 2);
  ctx.strokeRect(size * 0.5 + 1, size * 0.5 + 1, size * 0.5 - 2, size * 0.5 - 2);

  // Subtle faint inner sub-grid
  ctx.globalAlpha = isLight ? 0.05 : 0.06;
  for (let i = 1; i < 8; i += 1) {
    const pos = (size / 8) * i;
    ctx.beginPath();
    ctx.moveTo(pos, 0);
    ctx.lineTo(pos, size);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, pos);
    ctx.lineTo(size, pos);
    ctx.stroke();
  }

  // Subtle corner registration ticks
  ctx.globalAlpha = isLight ? 0.25 : 0.34;
  ctx.lineWidth = 1.6;
  for (const [cx, cy] of [
    [size * 0.5, size * 0.5],
    [0, size * 0.5],
    [size * 0.5, 0],
  ]) {
    ctx.beginPath();
    ctx.moveTo(cx - 8, cy);
    ctx.lineTo(cx + 8, cy);
    ctx.moveTo(cx, cy - 8);
    ctx.lineTo(cx, cy + 8);
    ctx.stroke();
  }

  bCtx.globalAlpha = 0.32;
  bCtx.strokeStyle = '#484848';
  bCtx.lineWidth = 2;
  bCtx.strokeRect(0, 0, size * 0.5, size * 0.5);
  bCtx.strokeRect(size * 0.5, size * 0.5, size * 0.5, size * 0.5);

  ctx.globalAlpha = 1;
  bCtx.globalAlpha = 1;

  const map = configureTexture(colorCanvas, 2, 1.5);
  map.colorSpace = THREE.SRGBColorSpace;
  const bump = configureTexture(bumpCanvas, 2, 1.5);
  return { map, bump };
}

function createWoodTextures(baseHex: string, grainHex: string): {
  map: THREE.CanvasTexture;
  bump: THREE.CanvasTexture;
} {
  // Sleek anodized metallic vertical ribs
  const size = 256;
  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = size;
  colorCanvas.height = size;
  const ctx = colorCanvas.getContext('2d')!;

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bCtx = bumpCanvas.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, size, 0);
  grad.addColorStop(0, grainHex);
  grad.addColorStop(0.5, baseHex);
  grad.addColorStop(1, grainHex);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);

  const rand = seededRand(202);
  for (let x = 0; x < size; x += 2) {
    ctx.strokeStyle = rand() > 0.5 ? '#ffffff' : grainHex;
    ctx.globalAlpha = 0.04 + rand() * 0.06;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, size);
    ctx.stroke();

    const tone = Math.round(112 + rand() * 32);
    bCtx.strokeStyle = `rgb(${tone},${tone},${tone})`;
    bCtx.globalAlpha = 0.2;
    bCtx.beginPath();
    bCtx.moveTo(x, 0);
    bCtx.lineTo(x, size);
    bCtx.stroke();
  }
  ctx.globalAlpha = 1;
  bCtx.globalAlpha = 1;

  const map = configureTexture(colorCanvas, 1, 2);
  map.colorSpace = THREE.SRGBColorSpace;
  const bump = configureTexture(bumpCanvas, 1, 2);
  return { map, bump };
}

function createFloorTextures(
  baseHex: string,
  veinHex: string,
  accentHex: string,
  secondaryHex: string,
  isLight: boolean
): {
  map: THREE.CanvasTexture;
  bump: THREE.CanvasTexture;
} {
  const size = 512;
  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = size;
  colorCanvas.height = size;
  const ctx = colorCanvas.getContext('2d')!;

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bCtx = bumpCanvas.getContext('2d')!;

  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);

  // Perspective holographic depth grid
  ctx.strokeStyle = veinHex;
  ctx.globalAlpha = isLight ? 0.55 : 0.72;
  ctx.lineWidth = 1;
  for (let i = 1; i < 12; i += 1) {
    const pos = (size / 12) * i;
    ctx.beginPath();
    ctx.moveTo(pos, 0);
    ctx.lineTo(pos, size);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, pos);
    ctx.lineTo(size, pos);
    ctx.stroke();
  }

  // Luminous accent grid lines every 3 cells
  ctx.strokeStyle = accentHex;
  ctx.globalAlpha = isLight ? 0.22 : 0.28;
  ctx.lineWidth = 1.4;
  for (let i = 3; i < 12; i += 3) {
    const pos = (size / 12) * i;
    ctx.beginPath();
    ctx.moveTo(pos, 0);
    ctx.lineTo(pos, size);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, pos);
    ctx.lineTo(size, pos);
    ctx.stroke();
  }

  // Concentric holographic calibration rings centered behind the portal
  const cx = size * 0.5;
  const cy = size * 0.34;
  const centerGlow = ctx.createRadialGradient(cx, cy, 8, cx, cy, 190);
  centerGlow.addColorStop(0, accentHex);
  centerGlow.addColorStop(0.42, secondaryHex);
  centerGlow.addColorStop(1, 'transparent');
  ctx.globalAlpha = isLight ? 0.14 : 0.22;
  ctx.fillStyle = centerGlow;
  ctx.beginPath();
  ctx.arc(cx, cy, 190, 0, Math.PI * 2);
  ctx.fill();

  for (const [radius, lw, alpha, dash] of [
    [48, 2.0, isLight ? 0.55 : 0.78, []],
    [92, 1.4, isLight ? 0.38 : 0.54, [8, 6]],
    [138, 1.2, isLight ? 0.28 : 0.4, []],
    [186, 1.0, isLight ? 0.2 : 0.26, [3, 8]],
  ] as const) {
    ctx.save();
    ctx.strokeStyle = accentHex;
    ctx.globalAlpha = alpha;
    ctx.lineWidth = lw;
    ctx.setLineDash([...dash]);
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  // Radial calibration ticks around main emitter ring
  ctx.strokeStyle = accentHex;
  ctx.globalAlpha = isLight ? 0.4 : 0.58;
  ctx.lineWidth = 1.4;
  for (let i = 0; i < 24; i += 1) {
    const angle = (i / 24) * Math.PI * 2;
    const inner = i % 3 === 0 ? 102 : 108;
    const outer = i % 3 === 0 ? 120 : 115;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(angle) * inner, cy + Math.sin(angle) * inner);
    ctx.lineTo(cx + Math.cos(angle) * outer, cy + Math.sin(angle) * outer);
    ctx.stroke();
  }

  bCtx.globalAlpha = 0.26;
  bCtx.strokeStyle = '#606060';
  bCtx.lineWidth = 2;
  bCtx.beginPath();
  bCtx.arc(cx, cy, 48, 0, Math.PI * 2);
  bCtx.stroke();
  bCtx.beginPath();
  bCtx.arc(cx, cy, 138, 0, Math.PI * 2);
  bCtx.stroke();

  ctx.globalAlpha = 1;
  bCtx.globalAlpha = 1;

  const map = new THREE.CanvasTexture(colorCanvas);
  map.wrapS = THREE.ClampToEdgeWrapping;
  map.wrapT = THREE.ClampToEdgeWrapping;
  map.anisotropy = 4;
  map.colorSpace = THREE.SRGBColorSpace;
  map.needsUpdate = true;

  const bump = new THREE.CanvasTexture(bumpCanvas);
  bump.wrapS = THREE.ClampToEdgeWrapping;
  bump.wrapT = THREE.ClampToEdgeWrapping;
  bump.anisotropy = 4;
  bump.needsUpdate = true;

  return { map, bump };
}

function createSoftShadowSprite(): THREE.CanvasTexture {
  // White radial mask so MeshBasicMaterial.color tints cleanly for both additive halos & dark shadows
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(
    size * 0.5,
    size * 0.5,
    size * 0.06,
    size * 0.5,
    size * 0.5,
    size * 0.5
  );
  grad.addColorStop(0, 'rgba(255,255,255,0.95)');
  grad.addColorStop(0.5, 'rgba(255,255,255,0.42)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

export function buildThemeTextures(palette: SceneThemePalette): ThemeTextureSet {
  const plaster = createPlasterTextures(
    palette.plasterBase,
    palette.plasterNoise,
    palette.holoAccentHex,
    palette.isLightTheme
  );
  const wood = createWoodTextures(palette.slatBase, palette.slatGrain);
  const floor = createFloorTextures(
    palette.floorBase,
    palette.floorVein,
    palette.holoAccentHex,
    palette.holoSecondaryHex,
    palette.isLightTheme
  );
  const shadowSprite = createSoftShadowSprite();

  return {
    plasterMap: plaster.map,
    plasterBump: plaster.bump,
    woodMap: wood.map,
    woodBump: wood.bump,
    floorMap: floor.map,
    floorBump: floor.bump,
    shadowSprite,
    dispose: () => {
      plaster.map.dispose();
      plaster.bump.dispose();
      wood.map.dispose();
      wood.bump.dispose();
      floor.map.dispose();
      floor.bump.dispose();
      shadowSprite.dispose();
    },
  };
}
