import type { CircuitPreset } from '../types/circuit';

export const CIRCUIT_PRESETS: CircuitPreset[] = [
  {
    id: 'led-resistor',
    name: 'LED & Current-Limiting Resistor',
    category: 'Basics',
    summary: '9V DC battery powering a red LED through a 330Ω resistor with switch and ammeter.',
    initialProbes: ['led1', 'r1'],
    timebaseMs: 2500,
    data: {
      components: [
        { id: 'v1', type: 'battery', label: 'V1', x: 180, y: 260, rotation: 90, value: 9 },
        { id: 'sw1', type: 'switch', label: 'SW1', x: 280, y: 160, rotation: 0, value: 0, isClosed: true },
        { id: 'r1', type: 'resistor', label: 'R1', x: 420, y: 160, rotation: 0, value: 330, probed: true, probeColor: '#f59e0b' },
        { id: 'am1', type: 'ammeter', label: 'AM1', x: 540, y: 220, rotation: 90, value: 0 },
        { id: 'led1', type: 'led', label: 'LED1', x: 540, y: 320, rotation: 90, value: 1.85, color: 'red', probed: true, probeColor: '#06b6d4' },
        { id: 'vm1', type: 'voltmeter', label: 'VM1', x: 660, y: 320, rotation: 90, value: 0 },
        { id: 'g1', type: 'ground', label: 'GND1', x: 180, y: 400, rotation: 0, value: 0 },
      ],
      wires: [
        // V1+ (180,220) -> (180,160) -> SW1-L (240,160)
        { id: 'w1', x1: 180, y1: 220, x2: 180, y2: 160 },
        { id: 'w2', x1: 180, y1: 160, x2: 240, y2: 160 },
        // SW1-R (320,160) -> R1-L (380,160)
        { id: 'w3', x1: 320, y1: 160, x2: 380, y2: 160 },
        // R1-R (460,160) -> (540,160) -> AM1-T (540,180)
        { id: 'w4', x1: 460, y1: 160, x2: 540, y2: 160 },
        { id: 'w5', x1: 540, y1: 160, x2: 540, y2: 180 },
        // AM1-B (540,260) -> LED1-T (540,280)
        { id: 'w6', x1: 540, y1: 260, x2: 540, y2: 280 },
        // LED1-B (540,360) -> (540,380) -> (180,380) -> V1- (180,300)
        { id: 'w7', x1: 540, y1: 360, x2: 540, y2: 380 },
        { id: 'w8', x1: 540, y1: 380, x2: 180, y2: 380 },
        { id: 'w9', x1: 180, y1: 380, x2: 180, y2: 300 },
        // Voltmeter parallel across LED1
        { id: 'w10', x1: 540, y1: 280, x2: 660, y2: 280 },
        { id: 'w11', x1: 540, y1: 360, x2: 660, y2: 360 },
      ],
    },
  },
  {
    id: 'series-parallel-lamps',
    name: 'Parallel Lamps with Switches',
    category: 'Basics',
    summary: 'Two independent 12V lamp branches plus a blue indicator LED. Toggle each switch live.',
    initialProbes: ['lmp1', 'lmp2'],
    timebaseMs: 2500,
    data: {
      components: [
        { id: 'v1', type: 'battery', label: 'V1', x: 160, y: 260, rotation: 90, value: 12 },
        { id: 'sw1', type: 'switch', label: 'SW1', x: 300, y: 200, rotation: 90, value: 0, isClosed: true },
        { id: 'lmp1', type: 'lamp', label: 'LMP1', x: 300, y: 300, rotation: 90, value: 48, probed: true, probeColor: '#f59e0b' },
        { id: 'sw2', type: 'switch', label: 'SW2', x: 480, y: 200, rotation: 90, value: 0, isClosed: true },
        { id: 'lmp2', type: 'lamp', label: 'LMP2', x: 480, y: 300, rotation: 90, value: 96, probed: true, probeColor: '#06b6d4' },
        { id: 'r1', type: 'resistor', label: 'R1', x: 640, y: 200, rotation: 90, value: 470 },
        { id: 'led1', type: 'led', label: 'LED1', x: 640, y: 300, rotation: 90, value: 3.0, color: 'blue' },
        { id: 'g1', type: 'ground', label: 'GND1', x: 160, y: 380, rotation: 0, value: 0 },
      ],
      wires: [
        // Top bus (y=140)
        { id: 'w1', x1: 160, y1: 220, x2: 160, y2: 140 },
        { id: 'w2', x1: 160, y1: 140, x2: 300, y2: 140 },
        { id: 'w3', x1: 300, y1: 140, x2: 480, y2: 140 },
        { id: 'w4', x1: 480, y1: 140, x2: 640, y2: 140 },
        // Branch 1: SW1 (300,160..240) -> LMP1 (300,260..340)
        { id: 'w5', x1: 300, y1: 140, x2: 300, y2: 160 },
        { id: 'w6', x1: 300, y1: 240, x2: 300, y2: 260 },
        { id: 'w7', x1: 300, y1: 340, x2: 300, y2: 360 },
        // Branch 2: SW2 (480,160..240) -> LMP2 (480,260..340)
        { id: 'w8', x1: 480, y1: 140, x2: 480, y2: 160 },
        { id: 'w9', x1: 480, y1: 240, x2: 480, y2: 260 },
        { id: 'w10', x1: 480, y1: 340, x2: 480, y2: 360 },
        // Branch 3: R1 (640,160..240) -> LED1 (640,260..340)
        { id: 'w11', x1: 640, y1: 140, x2: 640, y2: 160 },
        { id: 'w12', x1: 640, y1: 240, x2: 640, y2: 260 },
        { id: 'w13', x1: 640, y1: 340, x2: 640, y2: 360 },
        // Bottom bus (y=360)
        { id: 'w14', x1: 160, y1: 300, x2: 160, y2: 360 },
        { id: 'w15', x1: 160, y1: 360, x2: 640, y2: 360 },
      ],
    },
  },
  {
    id: 'voltage-divider',
    name: 'Voltage Divider & Potentiometer',
    category: 'Basics',
    summary: 'Adjustable voltage divider with live voltmeter probes. Drag the RV1 dial slider to tune Vout.',
    initialProbes: ['r1', 'rv1'],
    timebaseMs: 2500,
    data: {
      components: [
        { id: 'v1', type: 'battery', label: 'V1', x: 180, y: 260, rotation: 90, value: 12 },
        { id: 'r1', type: 'resistor', label: 'R1', x: 340, y: 200, rotation: 90, value: 1000, probed: true, probeColor: '#f59e0b' },
        { id: 'rv1', type: 'potentiometer', label: 'RV1', x: 340, y: 320, rotation: 90, value: 2000, secondary: 0.5, probed: true, probeColor: '#06b6d4' },
        { id: 'vm1', type: 'voltmeter', label: 'VM1', x: 520, y: 320, rotation: 90, value: 0 },
        { id: 'r2', type: 'resistor', label: 'R2', x: 640, y: 320, rotation: 90, value: 10000 },
        { id: 'g1', type: 'ground', label: 'GND1', x: 180, y: 400, rotation: 0, value: 0 },
      ],
      wires: [
        { id: 'w1', x1: 180, y1: 220, x2: 180, y2: 160 },
        { id: 'w2', x1: 180, y1: 160, x2: 340, y2: 160 },
        // R1-B (340,240) -> RV1-T (340,280)
        { id: 'w3', x1: 340, y1: 240, x2: 340, y2: 280 },
        // Midpoint tap (340,260) -> VM1-T (520,280) and R2-T (640,280)
        { id: 'w4', x1: 340, y1: 260, x2: 520, y2: 260 },
        { id: 'w5', x1: 520, y1: 260, x2: 520, y2: 280 },
        { id: 'w6', x1: 520, y1: 260, x2: 640, y2: 260 },
        { id: 'w7', x1: 640, y1: 260, x2: 640, y2: 280 },
        // Bottom return bus at y=380
        { id: 'w8', x1: 340, y1: 360, x2: 340, y2: 380 },
        { id: 'w9', x1: 520, y1: 360, x2: 520, y2: 380 },
        { id: 'w10', x1: 640, y1: 360, x2: 640, y2: 380 },
        { id: 'w11', x1: 180, y1: 300, x2: 180, y2: 380 },
        { id: 'w12', x1: 180, y1: 380, x2: 640, y2: 380 },
      ],
    },
  },
  {
    id: 'rc-charging',
    name: 'RC Charging & Oscilloscope',
    category: 'Analog & RC',
    summary: 'Charge a 1000μF capacitor through 1kΩ and watch the exponential curve live on the scope.',
    initialProbes: ['c1', 'r1'],
    timebaseMs: 4000,
    data: {
      components: [
        { id: 'v1', type: 'battery', label: 'V1', x: 180, y: 260, rotation: 90, value: 10 },
        { id: 'sw1', type: 'switch', label: 'CHARGE', x: 280, y: 160, rotation: 0, value: 0, isClosed: true },
        { id: 'r1', type: 'resistor', label: 'R1', x: 420, y: 160, rotation: 0, value: 1000, probed: true, probeColor: '#f59e0b' },
        { id: 'c1', type: 'capacitor', label: 'C1', x: 520, y: 280, rotation: 90, value: 1000e-6, probed: true, probeColor: '#06b6d4' },
        { id: 'sw2', type: 'switch', label: 'DISCH', x: 600, y: 280, rotation: 90, value: 0, isClosed: false },
        { id: 'r2', type: 'resistor', label: 'R2', x: 600, y: 200, rotation: 90, value: 470 },
        { id: 'vm1', type: 'voltmeter', label: 'VM1', x: 700, y: 280, rotation: 90, value: 0 },
        { id: 'g1', type: 'ground', label: 'GND1', x: 180, y: 400, rotation: 0, value: 0 },
      ],
      wires: [
        { id: 'w1', x1: 180, y1: 220, x2: 180, y2: 160 },
        { id: 'w2', x1: 180, y1: 160, x2: 240, y2: 160 },
        { id: 'w3', x1: 320, y1: 160, x2: 380, y2: 160 },
        { id: 'w4', x1: 460, y1: 160, x2: 520, y2: 160 },
        { id: 'w5', x1: 520, y1: 160, x2: 520, y2: 240 },
        { id: 'w6', x1: 520, y1: 320, x2: 520, y2: 380 },
        { id: 'w7', x1: 520, y1: 380, x2: 180, y2: 380 },
        { id: 'w8', x1: 180, y1: 380, x2: 180, y2: 300 },
        // Discharge branch (R2 + DISCH switch)
        { id: 'w9', x1: 520, y1: 160, x2: 600, y2: 160 },
        { id: 'w10', x1: 600, y1: 320, x2: 600, y2: 380 },
        // Voltmeter branch
        { id: 'w11', x1: 600, y1: 160, x2: 700, y2: 160 },
        { id: 'w12', x1: 700, y1: 160, x2: 700, y2: 240 },
        { id: 'w13', x1: 700, y1: 320, x2: 700, y2: 380 },
        { id: 'w14', x1: 700, y1: 380, x2: 520, y2: 380 },
      ],
    },
  },
  {
    id: 'half-wave-rectifier',
    name: 'Half-Wave AC Rectifier',
    category: 'AC & Power',
    summary: 'Converts sinusoidal AC input into pulsed DC using a silicon diode and filter capacitor.',
    initialProbes: ['vac1', 'r1'],
    timebaseMs: 2500,
    data: {
      components: [
        { id: 'vac1', type: 'ac_source', label: 'VAC1', x: 180, y: 260, rotation: 90, value: 12, secondary: 1.5, probed: true, probeColor: '#f59e0b' },
        { id: 'd1', type: 'diode', label: 'D1', x: 320, y: 160, rotation: 0, value: 0.7 },
        { id: 'sw1', type: 'switch', label: 'SW1', x: 460, y: 200, rotation: 90, value: 0, isClosed: true },
        { id: 'c1', type: 'capacitor', label: 'C1', x: 460, y: 300, rotation: 90, value: 1000e-6 },
        { id: 'r1', type: 'resistor', label: 'R1', x: 600, y: 260, rotation: 90, value: 1000, probed: true, probeColor: '#06b6d4' },
        { id: 'g1', type: 'ground', label: 'GND1', x: 180, y: 400, rotation: 0, value: 0 },
      ],
      wires: [
        { id: 'w1', x1: 180, y1: 220, x2: 180, y2: 160 },
        { id: 'w2', x1: 180, y1: 160, x2: 280, y2: 160 },
        { id: 'w3', x1: 360, y1: 160, x2: 460, y2: 160 },
        { id: 'w4', x1: 460, y1: 160, x2: 600, y2: 160 },
        { id: 'w5', x1: 460, y1: 240, x2: 460, y2: 260 },
        { id: 'w6', x1: 600, y1: 160, x2: 600, y2: 220 },
        { id: 'w7', x1: 460, y1: 340, x2: 460, y2: 380 },
        { id: 'w8', x1: 600, y1: 300, x2: 600, y2: 380 },
        { id: 'w9', x1: 180, y1: 300, x2: 180, y2: 380 },
        { id: 'w10', x1: 180, y1: 380, x2: 600, y2: 380 },
      ],
    },
  },
  {
    id: 'full-wave-bridge',
    name: 'Full-Wave Bridge Rectifier',
    category: 'AC & Power',
    summary: 'Classic 4-diode bridge converting both AC half-cycles into smooth DC across the load resistor.',
    initialProbes: ['vac1', 'r1'],
    timebaseMs: 2500,
    data: {
      components: [
        { id: 'vac1', type: 'ac_source', label: 'VAC1', x: 160, y: 260, rotation: 90, value: 12, secondary: 1.5, probed: true, probeColor: '#f59e0b' },
        { id: 'd1', type: 'diode', label: 'D1', x: 320, y: 180, rotation: 0, value: 0.7 },
        { id: 'd2', type: 'diode', label: 'D2', x: 460, y: 180, rotation: 180, value: 0.7 },
        { id: 'd3', type: 'diode', label: 'D3', x: 320, y: 340, rotation: 180, value: 0.7 },
        { id: 'd4', type: 'diode', label: 'D4', x: 460, y: 340, rotation: 0, value: 0.7 },
        { id: 'r1', type: 'resistor', label: 'R1', x: 640, y: 260, rotation: 90, value: 680, probed: true, probeColor: '#06b6d4' },
        { id: 'g1', type: 'ground', label: 'GND1', x: 640, y: 380, rotation: 0, value: 0 },
      ],
      wires: [
        // Top AC terminal (160,220) -> left bridge node (280,180) and D3 anode? Wait D3 rotated 180: anode on right (360), cathode on left (280).
        // Standard bridge:
        //   AC+ node A connects to D1 anode (280,180) and D3 cathode (280,340).
        //   AC- node B connects to D2 cathode? No:
        //   DC+ node is between D1 cathode (360,180) and D2 cathode (420,180).
        //   Wait D2 rot=180 has pin0 (anode) on right (500), pin1 (cathode) on left (420)! So (360,180)-(420,180) IS DC+.
        //   DC- node is between D3 anode (360,340) and D4 anode (420,340)!
        //   So: node A = (280,180) & (280,340) -> AC+ (160,220)
        //       node B = (500,180) & (500,340) -> AC- (160,300)
        //   Connect DC+ (390,180) -> R1 top (640,220)
        //   Connect DC- (390,340) -> R1 bottom (640,300)
        { id: 'w1', x1: 160, y1: 220, x2: 160, y2: 140 },
        { id: 'w2', x1: 160, y1: 140, x2: 240, y2: 140 },
        { id: 'w3', x1: 240, y1: 140, x2: 240, y2: 180 },
        { id: 'w4', x1: 240, y1: 180, x2: 280, y2: 180 },
        { id: 'w5', x1: 240, y1: 180, x2: 240, y2: 340 },
        { id: 'w6', x1: 240, y1: 340, x2: 280, y2: 340 },
        // Node B (AC-)
        { id: 'w7', x1: 160, y1: 300, x2: 160, y2: 400 },
        { id: 'w8', x1: 160, y1: 400, x2: 540, y2: 400 },
        { id: 'w9', x1: 540, y1: 400, x2: 540, y2: 340 },
        { id: 'w10', x1: 540, y1: 340, x2: 500, y2: 340 },
        { id: 'w11', x1: 540, y1: 340, x2: 540, y2: 180 },
        { id: 'w12', x1: 540, y1: 180, x2: 500, y2: 180 },
        // DC+ bus
        { id: 'w13', x1: 360, y1: 180, x2: 420, y2: 180 },
        { id: 'w14', x1: 380, y1: 180, x2: 380, y2: 120 },
        { id: 'w15', x1: 380, y1: 120, x2: 640, y2: 120 },
        { id: 'w16', x1: 640, y1: 120, x2: 640, y2: 220 },
        // DC- bus
        { id: 'w17', x1: 360, y1: 340, x2: 420, y2: 340 },
        { id: 'w18', x1: 380, y1: 340, x2: 380, y2: 360 },
        { id: 'w19', x1: 380, y1: 360, x2: 640, y2: 360 },
        { id: 'w20', x1: 640, y1: 360, x2: 640, y2: 300 },
      ],
    },
  },
  {
    id: 'fuse-protection',
    name: 'Fuse Protection & DC Motor',
    category: 'Protection & Wiring',
    summary: 'Motor powered through a 400mA safety fuse. Close the Fault switch to test the fuse tripping!',
    initialProbes: ['m1', 'f1'],
    timebaseMs: 2500,
    data: {
      components: [
        { id: 'v1', type: 'battery', label: 'V1', x: 180, y: 260, rotation: 90, value: 12 },
        { id: 'f1', type: 'fuse', label: 'F1', x: 300, y: 160, rotation: 0, value: 0.5, isBlown: false, probed: true, probeColor: '#f43f5e' },
        { id: 'am1', type: 'ammeter', label: 'AM1', x: 420, y: 160, rotation: 0, value: 0 },
        { id: 'sw1', type: 'switch', label: 'FAULT', x: 500, y: 260, rotation: 90, value: 0, isClosed: false },
        { id: 'm1', type: 'motor', label: 'M1', x: 600, y: 260, rotation: 90, value: 36, probed: true, probeColor: '#06b6d4' },
        { id: 'g1', type: 'ground', label: 'GND1', x: 180, y: 380, rotation: 0, value: 0 },
      ],
      wires: [
        { id: 'w1', x1: 180, y1: 220, x2: 180, y2: 160 },
        { id: 'w2', x1: 180, y1: 160, x2: 260, y2: 160 },
        { id: 'w3', x1: 340, y1: 160, x2: 380, y2: 160 },
        { id: 'w4', x1: 460, y1: 160, x2: 600, y2: 160 },
        { id: 'w5', x1: 600, y1: 160, x2: 600, y2: 220 },
        { id: 'w6', x1: 600, y1: 300, x2: 600, y2: 360 },
        { id: 'w7', x1: 600, y1: 360, x2: 180, y2: 360 },
        { id: 'w8', x1: 180, y1: 360, x2: 180, y2: 300 },
        // Fault branch in parallel with motor
        { id: 'w9', x1: 500, y1: 220, x2: 500, y2: 160 },
        { id: 'w10', x1: 500, y1: 300, x2: 500, y2: 360 },
      ],
    },
  },
  {
    id: 'npn-transistor-switch',
    name: 'NPN Transistor LED Driver',
    category: 'Semiconductors',
    summary: 'Small base current (~0.4mA) through a push button triggers the NPN transistor to power the lamp.',
    initialProbes: ['q1', 'lmp1'],
    timebaseMs: 2500,
    data: {
      components: [
        { id: 'v1', type: 'battery', label: 'V1', x: 160, y: 280, rotation: 90, value: 9 },
        { id: 'sw1', type: 'switch', label: 'SW1', x: 260, y: 280, rotation: 0, value: 0, isClosed: true },
        { id: 'r1', type: 'resistor', label: 'R1', x: 380, y: 280, rotation: 0, value: 10000 },
        { id: 'q1', type: 'npn', label: 'Q1', x: 480, y: 280, rotation: 0, value: 100, probed: true, probeColor: '#f59e0b' },
        { id: 'lmp1', type: 'lamp', label: 'LMP1', x: 500, y: 180, rotation: 90, value: 48, probed: true, probeColor: '#06b6d4' },
        { id: 'g1', type: 'ground', label: 'GND1', x: 500, y: 380, rotation: 0, value: 0 },
      ],
      wires: [
        // Power rail from V1+ (160,240) up to y=120 and over to LMP1 top (500,140)
        { id: 'w1', x1: 160, y1: 240, x2: 160, y2: 120 },
        { id: 'w2', x1: 160, y1: 120, x2: 500, y2: 120 },
        { id: 'w3', x1: 500, y1: 120, x2: 500, y2: 140 },
        // Also feed base switch from V1+ rail (160,280 -> 220,280)
        { id: 'w4', x1: 160, y1: 240, x2: 200, y2: 240 },
        { id: 'w5', x1: 200, y1: 240, x2: 200, y2: 280 },
        { id: 'w6', x1: 200, y1: 280, x2: 220, y2: 280 },
        // SW1-R (300,280) -> R1-L (340,280)
        { id: 'w7', x1: 300, y1: 280, x2: 340, y2: 280 },
        // R1-R (420,280) -> Q1 Base (440,280)
        { id: 'w8', x1: 420, y1: 280, x2: 440, y2: 280 },
        // LMP1-B (500,220) -> Q1 Collector (500,240)
        { id: 'w9', x1: 500, y1: 220, x2: 500, y2: 240 },
        // Q1 Emitter (500,320) -> Ground rail (500,360) -> V1- (160,320)
        { id: 'w10', x1: 500, y1: 320, x2: 500, y2: 360 },
        { id: 'w11', x1: 500, y1: 360, x2: 160, y2: 360 },
        { id: 'w12', x1: 160, y1: 360, x2: 160, y2: 320 },
      ],
    },
  },
  {
    id: 'zener-regulator',
    name: 'Zener Voltage Regulator',
    category: 'Semiconductors',
    summary: 'Regulates a 12V unregulated supply down to a steady 5.1V across the load resistor.',
    initialProbes: ['v1', 'r2'],
    timebaseMs: 2500,
    data: {
      components: [
        { id: 'v1', type: 'battery', label: 'V1', x: 180, y: 260, rotation: 90, value: 12, probed: true, probeColor: '#f59e0b' },
        { id: 'r1', type: 'resistor', label: 'Rs', x: 300, y: 160, rotation: 0, value: 330 },
        { id: 'dz1', type: 'zener', label: 'DZ1', x: 440, y: 260, rotation: 270, value: 5.1 },
        { id: 'r2', type: 'resistor', label: 'RL', x: 560, y: 260, rotation: 90, value: 1000, probed: true, probeColor: '#06b6d4' },
        { id: 'vm1', type: 'voltmeter', label: 'Vout', x: 680, y: 260, rotation: 90, value: 0 },
        { id: 'g1', type: 'ground', label: 'GND1', x: 180, y: 380, rotation: 0, value: 0 },
      ],
      wires: [
        { id: 'w1', x1: 180, y1: 220, x2: 180, y2: 160 },
        { id: 'w2', x1: 180, y1: 160, x2: 260, y2: 160 },
        { id: 'w3', x1: 340, y1: 160, x2: 680, y2: 160 },
        // DZ1 rot=270: pin0 (anode) bottom (440,300), pin1 (cathode) top (440,220)
        { id: 'w4', x1: 440, y1: 160, x2: 440, y2: 220 },
        { id: 'w5', x1: 440, y1: 300, x2: 440, y2: 360 },
        { id: 'w6', x1: 560, y1: 160, x2: 560, y2: 220 },
        { id: 'w7', x1: 560, y1: 300, x2: 560, y2: 360 },
        { id: 'w8', x1: 680, y1: 160, x2: 680, y2: 220 },
        { id: 'w9', x1: 680, y1: 300, x2: 680, y2: 360 },
        { id: 'w10', x1: 180, y1: 300, x2: 180, y2: 360 },
        { id: 'w11', x1: 180, y1: 360, x2: 680, y2: 360 },
      ],
    },
  },
  {
    id: 'opamp-inverting',
    name: 'Op-Amp Inverting Amplifier',
    category: 'Analog & RC',
    summary: 'Inverting amplifier with gain Av = −Rf/Rin = −2. Tune AC input or resistors live.',
    initialProbes: ['vac1', 'rload'],
    timebaseMs: 2500,
    data: {
      components: [
        { id: 'vac1', type: 'ac_source', label: 'Vin', x: 160, y: 300, rotation: 90, value: 3, secondary: 1.5, probed: true, probeColor: '#f59e0b' },
        { id: 'rin', type: 'resistor', label: 'Rin', x: 280, y: 260, rotation: 0, value: 1000 },
        { id: 'rf', type: 'resistor', label: 'Rf', x: 420, y: 160, rotation: 0, value: 2000 },
        { id: 'u1', type: 'opamp', label: 'U1', x: 420, y: 240, rotation: 0, value: 15 },
        { id: 'rload', type: 'resistor', label: 'RL', x: 580, y: 300, rotation: 90, value: 10000, probed: true, probeColor: '#06b6d4' },
        { id: 'vm1', type: 'voltmeter', label: 'Vout', x: 680, y: 300, rotation: 90, value: 0 },
        { id: 'g1', type: 'ground', label: 'GND1', x: 160, y: 380, rotation: 0, value: 0 },
      ],
      wires: [
        // Vin+ (160,260) -> Rin-L (240,260)
        { id: 'w1', x1: 160, y1: 260, x2: 240, y2: 260 },
        // Rin-R (320,260) -> OpAmp inverting pin (380,260)
        { id: 'w2', x1: 320, y1: 260, x2: 380, y2: 260 },
        // Feedback branch from inverting node (360,260) up to Rf-L (380,160)
        { id: 'w3', x1: 360, y1: 260, x2: 360, y2: 160 },
        { id: 'w4', x1: 360, y1: 160, x2: 380, y2: 160 },
        // Rf-R (460,160) -> OpAmp out (460,240)
        { id: 'w5', x1: 460, y1: 160, x2: 520, y2: 160 },
        { id: 'w6', x1: 520, y1: 160, x2: 520, y2: 240 },
        { id: 'w7', x1: 460, y1: 240, x2: 580, y2: 240 },
        // Output load & voltmeter
        { id: 'w8', x1: 580, y1: 240, x2: 580, y2: 260 },
        { id: 'w9', x1: 580, y1: 240, x2: 680, y2: 240 },
        { id: 'w10', x1: 680, y1: 240, x2: 680, y2: 260 },
        // OpAmp + (380,220) to ground rail
        { id: 'w11', x1: 340, y1: 220, x2: 380, y2: 220 },
        { id: 'w12', x1: 340, y1: 220, x2: 340, y2: 360 },
        // Ground return bus y=360
        { id: 'w13', x1: 160, y1: 340, x2: 160, y2: 360 },
        { id: 'w14', x1: 580, y1: 340, x2: 580, y2: 360 },
        { id: 'w15', x1: 680, y1: 340, x2: 680, y2: 360 },
        { id: 'w16', x1: 160, y1: 360, x2: 680, y2: 360 },
      ],
    },
  },
  {
    id: 'half-adder-logic',
    name: 'Digital Half Adder (XOR + AND)',
    category: 'Digital Logic',
    summary: 'Binary 1-bit adder: click A and B inputs (0/1) to check Sum (XOR) and Carry (AND).',
    initialProbes: ['sum_out', 'carry_out'],
    timebaseMs: 4000,
    data: {
      components: [
        { id: 'in_a', type: 'logic_in', label: 'A', x: 180, y: 180, rotation: 0, value: 5, isClosed: true },
        { id: 'in_b', type: 'logic_in', label: 'B', x: 180, y: 300, rotation: 0, value: 5, isClosed: true },
        { id: 'u_xor', type: 'xor_gate', label: 'XOR1', x: 420, y: 180, rotation: 0, value: 5 },
        { id: 'u_and', type: 'and_gate', label: 'AND1', x: 420, y: 300, rotation: 0, value: 5 },
        { id: 'sum_out', type: 'logic_out', label: 'SUM', x: 600, y: 180, rotation: 0, value: 5, probed: true, probeColor: '#06b6d4' },
        { id: 'carry_out', type: 'logic_out', label: 'CARRY', x: 600, y: 300, rotation: 0, value: 5, probed: true, probeColor: '#10b981' },
      ],
      wires: [
        // A output (220,180) -> XOR inA (380,160) & AND inA (380,280)
        { id: 'w1', x1: 220, y1: 180, x2: 280, y2: 180 },
        { id: 'w2', x1: 280, y1: 180, x2: 280, y2: 160 },
        { id: 'w3', x1: 280, y1: 160, x2: 380, y2: 160 },
        { id: 'w4', x1: 280, y1: 180, x2: 280, y2: 280 },
        { id: 'w5', x1: 280, y1: 280, x2: 380, y2: 280 },
        // B output (220,300) -> XOR inB (380,200) & AND inB (380,320)
        { id: 'w6', x1: 220, y1: 300, x2: 320, y2: 300 },
        { id: 'w7', x1: 320, y1: 300, x2: 320, y2: 200 },
        { id: 'w8', x1: 320, y1: 200, x2: 380, y2: 200 },
        { id: 'w9', x1: 320, y1: 300, x2: 320, y2: 320 },
        { id: 'w10', x1: 320, y1: 320, x2: 380, y2: 320 },
        // Outputs
        { id: 'w11', x1: 460, y1: 180, x2: 560, y2: 180 },
        { id: 'w12', x1: 460, y1: 300, x2: 560, y2: 300 },
      ],
    },
  },
  {
    id: 'staircase-wiring',
    name: 'Staircase 2-Way Light Switch',
    category: 'Protection & Wiring',
    summary: 'Classic home wiring lab: click either 2-way switch (SW1 or SW2) to toggle the lamp.',
    initialProbes: ['lmp1'],
    timebaseMs: 2500,
    data: {
      components: [
        { id: 'v1', type: 'battery', label: 'V1', x: 160, y: 260, rotation: 90, value: 12 },
        { id: 'sw1', type: 'spdt', label: 'SW1', x: 280, y: 200, rotation: 0, value: 0, isClosed: true },
        { id: 'sw2', type: 'spdt', label: 'SW2', x: 460, y: 200, rotation: 180, value: 0, isClosed: false },
        { id: 'lmp1', type: 'lamp', label: 'LMP1', x: 600, y: 260, rotation: 90, value: 48, probed: true, probeColor: '#f59e0b' },
        { id: 'g1', type: 'ground', label: 'GND1', x: 160, y: 380, rotation: 0, value: 0 },
      ],
      wires: [
        // V1+ (160,220) -> SW1 COM (240,200)
        { id: 'w1', x1: 160, y1: 220, x2: 160, y2: 200 },
        { id: 'w2', x1: 160, y1: 200, x2: 240, y2: 200 },
        // Traveler wires: SW1 top (320,180) -> SW2 top (420,180); SW1 bot (320,220) -> SW2 bot (420,220)
        { id: 'w3', x1: 320, y1: 180, x2: 420, y2: 180 },
        { id: 'w4', x1: 320, y1: 220, x2: 420, y2: 220 },
        // SW2 COM (500,200) -> LMP1 top (600,220)
        { id: 'w5', x1: 500, y1: 200, x2: 600, y2: 200 },
        { id: 'w6', x1: 600, y1: 200, x2: 600, y2: 220 },
        // Return bus
        { id: 'w7', x1: 600, y1: 300, x2: 600, y2: 360 },
        { id: 'w8', x1: 600, y1: 360, x2: 160, y2: 360 },
        { id: 'w9', x1: 160, y1: 360, x2: 160, y2: 300 },
      ],
    },
  },
  {
    id: 'transformer-psu',
    name: 'Step-Down Transformer & Rectifier',
    category: 'AC & Power',
    summary: '24V AC stepped down 2:1 to 12V AC, rectified by a diode bridge and smoothed into DC.',
    initialProbes: ['vac1', 'r1'],
    timebaseMs: 2500,
    data: {
      components: [
        { id: 'vac1', type: 'ac_source', label: '24VAC', x: 140, y: 260, rotation: 90, value: 24, secondary: 1.5, probed: true, probeColor: '#f59e0b' },
        { id: 't1', type: 'transformer', label: 'T1', x: 260, y: 260, rotation: 0, value: 0.5 },
        { id: 'd1', type: 'diode', label: 'D1', x: 420, y: 180, rotation: 0, value: 0.7 },
        { id: 'd2', type: 'diode', label: 'D2', x: 540, y: 180, rotation: 180, value: 0.7 },
        { id: 'd3', type: 'diode', label: 'D3', x: 420, y: 340, rotation: 180, value: 0.7 },
        { id: 'd4', type: 'diode', label: 'D4', x: 540, y: 340, rotation: 0, value: 0.7 },
        { id: 'c1', type: 'capacitor', label: 'C1', x: 640, y: 260, rotation: 90, value: 1000e-6 },
        { id: 'r1', type: 'resistor', label: 'RL', x: 740, y: 260, rotation: 90, value: 680, probed: true, probeColor: '#06b6d4' },
        { id: 'g1', type: 'ground', label: 'GND1', x: 740, y: 380, rotation: 0, value: 0 },
      ],
      wires: [
        // Primary side
        { id: 'w1', x1: 140, y1: 220, x2: 140, y2: 240 },
        { id: 'w2', x1: 140, y1: 240, x2: 220, y2: 240 },
        { id: 'w3', x1: 140, y1: 300, x2: 140, y2: 280 },
        { id: 'w4', x1: 140, y1: 280, x2: 220, y2: 280 },
        // Secondary top (300,240) -> Bridge AC+ (360,180 & 360,340)
        { id: 'w5', x1: 300, y1: 240, x2: 360, y2: 240 },
        { id: 'w6', x1: 360, y1: 240, x2: 360, y2: 180 },
        { id: 'w7', x1: 360, y1: 180, x2: 380, y2: 180 },
        { id: 'w8', x1: 360, y1: 240, x2: 360, y2: 340 },
        { id: 'w9', x1: 360, y1: 340, x2: 380, y2: 340 },
        // Secondary bot (300,280) -> Bridge AC- (580,180 & 580,340)
        { id: 'w10', x1: 300, y1: 280, x2: 300, y2: 400 },
        { id: 'w11', x1: 300, y1: 400, x2: 600, y2: 400 },
        { id: 'w12', x1: 600, y1: 400, x2: 600, y2: 340 },
        { id: 'w13', x1: 600, y1: 340, x2: 580, y2: 340 },
        { id: 'w14', x1: 600, y1: 340, x2: 600, y2: 180 },
        { id: 'w15', x1: 600, y1: 180, x2: 580, y2: 180 },
        // DC+ bus (D1-D2 midpoint 480,180 -> C1 & RL top)
        { id: 'w16', x1: 460, y1: 180, x2: 500, y2: 180 },
        { id: 'w17', x1: 480, y1: 180, x2: 480, y2: 120 },
        { id: 'w18', x1: 480, y1: 120, x2: 740, y2: 120 },
        { id: 'w19', x1: 640, y1: 120, x2: 640, y2: 220 },
        { id: 'w20', x1: 740, y1: 120, x2: 740, y2: 220 },
        // DC- bus (D3-D4 midpoint 480,340 -> C1 & RL bot)
        { id: 'w21', x1: 460, y1: 340, x2: 500, y2: 340 },
        { id: 'w22', x1: 480, y1: 340, x2: 480, y2: 360 },
        { id: 'w23', x1: 480, y1: 360, x2: 740, y2: 360 },
        { id: 'w24', x1: 640, y1: 300, x2: 640, y2: 360 },
        { id: 'w25', x1: 740, y1: 300, x2: 740, y2: 360 },
      ],
    },
  },
];
