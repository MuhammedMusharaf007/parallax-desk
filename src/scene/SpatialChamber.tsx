import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { ambientAudio } from '../audio/ambientAudio';
import {
  applyOffAxisCamera,
  computePhysicalScreenMetrics,
  projectShadowOntoWall,
} from '../math/offAxisProjection';
import { trackingBus } from '../tracking/trackingBus';
import type { ScreenSizePresetId, SpatialWindowState, ThemeId, WindowId } from '../types/spatial';
import { buildThemeTextures } from './proceduralTextures';
import { SCENE_THEMES } from './themes';

interface SpatialChamberProps {
  theme: ThemeId;
  screenPresetId: ScreenSizePresetId;
  windows: SpatialWindowState[];
  isMobile?: boolean;
  mobileActiveWindowId?: WindowId | null;
  mobileDepthZ?: number;
}

export function SpatialChamber({
  theme,
  screenPresetId,
  windows,
  isMobile = false,
  mobileActiveWindowId = null,
  mobileDepthZ = -0.018,
}: SpatialChamberProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const windowsRef = useRef<SpatialWindowState[]>(windows);
  const screenPresetRef = useRef<ScreenSizePresetId>(screenPresetId);
  const mobileStateRef = useRef({
    isMobile,
    mobileActiveWindowId,
    mobileDepthZ,
  });

  useEffect(() => {
    windowsRef.current = windows;
  }, [windows]);

  useEffect(() => {
    screenPresetRef.current = screenPresetId;
  }, [screenPresetId]);

  useEffect(() => {
    mobileStateRef.current = { isMobile, mobileActiveWindowId, mobileDepthZ };
  }, [isMobile, mobileActiveWindowId, mobileDepthZ]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const palette = SCENE_THEMES[theme];
    const textures = buildThemeTextures(palette);
    const isCompactInit = (container.clientWidth || window.innerWidth) < 820;

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
      alpha: false,
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, isCompactInit ? 1.5 : 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = palette.exposure;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(palette.backgroundHex);
    scene.fog = new THREE.Fog(palette.fogHex, 0.85, 2.2);

    const camera = new THREE.PerspectiveCamera(45, 16 / 9, 0.02, 8);

    // Lighting — soft overhead architectural light cove + key + gaze accent
    const ambient = new THREE.AmbientLight(palette.ambientHex, palette.ambientIntensity);
    scene.add(ambient);

    const shadowSize = isCompactInit ? 512 : 1024;
    const keyLight = new THREE.DirectionalLight(palette.keyLightHex, palette.keyLightIntensity);
    keyLight.position.set(0.18, 0.48, 0.42);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(shadowSize, shadowSize);
    keyLight.shadow.radius = isCompactInit ? 2.5 : 4;
    keyLight.shadow.bias = -0.0005;
    scene.add(keyLight);

    const coveLight = new THREE.PointLight(palette.coveLightHex, 0.65, 1.8, 1.6);
    coveLight.position.set(0, 0.14, -0.22);
    scene.add(coveLight);

    const gazeLight = new THREE.PointLight(palette.gazeLightHex, palette.gazeLightIntensity, 0.95, 1.8);
    gazeLight.position.set(0, 0, -0.34);
    scene.add(gazeLight);

    // Reusable materials
    const plasterMat = new THREE.MeshStandardMaterial({
      map: textures.plasterMap,
      bumpMap: textures.plasterBump,
      bumpScale: 0.0018,
      roughness: 0.92,
      metalness: 0.02,
    });

    const floorMat = new THREE.MeshStandardMaterial({
      map: textures.floorMap,
      bumpMap: textures.floorBump,
      bumpScale: 0.0022,
      roughness: 0.56,
      metalness: 0.08,
    });

    const ceilingMat = new THREE.MeshStandardMaterial({
      color: palette.ceilingBase,
      roughness: 0.94,
      metalness: 0.02,
    });

    const slatMat = new THREE.MeshStandardMaterial({
      map: textures.woodMap,
      bumpMap: textures.woodBump,
      bumpScale: 0.002,
      roughness: 0.62,
      metalness: 0.05,
    });

    const bezelMat = new THREE.MeshStandardMaterial({
      color: palette.bezelHex,
      roughness: 0.34,
      metalness: 0.72,
    });

    const shelfMat = new THREE.MeshStandardMaterial({
      color: palette.shelfHex,
      roughness: 0.48,
      metalness: 0.25,
    });

    const monolithMat = new THREE.MeshStandardMaterial({
      color: palette.monolithHex,
      roughness: 0.42,
      metalness: 0.08,
    });

    const brassMat = new THREE.MeshStandardMaterial({
      color: palette.brassHex,
      roughness: 0.24,
      metalness: 0.88,
    });

    const ringMat = new THREE.MeshPhysicalMaterial({
      color: palette.ringHex,
      roughness: 0.12,
      metalness: 0.22,
      clearcoat: 1.0,
      clearcoatRoughness: 0.08,
      transparent: true,
      opacity: 0.68,
    });

    const coveStripMat = new THREE.MeshBasicMaterial({
      color: palette.coveLightHex,
    });

    const rimLineMat = new THREE.LineBasicMaterial({
      color: palette.rimHex,
      transparent: true,
      opacity: 0.3,
    });

    // Architectural room group rebuilt cleanly on resize / preset change
    const roomGroup = new THREE.Group();
    scene.add(roomGroup);

    // Sculptural centerpiece group (updated smoothly in animation loop)
    const sculptureGroup = new THREE.Group();
    scene.add(sculptureGroup);

    const sphereGeo = new THREE.SphereGeometry(0.024, 36, 36);
    const brassSphere = new THREE.Mesh(sphereGeo, brassMat);
    brassSphere.castShadow = true;
    brassSphere.receiveShadow = true;
    sculptureGroup.add(brassSphere);

    const monolithGeo = new THREE.BoxGeometry(0.032, 0.095, 0.028);
    const monolith = new THREE.Mesh(monolithGeo, monolithMat);
    monolith.castShadow = true;
    monolith.receiveShadow = true;
    sculptureGroup.add(monolith);

    const smallPlinthGeo = new THREE.CylinderGeometry(0.018, 0.02, 0.036, 28);
    const smallPlinth = new THREE.Mesh(smallPlinthGeo, shelfMat);
    smallPlinth.castShadow = true;
    smallPlinth.receiveShadow = true;
    sculptureGroup.add(smallPlinth);

    const torusGeo = new THREE.TorusGeometry(0.048, 0.0042, 20, 72);
    const floatingRing = new THREE.Mesh(torusGeo, ringMat);
    floatingRing.castShadow = false;
    sculptureGroup.add(floatingRing);

    const innerRingGeo = new THREE.TorusGeometry(0.032, 0.0018, 12, 64);
    const innerRing = new THREE.Mesh(innerRingGeo, brassMat);
    sculptureGroup.add(innerRing);

    // Dynamic window shadow planes projected on back wall
    const shadowGroup = new THREE.Group();
    scene.add(shadowGroup);
    const shadowPlaneGeo = new THREE.PlaneGeometry(1, 1);
    const shadowMeshes = new Map<string, THREE.Mesh>();

    const getShadowMesh = (id: string): THREE.Mesh => {
      let mesh = shadowMeshes.get(id);
      if (!mesh) {
        const mat = new THREE.MeshBasicMaterial({
          map: textures.shadowSprite,
          color: palette.shadowPlaneColor,
          transparent: true,
          opacity: palette.shadowPlaneOpacity,
          depthWrite: false,
        });
        mesh = new THREE.Mesh(shadowPlaneGeo, mat);
        shadowGroup.add(mesh);
        shadowMeshes.set(id, mesh);
      }
      return mesh;
    };

    let screen = computePhysicalScreenMetrics(
      container.clientWidth || window.innerWidth,
      container.clientHeight || window.innerHeight,
      screenPresetRef.current
    );

    const disposeGroupGeometries = (grp: THREE.Group) => {
      grp.traverse((obj) => {
        if ((obj as THREE.Mesh).geometry) {
          (obj as THREE.Mesh).geometry.dispose();
        }
      });
      grp.clear();
    };

    let roomDepth = 0.52;
    let unitScale = 1;

    const rebuildRoom = () => {
      const vw = container.clientWidth || window.innerWidth;
      const vh = container.clientHeight || window.innerHeight;
      const isCompact = vw < 820;
      screen = computePhysicalScreenMetrics(vw, vh, screenPresetRef.current);
      renderer.setSize(vw, vh, false);
      renderer.domElement.style.width = '100%';
      renderer.domElement.style.height = '100%';

      disposeGroupGeometries(roomGroup);

      const { screenW, screenH } = screen;
      const halfW = screenW * 0.5;
      const halfH = screenH * 0.5;
      roomDepth = Math.min(0.52, Math.max(0.16, Math.max(screenW, screenH) * 0.98));
      unitScale = Math.max(0.28, Math.min(1.15, Math.min(screenW, screenH) / 0.299));

      const wallPad = 0.04 * unitScale;

      // 1. Back wall (z = -roomDepth)
      const backWall = new THREE.Mesh(
        new THREE.PlaneGeometry(screenW + wallPad, screenH + wallPad),
        plasterMat
      );
      backWall.position.set(0, 0, -roomDepth);
      backWall.receiveShadow = true;
      roomGroup.add(backWall);

      // Subtle architectural recessed reveal frame on back wall
      const revealW = screenW * 0.72;
      const revealH = screenH * 0.64;
      const revealDepth = 0.008 * unitScale;
      const reveal = new THREE.Mesh(
        new THREE.BoxGeometry(revealW, revealH, revealDepth),
        new THREE.MeshStandardMaterial({
          color: palette.ceilingBase,
          roughness: 0.9,
          metalness: 0.04,
        })
      );
      reveal.position.set(0, 0.008 * unitScale, -roomDepth + revealDepth * 0.5);
      reveal.receiveShadow = true;
      roomGroup.add(reveal);

      const revealEdge = new THREE.LineSegments(
        new THREE.EdgesGeometry(new THREE.BoxGeometry(revealW, revealH, revealDepth)),
        rimLineMat
      );
      revealEdge.position.copy(reveal.position);
      roomGroup.add(revealEdge);

      // 2. Floor
      const floor = new THREE.Mesh(
        new THREE.PlaneGeometry(screenW + wallPad, roomDepth + wallPad),
        floorMat
      );
      floor.rotation.x = -Math.PI / 2;
      floor.position.set(0, -halfH, -roomDepth * 0.5);
      floor.receiveShadow = true;
      roomGroup.add(floor);

      // 3. Ceiling
      const ceiling = new THREE.Mesh(
        new THREE.PlaneGeometry(screenW + wallPad, roomDepth + wallPad),
        ceilingMat
      );
      ceiling.rotation.x = Math.PI / 2;
      ceiling.position.set(0, halfH, -roomDepth * 0.5);
      roomGroup.add(ceiling);

      // Recessed overhead linear architectural light cove
      const coveStrip = new THREE.Mesh(
        new THREE.BoxGeometry(screenW * 0.68, 0.004 * unitScale, 0.016 * unitScale),
        coveStripMat
      );
      coveStrip.position.set(0, halfH - 0.002 * unitScale, -roomDepth * 0.34);
      roomGroup.add(coveStrip);

      const rearCoveStrip = new THREE.Mesh(
        new THREE.BoxGeometry(screenW * 0.72, 0.003 * unitScale, 0.008 * unitScale),
        coveStripMat
      );
      rearCoveStrip.position.set(0, halfH - 0.002 * unitScale, -roomDepth + 0.02 * unitScale);
      roomGroup.add(rearCoveStrip);

      // 4. Left & right structural walls
      const leftWall = new THREE.Mesh(
        new THREE.PlaneGeometry(roomDepth + wallPad, screenH + wallPad),
        plasterMat
      );
      leftWall.rotation.y = Math.PI / 2;
      leftWall.position.set(-halfW, 0, -roomDepth * 0.5);
      leftWall.receiveShadow = true;
      roomGroup.add(leftWall);

      const rightWall = new THREE.Mesh(
        new THREE.PlaneGeometry(roomDepth + wallPad, screenH + wallPad),
        plasterMat
      );
      rightWall.rotation.y = -Math.PI / 2;
      rightWall.position.set(halfW, 0, -roomDepth * 0.5);
      rightWall.receiveShadow = true;
      roomGroup.add(rightWall);

      // 5. 3D Extruded acoustic slats along left & right walls — strong parallax cue!
      const slatCount = palette.slatOrientation === 'vertical' ? (isCompact ? 7 : 11) : isCompact ? 6 : 8;
      if (palette.slatOrientation === 'vertical') {
        const slatW = 0.014 * unitScale;
        const slatGeo = new THREE.BoxGeometry(slatW, screenH - 0.016 * unitScale, slatW);
        const startZ = -roomDepth * 0.085;
        const spanZ = roomDepth * 0.83;
        for (let i = 0; i < slatCount; i += 1) {
          const z = startZ - (i / (slatCount - 1)) * spanZ;
          const lSlat = new THREE.Mesh(slatGeo, slatMat);
          lSlat.position.set(-halfW + slatW * 0.5, 0, z);
          lSlat.castShadow = true;
          lSlat.receiveShadow = true;
          roomGroup.add(lSlat);

          const rSlat = new THREE.Mesh(slatGeo, slatMat);
          rSlat.position.set(halfW - slatW * 0.5, 0, z);
          rSlat.castShadow = true;
          rSlat.receiveShadow = true;
          roomGroup.add(rSlat);
        }
      } else {
        const slatW = 0.012 * unitScale;
        const slatH = 0.008 * unitScale;
        const slatGeo = new THREE.BoxGeometry(slatW, slatH, roomDepth - 0.06 * unitScale);
        for (let i = 0; i < slatCount; i += 1) {
          const y = -halfH + 0.028 * unitScale + (i / (slatCount - 1)) * (screenH - 0.056 * unitScale);
          const lSlat = new THREE.Mesh(slatGeo, slatMat);
          lSlat.position.set(-halfW + slatW * 0.5, y, -roomDepth * 0.5);
          roomGroup.add(lSlat);

          const rSlat = new THREE.Mesh(slatGeo, slatMat);
          rSlat.position.set(halfW - slatW * 0.5, y, -roomDepth * 0.5);
          roomGroup.add(rSlat);
        }
      }

      // 6. Subtle floor depth guide inlays
      const inlayGeo = new THREE.BoxGeometry(screenW * 0.88, 0.0012 * unitScale, 0.0024 * unitScale);
      for (const frac of [0.24, 0.5, 0.76]) {
        const inlay = new THREE.Mesh(inlayGeo, bezelMat);
        inlay.position.set(0, -halfH + 0.0006 * unitScale, -roomDepth * frac);
        roomGroup.add(inlay);
      }

      // 7. Recessed architectural console shelf at back wall (anchors gallery sculptures)
      const shelfDepth = 0.092 * unitScale;
      const shelfThick = 0.011 * unitScale;
      const shelfZ = -roomDepth + shelfDepth * 0.82;
      const shelfY = -halfH + Math.max(0.055 * unitScale, screenH * 0.16);
      const shelf = new THREE.Mesh(
        new THREE.BoxGeometry(screenW * (isCompact ? 0.78 : 0.62), shelfThick, shelfDepth),
        shelfMat
      );
      shelf.position.set(0, shelfY, shelfZ);
      shelf.castShadow = true;
      shelf.receiveShadow = true;
      roomGroup.add(shelf);

      // Position and scale sculptural objects resting on console shelf
      const shelfTop = shelfY + shelfThick * 0.5;
      const xSpread = Math.min(1, (screenW * 0.28) / (0.072 * unitScale));
      brassSphere.scale.setScalar(unitScale);
      brassSphere.position.set(0.065 * unitScale * xSpread, shelfTop + 0.024 * unitScale, shelfZ + 0.004 * unitScale);

      monolith.scale.setScalar(unitScale);
      monolith.position.set(-0.072 * unitScale * xSpread, shelfTop + 0.0475 * unitScale, shelfZ - 0.008 * unitScale);

      smallPlinth.scale.setScalar(unitScale);
      smallPlinth.position.set(-0.01 * unitScale * xSpread, shelfTop + 0.018 * unitScale, shelfZ + 0.016 * unitScale);

      floatingRing.position.set(0, isCompact ? screenH * 0.06 : 0.01 * unitScale, -roomDepth + Math.max(0.06, roomDepth * 0.31));
      innerRing.position.copy(floatingRing.position);

      // 8. Front machined window bezel strictly at z = 0 (locks off-axis portal illusion)
      const bezelThick = 0.006 * unitScale;
      const bezelDepth = 0.016 * unitScale;
      const topBezel = new THREE.Mesh(
        new THREE.BoxGeometry(screenW + bezelThick * 2, bezelThick, bezelDepth),
        bezelMat
      );
      topBezel.position.set(0, halfH + bezelThick * 0.35, -bezelDepth * 0.5);
      roomGroup.add(topBezel);

      const botBezel = new THREE.Mesh(
        new THREE.BoxGeometry(screenW + bezelThick * 2, bezelThick, bezelDepth),
        bezelMat
      );
      botBezel.position.set(0, -halfH - bezelThick * 0.35, -bezelDepth * 0.5);
      roomGroup.add(botBezel);

      const leftBezel = new THREE.Mesh(
        new THREE.BoxGeometry(bezelThick, screenH, bezelDepth),
        bezelMat
      );
      leftBezel.position.set(-halfW - bezelThick * 0.35, 0, -bezelDepth * 0.5);
      roomGroup.add(leftBezel);

      const rightBezel = new THREE.Mesh(
        new THREE.BoxGeometry(bezelThick, screenH, bezelDepth),
        bezelMat
      );
      rightBezel.position.set(halfW + bezelThick * 0.35, 0, -bezelDepth * 0.5);
      roomGroup.add(rightBezel);

      keyLight.position.set(0.18 * unitScale, 0.48 * unitScale, 0.42 * unitScale);
      coveLight.position.set(0, halfH - 0.035 * unitScale, -roomDepth * 0.36);
      coveLight.distance = Math.max(0.7, roomDepth * 3.5);
      gazeLight.position.set(0, 0, -roomDepth * 0.65);
      gazeLight.distance = Math.max(0.45, roomDepth * 1.9);
      scene.fog = new THREE.Fog(palette.fogHex, roomDepth * 1.6, roomDepth * 4.4);
    };

    container.innerHTML = '';
    container.appendChild(renderer.domElement);
    rebuildRoom();

    const resizeObserver = new ResizeObserver(() => rebuildRoom());
    resizeObserver.observe(container);

    let rafId = 0;
    let lastPreset = screenPresetRef.current;
    const renderLoop = (nowMs: number) => {
      if (lastPreset !== screenPresetRef.current) {
        lastPreset = screenPresetRef.current;
        rebuildRoom();
      }

      const t = nowMs / 1000;
      const state = trackingBus.current;

      // Exact off-axis asymmetric frustum projection — NO lookAt, NO updateProjectionMatrix
      applyOffAxisCamera(camera, state.effectiveEye, screen, 0.02, 8);

      // Smooth subtle gaze light glide inside recessed chamber
      const targetLx = state.gaze.x * (screen.screenW * 0.36);
      const targetLy = -state.gaze.y * (screen.screenH * 0.34);
      gazeLight.position.x += (targetLx - gazeLight.position.x) * 0.16;
      gazeLight.position.y += (targetLy - gazeLight.position.y) * 0.16;

      // Subtle sculptural breathing & audio reactivity
      const audioLevel = ambientAudio.getLevel();
      const ringScale = unitScale * (1 + audioLevel * 0.16);
      const baseRingY = screen.viewportW < 820 ? screen.screenH * 0.06 : 0.01 * unitScale;
      floatingRing.position.y = baseRingY + Math.sin(t * 0.75) * 0.008 * unitScale;
      floatingRing.rotation.x = Math.sin(t * 0.32) * 0.28 + 0.35;
      floatingRing.rotation.y = t * 0.18;
      floatingRing.scale.setScalar(ringScale);

      innerRing.position.y = floatingRing.position.y;
      innerRing.rotation.x = -Math.cos(t * 0.38) * 0.42 - 0.25;
      innerRing.rotation.y = -t * 0.26;
      innerRing.scale.setScalar(unitScale * (1 + audioLevel * 0.22));

      // Sync subtle drop shadows of visible DOM windows onto back wall
      const visibleIds = new Set<string>();
      const mob = mobileStateRef.current;
      if (mob.isMobile) {
        if (mob.mobileActiveWindowId) {
          const win = windowsRef.current.find((w) => w.id === mob.mobileActiveWindowId);
          if (win) {
            const wPx = Math.min(340, screen.viewportW - 36);
            const hPx = Math.min(410, screen.viewportH - 178);
            visibleIds.add(win.id);
            const mesh = getShadowMesh(win.id);
            mesh.visible = true;
            const projected = projectShadowOntoWall(
              { x: 0, y: 0.005 * unitScale, z: mob.mobileDepthZ },
              -roomDepth + 0.002 * unitScale,
              keyLight.position
            );
            const wMeters = wPx / screen.pxPerUnit;
            const hMeters = hPx / screen.pxPerUnit;
            mesh.position.set(projected.x, projected.y, -roomDepth + 0.003 * unitScale);
            mesh.scale.set(wMeters * 1.15, hMeters * 1.15, 1);
          }
        }
      } else {
        for (const win of windowsRef.current) {
          if (!win.open || win.minimized) continue;
          visibleIds.add(win.id);
          const mesh = getShadowMesh(win.id);
          mesh.visible = true;
          const projected = projectShadowOntoWall(
            { x: win.x, y: win.y, z: win.z },
            -roomDepth + 0.002 * unitScale,
            keyLight.position
          );
          const wMeters = win.width / screen.pxPerUnit;
          const hMeters = win.height / screen.pxPerUnit;
          const depthSpread = Math.max(0.85, 1 + (win.z + 0.06) * 1.4);
          mesh.position.set(projected.x, projected.y, -roomDepth + 0.003 * unitScale);
          mesh.scale.set(wMeters * 1.18 * depthSpread, hMeters * 1.18 * depthSpread, 1);
        }
      }
      for (const [id, mesh] of shadowMeshes.entries()) {
        if (!visibleIds.has(id)) {
          mesh.visible = false;
        }
      }

      renderer.render(scene, camera);
      rafId = requestAnimationFrame(renderLoop);
    };
    rafId = requestAnimationFrame(renderLoop);

    return () => {
      cancelAnimationFrame(rafId);
      resizeObserver.disconnect();
      disposeGroupGeometries(roomGroup);
      sphereGeo.dispose();
      monolithGeo.dispose();
      smallPlinthGeo.dispose();
      torusGeo.dispose();
      innerRingGeo.dispose();
      shadowPlaneGeo.dispose();
      plasterMat.dispose();
      floorMat.dispose();
      ceilingMat.dispose();
      slatMat.dispose();
      bezelMat.dispose();
      shelfMat.dispose();
      monolithMat.dispose();
      brassMat.dispose();
      ringMat.dispose();
      coveStripMat.dispose();
      rimLineMat.dispose();
      shadowMeshes.forEach((m) => (m.material as THREE.Material).dispose());
      textures.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, [theme]);

  return (
    <div
      ref={containerRef}
      className="spatial-chamber-canvas"
      aria-hidden="true"
    />
  );
}
