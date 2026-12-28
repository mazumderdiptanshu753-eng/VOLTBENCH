import * as THREE from 'three';
import { getResistorColorBands } from './netlist';
import { formatCurrent, formatVoltage } from './format';
import { COMPONENT_CATALOG, LED_SPECS } from '../data/catalog';
import type { CircuitComponent, ComponentReading } from '../types/circuit';

/** Scale: 20px schematic grid unit -> 0.50m (or 1 unit = 0.025 scene meters) */
export const GRID_TO_3D = 0.025; // 40px (half component) = 1.0 unit, 80px (2-pin span) = 2.0 units

export interface SharedMaterials {
  steel: THREE.MeshStandardMaterial;
  brass: THREE.MeshStandardMaterial;
  copper: THREE.MeshStandardMaterial;
  ceramicTan: THREE.MeshStandardMaterial;
  epoxyBlack: THREE.MeshStandardMaterial;
  epoxyBlue: THREE.MeshStandardMaterial;
  epoxyOrange: THREE.MeshStandardMaterial;
  plasticSlate: THREE.MeshStandardMaterial;
  plasticCream: THREE.MeshStandardMaterial;
  plasticRed: THREE.MeshStandardMaterial;
  plasticGreen: THREE.MeshStandardMaterial;
  rubberBlack: THREE.MeshStandardMaterial;
  aluminum: THREE.MeshStandardMaterial;
  glassClear: THREE.MeshPhysicalMaterial;
  dispose: () => void;
}

export function createSharedMaterials(isSoftwareGl: boolean): SharedMaterials {
  const mats: THREE.Material[] = [];
  const reg = <T extends THREE.Material>(m: T): T => {
    mats.push(m);
    return m;
  };

  const steel = reg(
    new THREE.MeshStandardMaterial({ color: 0xcbd5e1, metalness: 0.92, roughness: 0.24 })
  );
  const brass = reg(
    new THREE.MeshStandardMaterial({ color: 0xd4a64a, metalness: 0.9, roughness: 0.28 })
  );
  const copper = reg(
    new THREE.MeshStandardMaterial({ color: 0xc46d3b, metalness: 0.88, roughness: 0.3 })
  );
  const ceramicTan = reg(
    new THREE.MeshStandardMaterial({ color: 0xdec497, metalness: 0.02, roughness: 0.58 })
  );
  const epoxyBlack = reg(
    new THREE.MeshStandardMaterial({ color: 0x1e242c, metalness: 0.08, roughness: 0.42 })
  );
  const epoxyBlue = reg(
    new THREE.MeshStandardMaterial({ color: 0x1d68a8, metalness: 0.04, roughness: 0.32 })
  );
  const epoxyOrange = reg(
    new THREE.MeshStandardMaterial({ color: 0xd96b27, metalness: 0.02, roughness: 0.38 })
  );
  const plasticSlate = reg(
    new THREE.MeshStandardMaterial({ color: 0x3b4654, metalness: 0.05, roughness: 0.55 })
  );
  const plasticCream = reg(
    new THREE.MeshStandardMaterial({ color: 0xebe6dc, metalness: 0.0, roughness: 0.62 })
  );
  const plasticRed = reg(
    new THREE.MeshStandardMaterial({ color: 0xc93535, metalness: 0.05, roughness: 0.38 })
  );
  const plasticGreen = reg(
    new THREE.MeshStandardMaterial({ color: 0x268557, metalness: 0.05, roughness: 0.45 })
  );
  const rubberBlack = reg(
    new THREE.MeshStandardMaterial({ color: 0x1a1d22, metalness: 0.0, roughness: 0.9 })
  );
  const aluminum = reg(
    new THREE.MeshStandardMaterial({ color: 0xd8dee6, metalness: 0.86, roughness: 0.28 })
  );
  const glassClear = reg(
    new THREE.MeshPhysicalMaterial({
      color: 0xf4f8fc,
      metalness: 0.0,
      roughness: 0.06,
      transparent: true,
      opacity: isSoftwareGl ? 0.32 : 0.42,
      ior: 1.5,
      clearcoat: 1.0,
      clearcoatRoughness: 0.05,
      depthWrite: false,
    })
  );

  return {
    steel,
    brass,
    copper,
    ceramicTan,
    epoxyBlack,
    epoxyBlue,
    epoxyOrange,
    plasticSlate,
    plasticCream,
    plasticRed,
    plasticGreen,
    rubberBlack,
    aluminum,
    glassClear,
    dispose: () => {
      for (const m of mats) m.dispose();
    },
  };
}

