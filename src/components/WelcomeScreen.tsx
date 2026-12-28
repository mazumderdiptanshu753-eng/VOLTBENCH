import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

interface WelcomeScreenProps {
  isDark: boolean;
  onDone: () => void;
}

function createPcbTexture(isDark: boolean): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  // Rich solder-mask green/teal PCB surface
  ctx.fillStyle = isDark ? '#0b3835' : '#0f524b';
  ctx.fillRect(0, 0, size, size);

  // Subtle fiberglass weave
  ctx.strokeStyle = 'rgba(255,255,255,0.035)';
  ctx.lineWidth = 1;
  for (let i = 0; i < size; i += 8) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, size);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, i);
    ctx.lineTo(size, i);
    ctx.stroke();
  }

  // Outer copper ground border
  ctx.strokeStyle = '#c89b54';
  ctx.lineWidth = 6;
  ctx.strokeRect(20, 20, size - 40, size - 40);

  // Fine etched copper traces
  ctx.strokeStyle = 'rgba(202, 162, 92, 0.55)';
  ctx.lineWidth = 5;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const traces: Array<Array<[number, number]>> = [
    [[86, 128], [160, 128], [200, 180], [200, 232]],
    [[426, 128], [352, 128], [312, 180], [312, 232]],
    [[86, 384], [176, 384], [216, 324], [216, 286]],
    [[426, 384], [336, 384], [296, 324], [296, 286]],
    [[120, 256], [190, 256]],
    [[322, 256], [392, 256]],
    [[256, 86], [256, 190]],
    [[256, 322], [256, 426]],
  ];
  for (const path of traces) {
    ctx.beginPath();
    ctx.moveTo(path[0][0], path[0][1]);
    for (let i = 1; i < path.length; i++) ctx.lineTo(path[i][0], path[i][1]);
    ctx.stroke();
  }

  // Perfboard vias / pads grid
  for (let gx = 64; gx <= size - 64; gx += 32) {
    for (let gy = 64; gy <= size - 64; gy += 32) {
      ctx.beginPath();
      ctx.arc(gx, gy, 4.2, 0, Math.PI * 2);
      ctx.fillStyle = '#d4a65a';
      ctx.fill();
      ctx.beginPath();
      ctx.arc(gx, gy, 1.9, 0, Math.PI * 2);
      ctx.fillStyle = isDark ? '#061a18' : '#092b28';
      ctx.fill();
    }
  }

  // Corner mounting holes
  const corners = [
    [44, 44],
    [size - 44, 44],
    [44, size - 44],
    [size - 44, size - 44],
  ];
  for (const [cx, cy] of corners) {
    ctx.beginPath();
    ctx.arc(cx, cy, 18, 0, Math.PI * 2);
    ctx.fillStyle = '#d9b066';
    ctx.fill();
    ctx.beginPath();
    ctx.arc(cx, cy, 9.5, 0, Math.PI * 2);
    ctx.fillStyle = isDark ? '#061513' : '#082422';
    ctx.fill();
  }

  // Subtle white silkscreen marking
  ctx.fillStyle = 'rgba(241, 245, 249, 0.72)';
  ctx.font = 'bold 22px "IBM Plex Mono", monospace';
  ctx.textAlign = 'center';
  ctx.fillText('VB-LAB REV 3', size / 2, size - 44);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

