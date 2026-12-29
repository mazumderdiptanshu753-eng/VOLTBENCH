import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { formatCurrent, formatPower, formatVoltage } from '../engine/format';
import { createWireId, getComponentPins, pointKey, snapToGrid } from '../engine/geometry';
import { getThermalInfo } from '../engine/smart';
import {
  buildComponent3D,
  createBoardTextures,
  createSharedMaterials,
  GRID_TO_3D,
  type Component3DHandle,
} from '../engine/threeModels';
import type {
  CircuitComponent,
  ComponentType,
  CurrentFlowMode,
  Rotation,
  SimulationSnapshot,
  ToolMode,
  Wire,
} from '../types/circuit';

interface Circuit3DViewProps {
  components: CircuitComponent[];
  wires: Wire[];
  snapshot: SimulationSnapshot | null;
  selectedId: string | null;
  toolMode: ToolMode;
  placingType: ComponentType | null;
  placingRotation: Rotation;
  currentFlow: CurrentFlowMode;
  showVoltageColors: boolean;
  showThermal?: boolean;
  isDark: boolean;
  isRunning: boolean;
  onSelect: (kind: 'component' | 'wire' | null, id: string | null) => void;
  onPlaceComponent: (type: ComponentType, x: number, y: number, rotation: Rotation) => void;
  onAddWires: (newWires: Wire[]) => void;
  onDeleteElement: (kind: 'component' | 'wire', id: string) => void;
  onToggleSwitch: (id: string) => void;
  onResetFuse: (id: string) => void;
  focusTarget?: { id: string; tick: number } | null;
}

const _vec3A = new THREE.Vector3();
const _vec3B = new THREE.Vector3();
const _colorTmp = new THREE.Color();
const _dummy = new THREE.Object3D();

function detectSoftwareGl(): boolean {
  const gl = document.createElement('canvas').getContext('webgl2');
  if (!gl) return true;
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
  const gpu = String(gl.getParameter(param));
  gl.getExtension('WEBGL_lose_context')?.loseContext();
  return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
}

function voltageToHex(v: number, isDark: boolean): number {
  if (Math.abs(v) < 0.08) return isDark ? 0x64748b : 0x475569;
  if (v > 0) return v >= 5 ? 0x16a34a : 0x22c55e;
  return v <= -5 ? 0xdc2626 : 0xe11d48;
}

interface Wire3DEntry {
  mesh: THREE.Mesh;
  curve: THREE.CatmullRomCurve3;
  mat: THREE.MeshStandardMaterial;
  geo: THREE.TubeGeometry;
}

