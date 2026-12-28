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
    const fxBlending = palette.isLightTheme ? THREE.NormalBlending : THREE.AdditiveBlending;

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

    // Lighting — soft overhead optical light cove + key + gaze accent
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

    const coveLight = new THREE.PointLight(palette.coveLightHex, 0.72, 1.8, 1.5);
    coveLight.position.set(0, 0.14, -0.22);
    scene.add(coveLight);

    const gazeLight = new THREE.PointLight(palette.gazeLightHex, palette.gazeLightIntensity, 0.95, 1.6);
    gazeLight.position.set(0, 0, -0.34);
    scene.add(gazeLight);

    // Reusable single-pass materials (NO transmission — stays fast on mobile & software WebGL)
    const wallMat = new THREE.MeshStandardMaterial({
      map: textures.plasterMap,
      bumpMap: textures.plasterBump,
      bumpScale: 0.0014,
      roughness: palette.isLightTheme ? 0.68 : 0.74,
      metalness: palette.isLightTheme ? 0.08 : 0.24,
    });

    const floorMat = new THREE.MeshStandardMaterial({
      map: textures.floorMap,
      bumpMap: textures.floorBump,
      bumpScale: 0.0016,
      roughness: palette.isLightTheme ? 0.36 : 0.28,
      metalness: palette.isLightTheme ? 0.16 : 0.44,
    });

    const ceilingMat = new THREE.MeshStandardMaterial({
      color: palette.ceilingBase,
      roughness: 0.86,
      metalness: palette.isLightTheme ? 0.06 : 0.2,
    });

    const ribMat = new THREE.MeshStandardMaterial({
      map: textures.woodMap,
      bumpMap: textures.woodBump,
      bumpScale: 0.0016,
      roughness: 0.36,
      metalness: palette.isLightTheme ? 0.28 : 0.68,
    });

    const bezelMat = new THREE.MeshStandardMaterial({
      color: palette.bezelHex,
      roughness: 0.28,
      metalness: 0.76,
    });

    const emitterBaseMat = new THREE.MeshStandardMaterial({
      color: palette.shelfHex,
      roughness: 0.28,
      metalness: 0.78,
    });

    const holoAccentMat = new THREE.MeshBasicMaterial({
      color: palette.holoAccentHex,
      transparent: true,
      opacity: palette.isLightTheme ? 0.72 : 0.86,
      blending: fxBlending,
      depthWrite: false,
    });

    const holoSecondaryMat = new THREE.MeshBasicMaterial({
      color: palette.holoSecondaryHex,
      transparent: true,
      opacity: palette.isLightTheme ? 0.58 : 0.76,
      blending: fxBlending,
      depthWrite: false,
    });

    const stripMat = new THREE.MeshBasicMaterial({
      color: palette.holoAccentHex,
      transparent: true,
      opacity: palette.isLightTheme ? 0.45 : 0.62,
      blending: fxBlending,
      depthWrite: false,
    });

    const coreGlassMat = new THREE.MeshPhysicalMaterial({
      color: palette.ringHex,
      emissive: palette.holoAccentHex,
      emissiveIntensity: palette.isLightTheme ? 0.24 : 0.68,
      roughness: 0.14,
      metalness: 0.28,
      clearcoat: 1.0,
      clearcoatRoughness: 0.08,
      transparent: true,
      opacity: palette.isLightTheme ? 0.42 : 0.34,
      depthWrite: false,
    });

    const coreWireMat = new THREE.LineBasicMaterial({
      color: palette.ringHex,
      transparent: true,
      opacity: palette.isLightTheme ? 0.68 : 0.86,
      blending: fxBlending,
      depthWrite: false,
    });

    const ringOuterMat = new THREE.MeshPhysicalMaterial({
      color: palette.ringHex,
      emissive: palette.holoAccentHex,
      emissiveIntensity: palette.isLightTheme ? 0.18 : 0.45,
      roughness: 0.12,
      metalness: 0.36,
      clearcoat: 1.0,
      clearcoatRoughness: 0.08,
      transparent: true,
      opacity: palette.isLightTheme ? 0.64 : 0.56,
    });

    const ringMidMat = new THREE.MeshBasicMaterial({
      color: palette.holoAccentHex,
      transparent: true,
      opacity: palette.isLightTheme ? 0.62 : 0.78,
      blending: fxBlending,
      depthWrite: false,
    });

    const ringWireMat = new THREE.LineBasicMaterial({
      color: palette.holoSecondaryHex,
      transparent: true,
      opacity: palette.isLightTheme ? 0.46 : 0.62,
      blending: fxBlending,
      depthWrite: false,
    });

    const beamMat = new THREE.MeshBasicMaterial({
      color: palette.holoAccentHex,
      transparent: true,
      opacity: palette.beamOpacity,
      blending: fxBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });

    const coveStripMat = new THREE.MeshBasicMaterial({
      color: palette.coveLightHex,
    });

    const revealFillMat = new THREE.MeshStandardMaterial({
      color: palette.ceilingBase,
      roughness: 0.86,
      metalness: palette.isLightTheme ? 0.08 : 0.22,
    });

    const rimLineMat = new THREE.LineBasicMaterial({
      color: palette.rimHex,
      transparent: true,
      opacity: palette.isLightTheme ? 0.34 : 0.44,
      blending: fxBlending,
      depthWrite: false,
    });

    const portalMats = [0.22, 0.3, 0.38].map(
      (op) =>
        new THREE.LineBasicMaterial({
          color: palette.holoAccentHex,
          transparent: true,
          opacity: palette.isLightTheme ? op * 0.78 : op,
          blending: fxBlending,
          depthWrite: false,
        })
    );

    // Architectural holographic room group rebuilt cleanly on resize / preset change
    const roomGroup = new THREE.Group();
    scene.add(roomGroup);

    // Floating holographic gyro-core centerpiece
    const gyroGroup = new THREE.Group();
    scene.add(gyroGroup);

    const emitterBaseGeo = new THREE.CylinderGeometry(0.056, 0.068, 0.012, 40);
    const emitterBase = new THREE.Mesh(emitterBaseGeo, emitterBaseMat);
    emitterBase.castShadow = true;
    emitterBase.receiveShadow = true;
    scene.add(emitterBase);

    const emitterRingGeo = new THREE.TorusGeometry(0.048, 0.0022, 12, 56);
    const emitterRing = new THREE.Mesh(emitterRingGeo, holoAccentMat);
    emitterRing.rotation.x = Math.PI / 2;
    scene.add(emitterRing);

    const emitterInnerRingGeo = new THREE.TorusGeometry(0.032, 0.0014, 10, 48);
    const emitterInnerRing = new THREE.Mesh(emitterInnerRingGeo, holoSecondaryMat);
    emitterInnerRing.rotation.x = Math.PI / 2;
    scene.add(emitterInnerRing);

    const beamGeo = new THREE.CylinderGeometry(0.072, 0.036, 0.14, 32, 1, true);
    const projectionBeam = new THREE.Mesh(beamGeo, beamMat);
    scene.add(projectionBeam);

    const coreGeo = new THREE.IcosahedronGeometry(0.022, 0);
    const coreMesh = new THREE.Mesh(coreGeo, coreGlassMat);
    gyroGroup.add(coreMesh);

    const coreEdgeGeo = new THREE.EdgesGeometry(new THREE.IcosahedronGeometry(0.0245, 0));
    const coreWire = new THREE.LineSegments(coreEdgeGeo, coreWireMat);
    gyroGroup.add(coreWire);

    const ringOuterGeo = new THREE.TorusGeometry(0.052, 0.0032, 16, 72);
    const ringOuter = new THREE.Mesh(ringOuterGeo, ringOuterMat);
    gyroGroup.add(ringOuter);

    const ringMidGeo = new THREE.TorusGeometry(0.039, 0.0018, 12, 64);
    const ringMid = new THREE.Mesh(ringMidGeo, ringMidMat);
    gyroGroup.add(ringMid);

    const ringOrbitalGeo = new THREE.EdgesGeometry(new THREE.TorusGeometry(0.064, 0.0008, 4, 48));
    const ringOrbital = new THREE.LineSegments(ringOrbitalGeo, ringWireMat);
    gyroGroup.add(ringOrbital);

    const nodeGeo = new THREE.OctahedronGeometry(0.0046, 0);
    const dataNodesGroup = new THREE.Group();
    gyroGroup.add(dataNodesGroup);
    const nodeOrbitRadius = 0.064;
    for (let i = 0; i < 4; i += 1) {
      const node = new THREE.Mesh(nodeGeo, i % 2 === 0 ? holoAccentMat : holoSecondaryMat);
      const a = (i / 4) * Math.PI * 2;
      node.position.set(Math.cos(a) * nodeOrbitRadius, 0, Math.sin(a) * nodeOrbitRadius);
      dataNodesGroup.add(node);
    }

    // Volumetric floating holographic light motes (1 draw call)
    const MOTE_COUNT = 64;
    const motePositions = new Float32Array(MOTE_COUNT * 3);
    const moteSpeeds = new Float32Array(MOTE_COUNT);
    const moteSeed = (n: number) => {
      const x = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
      return x - Math.floor(x);
    };
    const moteGeo = new THREE.BufferGeometry();
    const moteMat = new THREE.PointsMaterial({
      color: palette.holoAccentHex,
      size: 0.006,
      sizeAttenuation: true,
      transparent: true,
      opacity: palette.isLightTheme ? 0.34 : 0.62,
      blending: fxBlending,
      depthWrite: false,
    });
    const motePoints = new THREE.Points(moteGeo, moteMat);
    scene.add(motePoints);

    // Dynamic window halos (dark themes) or drop shadows (light theme) on back wall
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
          blending: fxBlending,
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
      const disposed = new Set<THREE.BufferGeometry>();
      grp.traverse((obj) => {
        const candidate = obj as THREE.Mesh | THREE.LineSegments | THREE.Points;
        if (candidate.geometry && !disposed.has(candidate.geometry)) {
          disposed.add(candidate.geometry);
          candidate.geometry.dispose();
        }
      });
      grp.clear();
    };

    let roomDepth = 0.52;
    let unitScale = 1;
    let gyroBaseY = 0;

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
        wallMat
      );
      backWall.position.set(0, 0, -roomDepth);
      backWall.receiveShadow = true;
      roomGroup.add(backWall);

      // Recessed optical reveal frame on back wall
      const revealW = screenW * 0.72;
      const revealH = screenH * 0.64;
      const revealDepth = 0.008 * unitScale;
      const reveal = new THREE.Mesh(
        new THREE.BoxGeometry(revealW, revealH, revealDepth),
        revealFillMat
      );
      reveal.position.set(0, 0.008 * unitScale, -roomDepth + revealDepth * 0.5);
      reveal.receiveShadow = true;
      roomGroup.add(reveal);

      const revealBoxGeo = new THREE.BoxGeometry(revealW, revealH, revealDepth);
      const revealEdge = new THREE.LineSegments(new THREE.EdgesGeometry(revealBoxGeo), rimLineMat);
      revealBoxGeo.dispose();
      revealEdge.position.copy(reveal.position);
      roomGroup.add(revealEdge);

      // 2. Calibrated optical floor deck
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

      // Overhead linear holographic light coves
      const coveStrip = new THREE.Mesh(
        new THREE.BoxGeometry(screenW * 0.68, 0.003 * unitScale, 0.014 * unitScale),
        coveStripMat
      );
      coveStrip.position.set(0, halfH - 0.002 * unitScale, -roomDepth * 0.34);
      roomGroup.add(coveStrip);

      const rearCoveStrip = new THREE.Mesh(
        new THREE.BoxGeometry(screenW * 0.72, 0.0025 * unitScale, 0.008 * unitScale),
        stripMat
      );
      rearCoveStrip.position.set(0, halfH - 0.002 * unitScale, -roomDepth + 0.02 * unitScale);
      roomGroup.add(rearCoveStrip);

      // 4. Left & right structural optical walls
      const leftWall = new THREE.Mesh(
        new THREE.PlaneGeometry(roomDepth + wallPad, screenH + wallPad),
        wallMat
      );
      leftWall.rotation.y = Math.PI / 2;
      leftWall.position.set(-halfW, 0, -roomDepth * 0.5);
      leftWall.receiveShadow = true;
      roomGroup.add(leftWall);

      const rightWall = new THREE.Mesh(
        new THREE.PlaneGeometry(roomDepth + wallPad, screenH + wallPad),
        wallMat
      );
      rightWall.rotation.y = -Math.PI / 2;
      rightWall.position.set(halfW, 0, -roomDepth * 0.5);
      rightWall.receiveShadow = true;
      roomGroup.add(rightWall);

      // 5. Anodized side ribs paired with glowing emissive holographic edge strips
      const ribCount = palette.slatOrientation === 'vertical' ? (isCompact ? 6 : 10) : isCompact ? 5 : 7;
      if (palette.slatOrientation === 'vertical') {
        const ribW = 0.013 * unitScale;
        const ribGeo = new THREE.BoxGeometry(ribW, screenH - 0.016 * unitScale, ribW);
        const lightGeo = new THREE.BoxGeometry(0.002 * unitScale, screenH - 0.026 * unitScale, 0.0022 * unitScale);
        const startZ = -roomDepth * 0.095;
        const spanZ = roomDepth * 0.82;
        for (let i = 0; i < ribCount; i += 1) {
          const z = startZ - (i / (ribCount - 1)) * spanZ;
          const lRib = new THREE.Mesh(ribGeo, ribMat);
          lRib.position.set(-halfW + ribW * 0.5, 0, z);
          roomGroup.add(lRib);

          const rRib = new THREE.Mesh(ribGeo, ribMat);
          rRib.position.set(halfW - ribW * 0.5, 0, z);
          roomGroup.add(rRib);

          if (i % 2 === 0 || i === ribCount - 1) {
            const lLight = new THREE.Mesh(lightGeo, stripMat);
            lLight.position.set(-halfW + ribW + 0.001 * unitScale, 0, z);
            roomGroup.add(lLight);

            const rLight = new THREE.Mesh(lightGeo, stripMat);
            rLight.position.set(halfW - ribW - 0.001 * unitScale, 0, z);
            roomGroup.add(rLight);
          }
        }
      } else {
        const ribW = 0.011 * unitScale;
        const ribH = 0.007 * unitScale;
        const ribGeo = new THREE.BoxGeometry(ribW, ribH, roomDepth - 0.05 * unitScale);
        const lightGeo = new THREE.BoxGeometry(0.002 * unitScale, 0.0022 * unitScale, roomDepth - 0.06 * unitScale);
        for (let i = 0; i < ribCount; i += 1) {
          const y = -halfH + 0.028 * unitScale + (i / (ribCount - 1)) * (screenH - 0.056 * unitScale);
          const lRib = new THREE.Mesh(ribGeo, ribMat);
          lRib.position.set(-halfW + ribW * 0.5, y, -roomDepth * 0.5);
          roomGroup.add(lRib);

          const rRib = new THREE.Mesh(ribGeo, ribMat);
          rRib.position.set(halfW - ribW * 0.5, y, -roomDepth * 0.5);
          roomGroup.add(rRib);

          if (i === 1 || i === ribCount - 2 || i === Math.floor(ribCount / 2)) {
            const lLight = new THREE.Mesh(lightGeo, stripMat);
            lLight.position.set(-halfW + ribW + 0.001 * unitScale, y, -roomDepth * 0.5);
            roomGroup.add(lLight);

            const rLight = new THREE.Mesh(lightGeo, stripMat);
            rLight.position.set(halfW - ribW - 0.001 * unitScale, y, -roomDepth * 0.5);
            roomGroup.add(rLight);
          }
        }
      }

      // 6. Three floating recessed holographic depth portals (strong off-axis parallax cue)
      const portalFracs = [0.22, 0.52, 0.82];
      portalFracs.forEach((frac, idx) => {
        const inset = 0.94 - idx * 0.06;
        const pGeo = new THREE.PlaneGeometry(screenW * inset, screenH * inset);
        const pFrame = new THREE.LineSegments(new THREE.EdgesGeometry(pGeo), portalMats[idx]);
        pGeo.dispose();
        pFrame.position.set(0, 0, -roomDepth * frac);
        roomGroup.add(pFrame);
      });

      // 7. Holographic emitter pad & floating gyro-core centerpiece positioning
      const coreZ = -roomDepth * 0.66;
      const emitterY = -halfH + 0.006 * unitScale;
      emitterBase.scale.setScalar(unitScale);
      emitterBase.position.set(0, emitterY, coreZ);

      emitterRing.scale.setScalar(unitScale);
      emitterRing.position.set(0, emitterY + 0.0065 * unitScale, coreZ);

      emitterInnerRing.scale.setScalar(unitScale);
      emitterInnerRing.position.set(0, emitterY + 0.0072 * unitScale, coreZ);

      gyroBaseY = isCompact ? -halfH + screenH * 0.36 : -halfH + screenH * 0.38;
      gyroGroup.position.set(0, gyroBaseY, coreZ);

      const beamHeight = Math.max(0.06 * unitScale, gyroBaseY - emitterY + 0.02 * unitScale);
      projectionBeam.scale.set(unitScale, beamHeight / 0.14, unitScale);
      projectionBeam.position.set(0, emitterY + beamHeight * 0.5, coreZ);

      // Distribute floating holographic light motes inside chamber volume
      for (let i = 0; i < MOTE_COUNT; i += 1) {
        motePositions[i * 3] = (moteSeed(i + 1) - 0.5) * screenW * 0.9;
        motePositions[i * 3 + 1] = (moteSeed(i + 73) - 0.5) * screenH * 0.88;
        motePositions[i * 3 + 2] = -0.06 * roomDepth - moteSeed(i + 191) * roomDepth * 0.86;
        moteSpeeds[i] = (0.006 + moteSeed(i + 307) * 0.012) * unitScale;
      }
      moteGeo.setAttribute('position', new THREE.BufferAttribute(motePositions, 3));
      moteMat.size = Math.max(0.0028, 0.0052 * unitScale);

      // 8. Front machined optical bezel strictly at z = 0 (locks off-axis portal illusion)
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
      gazeLight.distance = Math.max(0.45, roomDepth * 2.1);
      scene.fog = new THREE.Fog(palette.fogHex, roomDepth * 1.65, roomDepth * 4.5);
    };

    container.innerHTML = '';
    container.appendChild(renderer.domElement);
    rebuildRoom();

    const resizeObserver = new ResizeObserver(() => rebuildRoom());
    resizeObserver.observe(container);

    let rafId = 0;
    let lastNowMs = performance.now();
    let lastPreset = screenPresetRef.current;
    const renderLoop = (nowMs: number) => {
      if (lastPreset !== screenPresetRef.current) {
        lastPreset = screenPresetRef.current;
        rebuildRoom();
      }

      const dt = Math.min(0.05, Math.max(0.001, (nowMs - lastNowMs) / 1000));
      lastNowMs = nowMs;
      const t = nowMs / 1000;
      const state = trackingBus.current;

      // Exact off-axis asymmetric frustum projection — NO lookAt, NO updateProjectionMatrix
      applyOffAxisCamera(camera, state.effectiveEye, screen, 0.02, 8);

      // Smooth subtle gaze light glide inside holographic chamber
      const targetLx = state.gaze.x * (screen.screenW * 0.36);
      const targetLy = -state.gaze.y * (screen.screenH * 0.34);
      gazeLight.position.x += (targetLx - gazeLight.position.x) * 0.16;
      gazeLight.position.y += (targetLy - gazeLight.position.y) * 0.16;

      // Floating holographic gyro-core breathing, gaze tilt, and audio reactivity
      const audioLevel = ambientAudio.getLevel();
      const pulse = 1 + audioLevel * 0.18 + Math.sin(t * 1.4) * 0.025;
      gyroGroup.position.y = gyroBaseY + Math.sin(t * 0.85) * 0.009 * unitScale;
      gyroGroup.rotation.y += (state.gaze.x * 0.32 - gyroGroup.rotation.y) * 0.08;
      gyroGroup.rotation.x += (state.gaze.y * 0.24 - gyroGroup.rotation.x) * 0.08;
      gyroGroup.scale.setScalar(unitScale * (1 + audioLevel * 0.08));

      coreMesh.rotation.y = t * 0.48;
      coreMesh.rotation.x = t * 0.28;
      coreMesh.scale.setScalar(pulse);
      coreWire.rotation.y = -t * 0.36;
      coreWire.rotation.z = t * 0.22;
      coreWire.scale.setScalar(1 + audioLevel * 0.22 + Math.sin(t * 1.8) * 0.03);

      ringOuter.rotation.x = Math.sin(t * 0.36) * 0.35 + 0.58;
      ringOuter.rotation.y = t * 0.24;
      ringMid.rotation.x = -Math.cos(t * 0.46) * 0.52 - 0.34;
      ringMid.rotation.y = -t * 0.38;
      ringOrbital.rotation.x = 1.2 + Math.sin(t * 0.25) * 0.12;
      ringOrbital.rotation.z = t * 0.16;
      dataNodesGroup.rotation.y = t * 0.42;
      dataNodesGroup.rotation.x = Math.sin(t * 0.3) * 0.28;

      // Subtle holographic mote upward drift wrapping cleanly inside chamber
      const posAttr = moteGeo.getAttribute('position') as THREE.BufferAttribute | undefined;
      if (posAttr) {
        const halfH = screen.screenH * 0.44;
        for (let i = 0; i < MOTE_COUNT; i += 1) {
          let y = motePositions[i * 3 + 1] + moteSpeeds[i] * dt;
          if (y > halfH) y = -halfH;
          motePositions[i * 3 + 1] = y;
        }
        posAttr.needsUpdate = true;
      }

      // Sync luminous back-wall window halos (dark themes) or drop shadows (light theme)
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
            mesh.scale.set(wMeters * 1.18, hMeters * 1.18, 1);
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
          mesh.scale.set(wMeters * 1.2 * depthSpread, hMeters * 1.2 * depthSpread, 1);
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
      emitterBaseGeo.dispose();
      emitterRingGeo.dispose();
      emitterInnerRingGeo.dispose();
      beamGeo.dispose();
      coreGeo.dispose();
      coreEdgeGeo.dispose();
      ringOuterGeo.dispose();
      ringMidGeo.dispose();
      ringOrbitalGeo.dispose();
      nodeGeo.dispose();
      moteGeo.dispose();
      shadowPlaneGeo.dispose();
      wallMat.dispose();
      floorMat.dispose();
      ceilingMat.dispose();
      ribMat.dispose();
      bezelMat.dispose();
      emitterBaseMat.dispose();
      holoAccentMat.dispose();
      holoSecondaryMat.dispose();
      stripMat.dispose();
      coreGlassMat.dispose();
      coreWireMat.dispose();
      ringOuterMat.dispose();
      ringMidMat.dispose();
      ringWireMat.dispose();
      beamMat.dispose();
      coveStripMat.dispose();
      revealFillMat.dispose();
      rimLineMat.dispose();
      portalMats.forEach((m) => m.dispose());
      moteMat.dispose();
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
