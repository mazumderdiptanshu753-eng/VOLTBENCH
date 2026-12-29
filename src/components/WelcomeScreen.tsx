import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowRight, Cpu } from 'lucide-react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { RectAreaLightUniformsLib } from 'three/examples/jsm/lights/RectAreaLightUniformsLib.js';

interface WelcomeScreenProps {
  isDark: boolean;
  onDone: () => void;
}

// Reusable module-scope objects (zero GC inside animation loop)
const _dummy = new THREE.Object3D();
const _tmpPos = new THREE.Vector3();
const _tmpNext = new THREE.Vector3();
const _tmpDir = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);

function createCircuitBaseTexture(isDark: boolean): THREE.CanvasTexture {
  const size = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  // Matte architectural circuit substrate
  ctx.fillStyle = isDark ? '#0c1824' : '#e6ece9';
  ctx.fillRect(0, 0, size, size);

  // Fine engineering drafting grid
  ctx.strokeStyle = isDark ? 'rgba(56, 189, 248, 0.06)' : 'rgba(15, 23, 42, 0.055)';
  ctx.lineWidth = 1;
  for (let i = 0; i <= size; i += 32) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, size);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, i);
    ctx.lineTo(size, i);
    ctx.stroke();
  }

  // Subtle etched background ground-plane pours & faint schematic traces
  ctx.strokeStyle = isDark ? 'rgba(148, 163, 184, 0.14)' : 'rgba(15, 118, 110, 0.14)';
  ctx.lineWidth = 3;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const bgTraces: Array<Array<[number, number]>> = [
    [[48, 140], [180, 140], [230, 190], [340, 190]],
    [[48, 162], [170, 162], [220, 212], [340, 212]],
    [[976, 180], [830, 180], [770, 240], [680, 240]],
    [[976, 206], [820, 206], [760, 266], [680, 266]],
    [[64, 830], [220, 830], [290, 760], [410, 760]],
    [[960, 820], [800, 820], [740, 760], [630, 760]],
    [[512, 48], [512, 180], [472, 220], [472, 310]],
    [[538, 48], [538, 170], [498, 210], [498, 310]],
    [[512, 976], [512, 820], [560, 772], [560, 680]],
    [[120, 512], [270, 512]],
    [[754, 512], [904, 512]],
  ];
  for (const path of bgTraces) {
    ctx.beginPath();
    ctx.moveTo(path[0][0], path[0][1]);
    for (let i = 1; i < path.length; i++) ctx.lineTo(path[i][0], path[i][1]);
    ctx.stroke();
  }

  // Subtle component silkscreen outlines
  ctx.strokeStyle = isDark ? 'rgba(226, 232, 240, 0.25)' : 'rgba(30, 41, 59, 0.22)';
  ctx.lineWidth = 2.5;
  ctx.strokeRect(412, 412, 200, 200); // U1

  ctx.fillStyle = isDark ? 'rgba(226, 232, 240, 0.45)' : 'rgba(30, 41, 59, 0.45)';
  ctx.font = '600 18px "IBM Plex Mono", monospace';
  ctx.fillText('U1 · MCU', 416, 398);
  ctx.fillText('U2', 176, 294);
  ctx.fillText('U3', 790, 696);
  ctx.fillText('R1', 274, 486);
  ctx.fillText('R2', 694, 486);
  ctx.fillText('C1', 796, 296);
  ctx.fillText('Y1', 316, 704);
  ctx.fillText('VOLTBENCH CIRCUIT', 60, 964);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function WelcomeScreen({ isDark, onDone }: WelcomeScreenProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const doneCalledRef = useRef(false);
  const [fading, setFading] = useState(false);
  const [webglFailed, setWebglFailed] = useState(false);

  const handleStart = useCallback(() => {
    if (doneCalledRef.current) return;
    doneCalledRef.current = true;
    setFading(true);
    window.setTimeout(onDone, 300);
  }, [onDone]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        handleStart();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleStart]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const prefersReduced =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let renderer: THREE.WebGLRenderer;
    let isSoftwareGl = false;
    try {
      const probeCanvas = document.createElement('canvas');
      const probeGl = probeCanvas.getContext('webgl2');
      isSoftwareGl = !probeGl;
      if (probeGl) {
        const ext = probeGl.getExtension('WEBGL_debug_renderer_info');
        const param = ext ? ext.UNMASKED_RENDERER_WEBGL : probeGl.RENDERER;
        const gpu = String(probeGl.getParameter(param));
        probeGl.getExtension('WEBGL_lose_context')?.loseContext();
        isSoftwareGl = /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
      }
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        alpha: true,
        powerPreference: 'high-performance',
      });
      renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
      renderer.shadowMap.enabled = !isSoftwareGl;
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    } catch {
      setWebglFailed(true);
      return;
    }

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = isDark ? 1.15 : 1.06;

    const initW = Math.max(1, container.clientWidth);
    const initH = Math.max(1, container.clientHeight);
    renderer.setSize(initW, initH);
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    container.appendChild(renderer.domElement);

    const onContextLost = (e: Event) => {
      e.preventDefault();
      setWebglFailed(true);
    };
    const onContextRestored = () => {
      setWebglFailed(false);
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', onContextRestored);

    const scene = new THREE.Scene();

    // Procedural studio reflections for copper, gold, silver & epoxy
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    pmrem.dispose();

    const camera = new THREE.PerspectiveCamera(34, initW / initH, 0.1, 90);

    // Three-point warm/cool studio lighting
    const hemi = new THREE.HemisphereLight(
      isDark ? 0xdbeafe : 0xffffff,
      isDark ? 0x0b1120 : 0xcbd5e1,
      isDark ? 0.95 : 1.25
    );
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xfff5e4, isDark ? 2.0 : 2.1);
    keyLight.position.set(6, 11, 7);
    if (!isSoftwareGl) {
      keyLight.castShadow = true;
      keyLight.shadow.mapSize.set(1024, 1024);
      keyLight.shadow.camera.near = 1;
      keyLight.shadow.camera.far = 30;
      keyLight.shadow.camera.left = -6;
      keyLight.shadow.camera.right = 6;
      keyLight.shadow.camera.top = 6;
      keyLight.shadow.camera.bottom = -6;
      keyLight.shadow.bias = -0.0005;
      keyLight.shadow.normalBias = 0.02;
    }
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x38bdf8, isDark ? 1.55 : 0.9);
    rimLight.position.set(-7, 5, -6);
    scene.add(rimLight);

    if (!isSoftwareGl) {
      RectAreaLightUniformsLib.init();
      const softbox = new THREE.RectAreaLight(0xffffff, 1.9, 8, 4);
      softbox.position.set(0, 7, -4.5);
      softbox.lookAt(0, 0, 0);
      scene.add(softbox);
    }

    const disposables: Array<{ dispose: () => void }> = [];
    const track = <T extends { dispose: () => void }>(obj: T): T => {
      disposables.push(obj);
      return obj;
    };

    const maxAniso = renderer.capabilities.getMaxAnisotropy();

    // Shared PBR material palette
    const goldMat = track(
      new THREE.MeshStandardMaterial({
        color: 0xd9a64a,
        roughness: 0.24,
        metalness: 0.9,
      })
    );
    const copperMat = track(
      new THREE.MeshStandardMaterial({
        color: 0xd27946,
        roughness: 0.26,
        metalness: 0.88,
      })
    );
    const silverMat = track(
      new THREE.MeshStandardMaterial({
        color: 0xdce3ec,
        roughness: 0.22,
        metalness: 0.92,
      })
    );
    const icBodyMat = track(
      new THREE.MeshStandardMaterial({
        color: 0x1a2230,
        roughness: 0.42,
        metalness: 0.14,
      })
    );
    const traceMatCyan = track(
      new THREE.MeshStandardMaterial({
        color: isDark ? 0x0ea5e9 : 0x0284c7,
        emissive: isDark ? 0x0284c7 : 0x0369a1,
        emissiveIntensity: isDark ? 0.45 : 0.16,
        roughness: 0.28,
        metalness: 0.65,
      })
    );
    const traceMatGold = track(
      new THREE.MeshStandardMaterial({
        color: 0xcfa050,
        roughness: 0.26,
        metalness: 0.88,
      })
    );
    const traceMatAmber = track(
      new THREE.MeshStandardMaterial({
        color: isDark ? 0xf59e0b : 0xd97706,
        emissive: isDark ? 0xd97706 : 0xb45309,
        emissiveIntensity: isDark ? 0.35 : 0.12,
        roughness: 0.3,
        metalness: 0.6,
      })
    );

    const world = new THREE.Group();
    scene.add(world);

    // ─── 1. Wide Architectural Circuit Board Plane ───
    const boardTex = track(createCircuitBaseTexture(isDark));
    boardTex.anisotropy = maxAniso;
    const boardTopMat = track(
      new THREE.MeshStandardMaterial({
        map: boardTex,
        roughness: isDark ? 0.54 : 0.62,
        metalness: isDark ? 0.22 : 0.08,
      })
    );
    const boardEdgeMat = track(
      new THREE.MeshStandardMaterial({
        color: isDark ? 0x08101a : 0xc4cfc9,
        roughness: 0.68,
        metalness: 0.15,
      })
    );
    const board = new THREE.Mesh(track(new THREE.BoxGeometry(8.8, 0.18, 8.8)), [
      boardEdgeMat,
      boardEdgeMat,
      boardTopMat,
      boardEdgeMat,
      boardEdgeMat,
      boardEdgeMat,
    ]);
    board.position.y = -0.09;
    board.receiveShadow = true;
    board.castShadow = true;
    world.add(board);

    // Subtle brass framing corner standoffs
    const standoffGeo = track(new THREE.CylinderGeometry(0.14, 0.16, 0.42, 6));
    const boardCorners: Array<[number, number]> = [
      [-4.05, -4.05],
      [4.05, -4.05],
      [-4.05, 4.05],
      [4.05, 4.05],
    ];
    for (const [cx, cz] of boardCorners) {
      const s = new THREE.Mesh(standoffGeo, goldMat);
      s.position.set(cx, -0.36, cz);
      world.add(s);
    }

    // ─── 2. Real Raised 3D Circuit Traces (45° & 90° Bus Routing) ───
    interface TraceDef {
      pts: Array<[number, number]>;
      mat: THREE.MeshStandardMaterial;
      radius: number;
      pulseColor: number;
      speed: number;
    }

    const traceDefs: TraceDef[] = [
      // Main power & signal bus from left header → U1 → right LEDs
      {
        pts: [[-3.8, -0.4], [-2.2, -0.4], [-1.75, -0.4], [-1.05, -0.4]],
        mat: traceMatGold,
        radius: 0.042,
        pulseColor: 0xfbbf24,
        speed: 0.45,
      },
      {
        pts: [[-3.8, 0.0], [-2.2, 0.0], [-1.05, 0.0]],
        mat: traceMatCyan,
        radius: 0.036,
        pulseColor: 0x38bdf8,
        speed: 0.56,
      },
      {
        pts: [[-3.8, 0.4], [-2.2, 0.4], [-1.05, 0.4]],
        mat: traceMatCyan,
        radius: 0.036,
        pulseColor: 0x22d3ee,
        speed: 0.5,
      },
      // U1 north → U2 logic block → LED 1 (Cyan)
      {
        pts: [[-0.4, -1.05], [-0.4, -1.95], [-1.2, -2.55], [-2.3, -2.55], [-2.3, -1.85]],
        mat: traceMatCyan,
        radius: 0.034,
        pulseColor: 0x38bdf8,
        speed: 0.42,
      },
      {
        pts: [[0.0, -1.05], [0.0, -2.4], [0.85, -3.1], [2.4, -3.1]],
        mat: traceMatGold,
        radius: 0.034,
        pulseColor: 0xfbbf24,
        speed: 0.38,
      },
      {
        pts: [[0.4, -1.05], [0.4, -1.8], [1.35, -2.5], [2.5, -2.5], [2.5, -1.65]],
        mat: traceMatAmber,
        radius: 0.034,
        pulseColor: 0xf59e0b,
        speed: 0.48,
      },
      // U1 east → R2 resistor → LED 2 (Amber) & LED 3 (Emerald)
      {
        pts: [[1.05, -0.35], [2.0, -0.35], [2.55, -0.35], [3.35, -0.35]],
        mat: traceMatAmber,
        radius: 0.038,
        pulseColor: 0xfbbf24,
        speed: 0.52,
      },
      {
        pts: [[1.05, 0.0], [2.05, 0.0], [2.65, 0.55], [3.45, 0.55]],
        mat: traceMatCyan,
        radius: 0.034,
        pulseColor: 0x34d399,
        speed: 0.46,
      },
      {
        pts: [[1.05, 0.4], [1.85, 0.4], [2.35, 0.95], [2.35, 2.05]],
        mat: traceMatCyan,
        radius: 0.034,
        pulseColor: 0x38bdf8,
        speed: 0.44,
      },
      // U1 south → Crystal Y1 & U3 IC → LED 4 (Sky)
      {
        pts: [[-0.4, 1.05], [-0.4, 1.85], [-1.1, 2.55], [-2.1, 2.55]],
        mat: traceMatCyan,
        radius: 0.034,
        pulseColor: 0x38bdf8,
        speed: 0.54,
      },
      {
        pts: [[0.0, 1.05], [0.0, 2.15], [0.7, 2.85], [2.1, 2.85]],
        mat: traceMatGold,
        radius: 0.036,
        pulseColor: 0xfbbf24,
        speed: 0.4,
      },
      {
        pts: [[0.4, 1.05], [0.4, 1.75], [1.2, 2.25], [2.35, 2.25], [3.15, 2.25]],
        mat: traceMatCyan,
        radius: 0.034,
        pulseColor: 0x22d3ee,
        speed: 0.47,
      },
      // Outer power bus rail connecting corners cleanly
      {
        pts: [[-3.3, -3.3], [3.3, -3.3], [3.3, 3.3], [-3.3, 3.3], [-3.3, -3.3]],
        mat: traceMatGold,
        radius: 0.024,
        pulseColor: 0xfbbf24,
        speed: 0.22,
      },
    ];

    const traceCurves: Array<{ curve: THREE.CatmullRomCurve3; speed: number; color: number }> = [];
    const viaPositions: Array<[number, number]> = [];

    traceDefs.forEach((def) => {
      const vecs = def.pts.map(([x, z]) => new THREE.Vector3(x, 0.022, z));
      // Build sharp-yet-smooth mitered PCB line segments
      const path = new THREE.CurvePath<THREE.Vector3>();
      for (let i = 0; i < vecs.length - 1; i++) {
        path.add(new THREE.LineCurve3(vecs[i], vecs[i + 1]));
        if (i > 0 && i < vecs.length - 1) {
          viaPositions.push([def.pts[i][0], def.pts[i][1]]);
        }
      }
      // Also create smooth CatmullRomCurve3 for flowing pulses
      const curve = new THREE.CatmullRomCurve3(vecs, false, 'catmullrom', 0.08);
      traceCurves.push({ curve, speed: def.speed, color: def.pulseColor });

      const mesh = new THREE.Mesh(
        track(new THREE.TubeGeometry(curve, Math.max(24, def.pts.length * 14), def.radius, 8, false)),
        def.mat
      );
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      world.add(mesh);
    });

    // Instanced brass via pads at trace bends
    const viaGeo = track(new THREE.CylinderGeometry(0.088, 0.095, 0.036, 14));
    const viaInst = new THREE.InstancedMesh(viaGeo, goldMat, viaPositions.length);
    viaPositions.forEach(([vx, vz], i) => {
      _dummy.position.set(vx, 0.014, vz);
      _dummy.rotation.set(0, 0, 0);
      _dummy.scale.setScalar(1);
      _dummy.updateMatrix();
      viaInst.setMatrixAt(i, _dummy.matrix);
    });
    viaInst.instanceMatrix.needsUpdate = true;
    viaInst.computeBoundingSphere();
    world.add(viaInst);

    // ─── 3. Central Hero Microcontroller (QFP-32 Square IC) ───
    const mcu = new THREE.Group();
    const mcuBody = new THREE.Mesh(track(new THREE.BoxGeometry(1.72, 0.24, 1.72)), icBodyMat);
    mcuBody.position.y = 0.14;
    mcuBody.castShadow = true;
    mcu.add(mcuBody);

    const mcuCap = new THREE.Mesh(
      track(new THREE.BoxGeometry(1.36, 0.03, 1.36)),
      track(new THREE.MeshStandardMaterial({ color: 0x263144, roughness: 0.32, metalness: 0.48 }))
    );
    mcuCap.position.y = 0.27;
    mcu.add(mcuCap);

    // Glowing cyan perimeter ring embedded on IC top
    const mcuGlowMat = track(
      new THREE.MeshStandardMaterial({
        color: 0x06b6d4,
        emissive: 0x06b6d4,
        emissiveIntensity: isDark ? 1.5 : 0.9,
        roughness: 0.18,
        metalness: 0.3,
      })
    );
    const mcuRing = new THREE.Mesh(track(new THREE.TorusGeometry(0.36, 0.032, 12, 40)), mcuGlowMat);
    mcuRing.rotation.x = Math.PI / 2;
    mcuRing.position.y = 0.292;
    mcu.add(mcuRing);

    const mcuDot = new THREE.Mesh(
      track(new THREE.CylinderGeometry(0.065, 0.065, 0.02, 14)),
      silverMat
    );
    mcuDot.position.set(-0.5, 0.285, -0.5);
    mcu.add(mcuDot);

    // 32 silver gull-wing pins (8 per side)
    const pinH = track(new THREE.BoxGeometry(0.24, 0.032, 0.058));
    const pinV = track(new THREE.BoxGeometry(0.04, 0.12, 0.058));
    const pinInstH = new THREE.InstancedMesh(pinH, silverMat, 32);
    const pinInstV = new THREE.InstancedMesh(pinV, silverMat, 32);
    let pIdx = 0;
    for (let i = 0; i < 8; i++) {
      const offset = -0.63 + i * 0.18;
      const sides: Array<[number, number, number]> = [
        [-0.94, offset, 0],
        [0.94, offset, Math.PI],
        [offset, -0.94, Math.PI / 2],
        [offset, 0.94, -Math.PI / 2],
      ];
      for (const [px, pz, rotY] of sides) {
        _dummy.position.set(px, 0.09, pz);
        _dummy.rotation.set(0, rotY, 0);
        _dummy.scale.setScalar(1);
        _dummy.updateMatrix();
        pinInstH.setMatrixAt(pIdx, _dummy.matrix);

        const vx = px + Math.cos(rotY) * -0.1;
        const vz = pz - Math.sin(rotY) * -0.1;
        _dummy.position.set(vx, 0.045, vz);
        _dummy.rotation.set(0, rotY, 0);
        _dummy.updateMatrix();
        pinInstV.setMatrixAt(pIdx, _dummy.matrix);
        pIdx++;
      }
    }
    pinInstH.instanceMatrix.needsUpdate = true;
    pinInstV.instanceMatrix.needsUpdate = true;
    pinInstH.computeBoundingSphere();
    pinInstV.computeBoundingSphere();
    mcu.add(pinInstH, pinInstV);
    world.add(mcu);

    // ─── 4. Helper for DIP-8 Logic ICs ───
    const addDip8 = (x: number, z: number, rotY = 0) => {
      const g = new THREE.Group();
      g.position.set(x, 0, z);
      g.rotation.y = rotY;
      const body = new THREE.Mesh(track(new THREE.BoxGeometry(0.9, 0.22, 0.56)), icBodyMat);
      body.position.y = 0.14;
      body.castShadow = true;
      g.add(body);
      const legGeo = track(new THREE.BoxGeometry(0.055, 0.14, 0.12));
      for (let i = 0; i < 4; i++) {
        const lx = -0.3 + i * 0.2;
        for (const side of [-1, 1]) {
          const leg = new THREE.Mesh(legGeo, silverMat);
          leg.position.set(lx, 0.07, side * 0.31);
          g.add(leg);
        }
      }
      world.add(g);
    };
    addDip8(-2.1, -1.65, 0);
    addDip8(2.2, 2.25, Math.PI / 2);

    // ─── 5. Helper for 4-Band EIA Axial Resistors ───
    const addResistor = (x: number, z: number, rotY: number, bands: number[]) => {
      const g = new THREE.Group();
      g.position.set(x, 0.16, z);
      g.rotation.y = rotY;
      const body = new THREE.Mesh(
        track(new THREE.CylinderGeometry(0.115, 0.115, 0.68, 18)),
        track(new THREE.MeshStandardMaterial({ color: 0xe6c79c, roughness: 0.45, metalness: 0.06 }))
      );
      body.rotation.z = Math.PI / 2;
      body.castShadow = true;
      g.add(body);

      const bandGeo = track(new THREE.CylinderGeometry(0.12, 0.12, 0.052, 18));
      const xs = [-0.2, -0.07, 0.06, 0.2];
      bands.forEach((col, i) => {
        const b = new THREE.Mesh(
          bandGeo,
          track(
            new THREE.MeshStandardMaterial({
              color: col,
              roughness: 0.34,
              metalness: i === 3 ? 0.84 : 0.08,
            })
          )
        );
        b.rotation.z = Math.PI / 2;
        b.position.x = xs[i];
        g.add(b);
      });

      const leadH = track(new THREE.CylinderGeometry(0.022, 0.022, 0.3, 8));
      const leadV = track(new THREE.CylinderGeometry(0.022, 0.022, 0.16, 8));
      for (const side of [-1, 1]) {
        const lh = new THREE.Mesh(leadH, silverMat);
        lh.rotation.z = Math.PI / 2;
        lh.position.x = side * 0.46;
        g.add(lh);
        const lv = new THREE.Mesh(leadV, silverMat);
        lv.position.set(side * 0.6, -0.08, 0);
        g.add(lv);
      }
      world.add(g);
    };
    addResistor(-2.05, 0.0, 0, [0x6b3e1f, 0x111827, 0xdc2626, 0xd4a44c]); // 1kΩ
    addResistor(2.1, -0.35, 0, [0xdc2626, 0xdc2626, 0x6b3e1f, 0xd4a44c]); // 220Ω
    addResistor(0.7, 2.85, 0, [0xd97706, 0xd97706, 0xdc2626, 0xd4a44c]); // 3.3kΩ

    // ─── 6. Electrolytic Capacitors & Crystal Oscillator ───
    const addCap = (x: number, z: number, height: number, stripeHex: number) => {
      const g = new THREE.Group();
      g.position.set(x, height / 2, z);
      const body = new THREE.Mesh(
        track(new THREE.CylinderGeometry(0.24, 0.24, height, 22)),
        track(new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.32, metalness: 0.32 }))
      );
      body.castShadow = true;
      g.add(body);
      const top = new THREE.Mesh(
        track(new THREE.CylinderGeometry(0.205, 0.205, 0.025, 22)),
        silverMat
      );
      top.position.y = height / 2;
      g.add(top);
      const stripe = new THREE.Mesh(
        track(new THREE.CylinderGeometry(0.244, 0.244, height * 0.94, 22, 1, true, -0.35, 0.7)),
        track(
          new THREE.MeshStandardMaterial({
            color: stripeHex,
            roughness: 0.4,
            side: THREE.DoubleSide,
          })
        )
      );
      g.add(stripe);
      world.add(g);
    };
    addCap(2.55, -2.5, 0.62, 0x38bdf8);
    addCap(-2.4, 2.55, 0.54, 0x34d399);

    // Brushed stainless crystal oscillator can (Y1)
    const xtal = new THREE.Group();
    xtal.position.set(-1.35, 0.14, 1.85);
    const xtalCan = new THREE.Mesh(track(new THREE.BoxGeometry(0.56, 0.26, 0.28)), silverMat);
    xtalCan.castShadow = true;
    xtal.add(xtalCan);
    world.add(xtal);

    // Copper toroid inductor coil (L1)
    const indGroup = new THREE.Group();
    indGroup.position.set(1.55, 0.24, -1.9);
    const indCore = new THREE.Mesh(
      track(new THREE.TorusGeometry(0.24, 0.095, 14, 26)),
      track(new THREE.MeshStandardMaterial({ color: 0x262c36, roughness: 0.72, metalness: 0.22 }))
    );
    indCore.rotation.x = Math.PI / 2;
    indCore.castShadow = true;
    indGroup.add(indCore);
    const coilInst = new THREE.InstancedMesh(
      track(new THREE.TorusGeometry(0.112, 0.021, 8, 16)),
      copperMat,
      14
    );
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2;
      _dummy.position.set(Math.cos(a) * 0.24, 0, Math.sin(a) * 0.24);
      _dummy.rotation.set(0, -a, 0);
      _dummy.scale.setScalar(1);
      _dummy.updateMatrix();
      coilInst.setMatrixAt(i, _dummy.matrix);
    }
    coilInst.instanceMatrix.needsUpdate = true;
    coilInst.computeBoundingSphere();
    indGroup.add(coilInst);
    world.add(indGroup);

    // Gold input pin header strip (left edge)
    const headerBase = new THREE.Mesh(track(new THREE.BoxGeometry(0.26, 0.14, 1.32)), icBodyMat);
    headerBase.position.set(-3.75, 0.07, 0.0);
    headerBase.castShadow = true;
    world.add(headerBase);
    const hPinInst = new THREE.InstancedMesh(
      track(new THREE.BoxGeometry(0.036, 0.34, 0.036)),
      goldMat,
      6
    );
    for (let i = 0; i < 6; i++) {
      _dummy.position.set(-3.75, 0.17, -0.5 + i * 0.2);
      _dummy.rotation.set(0, 0, 0);
      _dummy.scale.setScalar(1);
      _dummy.updateMatrix();
      hPinInst.setMatrixAt(i, _dummy.matrix);
    }
    hPinInst.instanceMatrix.needsUpdate = true;
    hPinInst.computeBoundingSphere();
    world.add(hPinInst);

    // ─── 7. Crystal-Clear Glowing LEDs (Chase Sequence!) ───
    const ledSpecs: Array<{ x: number; z: number; hex: number; phase: number }> = [
      { x: 2.55, z: -1.55, hex: 0x06b6d4, phase: 0.0 },
      { x: 3.35, z: -0.35, hex: 0xf59e0b, phase: 0.25 },
      { x: 3.45, z: 0.55, hex: 0x10b981, phase: 0.5 },
      { x: 3.15, z: 2.25, hex: 0x38bdf8, phase: 0.75 },
    ];
    const leds = ledSpecs.map((spec) => {
      const g = new THREE.Group();
      g.position.set(spec.x, 0, spec.z);
      const mat = track(
        new THREE.MeshPhysicalMaterial({
          color: spec.hex,
          emissive: spec.hex,
          emissiveIntensity: 0.3,
          roughness: 0.12,
          metalness: 0.0,
          transmission: isSoftwareGl ? 0 : 0.4,
          thickness: 0.3,
          transparent: true,
          opacity: 0.92,
          clearcoat: 0.9,
        })
      );
      const rim = new THREE.Mesh(track(new THREE.CylinderGeometry(0.18, 0.19, 0.08, 18)), mat);
      rim.position.y = 0.04;
      g.add(rim);
      const body = new THREE.Mesh(track(new THREE.CylinderGeometry(0.155, 0.155, 0.24, 18)), mat);
      body.position.y = 0.18;
      g.add(body);
      const dome = new THREE.Mesh(track(new THREE.SphereGeometry(0.155, 18, 12)), mat);
      dome.position.y = 0.3;
      g.add(dome);
      const light = new THREE.PointLight(spec.hex, 0.4, 2.5, 2);
      light.position.y = 0.48;
      g.add(light);
      world.add(g);
      return { spec, mat, light };
    });

    // ─── 8. Instanced Glowing Signal Pulses Racing Along Exact 3D Traces ───
    const pulsesPerTrace = 2;
    const totalPulses = traceCurves.length * pulsesPerTrace;
    const pulseGeo = track(new THREE.CapsuleGeometry(0.048, 0.18, 6, 10));
    const pulseMat = track(
      new THREE.MeshBasicMaterial({
        color: 0xffffff,
      })
    );
    const pulseInst = new THREE.InstancedMesh(pulseGeo, pulseMat, totalPulses);
    pulseInst.frustumCulled = false;
    const colorTmp = new THREE.Color();
    let ci = 0;
    traceCurves.forEach((tc) => {
      colorTmp.setHex(tc.color);
      for (let k = 0; k < pulsesPerTrace; k++) {
        pulseInst.setColorAt(ci++, colorTmp);
      }
    });
    if (pulseInst.instanceColor) pulseInst.instanceColor.needsUpdate = true;
    world.add(pulseInst);

    // Interactive pointer parallax, drag-to-orbit & click-to-surge
    let pointerNormX = 0;
    let pointerNormY = 0;
    let isDragging = false;
    let movedDist = 0;
    let dragStartX = 0;
    let dragStartY = 0;
    let dragYawTarget = 0;
    let dragYaw = 0;
    let dragPitchTarget = 0;
    let dragPitch = 0;
    let surge = 0;

    const onPointerDown = (e: PointerEvent) => {
      isDragging = true;
      movedDist = 0;
      dragStartX = e.clientX;
      dragStartY = e.clientY;
    };
    const onPointerMove = (e: PointerEvent) => {
      const w = Math.max(1, window.innerWidth);
      const h = Math.max(1, window.innerHeight);
      pointerNormX = (e.clientX / w) * 2 - 1;
      pointerNormY = (e.clientY / h) * 2 - 1;
      if (isDragging) {
        const dx = e.clientX - dragStartX;
        const dy = e.clientY - dragStartY;
        movedDist += Math.hypot(dx, dy);
        dragYawTarget += dx * 0.008;
        dragPitchTarget = THREE.MathUtils.clamp(dragPitchTarget + dy * 0.004, -0.28, 0.28);
        dragStartX = e.clientX;
        dragStartY = e.clientY;
      }
    };
    const onPointerUp = () => {
      if (isDragging && movedDist < 6) {
        surge = Math.min(1.6, surge + 1.1);
      }
      isDragging = false;
    };

    container.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);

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

    let frameId = 0;
    let disposed = false;
    const t0 = performance.now();
    let prevTime = t0;

    const afterDraw = (cb: () => void) => {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      if (!gl || typeof gl.fenceSync !== 'function') {
        frameId = window.setTimeout(cb, 80);
        return;
      }
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) {
          if (sync) gl.deleteSync(sync);
          return;
        }
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    };

    const animate = () => {
      if (disposed) return;
      const now = performance.now();
      const dt = Math.min(0.05, Math.max(0.001, (now - prevTime) / 1000));
      prevTime = now;
      const elapsedSec = prefersReduced ? 1.8 : (now - t0) / 1000;

      const introT = Math.min(1, elapsedSec / 1.4);
      const easeOut = 1 - Math.pow(1 - introT, 3);

      surge = THREE.MathUtils.damp(surge, 0, 2.0, dt);
      if (!isDragging) {
        dragPitchTarget = THREE.MathUtils.damp(dragPitchTarget, 0, 2.2, dt);
      }
      dragYaw = THREE.MathUtils.damp(dragYaw, dragYawTarget, 7, dt);
      dragPitch = THREE.MathUtils.damp(dragPitch, dragPitchTarget, 7, dt);

      const isWideDesktop = camera.aspect >= 1.12;
      const targetX = isWideDesktop ? -2.25 : 0;
      const targetZ = isWideDesktop ? 0.1 : 1.65;
      const baseDist = isWideDesktop ? 10.6 : camera.aspect < 0.72 ? 13.6 : 11.4;
      const camElev = isWideDesktop ? 6.6 : 7.6;

      camera.position.set(
        targetX +
          Math.sin(elapsedSec * 0.22) * 0.6 +
          pointerNormX * (isWideDesktop ? 0.55 : 0.25),
        camElev * (1.16 - 0.16 * easeOut) - pointerNormY * 0.35,
        baseDist * (1.18 - 0.18 * easeOut)
      );
      camera.lookAt(targetX, 0, targetZ);

      // Gentle isometric circuit tilt & orbit
      world.rotation.y = (prefersReduced ? -0.45 : -0.48 + Math.sin(elapsedSec * 0.24) * 0.18) + dragYaw;
      world.rotation.x = dragPitch;

      const speedBoost = 1 + surge * 2.2;
      const powerRamp = Math.min(1, Math.max(0, (elapsedSec - 0.15) / 0.8));

      // MCU heartbeat ring
      const mcuBeat = 0.65 + 0.35 * Math.sin(elapsedSec * 4.0);
      mcuGlowMat.emissiveIntensity = (isDark ? 1.45 : 0.9) * powerRamp * mcuBeat + surge * 1.4;

      // LED sequential chase lighting
      leds.forEach(({ spec, mat, light }) => {
        const wave = Math.max(0, Math.sin((elapsedSec * 2.4 - spec.phase * Math.PI * 2)));
        const glow = Math.pow(wave, 2.2);
        mat.emissiveIntensity = 0.2 + powerRamp * (0.45 + 1.9 * glow) + surge * 1.6;
        light.intensity = powerRamp * (0.25 + (isDark ? 1.6 : 0.9) * glow) + surge * 1.4;
      });

      // Stream glowing signal pulses aligned tangent to exact 3D circuit traces
      let idx = 0;
      traceCurves.forEach((tc, ti) => {
        for (let k = 0; k < pulsesPerTrace; k++) {
          const u = (elapsedSec * tc.speed * speedBoost + k / pulsesPerTrace + ti * 0.13) % 1;
          const uNext = Math.min(1, u + 0.015);
          tc.curve.getPointAt(u, _tmpPos);
          tc.curve.getPointAt(uNext, _tmpNext);
          _tmpDir.subVectors(_tmpNext, _tmpPos);
          if (_tmpDir.lengthSq() > 1e-6) {
            _tmpDir.normalize();
            _dummy.quaternion.setFromUnitVectors(_up, _tmpDir);
          }
          _dummy.position.set(_tmpPos.x, _tmpPos.y + 0.025, _tmpPos.z);
          _dummy.scale.setScalar((0.68 + 0.32 * powerRamp) * (1 + surge * 0.38));
          _dummy.updateMatrix();
          pulseInst.setMatrixAt(idx++, _dummy.matrix);
        }
      });
      pulseInst.instanceMatrix.needsUpdate = true;

      renderer.render(scene, camera);

      if (prefersReduced) return;
      if (isSoftwareGl) {
        afterDraw(animate);
      } else {
        frameId = requestAnimationFrame(animate);
      }
    };

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }
    animate();

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      ro.disconnect();
      container.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', onContextRestored);
      disposables.forEach((d) => d.dispose());
      envTex.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, [isDark]);

  return (
    <div
      role="dialog"
      aria-label="Welcome to VoltBench"
      className={`fixed inset-0 z-[100] flex flex-col overflow-hidden transition-all duration-300 ease-out ${
        isDark ? 'bg-[#070c14] text-slate-100' : 'bg-[#f4f2ec] text-slate-900'
      } ${fading ? 'pointer-events-none scale-[1.015] opacity-0' : 'scale-100 opacity-100'}`}
    >
      {/* Subtle Studio Dot-Grid */}
      <div
        aria-hidden="true"
        className={`pointer-events-none absolute inset-0 ${
          isDark ? 'welcome-grid-dark opacity-60' : 'welcome-grid-light opacity-65'
        }`}
      />

      {/* Full-Viewport Interactive 3D Circuit Stage */}
      <div
        ref={mountRef}
        aria-label="Interactive 3D live circuit board — drag to tilt or click to pulse signals"
        className="absolute inset-0 z-0 cursor-grab touch-none active:cursor-grabbing"
      />

      {/* Fallback if WebGL is unavailable */}
      {webglFailed && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-16 z-0 flex justify-center lg:inset-y-0 lg:left-1/2 lg:right-0 lg:top-0 lg:items-center"
        >
          <div className="flex h-48 w-48 items-center justify-center rounded-3xl border border-slate-300/60 bg-white/80 shadow-lg dark:border-slate-700/60 dark:bg-slate-900/80">
            <Cpu className="h-20 w-20 text-cyan-600 dark:text-cyan-400" strokeWidth={1.25} />
          </div>
        </div>
      )}

      {/* Measured contrast edge scrim behind text (no backdrop-blur over WebGL) */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 z-[1]"
        style={{
          background: isDark
            ? 'linear-gradient(90deg, rgba(7,12,20,0.92) 0%, rgba(7,12,20,0.58) 44%, rgba(7,12,20,0) 76%)'
            : 'linear-gradient(90deg, rgba(244,242,236,0.94) 0%, rgba(244,242,236,0.62) 44%, rgba(244,242,236,0) 76%)',
        }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 bottom-0 z-[1] h-[56%] lg:hidden"
        style={{
          background: isDark
            ? 'linear-gradient(0deg, rgba(7,12,20,0.96) 0%, rgba(7,12,20,0.82) 56%, rgba(7,12,20,0) 100%)'
            : 'linear-gradient(0deg, rgba(244,242,236,0.97) 0%, rgba(244,242,236,0.84) 56%, rgba(244,242,236,0) 100%)',
        }}
      />

      {/* Minimal Top Brand Header */}
      <header className="pointer-events-none relative z-10 flex w-full items-center justify-between px-6 pt-6 sm:px-10 sm:pt-8 lg:px-14">
        <div className="flex items-center gap-2.5 whitespace-nowrap">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-cyan-600 font-display text-sm font-bold text-white shadow-sm">
            V
          </span>
          <span className="font-display text-lg font-semibold tracking-tight text-slate-900 dark:text-white">
            VoltBench
          </span>
        </div>
        {!webglFailed && (
          <span className="hidden text-xs font-medium text-slate-500 sm:inline dark:text-slate-400">
            Drag to rotate · Click board to send pulse
          </span>
        )}
      </header>

      {/* Editorial Asymmetric Hero Content */}
      <main className="pointer-events-none relative z-10 flex min-h-0 flex-1 flex-col justify-end px-6 pb-8 sm:px-10 sm:pb-12 lg:justify-center lg:px-14 lg:pb-0">
        <div className="pointer-events-auto max-w-[490px]">
          <p className="welcome-reveal text-xs font-medium text-cyan-700 sm:text-[13px] dark:text-cyan-400">
            Interactive 3D Electronics Lab
          </p>

          <h1
            className="welcome-reveal font-display mt-2.5 font-semibold tracking-[-0.025em] text-slate-950 [text-wrap:balance] dark:text-white"
            style={{
              fontSize: 'clamp(2.35rem, 5vw, 4.15rem)',
              lineHeight: 1.04,
              animationDelay: '60ms',
            }}
          >
            Build, wire, and simulate live.
          </h1>

          <p
            className="welcome-reveal mt-4 max-w-[42ch] text-sm leading-relaxed text-slate-600 sm:text-[15px] dark:text-slate-300"
            style={{ animationDelay: '120ms' }}
          >
            Draft clean 2D schematics or inspect real 3D hardware with instant voltage, current,
            power, and waveform diagnostics.
          </p>

          <div
            className="welcome-reveal mt-7 flex items-center"
            style={{ animationDelay: '180ms' }}
          >
            <button
              type="button"
              onClick={handleStart}
              className="group relative inline-flex min-h-[52px] items-center justify-center gap-4 overflow-hidden rounded-full bg-gradient-to-b from-cyan-500 to-cyan-700 py-2 pr-2 pl-7 font-display text-[15px] font-semibold tracking-tight text-white shadow-[0_10px_28px_-8px_rgba(8,145,178,0.6),inset_0_1px_0_rgba(255,255,255,0.32)] ring-1 ring-cyan-800/20 transition-all duration-200 ease-out hover:-translate-y-0.5 hover:from-cyan-400 hover:to-cyan-600 hover:shadow-[0_14px_34px_-8px_rgba(8,145,178,0.72),inset_0_1px_0_rgba(255,255,255,0.4)] active:translate-y-0 active:scale-[0.985] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500 focus-visible:ring-offset-2 dark:from-cyan-500 dark:to-teal-600 dark:ring-white/15 dark:shadow-[0_12px_32px_-8px_rgba(6,182,212,0.55),inset_0_1px_0_rgba(255,255,255,0.28)] dark:focus-visible:ring-offset-[#070c14] whitespace-nowrap cursor-pointer"
            >
              <span
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 -translate-x-full bg-gradient-to-r from-transparent via-white/25 to-transparent transition-transform duration-500 ease-out group-hover:translate-x-full"
              />
              <span className="relative">Start</span>
              <span className="relative flex h-9 w-9 items-center justify-center rounded-full bg-white/18 text-white ring-1 ring-white/25 transition-all duration-200 ease-out group-hover:translate-x-0.5 group-hover:bg-white group-hover:text-cyan-700">
                <ArrowRight className="h-4 w-4" strokeWidth={2.25} />
              </span>
            </button>
          </div>

          {/* Unboxed Hairline-Divided Capability Strip */}
          <dl
            className="welcome-reveal mt-9 grid max-w-[430px] grid-cols-3 gap-4 border-t border-slate-300/80 pt-5 dark:border-slate-700/80"
            style={{ animationDelay: '240ms' }}
          >
            <div>
              <dt className="font-mono text-sm font-semibold tabular-nums text-slate-900 sm:text-base dark:text-white">
                53
              </dt>
              <dd className="mt-0.5 text-[11px] text-slate-500 sm:text-xs dark:text-slate-400">
                Components
              </dd>
            </div>
            <div>
              <dt className="font-mono text-sm font-semibold tabular-nums text-slate-900 sm:text-base dark:text-white">
                3D / 2D
              </dt>
              <dd className="mt-0.5 text-[11px] text-slate-500 sm:text-xs dark:text-slate-400">
                Live Views
              </dd>
            </div>
            <div>
              <dt className="font-mono text-sm font-semibold tabular-nums text-slate-900 sm:text-base dark:text-white">
                MNA
              </dt>
              <dd className="mt-0.5 text-[11px] text-slate-500 sm:text-xs dark:text-slate-400">
                AC &amp; DC Solver
              </dd>
            </div>
          </dl>
        </div>
      </main>
    </div>
  );
}