export function Circuit3DView({
  components,
  wires,
  snapshot,
  selectedId,
  toolMode,
  placingType,
  placingRotation,
  currentFlow,
  showVoltageColors,
  showThermal = false,
  isDark,
  isRunning,
  onSelect,
  onPlaceComponent,
  onAddWires,
  onDeleteElement,
  onToggleSwitch,
  onResetFuse,
  focusTarget,
}: Circuit3DViewProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [dockOpen, setDockOpen] = useState(true);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [wiringFrom, setWiringFrom] = useState<{ x: number; y: number } | null>(null);

  // Store latest props in refs so WebGL scene never tears down on React state updates
  const propsRef = useRef({
    components,
    wires,
    snapshot,
    selectedId,
    toolMode,
    placingType,
    placingRotation,
    currentFlow,
    showVoltageColors,
    showThermal,
    isDark,
    isRunning,
    onSelect,
    onPlaceComponent,
    onAddWires,
    onDeleteElement,
    onToggleSwitch,
    onResetFuse,
  });
  propsRef.current = {
    components,
    wires,
    snapshot,
    selectedId,
    toolMode,
    placingType,
    placingRotation,
    currentFlow,
    showVoltageColors,
    showThermal,
    isDark,
    isRunning,
    onSelect,
    onPlaceComponent,
    onAddWires,
    onDeleteElement,
    onToggleSwitch,
    onResetFuse,
  };

  // Camera target preset controller ref
  const cameraGoalRef = useRef<{
    pos: THREE.Vector3;
    target: THREE.Vector3;
    active: boolean;
  }>({
    pos: new THREE.Vector3(10.5, 11.5, 14.5),
    target: new THREE.Vector3(10.5, 0.2, 6.5),
    active: false,
  });

  // Smoothly fly camera to a focused faulty component
  useEffect(() => {
    if (!focusTarget) return;
    const comp = propsRef.current.components.find((c) => c.id === focusTarget.id);
    if (!comp) return;
    const tx = comp.x * GRID_TO_3D;
    const tz = comp.y * GRID_TO_3D;
    cameraGoalRef.current.target.set(tx, 0.35, tz);
    cameraGoalRef.current.pos.set(tx, 4.6, tz + 6.2);
    cameraGoalRef.current.active = true;
  }, [focusTarget]);

  const applyCameraPreset = (preset: 'iso' | 'top' | 'front' | 'fit') => {
    const comps = propsRef.current.components;
    let cx = 10.0;
    let cz = 6.5;
    let span = 12;
    if (comps.length > 0) {
      let minX = Infinity;
      let maxX = -Infinity;
      let minZ = Infinity;
      let maxZ = -Infinity;
      for (const c of comps) {
        const x = c.x * GRID_TO_3D;
        const z = c.y * GRID_TO_3D;
        minX = Math.min(minX, x);
        maxX = Math.max(maxX, x);
        minZ = Math.min(minZ, z);
        maxZ = Math.max(maxZ, z);
      }
      cx = (minX + maxX) / 2;
      cz = (minZ + maxZ) / 2;
      span = Math.max(7, Math.max(maxX - minX, maxZ - minZ) + 5);
    }

    if (preset === 'top') {
      cameraGoalRef.current = {
        pos: new THREE.Vector3(cx, span * 1.18, cz + 0.01),
        target: new THREE.Vector3(cx, 0.14, cz),
        active: true,
      };
    } else if (preset === 'front') {
      cameraGoalRef.current = {
        pos: new THREE.Vector3(cx, span * 0.36, cz + span * 1.05),
        target: new THREE.Vector3(cx, 0.35, cz),
        active: true,
      };
    } else {
      cameraGoalRef.current = {
        pos: new THREE.Vector3(cx + span * 0.42, span * 0.72, cz + span * 0.85),
        target: new THREE.Vector3(cx, 0.25, cz),
        active: true,
      };
    }
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT')) return;
      if (e.key.toLowerCase() === 'h') setDockOpen((v) => !v);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareGl();
    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.06;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.setSize(container.clientWidth, container.clientHeight);
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const initialBg = propsRef.current.isDark ? 0x0e131b : 0xe9edf2;
    scene.background = new THREE.Color(initialBg);
    scene.fog = new THREE.Fog(initialBg, 28, 68);

    // Procedural Studio Environment (RoomEnvironment)
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    pmrem.dispose();

    const camera = new THREE.PerspectiveCamera(
      40,
      Math.max(1, container.clientWidth) / Math.max(1, container.clientHeight),
      0.1,
      120
    );
    camera.position.set(10.5, 11.5, 14.5);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(10.5, 0.2, 6.5);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.07;
    controls.maxPolarAngle = Math.PI / 2 - 0.06;
    controls.minDistance = 3.5;
    controls.maxDistance = 42;
    controls.update();

    controls.addEventListener('start', () => {
      cameraGoalRef.current.active = false;
    });

    // Warm / cool 3-point studio lighting rig
    const hemi = new THREE.HemisphereLight(0xf1f5f9, 0x9c8c79, 0.85);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xfff4e0, 1.55);
    keyLight.position.set(18, 22, 16);
    keyLight.castShadow = !isSoftwareGl;
    keyLight.shadow.mapSize.set(2048, 2048);
    keyLight.shadow.camera.left = -20;
    keyLight.shadow.camera.right = 20;
    keyLight.shadow.camera.top = 18;
    keyLight.shadow.camera.bottom = -18;
    keyLight.shadow.camera.near = 2;
    keyLight.shadow.camera.far = 65;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0xc8ddf7, 0.65);
    rimLight.position.set(-14, 10, -14);
    scene.add(rimLight);

    const maxAniso = renderer.capabilities.getMaxAnisotropy();
    let themeIsDark = propsRef.current.isDark;
    let boardTex = createBoardTextures(themeIsDark, maxAniso);

    // Studio Workbench Desk surface (sits at y = 0)
    const deskGeo = new THREE.PlaneGeometry(110, 90);
    const deskMat = new THREE.MeshStandardMaterial({
      map: boardTex.deskTex,
      roughness: 0.72,
      metalness: 0.04,
    });
    const desk = new THREE.Mesh(deskGeo, deskMat);
    desk.rotation.x = -Math.PI / 2;
    desk.position.set(10, 0, 7);
    desk.receiveShadow = true;
    scene.add(desk);

    // Raised Prototype PCB / ESD Drafting Board (28m x 18m centered over default workspace)
    const boardW = 28;
    const boardD = 18;
    const boardH = 0.14;
    const boardCenterX = 10.5;
    const boardCenterZ = 6.5;

    const boardGeo = new THREE.BoxGeometry(boardW, boardH, boardD);
    const boardTopMat = new THREE.MeshStandardMaterial({
      map: boardTex.matTex,
      roughness: 0.62,
      metalness: 0.05,
    });
    boardTex.matTex.repeat.set(boardW / 4, boardD / 4);
    const boardEdgeMat = new THREE.MeshStandardMaterial({
      color: themeIsDark ? 0x263240 : 0x99aba7,
      roughness: 0.5,
      metalness: 0.1,
    });
    const board = new THREE.Mesh(boardGeo, [
      boardEdgeMat,
      boardEdgeMat,
      boardTopMat,
      boardEdgeMat,
      boardEdgeMat,
      boardEdgeMat,
    ]);
    board.position.set(boardCenterX, boardH / 2, boardCenterZ);
    board.receiveShadow = true;
    board.castShadow = true;
    scene.add(board);

    const sharedMats = createSharedMaterials(isSoftwareGl);

    // 4 Corner Brass Standoff Screws grounding the board
    const standoffOffsets: Array<[number, number]> = [
      [-boardW / 2 + 0.6, -boardD / 2 + 0.6],
      [boardW / 2 - 0.6, -boardD / 2 + 0.6],
      [-boardW / 2 + 0.6, boardD / 2 - 0.6],
      [boardW / 2 - 0.6, boardD / 2 - 0.6],
    ];
    for (const [ox, oz] of standoffOffsets) {
      const screw = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.2, 6), sharedMats.brass);
      screw.position.set(boardCenterX + ox, boardH + 0.02, boardCenterZ + oz);
      screw.castShadow = true;
      scene.add(screw);
    }

    // Selection & hover ring indicators on board plane
    const selectRingGeo = new THREE.RingGeometry(0.95, 1.12, 32);
    const selectRingMat = new THREE.MeshBasicMaterial({
      color: 0x0284c7,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.9,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
    const selectRing = new THREE.Mesh(selectRingGeo, selectRingMat);
    selectRing.rotation.x = -Math.PI / 2;
    selectRing.position.y = boardH + 0.015;
    selectRing.visible = false;
    scene.add(selectRing);

    const hoverRingMat = new THREE.MeshBasicMaterial({
      color: 0x06b6d4,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.45,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
    const hoverRing = new THREE.Mesh(selectRingGeo, hoverRingMat);
    hoverRing.rotation.x = -Math.PI / 2;
    hoverRing.position.y = boardH + 0.012;
    hoverRing.visible = false;
    scene.add(hoverRing);

    // Pulsing 3D fault beacon rings (for errors & warnings)
    const maxFaultRings = 16;
    const faultRingGeo = new THREE.RingGeometry(1.05, 1.32, 36);
    const faultErrorMat = new THREE.MeshBasicMaterial({
      color: 0xef4444,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.9,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    const faultWarnMat = new THREE.MeshBasicMaterial({
      color: 0xf59e0b,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.85,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    const faultMeshes: THREE.Mesh[] = [];
    for (let i = 0; i < maxFaultRings; i++) {
      const m = new THREE.Mesh(faultRingGeo, faultErrorMat);
      m.rotation.x = -Math.PI / 2;
      m.position.y = boardH + 0.025;
      m.visible = false;
      scene.add(m);
      faultMeshes.push(m);
    }

    // Pooled 3D thermal power dissipation discs
    const maxThermalDiscs = 40;
    const thermalDiscGeo = new THREE.CircleGeometry(1.18, 28);
    const thermalDiscs: Array<{ mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial }> = [];
    for (let i = 0; i < maxThermalDiscs; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0x22c55e,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.35,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -1,
      });
      const mesh = new THREE.Mesh(thermalDiscGeo, mat);
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.y = boardH + 0.011;
      mesh.visible = false;
      scene.add(mesh);
      thermalDiscs.push({ mesh, mat });
    }

    const componentsGroup = new THREE.Group();
    const wiresGroup = new THREE.Group();
    scene.add(componentsGroup);
    scene.add(wiresGroup);

    // Interactive 3D pin markers (visible in Wire mode)
    const maxPinMarkers = 240;
    const pinMarkerGeo = new THREE.SphereGeometry(0.11, 10, 10);
    const pinMarkerMat = new THREE.MeshStandardMaterial({
      color: 0x06b6d4,
      emissive: 0x0891b2,
      emissiveIntensity: 0.65,
      roughness: 0.25,
    });
    const pinMarkers = new THREE.InstancedMesh(pinMarkerGeo, pinMarkerMat, maxPinMarkers);
    pinMarkers.count = 0;
    pinMarkers.frustumCulled = false;
    scene.add(pinMarkers);

    // Live 3D wire preview line
    const previewGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(),
      new THREE.Vector3(),
      new THREE.Vector3(),
    ]);
    const previewMat = new THREE.LineBasicMaterial({ color: 0x06b6d4 });
    const previewLine = new THREE.Line(previewGeo, previewMat);
    previewLine.visible = false;
    scene.add(previewLine);

    let wireStartPt: { x: number; y: number } | null = null;
    const snapToNearestPinOrGrid = (worldX: number, worldZ: number): { x: number; y: number } => {
      const rawX = worldX / GRID_TO_3D;
      const rawY = worldZ / GRID_TO_3D;
      let bestPin: { x: number; y: number } | null = null;
      let bestDist = 26;
      for (const c of propsRef.current.components) {
        for (const p of getComponentPins(c)) {
          const d = Math.hypot(p.x - rawX, p.y - rawY);
          if (d < bestDist) {
            bestDist = d;
            bestPin = { x: p.x, y: p.y };
          }
        }
      }
      if (bestPin) return bestPin;
      return { x: snapToGrid(rawX), y: snapToGrid(rawY) };
    };

    // Instanced animated current flow beads along 3D wires
    const maxBeads = 280;
    const beadGeo = new THREE.SphereGeometry(0.068, 8, 8);
    const beadMat = new THREE.MeshBasicMaterial({ color: 0xfef08a });
    const beadMesh = new THREE.InstancedMesh(beadGeo, beadMat, maxBeads);
    beadMesh.count = 0;
    beadMesh.frustumCulled = false;
    scene.add(beadMesh);

    const compHandles = new Map<string, Component3DHandle>();
    const wireEntries = new Map<string, Wire3DEntry>();
    let wireSig = '';

    const syncComponents = () => {
      const comps = propsRef.current.components;
      const alive = new Set<string>();
      for (const c of comps) {
        alive.add(c.id);
        const existing = compHandles.get(c.id);
        const sig = `${c.type}|${c.value}|${c.color ?? ''}|${c.isBlown ? 1 : 0}`;
        if (!existing || existing.signature !== sig) {
          if (existing) {
            componentsGroup.remove(existing.group);
            existing.dispose();
          }
          const handle = buildComponent3D(c, sharedMats);
          componentsGroup.add(handle.group);
          compHandles.set(c.id, handle);
        } else {
          existing.group.position.set(c.x * GRID_TO_3D, boardH, c.y * GRID_TO_3D);
          existing.group.rotation.y = (-c.rotation * Math.PI) / 180;
        }
      }
      for (const [id, h] of compHandles.entries()) {
        if (!alive.has(id)) {
          componentsGroup.remove(h.group);
          h.dispose();
          compHandles.delete(id);
        }
      }
    };

    const syncWires = () => {
      const ws = propsRef.current.wires;
      const nextSig = ws.map((w) => `${w.id}:${w.x1},${w.y1}-${w.x2},${w.y2}`).join('|');
      if (nextSig === wireSig) return;
      wireSig = nextSig;

      for (const entry of wireEntries.values()) {
        wiresGroup.remove(entry.mesh);
        entry.geo.dispose();
        entry.mat.dispose();
      }
      wireEntries.clear();

      ws.forEach((w, idx) => {
        const x1 = w.x1 * GRID_TO_3D;
        const z1 = w.y1 * GRID_TO_3D;
        const x2 = w.x2 * GRID_TO_3D;
        const z2 = w.y2 * GRID_TO_3D;
        const dist = Math.hypot(x2 - x1, z2 - z1);
        const lift = 0.24 + Math.min(0.42, dist * 0.05) + (idx % 3) * 0.025;
        const curve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(x1, boardH + 0.01, z1),
          new THREE.Vector3(x1, boardH + lift * 0.72, z1),
          new THREE.Vector3((x1 + x2) / 2, boardH + lift, (z1 + z2) / 2),
          new THREE.Vector3(x2, boardH + lift * 0.72, z2),
          new THREE.Vector3(x2, boardH + 0.01, z2),
        ]);
        const geo = new THREE.TubeGeometry(curve, 18, 0.052, 8, false);
        const mat = new THREE.MeshStandardMaterial({
          color: 0x334155,
          roughness: 0.42,
          metalness: 0.08,
        });
        const mesh = new THREE.Mesh(geo, mat);
        mesh.castShadow = true;
        wiresGroup.add(mesh);
        wireEntries.set(w.id, { mesh, curve, mat, geo });
      });
    };

    const syncTheme = () => {
      if (propsRef.current.isDark === themeIsDark) return;
      themeIsDark = propsRef.current.isDark;
      const bg = themeIsDark ? 0x0e131b : 0xe9edf2;
      (scene.background as THREE.Color).setHex(bg);
      (scene.fog as THREE.Fog).color.setHex(bg);
      boardTex.deskTex.dispose();
      boardTex.matTex.dispose();
      boardTex = createBoardTextures(themeIsDark, maxAniso);
      boardTex.matTex.repeat.set(boardW / 4, boardD / 4);
      deskMat.map = boardTex.deskTex;
      deskMat.needsUpdate = true;
      boardTopMat.map = boardTex.matTex;
      boardTopMat.needsUpdate = true;
      boardEdgeMat.color.setHex(themeIsDark ? 0x263240 : 0x99aba7);
    };

    // Raycasting setup
    const raycaster = new THREE.Raycaster();
    raycaster.layers.set(1);
    const boardRaycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    const boardPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -boardH);
    let pointerDownPos = { x: 0, y: 0 };
    let lastMoveTs = 0;

    const getHitComponent = (clientX: number, clientY: number): string | null => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const boxes: THREE.Object3D[] = [];
      for (const h of compHandles.values()) boxes.push(h.hitBox);
      const hits = raycaster.intersectObjects(boxes, false);
      if (hits.length > 0) {
        return (hits[0].object.userData.componentId as string) ?? null;
      }
      return null;
    };

    const onPointerDown = (e: PointerEvent) => {
      pointerDownPos = { x: e.clientX, y: e.clientY };
    };

    const onPointerMove = (e: PointerEvent) => {
      const now = performance.now();
      if (now - lastMoveTs < 40) return;
      lastMoveTs = now;

      if (propsRef.current.toolMode === 'wire') {
        hoverRing.visible = false;
        renderer.domElement.style.cursor = 'crosshair';
        if (wireStartPt) {
          const rect = renderer.domElement.getBoundingClientRect();
          pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
          pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
          boardRaycaster.setFromCamera(pointer, camera);
          const hit = boardRaycaster.ray.intersectPlane(boardPlane, _vec3A);
          if (hit) {
            const endPt = snapToNearestPinOrGrid(hit.x, hit.z);
            const posAttr = previewGeo.getAttribute('position') as THREE.BufferAttribute;
            posAttr.setXYZ(0, wireStartPt.x * GRID_TO_3D, boardH + 0.34, wireStartPt.y * GRID_TO_3D);
            posAttr.setXYZ(1, endPt.x * GRID_TO_3D, boardH + 0.34, wireStartPt.y * GRID_TO_3D);
            posAttr.setXYZ(2, endPt.x * GRID_TO_3D, boardH + 0.34, endPt.y * GRID_TO_3D);
            posAttr.needsUpdate = true;
            previewLine.visible = true;
          }
        } else {
          previewLine.visible = false;
        }
        return;
      }
      previewLine.visible = false;

      const cid = getHitComponent(e.clientX, e.clientY);
      if (cid) {
        const comp = propsRef.current.components.find((c) => c.id === cid);
        if (comp) {
          hoverRing.position.set(comp.x * GRID_TO_3D, boardH + 0.014, comp.y * GRID_TO_3D);
          hoverRing.visible = true;
          setHoveredId(comp.id);
          renderer.domElement.style.cursor =
            propsRef.current.toolMode === 'delete' ? 'not-allowed' : 'pointer';
          return;
        }
      }
      hoverRing.visible = false;
      setHoveredId(null);
      renderer.domElement.style.cursor =
        propsRef.current.toolMode === 'place' ? 'crosshair' : 'grab';
    };

    const onPointerUp = (e: PointerEvent) => {
      const dist = Math.hypot(e.clientX - pointerDownPos.x, e.clientY - pointerDownPos.y);
      if (dist > 6) return; // user was orbiting, not clicking

      const { toolMode: mode, placingType: pType, placingRotation: pRot } = propsRef.current;
      if (mode === 'wire') {
        const rect = renderer.domElement.getBoundingClientRect();
        pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
        pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
        boardRaycaster.setFromCamera(pointer, camera);
        const hit = boardRaycaster.ray.intersectPlane(boardPlane, _vec3A);
        if (hit) {
          const snapped = snapToNearestPinOrGrid(hit.x, hit.z);
          if (!wireStartPt) {
            wireStartPt = snapped;
            setWiringFrom(snapped);
          } else {
            const newWires: Wire[] = [];
            if (wireStartPt.x !== snapped.x) {
              newWires.push({
                id: createWireId(),
                x1: wireStartPt.x,
                y1: wireStartPt.y,
                x2: snapped.x,
                y2: wireStartPt.y,
              });
            }
            if (wireStartPt.y !== snapped.y) {
              newWires.push({
                id: createWireId(),
                x1: snapped.x,
                y1: wireStartPt.y,
                x2: snapped.x,
                y2: snapped.y,
              });
            }
            if (newWires.length > 0) {
              propsRef.current.onAddWires(newWires);
            }
            wireStartPt = null;
            setWiringFrom(null);
            previewLine.visible = false;
          }
        }
        return;
      }

      if (mode === 'place' && pType) {
        const rect = renderer.domElement.getBoundingClientRect();
        pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
        pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
        boardRaycaster.setFromCamera(pointer, camera);
        const hit = boardRaycaster.ray.intersectPlane(boardPlane, _vec3A);
        if (hit) {
          const sx = snapToGrid(hit.x / GRID_TO_3D);
          const sy = snapToGrid(hit.z / GRID_TO_3D);
          propsRef.current.onPlaceComponent(pType, sx, sy, pRot);
        }
        return;
      }

      const cid = getHitComponent(e.clientX, e.clientY);
      if (cid) {
        if (mode === 'delete') {
          propsRef.current.onDeleteElement('component', cid);
          return;
        }
        propsRef.current.onSelect('component', cid);
        const comp = propsRef.current.components.find((c) => c.id === cid);
        if (comp) {
          if (
            comp.type === 'switch' ||
            comp.type === 'spdt' ||
            comp.type === 'dpst' ||
            comp.type === 'button' ||
            comp.type === 'logic_in'
          ) {
            propsRef.current.onToggleSwitch(cid);
          } else if ((comp.type === 'fuse' || comp.type === 'mcb') && comp.isBlown) {
            propsRef.current.onResetFuse(cid);
          }
        }
      } else {
        propsRef.current.onSelect(null, null);
      }
    };

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointermove', onPointerMove);
    renderer.domElement.addEventListener('pointerup', onPointerUp);

    const onResize = () => {
      if (!container) return;
      const w = Math.max(1, container.clientWidth);
      const h = Math.max(1, container.clientHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    const ro = new ResizeObserver(onResize);
    ro.observe(container);

    // Pre-warm shaders once on GPU
    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    let frameId = 0;
    let disposed = false;
    let lastNow = performance.now();
    let flowPhase = 0;

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) return;
        const st = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (st === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    const tick = () => {
      if (disposed) return;
      const now = performance.now();
      const dt = Math.min(0.05, Math.max(0.001, (now - lastNow) / 1000));
      lastNow = now;

      syncTheme();
      syncComponents();
      syncWires();

      // Show glowing cyan pin markers while in Wire mode
      if (propsRef.current.toolMode === 'wire') {
        let pIdx = 0;
        for (const c of propsRef.current.components) {
          for (const p of getComponentPins(c)) {
            if (pIdx >= maxPinMarkers) break;
            _dummy.position.set(p.x * GRID_TO_3D, boardH + 0.14, p.y * GRID_TO_3D);
            _dummy.scale.setScalar(
              wireStartPt && wireStartPt.x === p.x && wireStartPt.y === p.y ? 1.45 : 1
            );
            _dummy.updateMatrix();
            pinMarkers.setMatrixAt(pIdx++, _dummy.matrix);
          }
        }
        pinMarkers.count = pIdx;
        pinMarkers.instanceMatrix.needsUpdate = true;
      } else {
        pinMarkers.count = 0;
        if (wireStartPt) {
          wireStartPt = null;
          setWiringFrom(null);
          previewLine.visible = false;
        }
      }

      // Update camera transition damping
      if (cameraGoalRef.current.active) {
        camera.position.x = THREE.MathUtils.damp(camera.position.x, cameraGoalRef.current.pos.x, 7, dt);
        camera.position.y = THREE.MathUtils.damp(camera.position.y, cameraGoalRef.current.pos.y, 7, dt);
        camera.position.z = THREE.MathUtils.damp(camera.position.z, cameraGoalRef.current.pos.z, 7, dt);
        controls.target.x = THREE.MathUtils.damp(controls.target.x, cameraGoalRef.current.target.x, 7, dt);
        controls.target.y = THREE.MathUtils.damp(controls.target.y, cameraGoalRef.current.target.y, 7, dt);
        controls.target.z = THREE.MathUtils.damp(controls.target.z, cameraGoalRef.current.target.z, 7, dt);
        if (camera.position.distanceTo(cameraGoalRef.current.pos) < 0.05) {
          cameraGoalRef.current.active = false;
        }
      }
      controls.update();

      const snap = propsRef.current.snapshot;
      // Update dynamic component meshes (LED glow, lamp heat, motor spin, meters, switches, hex)
      for (const c of propsRef.current.components) {
        const h = compHandles.get(c.id);
        if (h) h.updateDynamic(c, snap?.components[c.id], propsRef.current.isRunning ? dt : 0);
      }

      // Selection ring placement
      const selId = propsRef.current.selectedId;
      if (selId) {
        const selComp = propsRef.current.components.find((c) => c.id === selId);
        if (selComp) {
          selectRing.position.set(selComp.x * GRID_TO_3D, boardH + 0.018, selComp.y * GRID_TO_3D);
          selectRing.visible = true;
        } else {
          selectRing.visible = false;
        }
      } else {
        selectRing.visible = false;
      }

      // Pulsing 3D fault halo rings over every faulty component
      const faultPulse = 0.5 + 0.5 * Math.sin(now * 0.008);
      const activeFaults = new Map<string, 'error' | 'warning'>();
      if (snap) {
        for (const f of snap.faults) {
          if (!f.componentId || f.severity === 'info') continue;
          const prev = activeFaults.get(f.componentId);
          if (!prev || f.severity === 'error') activeFaults.set(f.componentId, f.severity);
        }
      }
      let fIdx = 0;
      for (const [compId, sev] of activeFaults.entries()) {
        if (fIdx >= maxFaultRings) break;
        const fc = propsRef.current.components.find((c) => c.id === compId);
        if (!fc) continue;
        const m = faultMeshes[fIdx++];
        m.material = sev === 'error' ? faultErrorMat : faultWarnMat;
        m.position.set(fc.x * GRID_TO_3D, boardH + 0.025, fc.y * GRID_TO_3D);
        m.scale.setScalar(1 + faultPulse * 0.24);
        m.visible = true;
      }
      faultErrorMat.opacity = 0.45 + 0.5 * faultPulse;
      faultWarnMat.opacity = 0.45 + 0.45 * faultPulse;
      for (let i = fIdx; i < maxFaultRings; i++) faultMeshes[i].visible = false;

      // Update 3D thermal heatmap discs
      let tIdx = 0;
      if (propsRef.current.showThermal && snap) {
        for (const c of propsRef.current.components) {
          if (c.type === 'ground' || tIdx >= maxThermalDiscs) continue;
          const r = snap.components[c.id];
          if (!r) continue;
          const th = getThermalInfo(c.type, r.power);
          const slot = thermalDiscs[tIdx++];
          slot.mat.color.setHex(th.hex);
          slot.mat.opacity = Math.min(0.68, 0.2 + th.ratio * 0.36);
          const s = 0.9 + Math.min(0.85, th.ratio * 0.55) + (th.ratio > 0.9 ? faultPulse * 0.14 : 0);
          slot.mesh.position.set(c.x * GRID_TO_3D, boardH + 0.011, c.y * GRID_TO_3D);
          slot.mesh.scale.setScalar(s);
          slot.mesh.visible = true;
        }
      }
      for (let i = tIdx; i < maxThermalDiscs; i++) thermalDiscs[i].mesh.visible = false;

      // Color 3D wires by live voltage & animate current beads
      if (propsRef.current.isRunning) {
        flowPhase = (flowPhase + dt * 0.9) % 1;
      }
      let beadCount = 0;
      const showFlow = propsRef.current.currentFlow !== 'off';
      const flowDir = propsRef.current.currentFlow === 'electron' ? -1 : 1;

      for (const w of propsRef.current.wires) {
        const entry = wireEntries.get(w.id);
        if (!entry) continue;
        const v = snap?.nodeVoltages[pointKey(w.x1, w.y1)] ?? 0;
        const hex = propsRef.current.showVoltageColors
          ? voltageToHex(v, themeIsDark)
          : themeIsDark
          ? 0x64748b
          : 0x334155;
        _colorTmp.setHex(hex);
        entry.mat.color.copy(_colorTmp);

        const curr = snap?.wireCurrents[w.id] ?? 0;
        if (showFlow && Math.abs(curr) > 0.002 && beadCount < maxBeads) {
          const speed = Math.min(3.0, Math.max(0.35, Math.abs(curr) * 14));
          const sign = curr >= 0 ? flowDir : -flowDir;
          const nBeads = Math.min(4, maxBeads - beadCount);
          for (let b = 0; b < nBeads; b++) {
            const rawT = (flowPhase * speed * sign + b / nBeads) % 1;
            const t = rawT < 0 ? rawT + 1 : rawT;
            entry.curve.getPointAt(t, _vec3B);
            _dummy.position.copy(_vec3B);
            _dummy.scale.setScalar(1);
            _dummy.updateMatrix();
            beadMesh.setMatrixAt(beadCount++, _dummy.matrix);
          }
        }
      }
      beadMesh.count = beadCount;
      beadMesh.instanceMatrix.needsUpdate = true;

      renderer.render(scene, camera);

      if (isSoftwareGl) afterDraw(tick);
      else frameId = requestAnimationFrame(tick);
    };

    frameId = requestAnimationFrame(tick);

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      ro.disconnect();
      controls.dispose();
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      for (const h of compHandles.values()) h.dispose();
      compHandles.clear();
      for (const e of wireEntries.values()) {
        e.geo.dispose();
        e.mat.dispose();
      }
      wireEntries.clear();
      sharedMats.dispose();
      boardTex.deskTex.dispose();
      boardTex.matTex.dispose();
      envTex.dispose();
      deskGeo.dispose();
      deskMat.dispose();
      boardGeo.dispose();
      boardTopMat.dispose();
      boardEdgeMat.dispose();
      selectRingGeo.dispose();
      selectRingMat.dispose();
      hoverRingMat.dispose();
      faultRingGeo.dispose();
      faultErrorMat.dispose();
      faultWarnMat.dispose();
      thermalDiscGeo.dispose();
      for (const td of thermalDiscs) td.mat.dispose();
      beadGeo.dispose();
      beadMat.dispose();
      pinMarkerGeo.dispose();
      pinMarkerMat.dispose();
      previewGeo.dispose();
      previewMat.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  return (
    <div className="relative h-full w-full overflow-hidden touch-none">
      {/* Isolated WebGL mount container */}
      <div ref={mountRef} className="h-full w-full touch-none" />

      {/* Smart top-left live probe readout badge when hovering or wiring */}
      {(() => {
        if (toolMode === 'wire') {
          return (
            <div className="pointer-events-none absolute top-3 left-3 max-w-[calc(100vw-1.5rem)] rounded-md border border-slate-300 bg-white/95 px-2.5 py-1 font-mono text-[11px] font-semibold text-slate-800 shadow-xs sm:text-xs dark:border-slate-700 dark:bg-slate-900/95 dark:text-slate-100">
              {wiringFrom ? 'Tap destination pin to finish wire' : 'Wire mode: tap any glowing cyan pin'}
            </div>
          );
        }
        if (!hoveredId) return null;
        const hc = components.find((c) => c.id === hoveredId);
        if (!hc) return null;
        const hr = snapshot?.components[hoveredId];
        const th = hr && hc.type !== 'ground' ? getThermalInfo(hc.type, hr.power) : null;
        return (
          <div className="pointer-events-none absolute top-3 left-3 flex max-w-[calc(100vw-1.5rem)] flex-wrap items-center gap-2 rounded-md border border-slate-300 bg-white/95 px-2.5 py-1 font-mono text-[11px] shadow-xs dark:border-slate-700 dark:bg-slate-900/95">
            <span className="font-semibold text-slate-900 dark:text-slate-100">{hc.label}</span>
            {hr && hc.type !== 'ground' && (
              <>
                <span className="text-amber-600 dark:text-amber-400">{formatVoltage(hr.voltage)}</span>
                <span className="text-cyan-700 dark:text-cyan-400">{formatCurrent(hr.current)}</span>
                <span className="text-slate-600 dark:text-slate-300">{formatPower(Math.abs(hr.power))}</span>
                {showThermal && th && <span style={{ color: th.css }}>~{th.estTempC}°C</span>}
                {hr.warning && <span className="font-sans font-semibold text-rose-600 dark:text-rose-400">· Fault</span>}
              </>
            )}
          </div>
        );
      })()}

      {showThermal && (
        <div className="pointer-events-none absolute bottom-14 left-3 flex items-center gap-1.5 rounded-md border border-slate-300 bg-white/95 px-2 py-1 font-mono text-[10px] text-slate-700 shadow-xs sm:bottom-3 dark:border-slate-700 dark:bg-slate-900/95 dark:text-slate-300">
          <span>25°C</span>
          <span className="h-2 w-14 rounded-full bg-gradient-to-r from-sky-400 via-emerald-500 via-amber-500 to-rose-500" />
          <span>120°C+</span>
        </div>
      )}

      {/* Clickable top-right fault locator pill when faults exist */}
      {(() => {
        const locatedFaults = (snapshot?.faults ?? []).filter(
          (f) => f.componentId && (f.severity === 'error' || f.severity === 'warning')
        );
        if (locatedFaults.length === 0) return null;
        const first = locatedFaults[0];
        const comp = components.find((c) => c.id === first.componentId);
        const isErr = locatedFaults.some((f) => f.severity === 'error');
        return (
          <button
            type="button"
            onClick={() => {
              if (!first.componentId) return;
              onSelect('component', first.componentId);
              if (comp) {
                const tx = comp.x * GRID_TO_3D;
                const tz = comp.y * GRID_TO_3D;
                cameraGoalRef.current.target.set(tx, 0.35, tz);
                cameraGoalRef.current.pos.set(tx, 4.6, tz + 6.2);
                cameraGoalRef.current.active = true;
              }
            }}
            className={`absolute top-3 right-3 max-w-[58vw] truncate rounded-md border px-2.5 py-1 text-[11px] font-semibold shadow-xs transition-colors ${
              isErr
                ? 'border-rose-500/50 bg-rose-50 text-rose-700 hover:bg-rose-100 dark:bg-rose-950/90 dark:text-rose-200'
                : 'border-amber-500/50 bg-amber-50 text-amber-800 hover:bg-amber-100 dark:bg-amber-950/90 dark:text-amber-200'
            }`}
          >
            {isErr ? 'Fault at ' : 'Warning at '}
            {comp?.label ?? 'part'}
            {locatedFaults.length > 1 ? ` (+${locatedFaults.length - 1})` : ''} · Locate
          </button>
        );
      })()}

      {/* Collapsible Unified Bottom-Center Camera Dock (no backdrop-blur over WebGL) */}
      <div className="absolute bottom-2.5 left-1/2 flex max-w-[calc(100%-1rem)] -translate-x-1/2 flex-col items-center gap-0.5 sm:bottom-3 sm:gap-1">
        <button
          type="button"
          onClick={() => setDockOpen((v) => !v)}
          className="inline-flex items-center gap-1 rounded-t-md border border-b-0 border-slate-300 bg-white/95 px-2.5 py-0.5 text-[10px] font-medium text-slate-600 shadow-xs hover:text-slate-900 dark:border-slate-700 dark:bg-slate-900/95 dark:text-slate-300"
        >
          {dockOpen ? <ChevronDown className="h-3 w-3" /> : <ChevronUp className="h-3 w-3" />}
          {dockOpen ? 'Hide Controls' : 'Camera'}
        </button>
        {dockOpen && (
          <div className="no-scrollbar flex max-w-full items-center gap-1 overflow-x-auto rounded-lg border border-slate-300 bg-white/95 px-2 py-1 shadow-sm sm:gap-1.5 sm:px-2.5 sm:py-1.5 dark:border-slate-700 dark:bg-slate-900/95">
            {(
              [
                ['iso', '3D Iso'],
                ['top', 'Top'],
                ['front', 'Front'],
                ['fit', 'Fit'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => applyCameraPreset(key)}
                className="rounded px-2.5 py-1.5 text-[11px] font-medium text-slate-700 transition-colors hover:bg-slate-100 hover:text-cyan-700 sm:py-1 dark:text-slate-200 dark:hover:bg-slate-800 dark:hover:text-cyan-300 whitespace-nowrap"
              >
                {label}
              </button>
            ))}
            <span className="mx-0.5 hidden h-4 w-px bg-slate-300 md:inline-block dark:bg-slate-700" />
            <span className="hidden text-[10px] text-slate-500 whitespace-nowrap md:inline dark:text-slate-400">
              Drag to orbit · Scroll to zoom · Click switch to flip
            </span>
          </div>
        )}
      </div>
    </div>
  );
}