function makeTextTexture(
  lines: string[],
  bg: string,
  fg: string,
  width = 256,
  height = 128,
  fontSize = 44
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = fg;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `600 ${fontSize}px "IBM Plex Mono", monospace`;
  const step = height / (lines.length + 1);
  lines.forEach((line, i) => {
    ctx.fillText(line, width / 2, step * (i + 1));
  });
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function createBoardTextures(isDark: boolean, maxAniso: number) {
  // Brushed wood / studio desk texture
  const deskCanvas = document.createElement('canvas');
  deskCanvas.width = 512;
  deskCanvas.height = 512;
  const dctx = deskCanvas.getContext('2d')!;
  if (isDark) {
    dctx.fillStyle = '#1b2028';
    dctx.fillRect(0, 0, 512, 512);
    for (let y = 0; y < 512; y += 2) {
      const shade = 25 + Math.round(Math.sin(y * 0.11) * 4 + (Math.random() - 0.5) * 4);
      dctx.fillStyle = `rgb(${shade}, ${shade + 5}, ${shade + 12})`;
      dctx.fillRect(0, y, 512, 2);
    }
  } else {
    // Pale warm architectural oak / studio drafting desk
    dctx.fillStyle = '#ddd3c4';
    dctx.fillRect(0, 0, 512, 512);
    for (let y = 0; y < 512; y += 2) {
      const wave = Math.sin(y * 0.08) * 6 + Math.sin(y * 0.021) * 4 + (Math.random() - 0.5) * 5;
      const r = Math.min(255, Math.max(0, Math.round(218 + wave)));
      const g = Math.min(255, Math.max(0, Math.round(207 + wave * 0.9)));
      const b = Math.min(255, Math.max(0, Math.round(191 + wave * 0.8)));
      dctx.fillStyle = `rgb(${r}, ${g}, ${b})`;
      dctx.fillRect(0, y, 512, 2);
    }
  }
  const deskTex = new THREE.CanvasTexture(deskCanvas);
  deskTex.colorSpace = THREE.SRGBColorSpace;
  deskTex.wrapS = THREE.RepeatWrapping;
  deskTex.wrapT = THREE.RepeatWrapping;
  deskTex.repeat.set(6, 4);
  deskTex.anisotropy = maxAniso;

  // Precision prototype perfboard / ESD drafting mat texture aligned to 0.50m grid
  const matCanvas = document.createElement('canvas');
  matCanvas.width = 512;
  matCanvas.height = 512;
  const mctx = matCanvas.getContext('2d')!;
  mctx.fillStyle = isDark ? '#18242e' : '#e4ecea';
  mctx.fillRect(0, 0, 512, 512);

  // Subtle surface micro-grain for tactile feel
  for (let i = 0; i < 4500; i++) {
    const x = Math.random() * 512;
    const y = Math.random() * 512;
    mctx.fillStyle = isDark ? 'rgba(255,255,255,0.02)' : 'rgba(15,23,42,0.022)';
    mctx.fillRect(x, y, 2, 2);
  }

  // Minor grid lines (1 per 20px schematic grid unit, 8 tiles per 512px)
  const cells = 8;
  const step = 512 / cells;
  mctx.strokeStyle = isDark ? 'rgba(148,163,184,0.14)' : 'rgba(30,64,74,0.11)';
  mctx.lineWidth = 1.5;
  for (let i = 0; i <= cells; i++) {
    const p = i * step;
    mctx.beginPath();
    mctx.moveTo(p, 0);
    mctx.lineTo(p, 512);
    mctx.stroke();
    mctx.beginPath();
    mctx.moveTo(0, p);
    mctx.lineTo(512, p);
    mctx.stroke();
  }

  // Subtle copper-ring perfboard holes at every grid intersection
  for (let ix = 0; ix < cells; ix++) {
    for (let iz = 0; iz < cells; iz++) {
      const cx = (ix + 0.5) * step;
      const cz = (iz + 0.5) * step;
      mctx.fillStyle = isDark ? 'rgba(203,163,106,0.34)' : 'rgba(176,132,76,0.32)';
      mctx.beginPath();
      mctx.arc(cx, cz, 4.5, 0, Math.PI * 2);
      mctx.fill();
      mctx.fillStyle = isDark ? '#0e141a' : '#2f3d44';
      mctx.beginPath();
      mctx.arc(cx, cz, 2.2, 0, Math.PI * 2);
      mctx.fill();
    }
  }

  // Major crosshair lines every 4 cells
  mctx.strokeStyle = isDark ? 'rgba(56,189,248,0.22)' : 'rgba(15,118,110,0.2)';
  mctx.lineWidth = 2;
  mctx.beginPath();
  mctx.moveTo(0, 0);
  mctx.lineTo(512, 0);
  mctx.moveTo(0, 0);
  mctx.lineTo(0, 512);
  mctx.stroke();

  const matTex = new THREE.CanvasTexture(matCanvas);
  matTex.colorSpace = THREE.SRGBColorSpace;
  matTex.wrapS = THREE.RepeatWrapping;
  matTex.wrapT = THREE.RepeatWrapping;
  matTex.anisotropy = maxAniso;

  return { deskTex, matTex };
}

export interface Component3DHandle {
  group: THREE.Group;
  hitBox: THREE.Mesh;
  signature: string;
  updateDynamic: (comp: CircuitComponent, reading: ComponentReading | undefined, dt: number) => void;
  dispose: () => void;
}

function addTwoPinLeads(group: THREE.Group, mats: SharedMaterials, bodyHalfLen: number, heightY: number) {
  const pinXs = [-1.0, 1.0];
  for (const px of pinXs) {
    // Vertical leg into board hole
    const vLeg = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, heightY + 0.06, 10), mats.steel);
    vLeg.position.set(px, (heightY - 0.04) / 2, 0);
    vLeg.castShadow = true;
    group.add(vLeg);

    // Solder pad collar on board surface
    const pad = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.1, 0.025, 12), mats.brass);
    pad.position.set(px, 0.012, 0);
    group.add(pad);

    // Horizontal lead connecting to body
    const hLen = Math.max(0.05, 1.0 - bodyHalfLen);
    const hLeg = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, hLen + 0.04, 10), mats.steel);
    hLeg.rotation.z = Math.PI / 2;
    hLeg.position.set(px > 0 ? bodyHalfLen + hLen / 2 : -bodyHalfLen - hLen / 2, heightY, 0);
    hLeg.castShadow = true;
    group.add(hLeg);

    // Rounded bend joint
    const bend = new THREE.Mesh(new THREE.SphereGeometry(0.038, 8, 8), mats.steel);
    bend.position.set(px, heightY, 0);
    group.add(bend);
  }
}

