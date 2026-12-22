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

function createPlasterTextures(baseHex: string, noiseHex: string): {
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
  // Subtle Venetian plaster trowel clouds
  for (let i = 0; i < 420; i += 1) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 18 + rand() * 58;
    const alpha = 0.015 + rand() * 0.035;
    const grad = ctx.createRadialGradient(x, y, 2, x, y, r);
    grad.addColorStop(0, noiseHex);
    grad.addColorStop(1, 'transparent');
    ctx.globalAlpha = alpha;
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();

    const tone = Math.round(115 + rand() * 26);
    bCtx.globalAlpha = 0.08;
    bCtx.fillStyle = `rgb(${tone},${tone},${tone})`;
    bCtx.beginPath();
    bCtx.arc(x, y, r * 0.75, 0, Math.PI * 2);
    bCtx.fill();
  }

  // Fine mineral grain
  ctx.globalAlpha = 0.04;
  bCtx.globalAlpha = 0.14;
  for (let i = 0; i < 4000; i += 1) {
    const x = rand() * size;
    const y = rand() * size;
    ctx.fillStyle = rand() > 0.5 ? '#ffffff' : '#000000';
    ctx.fillRect(x, y, 1.5, 1.5);
    bCtx.fillStyle = rand() > 0.5 ? '#a5a5a5' : '#585858';
    bCtx.fillRect(x, y, 1.5, 1.5);
  }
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
  const size = 256;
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

  const rand = seededRand(202);
  for (let x = 0; x < size; x += 2) {
    const alpha = 0.05 + rand() * 0.14;
    ctx.strokeStyle = grainHex;
    ctx.globalAlpha = alpha;
    ctx.lineWidth = 1 + rand() * 2.2;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    for (let y = 0; y <= size; y += 32) {
      const wobble = Math.sin(y * 0.03 + x * 0.08) * 2.5 + (rand() - 0.5) * 1.5;
      ctx.lineTo(x + wobble, y);
    }
    ctx.stroke();

    const tone = Math.round(98 + rand() * 58);
    bCtx.strokeStyle = `rgb(${tone},${tone},${tone})`;
    bCtx.globalAlpha = 0.25;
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

function createFloorTextures(baseHex: string, veinHex: string): {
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

  const rand = seededRand(303);
  // Subtle honed limestone/basalt veining
  for (let i = 0; i < 42; i += 1) {
    ctx.strokeStyle = veinHex;
    ctx.globalAlpha = 0.08 + rand() * 0.14;
    ctx.lineWidth = 0.8 + rand() * 3.0;
    let x = rand() * size;
    let y = rand() * size;
    ctx.beginPath();
    ctx.moveTo(x, y);
    for (let s = 0; s < 6; s += 1) {
      x += (rand() - 0.5) * 90;
      y += (rand() - 0.5) * 40;
      ctx.lineTo(x, y);
    }
    ctx.stroke();
  }

  // Subtle architectural tile seams (very understated)
  ctx.globalAlpha = 0.22;
  ctx.strokeStyle = veinHex;
  ctx.lineWidth = 1.5;
  ctx.strokeRect(0, 0, size * 0.5, size * 0.5);
  ctx.strokeRect(size * 0.5, 0, size * 0.5, size * 0.5);
  ctx.strokeRect(0, size * 0.5, size * 0.5, size * 0.5);
  ctx.strokeRect(size * 0.5, size * 0.5, size * 0.5, size * 0.5);

  bCtx.globalAlpha = 0.35;
  bCtx.strokeStyle = '#505050';
  bCtx.lineWidth = 2;
  bCtx.strokeRect(0, 0, size * 0.5, size * 0.5);
  bCtx.strokeRect(size * 0.5, size * 0.5, size * 0.5, size * 0.5);

  ctx.globalAlpha = 1;
  bCtx.globalAlpha = 1;

  const map = configureTexture(colorCanvas, 2, 2);
  map.colorSpace = THREE.SRGBColorSpace;
  const bump = configureTexture(bumpCanvas, 2, 2);
  return { map, bump };
}

function createSoftShadowSprite(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(
    size * 0.5,
    size * 0.5,
    size * 0.08,
    size * 0.5,
    size * 0.5,
    size * 0.5
  );
  grad.addColorStop(0, 'rgba(0,0,0,0.92)');
  grad.addColorStop(0.55, 'rgba(0,0,0,0.45)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

export function buildThemeTextures(palette: SceneThemePalette): ThemeTextureSet {
  const plaster = createPlasterTextures(palette.plasterBase, palette.plasterNoise);
  const wood = createWoodTextures(palette.slatBase, palette.slatGrain);
  const floor = createFloorTextures(palette.floorBase, palette.floorVein);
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