export function WelcomeScreen({ isDark, onDone }: WelcomeScreenProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const doneCalledRef = useRef(false);
  const [fading, setFading] = useState(false);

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

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: true,
        powerPreference: 'high-performance',
      });
    } catch {
      return;
    }

    const glCtx = renderer.getContext();
    const dbg = glCtx.getExtension('WEBGL_debug_renderer_info');
    const gpuStr = dbg ? String(glCtx.getParameter(dbg.UNMASKED_RENDERER_WEBGL)) : '';
    const isSoftwareGl = /swiftshader|llvmpipe|software/i.test(gpuStr);

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = isDark ? 1.15 : 1.08;
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const initW = Math.max(1, container.clientWidth);
    const initH = Math.max(1, container.clientHeight);
    renderer.setSize(initW, initH);
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();

    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    pmrem.dispose();

    const camera = new THREE.PerspectiveCamera(36, initW / initH, 0.1, 60);
    const getBaseDist = (aspect: number) => (aspect < 0.85 ? 10.6 : aspect < 1.2 ? 8.8 : 7.4);

    // Lighting
    const hemi = new THREE.HemisphereLight(
      isDark ? 0xdbeafe : 0xfffaf0,
      isDark ? 0x0f172a : 0xd6cfc2,
      isDark ? 0.9 : 1.15
    );
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xfff5e4, isDark ? 1.9 : 2.3);
    keyLight.position.set(5, 8.5, 6);
    if (!isSoftwareGl) {
      keyLight.castShadow = true;
      keyLight.shadow.mapSize.set(1024, 1024);
      keyLight.shadow.bias = -0.0005;
    }
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x38bdf8, isDark ? 1.35 : 0.85);
    rimLight.position.set(-6, 3.5, -5);
    scene.add(rimLight);

    // Disposable resource tracking
    const disposables: Array<{ dispose: () => void }> = [];
    const track = <T extends { dispose: () => void }>(obj: T): T => {
      disposables.push(obj);
      return obj;
    };

    const hero = new THREE.Group();
    scene.add(hero);

    // Main PCB board
    const pcbTex = track(createPcbTexture(isDark));
    const pcbGeo = track(new THREE.BoxGeometry(3.8, 0.16, 3.8));
    const pcbTopMat = track(
      new THREE.MeshStandardMaterial({
        map: pcbTex,
        roughness: 0.42,
        metalness: 0.18,
      })
    );
    const pcbEdgeMat = track(
      new THREE.MeshStandardMaterial({
        color: isDark ? 0x082a27 : 0x0b3e38,
        roughness: 0.65,
        metalness: 0.12,
      })
    );
    const pcb = new THREE.Mesh(pcbGeo, [
      pcbEdgeMat,
      pcbEdgeMat,
      pcbTopMat,
      pcbEdgeMat,
      pcbEdgeMat,
      pcbEdgeMat,
    ]);
    pcb.castShadow = true;
    pcb.receiveShadow = true;
    hero.add(pcb);

    // Brass corner standoffs beneath PCB
    const brassMat = track(
      new THREE.MeshStandardMaterial({
        color: 0xd4a44c,
        roughness: 0.28,
        metalness: 0.88,
      })
    );
    const silverMat = track(
      new THREE.MeshStandardMaterial({
        color: 0xd4dce6,
        roughness: 0.24,
        metalness: 0.9,
      })
    );
    const darkEpoxyMat = track(
      new THREE.MeshStandardMaterial({
        color: 0x1e2430,
        roughness: 0.42,
        metalness: 0.08,
      })
    );

    const standoffGeo = track(new THREE.CylinderGeometry(0.11, 0.13, 0.36, 6));
    const standoffPts: Array<[number, number]> = [
      [-1.56, -1.56],
      [1.56, -1.56],
      [-1.56, 1.56],
      [1.56, 1.56],
    ];
    for (const [sx, sz] of standoffPts) {
      const s = new THREE.Mesh(standoffGeo, brassMat);
      s.position.set(sx, -0.26, sz);
      hero.add(s);
    }

    // Center DIP-8 IC Microchip
    const icGroup = new THREE.Group();
    icGroup.position.set(0, 0.22, 0);
    const icBody = new THREE.Mesh(track(new THREE.BoxGeometry(1.05, 0.24, 1.25)), darkEpoxyMat);
    icBody.castShadow = true;
    icGroup.add(icBody);

    // Pin-1 notch & dot
    const dotGeo = track(new THREE.CylinderGeometry(0.055, 0.055, 0.02, 16));
    const dotMat = track(
      new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.5, metalness: 0.2 })
    );
    const pinDot = new THREE.Mesh(dotGeo, dotMat);
    pinDot.position.set(-0.34, 0.125, -0.44);
    icGroup.add(pinDot);

    // Subtle IC top logo accent bar
    const barGeo = track(new THREE.BoxGeometry(0.55, 0.015, 0.1));
    const cyanEmissiveMat = track(
      new THREE.MeshStandardMaterial({
        color: 0x06b6d4,
        emissive: 0x06b6d4,
        emissiveIntensity: 0.9,
        roughness: 0.25,
        metalness: 0.4,
      })
    );
    const icBar = new THREE.Mesh(barGeo, cyanEmissiveMat);
    icBar.position.set(0, 0.125, 0.05);
    icGroup.add(icBar);

    // 8 metallic gull-wing IC pins
    const icPinGeo = track(new THREE.BoxGeometry(0.24, 0.04, 0.075));
    const icLegGeo = track(new THREE.BoxGeometry(0.045, 0.18, 0.075));
    for (let i = 0; i < 4; i++) {
      const pz = -0.42 + i * 0.28;
      for (const side of [-1, 1]) {
        const horiz = new THREE.Mesh(icPinGeo, silverMat);
        horiz.position.set(side * 0.58, -0.02, pz);
        icGroup.add(horiz);
        const vert = new THREE.Mesh(icLegGeo, silverMat);
        vert.position.set(side * 0.68, -0.09, pz);
        icGroup.add(vert);
      }
    }
    hero.add(icGroup);

    // 4-band EIA Resistor (1kΩ: Brown, Black, Red, Gold) on back side
    const resGroup = new THREE.Group();
    resGroup.position.set(0, 0.24, -1.24);
    const resBody = new THREE.Mesh(
      track(new THREE.CylinderGeometry(0.145, 0.145, 0.88, 20)),
      track(new THREE.MeshStandardMaterial({ color: 0xe6c79c, roughness: 0.45, metalness: 0.05 }))
    );
    resBody.rotation.z = Math.PI / 2;
    resBody.castShadow = true;
    resGroup.add(resBody);
    const bandColors = [0x6b3e1f, 0x111827, 0xdc2626, 0xd4a44c];
    const bandX = [-0.24, -0.09, 0.06, 0.25];
    const bandGeo = track(new THREE.CylinderGeometry(0.15, 0.15, 0.065, 20));
    bandColors.forEach((col, i) => {
      const b = new THREE.Mesh(
        bandGeo,
        track(new THREE.MeshStandardMaterial({ color: col, roughness: 0.35, metalness: i === 3 ? 0.8 : 0.1 }))
      );
      b.rotation.z = Math.PI / 2;
      b.position.x = bandX[i];
      resGroup.add(b);
    });
    const resLeadGeo = track(new THREE.CylinderGeometry(0.028, 0.028, 0.42, 8));
    for (const side of [-1, 1]) {
      const hLead = new THREE.Mesh(resLeadGeo, silverMat);
      hLead.rotation.z = Math.PI / 2;
      hLead.position.set(side * 0.62, 0, 0);
      resGroup.add(hLead);
      const vLead = new THREE.Mesh(track(new THREE.CylinderGeometry(0.028, 0.028, 0.2, 8)), silverMat);
      vLead.position.set(side * 0.82, -0.09, 0);
      resGroup.add(vLead);
    }
    hero.add(resGroup);

    // Cylindrical electrolytic capacitor (left)
    const capGroup = new THREE.Group();
    capGroup.position.set(-1.26, 0.39, 0.15);
    const capBody = new THREE.Mesh(
      track(new THREE.CylinderGeometry(0.28, 0.28, 0.62, 24)),
      track(new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.32, metalness: 0.3 }))
    );
    capBody.castShadow = true;
    capGroup.add(capBody);
    const capTop = new THREE.Mesh(track(new THREE.CylinderGeometry(0.24, 0.24, 0.03, 24)), silverMat);
    capTop.position.y = 0.31;
    capGroup.add(capTop);
    const capStripe = new THREE.Mesh(
      track(new THREE.CylinderGeometry(0.285, 0.285, 0.6, 24, 1, true, -0.35, 0.7)),
      track(new THREE.MeshStandardMaterial({ color: 0x38bdf8, roughness: 0.4, side: THREE.DoubleSide }))
    );
    capGroup.add(capStripe);
    hero.add(capGroup);

    // Two crystal-clear glowing LEDs (right front & left front)
    const makeLed = (x: number, z: number, hex: number) => {
      const g = new THREE.Group();
      g.position.set(x, 0.08, z);
      const mat = track(
        new THREE.MeshPhysicalMaterial({
          color: hex,
          emissive: hex,
          emissiveIntensity: 0.25,
          roughness: 0.14,
          metalness: 0.0,
          transmission: isSoftwareGl ? 0 : 0.45,
          thickness: 0.35,
          transparent: true,
          opacity: 0.92,
        })
      );
      const rim = new THREE.Mesh(track(new THREE.CylinderGeometry(0.21, 0.22, 0.1, 20)), mat);
      rim.position.y = 0.08;
      g.add(rim);
      const stalk = new THREE.Mesh(track(new THREE.CylinderGeometry(0.18, 0.18, 0.24, 20)), mat);
      stalk.position.y = 0.22;
      g.add(stalk);
      const dome = new THREE.Mesh(track(new THREE.SphereGeometry(0.18, 20, 14)), mat);
      dome.position.y = 0.34;
      g.add(dome);
      hero.add(g);
      return { mat, light: null as THREE.PointLight | null };
    };

    const ledCyan = makeLed(1.26, 0.05, 0x06b6d4);
    const ledAmber = makeLed(0.0, 1.24, 0xf59e0b);

    // Subtle battery cell (front-right corner)
    const batGroup = new THREE.Group();
    batGroup.position.set(1.22, 0.34, 1.04);
    const batSleeve = new THREE.Mesh(
      track(new THREE.CylinderGeometry(0.24, 0.24, 0.52, 24)),
      track(new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.38, metalness: 0.25 }))
    );
    batSleeve.castShadow = true;
    batGroup.add(batSleeve);
    const batTopBand = new THREE.Mesh(
      track(new THREE.CylinderGeometry(0.243, 0.243, 0.18, 24)),
      brassMat
    );
    batTopBand.position.y = 0.17;
    batGroup.add(batTopBand);
    const batNub = new THREE.Mesh(track(new THREE.CylinderGeometry(0.085, 0.085, 0.07, 16)), brassMat);
    batNub.position.y = 0.29;
    batGroup.add(batNub);
    hero.add(batGroup);

    // Curved 3D jumper wires with animated current beads
    const wireCurves: THREE.CatmullRomCurve3[] = [
      new THREE.CatmullRomCurve3([
        new THREE.Vector3(-0.82, 0.12, -1.24),
        new THREE.Vector3(-1.12, 0.42, -0.78),
        new THREE.Vector3(-1.26, 0.14, -0.14),
      ]),
      new THREE.CatmullRomCurve3([
        new THREE.Vector3(0.82, 0.12, -1.24),
        new THREE.Vector3(1.16, 0.44, -0.68),
        new THREE.Vector3(1.26, 0.14, -0.14),
      ]),
      new THREE.CatmullRomCurve3([
        new THREE.Vector3(-1.22, 0.14, 0.42),
        new THREE.Vector3(-0.86, 0.46, 0.96),
        new THREE.Vector3(-0.22, 0.14, 1.24),
      ]),
      new THREE.CatmullRomCurve3([
        new THREE.Vector3(1.26, 0.14, 0.28),
        new THREE.Vector3(1.24, 0.36, 0.66),
        new THREE.Vector3(1.22, 0.14, 0.84),
      ]),
      new THREE.CatmullRomCurve3([
        new THREE.Vector3(0.22, 0.14, 1.24),
        new THREE.Vector3(0.72, 0.42, 1.22),
        new THREE.Vector3(0.98, 0.14, 1.06),
      ]),
    ];

    const wireColors = [0x0284c7, 0x06b6d4, 0xf59e0b, 0xd97706, 0x0ea5e9];
    wireCurves.forEach((curve, i) => {
      const geo = track(new THREE.TubeGeometry(curve, 24, 0.036, 8, false));
      const mat = track(
        new THREE.MeshStandardMaterial({
          color: wireColors[i],
          roughness: 0.34,
          metalness: 0.15,
        })
      );
      const mesh = new THREE.Mesh(geo, mat);
      mesh.castShadow = true;
      hero.add(mesh);
    });

    // Instanced current beads
    const beadsPerWire = 3;
    const totalBeads = wireCurves.length * beadsPerWire;
    const beadGeo = track(new THREE.SphereGeometry(0.058, 10, 10));
    const beadMat = track(
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        emissive: 0x38bdf8,
        emissiveIntensity: 2.2,
        roughness: 0.1,
      })
    );
    const beadMesh = new THREE.InstancedMesh(beadGeo, beadMat, totalBeads);
    hero.add(beadMesh);

    // Delicate tilted precision orbital rings around the hero board
    const ring1 = new THREE.Mesh(
      track(new THREE.TorusGeometry(2.95, 0.018, 12, 96)),
      track(
        new THREE.MeshStandardMaterial({
          color: 0xd4a44c,
          metalness: 0.85,
          roughness: 0.25,
          transparent: true,
          opacity: isDark ? 0.55 : 0.48,
        })
      )
    );
    ring1.rotation.x = Math.PI * 0.44;
    ring1.rotation.y = 0.22;
    scene.add(ring1);

    const ring2 = new THREE.Mesh(
      track(new THREE.TorusGeometry(3.32, 0.013, 12, 96)),
      track(
        new THREE.MeshStandardMaterial({
          color: 0x06b6d4,
          emissive: 0x06b6d4,
          emissiveIntensity: 0.45,
          metalness: 0.6,
          roughness: 0.3,
          transparent: true,
          opacity: isDark ? 0.5 : 0.38,
        })
      )
    );
    ring2.rotation.x = Math.PI * 0.56;
    ring2.rotation.z = -0.35;
    scene.add(ring2);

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

    const dummy = new THREE.Object3D();
    const tmpPos = new THREE.Vector3();
    let frameId = 0;
    let disposed = false;
    const t0 = performance.now();

    const animate = () => {
      if (disposed) return;
      const elapsedSec = (performance.now() - t0) / 1000;
      const introT = Math.min(1, elapsedSec / 1.4);
      const easeOut = 1 - Math.pow(1 - introT, 3);

      // Responsive camera framing smoothly easing into hero 3/4 view
      const baseDist = getBaseDist(camera.aspect);
      const dist = baseDist * (1.28 - 0.28 * easeOut);
      const elev = 4.6 * (1.18 - 0.18 * easeOut);
      camera.position.set(Math.sin(elapsedSec * 0.32) * 0.45, elev, dist);
      camera.lookAt(0, -0.05, 0);

      // Smooth levitating hero spin
      hero.rotation.y = -0.58 + easeOut * 0.65 + elapsedSec * 0.46;
      hero.rotation.x = Math.sin(elapsedSec * 0.9) * 0.04;
      hero.position.y = -0.45 * (1 - easeOut) + Math.sin(elapsedSec * 1.9) * 0.1;

      // Gyroscope rings counter-rotate
      ring1.rotation.z = elapsedSec * 0.28;
      ring2.rotation.z = -0.35 - elapsedSec * 0.22;
      ring2.rotation.y = elapsedSec * 0.16;

      // Power-up LEDs pulsing smoothly alive
      const powerRamp = Math.min(1, Math.max(0, (elapsedSec - 0.3) / 0.8));
      const pulse = 0.65 + 0.35 * Math.sin(elapsedSec * 4.2);
      ledCyan.mat.emissiveIntensity = 0.2 + powerRamp * 2.1 * pulse;
      ledAmber.mat.emissiveIntensity = 0.2 + powerRamp * 1.9 * (1.0 - 0.25 * Math.sin(elapsedSec * 4.2));
      icBar.material.emissiveIntensity = 0.35 + powerRamp * 1.6 * pulse;

      // Flow glowing current beads along the 3D jumper wires
      let idx = 0;
      wireCurves.forEach((curve, wi) => {
        for (let b = 0; b < beadsPerWire; b++) {
          const u = (elapsedSec * (0.55 + wi * 0.06) + b / beadsPerWire) % 1;
          curve.getPointAt(u, tmpPos);
          dummy.position.copy(tmpPos);
          dummy.scale.setScalar(0.7 + 0.45 * powerRamp);
          dummy.updateMatrix();
          beadMesh.setMatrixAt(idx++, dummy.matrix);
        }
      });
      beadMesh.instanceMatrix.needsUpdate = true;

      renderer.render(scene, camera);

      if (isSoftwareGl) {
        frameId = window.setTimeout(animate, 60);
      } else {
        frameId = requestAnimationFrame(animate);
      }
    };

    animate();

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      ro.disconnect();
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
      className={`fixed inset-0 z-[100] flex flex-col items-center justify-between overflow-hidden px-6 py-8 transition-all duration-300 ease-out sm:py-10 ${
        isDark
          ? 'bg-[#0b0f17] text-slate-100'
          : 'bg-[#f4f1ea] text-slate-900'
      } ${fading ? 'pointer-events-none scale-[1.015] opacity-0' : 'scale-100 opacity-100'}`}
    >
      {/* Top minimal label */}
      <div className="flex w-full max-w-5xl items-center justify-center sm:justify-start">
        <span className="font-mono text-[11px] font-medium tracking-[0.18em] uppercase text-slate-500 dark:text-slate-400">
          3D Electronics Lab
        </span>
      </div>

      {/* Center real-time 3D hero stage */}
      <div className="relative flex min-h-0 w-full flex-1 items-center justify-center">
        <div
          ref={mountRef}
          className="h-full max-h-[58vh] w-full max-w-[760px] touch-none"
        />
      </div>

      {/* Bottom brand title & Start CTA */}
      <div className="flex w-full max-w-sm flex-col items-center text-center">
        <h1 className="text-3xl font-semibold tracking-tight text-slate-900 sm:text-4xl dark:text-white">
          VoltBench
        </h1>
        <p className="mt-1.5 text-xs font-medium text-slate-500 sm:text-sm dark:text-slate-400">
          Design, wire &amp; simulate circuits in 3D and 2D
        </p>

        <button
          type="button"
          onClick={handleStart}
          className="mt-6 inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-cyan-600 px-8 py-2.5 text-sm font-semibold text-white shadow-sm transition-all hover:bg-cyan-500 active:scale-[0.98] focus:outline-none focus:ring-2 focus:ring-cyan-500/50 focus:ring-offset-2 dark:focus:ring-offset-[#0b0f17]"
        >
          Start
          <ArrowRight className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