function addDipPins(group: THREE.Group, mats: SharedMaterials, xs: number[], zOffset: number) {
  for (const x of xs) {
    for (const side of [-1, 1]) {
      const z = side * zOffset;
      const pin = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.18, 0.04), mats.steel);
      pin.position.set(x, 0.09, z);
      pin.castShadow = true;
      group.add(pin);
      const pad = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.085, 0.02, 10), mats.brass);
      pad.position.set(x, 0.01, z);
      group.add(pad);
    }
  }
}

function makeMeterCanvas(label: string, valText: string, accent: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 144;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#0d1520';
  ctx.fillRect(0, 0, 256, 144);
  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 4;
  ctx.strokeRect(4, 4, 248, 136);
  ctx.fillStyle = '#94a3b8';
  ctx.font = '600 22px "IBM Plex Sans", sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(label, 18, 34);
  ctx.fillStyle = accent;
  ctx.font = '600 50px "IBM Plex Mono", monospace';
  ctx.textAlign = 'right';
  ctx.fillText(valText, 238, 102);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function buildComponent3D(
  comp: CircuitComponent,
  mats: SharedMaterials
): Component3DHandle {
  const group = new THREE.Group();
  const localGeos: THREE.BufferGeometry[] = [];
  const localMats: THREE.Material[] = [];
  const localTexs: THREE.Texture[] = [];

  const ownMat = <T extends THREE.Material>(m: T): T => {
    localMats.push(m);
    return m;
  };
  const ownTex = <T extends THREE.Texture>(t: T): T => {
    localTexs.push(t);
    return t;
  };

  let updateDynamic: Component3DHandle['updateDynamic'] = () => {};

  const signature = `${comp.type}|${comp.value}|${comp.color ?? ''}|${comp.isBlown ? 1 : 0}`;

  switch (comp.type) {
    case 'resistor': {
      addTwoPinLeads(group, mats, 0.56, 0.28);
      // Peanut-shaped axial ceramic resistor body via LatheGeometry
      const pts: THREE.Vector2[] = [
        new THREE.Vector2(0.01, -0.56),
        new THREE.Vector2(0.16, -0.52),
        new THREE.Vector2(0.22, -0.36),
        new THREE.Vector2(0.175, -0.18),
        new THREE.Vector2(0.17, 0.18),
        new THREE.Vector2(0.22, 0.36),
        new THREE.Vector2(0.16, 0.52),
        new THREE.Vector2(0.01, 0.56),
      ];
      const lathe = new THREE.LatheGeometry(pts, 20);
      localGeos.push(lathe);
      const body = new THREE.Mesh(lathe, mats.ceramicTan);
      body.rotation.z = Math.PI / 2;
      body.position.y = 0.28;
      body.castShadow = true;
      body.receiveShadow = true;
      group.add(body);

      const bands = getResistorColorBands(comp.value);
      const bandXs = [-0.28, -0.1, 0.08, 0.29];
      bands.forEach((b, i) => {
        const bm = ownMat(
          new THREE.MeshStandardMaterial({ color: b.hex, roughness: 0.38, metalness: b.name === 'Gold' || b.name === 'Silver' ? 0.78 : 0.05 })
        );
        const r = i === 3 ? 0.205 : 0.179;
        const band = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 0.075, 20), bm);
        band.rotation.z = Math.PI / 2;
        band.position.set(bandXs[i], 0.28, 0);
        group.add(band);
      });
      break;
    }

    case 'battery': {
      addTwoPinLeads(group, mats, 0.62, 0.36);
      // Black/copper cylindrical AA/industrial cell body (+ terminal on -X matching solver pins[0])
      const darkSleeve = ownMat(new THREE.MeshStandardMaterial({ color: 0x1b1e23, roughness: 0.36, metalness: 0.12 }));
      const mainCell = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.96, 24), darkSleeve);
      mainCell.rotation.z = Math.PI / 2;
      mainCell.position.set(0.14, 0.36, 0);
      mainCell.castShadow = true;
      group.add(mainCell);

      const copperTop = new THREE.Mesh(new THREE.CylinderGeometry(0.322, 0.322, 0.32, 24), mats.copper);
      copperTop.rotation.z = Math.PI / 2;
      copperTop.position.set(-0.46, 0.36, 0);
      copperTop.castShadow = true;
      group.add(copperTop);

      const posCap = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.12, 0.09, 16), mats.brass);
      posCap.rotation.z = Math.PI / 2;
      posCap.position.set(-0.66, 0.36, 0);
      group.add(posCap);

      const negPlate = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.04, 16), mats.steel);
      negPlate.rotation.z = Math.PI / 2;
      negPlate.position.set(0.63, 0.36, 0);
      group.add(negPlate);

      const labelTex = ownTex(makeTextTexture([`+  ${comp.value}V  −`], '#1b1e23', '#f8fafc', 256, 80, 36));
      const plate = new THREE.Mesh(
        new THREE.PlaneGeometry(0.78, 0.24),
        ownMat(new THREE.MeshBasicMaterial({ map: labelTex }))
      );
      plate.position.set(0.12, 0.69, 0);
      plate.rotation.x = -Math.PI / 2;
      group.add(plate);
      break;
    }

    case 'ac_source':
    case 'square_source':
    case 'triangle_source':
    case 'current_source':
    case 'clock': {
      addTwoPinLeads(group, mats, 0.54, 0.28);
      const box = new THREE.Mesh(new THREE.BoxGeometry(1.08, 0.56, 0.88), mats.plasticCream);
      box.position.y = 0.28;
      box.castShadow = true;
      box.receiveShadow = true;
      group.add(box);
      const bezel = new THREE.Mesh(new THREE.BoxGeometry(0.96, 0.1, 0.72), mats.plasticSlate);
      bezel.position.set(0, 0.58, 0);
      group.add(bezel);
      const tag =
        comp.type === 'ac_source'
          ? 'AC ~'
          : comp.type === 'square_source'
          ? 'SQR ⎍'
          : comp.type === 'triangle_source'
          ? 'TRI △'
          : comp.type === 'current_source'
          ? 'CC I'
          : 'CLK';
      const screenTex = ownTex(
        makeTextTexture(
          [tag, comp.type === 'current_source' ? `${comp.value}A` : `${comp.value}V`],
          '#0f172a',
          '#38bdf8',
          256,
          160,
          44
        )
      );
      const screen = new THREE.Mesh(
        new THREE.PlaneGeometry(0.84, 0.56),
        ownMat(new THREE.MeshBasicMaterial({ map: screenTex }))
      );
      screen.rotation.x = -Math.PI / 2;
      screen.position.y = 0.635;
      group.add(screen);
      break;
    }

    case 'vcc': {
      // Single pin at (0, +20px -> +0.5 Z)
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.55, 14), mats.brass);
      post.position.set(0, 0.275, 0.5);
      post.castShadow = true;
      group.add(post);
      const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.22, 0.18, 16), mats.plasticRed);
      collar.position.set(0, 0.55, 0.5);
      collar.castShadow = true;
      group.add(collar);
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.08, 16), mats.plasticRed);
      cap.position.set(0, 0.68, 0.5);
      group.add(cap);
      break;
    }

    case 'ground': {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.42, 14), mats.brass);
      post.position.set(0, 0.21, -0.5);
      post.castShadow = true;
      group.add(post);
      const nut = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.1, 6), mats.plasticGreen);
      nut.position.set(0, 0.44, -0.5);
      group.add(nut);
      const base = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.17, 0.03, 14), mats.brass);
      base.position.set(0, 0.015, -0.5);
      group.add(base);
      break;
    }

    case 'capacitor': {
      addTwoPinLeads(group, mats, 0.2, 0.28);
      // Amber ceramic disc capacitor
      const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.16, 20), mats.epoxyOrange);
      disc.rotation.x = Math.PI / 2;
      disc.position.set(0, 0.42, 0);
      disc.castShadow = true;
      group.add(disc);
      break;
    }

    case 'electrolytic_cap': {
      addTwoPinLeads(group, mats, 0.34, 0.14);
      // Standing aluminum electrolytic can with polarity stripe & scored vent top
      const canMat = ownMat(new THREE.MeshStandardMaterial({ color: 0x1e3a5f, roughness: 0.3, metalness: 0.25 }));
      const can = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.36, 0.9, 24), canMat);
      can.position.set(0, 0.56, 0);
      can.castShadow = true;
      group.add(can);
      const topVent = new THREE.Mesh(new THREE.CylinderGeometry(0.33, 0.33, 0.04, 24), mats.aluminum);
      topVent.position.set(0, 1.02, 0);
      group.add(topVent);
      // White negative polarity stripe
      const stripe = new THREE.Mesh(
        new THREE.BoxGeometry(0.14, 0.88, 0.06),
        ownMat(new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.5 }))
      );
      stripe.position.set(0.33, 0.56, 0);
      group.add(stripe);
      break;
    }

    case 'inductor': {
      addTwoPinLeads(group, mats, 0.56, 0.28);
      const core = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.84, 16), mats.epoxyBlack);
      core.rotation.z = Math.PI / 2;
      core.position.y = 0.28;
      group.add(core);
      for (let i = -3; i <= 3; i++) {
        const turn = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.042, 10, 20), mats.copper);
        turn.rotation.y = Math.PI / 2;
        turn.position.set(i * 0.115, 0.28, 0);
        turn.castShadow = true;
        group.add(turn);
      }
      break;
    }

    case 'transformer': {
      // Laminated E-I core + copper bobbins spanning 4 pins
      const core = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.78, 1.15), mats.steel);
      core.position.y = 0.42;
      core.castShadow = true;
      group.add(core);
      const pri = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.56, 1.24), mats.copper);
      pri.position.set(-0.34, 0.42, 0);
      pri.castShadow = true;
      group.add(pri);
      const sec = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.56, 1.24), mats.copper);
      sec.position.set(0.34, 0.42, 0);
      sec.castShadow = true;
      group.add(sec);
      for (const px of [-1, 1]) {
        for (const pz of [-0.5, 0.5]) {
          const pin = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.2, 8), mats.brass);
          pin.position.set(px, 0.1, pz);
          group.add(pin);
        }
      }
      break;
    }

    case 'led': {
      addTwoPinLeads(group, mats, 0.26, 0.12);
      const spec = LED_SPECS[comp.color ?? 'red'];
      const ledColor = new THREE.Color(spec.hex);
      const domeMat = ownMat(
        new THREE.MeshPhysicalMaterial({
          color: ledColor,
          emissive: ledColor,
          emissiveIntensity: 0.08,
          roughness: 0.14,
          metalness: 0.0,
          transparent: true,
          opacity: 0.9,
          clearcoat: 1.0,
        })
      );
      const baseRing = new THREE.Mesh(new THREE.CylinderGeometry(0.31, 0.31, 0.1, 20), domeMat);
      baseRing.position.set(0, 0.17, 0);
      group.add(baseRing);
      const capsule = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.26, 0.36, 20), domeMat);
      capsule.position.set(0, 0.4, 0);
      capsule.castShadow = true;
      group.add(capsule);
      const dome = new THREE.Mesh(new THREE.SphereGeometry(0.26, 20, 14, 0, Math.PI * 2, 0, Math.PI / 2), domeMat);
      dome.position.set(0, 0.58, 0);
      group.add(dome);
      const anvil = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.26, 0.05), mats.steel);
      anvil.position.set(0, 0.32, 0);
      group.add(anvil);

      const auraMat = ownMat(
        new THREE.MeshBasicMaterial({
          color: ledColor,
          transparent: true,
          opacity: 0,
          depthWrite: false,
        })
      );
      const aura = new THREE.Mesh(new THREE.SphereGeometry(0.62, 16, 12), auraMat);
      aura.position.set(0, 0.48, 0);
      group.add(aura);

      updateDynamic = (_c, reading) => {
        const i = Math.max(0, reading?.current ?? 0);
        const norm = Math.min(1, i / 0.018);
        domeMat.emissiveIntensity = 0.06 + norm * 3.4;
        auraMat.opacity = norm * 0.22;
      };
      break;
    }

    case 'lamp': {
      addTwoPinLeads(group, mats, 0.32, 0.14);
      const socket = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.36, 0.28, 20), mats.brass);
      socket.position.set(0, 0.14, 0);
      socket.castShadow = true;
      group.add(socket);
      const filMat = ownMat(
        new THREE.MeshStandardMaterial({
          color: 0xfde68a,
          emissive: 0xffb347,
          emissiveIntensity: 0.0,
          roughness: 0.3,
        })
      );
      const fil = new THREE.Mesh(new THREE.TorusGeometry(0.12, 0.025, 8, 16, Math.PI), filMat);
      fil.position.set(0, 0.56, 0);
      group.add(fil);
      const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.38, 24, 18), mats.glassClear);
      bulb.position.set(0, 0.58, 0);
      bulb.renderOrder = 2;
      group.add(bulb);
      const haloMat = ownMat(
        new THREE.MeshBasicMaterial({ color: 0xffe49e, transparent: true, opacity: 0, depthWrite: false })
      );
      const halo = new THREE.Mesh(new THREE.SphereGeometry(0.75, 16, 12), haloMat);
      halo.position.set(0, 0.58, 0);
      group.add(halo);

      updateDynamic = (_c, reading) => {
        const p = Math.abs(reading?.power ?? 0);
        const norm = Math.min(1, p / 6);
        filMat.emissiveIntensity = norm * 4.5;
        haloMat.opacity = norm * 0.28;
      };
      break;
    }

    case 'motor': {
      addTwoPinLeads(group, mats, 0.45, 0.14);
      const body = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.46, 0.62, 24), mats.aluminum);
      body.position.set(0, 0.34, 0);
      body.castShadow = true;
      group.add(body);
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.45, 0.12, 24), mats.plasticSlate);
      cap.position.set(0, 0.66, 0);
      group.add(cap);

      const rotor = new THREE.Group();
      rotor.position.set(0, 0.82, 0);
      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.26, 12), mats.steel);
      rotor.add(shaft);
      for (let b = 0; b < 3; b++) {
        const blade = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.035, 0.14), mats.epoxyOrange);
        blade.position.set(Math.cos((b * Math.PI * 2) / 3) * 0.3, 0.1, Math.sin((b * Math.PI * 2) / 3) * 0.3);
        blade.rotation.y = -(b * Math.PI * 2) / 3;
        blade.castShadow = true;
        rotor.add(blade);
      }
      group.add(rotor);

      updateDynamic = (_c, reading, dt) => {
        const current = reading?.current ?? 0;
        const omega = Math.max(-14, Math.min(14, current * 35));
        rotor.rotation.y += omega * dt;
      };
      break;
    }

    case 'potentiometer': {
      addTwoPinLeads(group, mats, 0.46, 0.16);
      const base = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.48, 0.32, 24), mats.epoxyBlue);
      base.position.set(0, 0.16, 0);
      base.castShadow = true;
      group.add(base);
      const knobGrp = new THREE.Group();
      knobGrp.position.set(0, 0.46, 0);
      const knob = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.32, 0.32, 20), mats.plasticSlate);
      knob.castShadow = true;
      knobGrp.add(knob);
      const indicator = new THREE.Mesh(
        new THREE.BoxGeometry(0.045, 0.04, 0.22),
        mats.plasticCream
      );
      indicator.position.set(0, 0.17, -0.09);
      knobGrp.add(indicator);
      group.add(knobGrp);
      updateDynamic = (c) => {
        const wiper = c.secondary ?? 0.5;
        knobGrp.rotation.y = (0.5 - wiper) * Math.PI * 1.4;
      };
      break;
    }

    case 'switch':
    case 'spdt':
    case 'dpst': {
      const baseW = 1.1;
      const baseD = comp.type === 'switch' ? 0.6 : 1.05;
      const base = new THREE.Mesh(new THREE.BoxGeometry(baseW, 0.26, baseD), mats.plasticSlate);
      base.position.y = 0.13;
      base.castShadow = true;
      group.add(base);
      if (comp.type === 'switch') {
        addTwoPinLeads(group, mats, 0.55, 0.13);
      } else {
        for (const px of [-1, 1]) {
          for (const pz of [-0.5, 0.5]) {
            const p = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.2, 8), mats.brass);
            p.position.set(px, 0.1, pz);
            group.add(p);
          }
        }
      }
      const pivot = new THREE.Group();
      pivot.position.set(0, 0.28, 0);
      const lever = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.07, 0.58, 12), mats.steel);
      lever.position.y = 0.28;
      lever.castShadow = true;
      pivot.add(lever);
      const tip = new THREE.Mesh(new THREE.SphereGeometry(0.09, 12, 12), mats.plasticRed);
      tip.position.y = 0.58;
      pivot.add(tip);
      group.add(pivot);

      updateDynamic = (c) => {
        const closed = Boolean(c.isClosed);
        pivot.rotation.z = closed ? -0.45 : 0.45;
      };
      break;
    }

    case 'button': {
      addTwoPinLeads(group, mats, 0.45, 0.14);
      const housing = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.28, 0.76), mats.plasticCream);
      housing.position.y = 0.14;
      housing.castShadow = true;
      group.add(housing);
      const plunger = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.26, 0.28, 20), mats.plasticRed);
      plunger.position.y = 0.36;
      plunger.castShadow = true;
      group.add(plunger);
      updateDynamic = (c) => {
        plunger.position.y = c.isClosed ? 0.28 : 0.38;
      };
      break;
    }

    case 'relay': {
      // Translucent blue sugar-cube relay showing copper coil
      for (const px of [-1, 1]) {
        for (const pz of [-0.5, 0.5]) {
          const p = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.2, 8), mats.brass);
          p.position.set(px, 0.1, pz);
          group.add(p);
        }
      }
      const coil = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.55, 16), mats.copper);
      coil.position.set(-0.22, 0.38, 0);
      group.add(coil);
      const armature = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.48, 0.08), mats.steel);
      armature.position.set(0.26, 0.38, 0);
      group.add(armature);
      const relayCaseMat = ownMat(
        new THREE.MeshPhysicalMaterial({
          color: 0x2563eb,
          transparent: true,
          opacity: 0.45,
          roughness: 0.18,
          depthWrite: false,
        })
      );
      const caseBox = new THREE.Mesh(new THREE.BoxGeometry(1.16, 0.72, 1.0), relayCaseMat);
      caseBox.position.y = 0.38;
      caseBox.renderOrder = 2;
      group.add(caseBox);

      updateDynamic = (_c, reading) => {
        const closed = (reading?.extraNum ?? 0) > 0.5;
        armature.position.x = closed ? 0.14 : 0.28;
      };
      break;
    }

    case 'fuse':
    case 'mcb': {
      addTwoPinLeads(group, mats, 0.56, 0.26);
      if (comp.type === 'fuse') {
        const capL = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 0.22, 16), mats.brass);
        capL.rotation.z = Math.PI / 2;
        capL.position.set(-0.46, 0.26, 0);
        group.add(capL);
        const capR = capL.clone();
        capR.position.x = 0.46;
        group.add(capR);
        const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.7, 16), mats.glassClear);
        tube.rotation.z = Math.PI / 2;
        tube.position.y = 0.26;
        tube.renderOrder = 2;
        group.add(tube);
        if (!comp.isBlown) {
          const filament = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.7, 8), mats.copper);
          filament.rotation.z = Math.PI / 2;
          filament.position.y = 0.26;
          group.add(filament);
        }
      } else {
        const body = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.8, 0.62), mats.plasticCream);
        body.position.y = 0.42;
        body.castShadow = true;
        group.add(body);
        const mcbLever = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.28, 0.34), comp.isBlown ? mats.plasticRed : mats.plasticGreen);
        mcbLever.position.set(0, 0.86, 0);
        mcbLever.rotation.z = comp.isBlown ? -0.55 : 0.45;
        group.add(mcbLever);
      }
      break;
    }

    case 'diode':
    case 'schottky':
    case 'zener': {
      addTwoPinLeads(group, mats, 0.48, 0.26);
      const bodyMat = comp.type === 'zener' ? mats.epoxyBlue : mats.epoxyBlack;
      const body = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.86, 16), bodyMat);
      body.rotation.z = Math.PI / 2;
      body.position.y = 0.26;
      body.castShadow = true;
      group.add(body);
      const bandMat = comp.type === 'schottky' ? mats.brass : mats.steel;
      const band = new THREE.Mesh(new THREE.CylinderGeometry(0.176, 0.176, 0.14, 16), bandMat);
      band.rotation.z = Math.PI / 2;
      band.position.set(0.24, 0.26, 0);
      group.add(band);
      break;
    }

    case 'mov': {
      addTwoPinLeads(group, mats, 0.28, 0.2);
      const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.36, 0.18, 20), mats.epoxyBlue);
      disc.rotation.x = Math.PI / 2;
      disc.position.y = 0.42;
      disc.castShadow = true;
      group.add(disc);
      break;
    }

    case 'ldr':
    case 'thermistor': {
      addTwoPinLeads(group, mats, 0.26, 0.2);
      const head = new THREE.Mesh(
        new THREE.CylinderGeometry(0.3, 0.3, 0.16, 20),
        comp.type === 'ldr' ? mats.epoxyOrange : mats.epoxyBlue
      );
      head.position.y = 0.4;
      head.castShadow = true;
      group.add(head);
      break;
    }

    case 'npn':
    case 'pnp':
    case 'nmos':
    case 'pmos':
    case 'scr': {
      // TO-220 / TO-92 upright semiconductor package seated over its 3 pins
      const body = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.62, 0.32), mats.epoxyBlack);
      body.position.set(0.18, 0.56, 0);
      body.castShadow = true;
      group.add(body);
      const tab = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.32, 0.08), mats.aluminum);
      tab.position.set(0.18, 0.94, -0.12);
      tab.castShadow = true;
      group.add(tab);
      const pins: Array<[number, number]> = [
        [-1.0, 0],
        [0.5, -1.0],
        [0.5, 1.0],
      ];
      for (const [px, pz] of pins) {
        const p = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, 0.32, 8), mats.steel);
        p.position.set(px, 0.16, pz);
        group.add(p);
      }
      break;
    }

    case 'vreg': {
      const body = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.64, 0.36), mats.epoxyBlack);
      body.position.set(0, 0.54, 0);
      body.castShadow = true;
      group.add(body);
      const tab = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.34, 0.08), mats.aluminum);
      tab.position.set(0, 0.92, -0.14);
      group.add(tab);
      for (const [px, pz] of [
        [-1, 0],
        [0, 1],
        [1, 0],
      ] as Array<[number, number]>) {
        const p = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.25, 8), mats.steel);
        p.position.set(px, 0.12, pz);
        group.add(p);
      }
      break;
    }

    case 'hex_display': {
      const bezel = new THREE.Mesh(new THREE.BoxGeometry(1.06, 0.38, 1.65), mats.epoxyBlack);
      bezel.position.set(0, 0.19, -0.2);
      bezel.castShadow = true;
      group.add(bezel);
      const segGeomH = new THREE.BoxGeometry(0.42, 0.03, 0.08);
      const segGeomV = new THREE.BoxGeometry(0.08, 0.03, 0.42);
      const segCoords: Array<[number, number, boolean]> = [
        [0, -0.68, true],   // a
        [0.24, -0.44, false], // b
        [0.24, 0.04, false],  // c
        [0, 0.28, true],    // d
        [-0.24, 0.04, false], // e
        [-0.24, -0.44, false], // f
        [0, -0.2, true],    // g
      ];
      const segMats = segCoords.map(() =>
        ownMat(new THREE.MeshStandardMaterial({ color: 0x3f1d1d, emissive: 0xef4444, emissiveIntensity: 0.05 }))
      );
      segCoords.forEach(([x, z, horiz], i) => {
        const s = new THREE.Mesh(horiz ? segGeomH : segGeomV, segMats[i]);
        s.position.set(x, 0.39, z);
        group.add(s);
      });
      const HEX_MASKS = [
        0x3f, 0x06, 0x5b, 0x4f, 0x66, 0x6d, 0x7d, 0x07,
        0x7f, 0x6f, 0x77, 0x7c, 0x39, 0x5e, 0x79, 0x71,
      ];
      updateDynamic = (_c, reading) => {
        const val = Math.max(0, Math.min(15, Math.round(reading?.extraNum ?? 0)));
        const mask = HEX_MASKS[val] ?? 0;
        for (let b = 0; b < 7; b++) {
          const on = (mask & (1 << b)) !== 0;
          segMats[b].emissiveIntensity = on ? 2.6 : 0.04;
          segMats[b].color.setHex(on ? 0xff6b6b : 0x2b1616);
        }
      };
      break;
    }

    case 'voltmeter':
    case 'ammeter': {
      addTwoPinLeads(group, mats, 0.52, 0.24);
      const caseBox = new THREE.Mesh(new THREE.BoxGeometry(1.04, 0.52, 0.72), mats.plasticCream);
      caseBox.position.y = 0.26;
      caseBox.castShadow = true;
      group.add(caseBox);
      const accent = comp.type === 'voltmeter' ? '#fbbf24' : '#38bdf8';
      const title = comp.type === 'voltmeter' ? 'VOLTMETER' : 'AMMETER';
      let lastText = '';
      const faceTex = ownTex(makeMeterCanvas(title, '0.00', accent));
      const screen = new THREE.Mesh(
        new THREE.PlaneGeometry(0.92, 0.52),
        ownMat(new THREE.MeshBasicMaterial({ map: faceTex }))
      );
      screen.rotation.x = -Math.PI / 2;
      screen.position.y = 0.525;
      group.add(screen);

      updateDynamic = (_c, reading) => {
        const txt =
          comp.type === 'voltmeter'
            ? formatVoltage(reading?.voltage ?? 0)
            : formatCurrent(reading?.current ?? 0);
        if (txt === lastText) return;
        lastText = txt;
        const c = faceTex.image as HTMLCanvasElement;
        const ctx = c.getContext('2d')!;
        ctx.fillStyle = '#0d1520';
        ctx.fillRect(0, 0, 256, 144);
        ctx.strokeStyle = '#334155';
        ctx.lineWidth = 4;
        ctx.strokeRect(4, 4, 248, 136);
        ctx.fillStyle = '#94a3b8';
        ctx.font = '600 22px "IBM Plex Sans", sans-serif';
        ctx.textAlign = 'left';
        ctx.fillText(title, 18, 34);
        ctx.fillStyle = accent;
        ctx.font = '600 48px "IBM Plex Mono", monospace';
        ctx.textAlign = 'right';
        ctx.fillText(txt, 238, 102);
        faceTex.needsUpdate = true;
      };
      break;
    }

    case 'buzzer':
    case 'speaker': {
      addTwoPinLeads(group, mats, 0.42, 0.14);
      const cyl = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.48, 0.36, 24), mats.epoxyBlack);
      cyl.position.y = 0.22;
      cyl.castShadow = true;
      group.add(cyl);
      const cone = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.38, 0.1, 24), mats.plasticSlate);
      cone.position.y = 0.42;
      group.add(cone);
      const cap = new THREE.Mesh(new THREE.SphereGeometry(0.14, 16, 10), mats.aluminum);
      cap.scale.y = 0.45;
      cap.position.y = 0.45;
      group.add(cap);
      updateDynamic = (_c, reading) => {
        const active = Math.abs(reading?.current ?? 0) > 0.01;
        cap.position.y = active ? 0.45 + Math.sin(performance.now() * 0.04) * 0.025 : 0.45;
      };
      break;
    }

    case 'logic_in':
    case 'logic_out': {
      const box = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.3, 0.68), mats.plasticSlate);
      box.position.y = 0.15;
      box.castShadow = true;
      group.add(box);
      const lampMat = ownMat(
        new THREE.MeshStandardMaterial({
          color: 0x0ea5e9,
          emissive: 0x0ea5e9,
          emissiveIntensity: 0.05,
          roughness: 0.22,
        })
      );
      const dome = new THREE.Mesh(new THREE.SphereGeometry(0.22, 16, 12), lampMat);
      dome.position.y = 0.34;
      group.add(dome);
      updateDynamic = (c, reading) => {
        const on = c.type === 'logic_in' ? Boolean(c.isClosed) : Boolean(reading?.logicHigh);
        lampMat.color.setHex(on ? 0x22c55e : 0x475569);
        lampMat.emissive.setHex(on ? 0x22c55e : 0x000000);
        lampMat.emissiveIntensity = on ? 2.1 : 0;
      };
      break;
    }

    default: {
      // Logic gates, Op-Amp, DIP IC packages
      const body = new THREE.Mesh(new THREE.BoxGeometry(1.16, 0.32, 0.96), mats.epoxyBlack);
      body.position.y = 0.28;
      body.castShadow = true;
      body.receiveShadow = true;
      group.add(body);
      addDipPins(group, mats, [-0.42, -0.14, 0.14, 0.42], 0.5);
      const topTex = ownTex(
        makeTextTexture([COMPONENT_CATALOG[comp.type].shortName.toUpperCase()], '#1e242c', '#e2e8f0', 256, 144, 42)
      );
      const label = new THREE.Mesh(
        new THREE.PlaneGeometry(0.98, 0.72),
        ownMat(new THREE.MeshBasicMaterial({ map: topTex }))
      );
      label.rotation.x = -Math.PI / 2;
      label.position.y = 0.445;
      group.add(label);
      break;
    }
  }

  // Invisible simplified proxy collision box for fast, reliable raycasting
  const hitGeo = new THREE.BoxGeometry(
    comp.type === 'vcc' || comp.type === 'ground' ? 0.9 : 1.9,
    1.1,
    comp.type === 'hex_display' || comp.type === 'relay' || comp.type === 'transformer' ? 1.8 : 1.2
  );
  localGeos.push(hitGeo);
  const hitMat = ownMat(new THREE.MeshBasicMaterial({ visible: false }));
  const hitBox = new THREE.Mesh(hitGeo, hitMat);
  hitBox.position.y = 0.5;
  hitBox.userData = { componentId: comp.id };
  hitBox.layers.set(1);
  group.add(hitBox);

  // Position & rotation matching 2D schematic coordinates (x -> X, y -> Z, rotation -> -Y)
  group.position.set(comp.x * GRID_TO_3D, 0.14, comp.y * GRID_TO_3D);
  group.rotation.y = (-comp.rotation * Math.PI) / 180;

  return {
    group,
    hitBox,
    signature,
    updateDynamic,
    dispose: () => {
      for (const g of localGeos) g.dispose();
      for (const m of localMats) m.dispose();
      for (const t of localTexs) t.dispose();
    },
  };
}
