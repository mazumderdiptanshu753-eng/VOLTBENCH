export type ComponentType =
  | 'battery'
  | 'ac_source'
  | 'current_source'
  | 'vcc'
  | 'square_source'
  | 'triangle_source'
  | 'logic_in'
  | 'clock'
  | 'resistor'
  | 'potentiometer'
  | 'capacitor'
  | 'electrolytic_cap'
  | 'inductor'
  | 'transformer'
  | 'ldr'
  | 'thermistor'
  | 'switch'
  | 'spdt'
  | 'dpst'
  | 'button'
  | 'relay'
  | 'fuse'
  | 'mcb'
  | 'mov'
  | 'diode'
  | 'schottky'
  | 'zener'
  | 'led'
  | 'npn'
  | 'pnp'
  | 'nmos'
  | 'pmos'
  | 'scr'
  | 'opamp'
  | 'vreg'
  | 'and_gate'
  | 'or_gate'
  | 'not_gate'
  | 'buffer_gate'
  | 'nand_gate'
  | 'nor_gate'
  | 'xor_gate'
  | 'xnor_gate'
  | 'd_flipflop'
  | 'hex_display'
  | 'logic_out'
  | 'lamp'
  | 'motor'
  | 'buzzer'
  | 'speaker'
  | 'voltmeter'
  | 'ammeter'
  | 'ground';

export type Rotation = 0 | 90 | 180 | 270;

export type LedColor = 'red' | 'amber' | 'green' | 'blue' | 'white';

export type ToolMode = 'select' | 'wire' | 'delete' | 'place';

export type CurrentFlowMode = 'conventional' | 'electron' | 'off';

export interface Point {
  x: number;
  y: number;
}

export interface CircuitComponent {
  id: string;
  type: ComponentType;
  label: string;
  x: number;
  y: number;
  rotation: Rotation;
  /** Primary numeric parameter in base SI units (V, A, Ω, F, H, β, ratio, Vz, Vth, etc.) */
  value: number;
  /** Optional secondary parameter (freq Hz, potentiometer wiper 0..1, light %, temp °C, buzzer pitch Hz) */
  secondary?: number;
  /** Interactive switch / button / logic input / SPDT / DPST state */
  isClosed?: boolean;
  /** Blown fuse or tripped MCB state */
  isBlown?: boolean;
  /** LED color */
  color?: LedColor;
  /** Whether this component voltage is pinned to the live oscilloscope */
  probed?: boolean;
  /** Optional oscilloscope channel color */
  probeColor?: string;
}

export interface Wire {
  id: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface CircuitData {
  components: CircuitComponent[];
  wires: Wire[];
}

export interface ComponentReading {
  voltage: number;
  current: number;
  power: number;
  pinVoltages: number[];
  baseCurrent?: number;
  vbe?: number;
  logicHigh?: boolean;
  /** Energized state for relays or hex value 0..15 for hex display */
  extraNum?: number;
  warning?: string;
}

export interface SimulationFault {
  id: string;
  severity: 'error' | 'warning' | 'info';
  componentId?: string;
  message: string;
}

export interface SimulationSnapshot {
  time: number;
  nodeVoltages: Record<string, number>;
  components: Record<string, ComponentReading>;
  wireCurrents: Record<string, number>;
  totalPower: number;
  nodeCount: number;
  autoGround: boolean;
  faults: SimulationFault[];
  converged: boolean;
}

export type ScopeChannelMode = 'voltage' | 'current' | 'power';

export interface ScopeSample {
  time: number;
  values: Record<string, number>;
  currents?: Record<string, number>;
  powers?: Record<string, number>;
}

export interface CircuitPreset {
  id: string;
  name: string;
  category:
    | 'Basics'
    | 'Analog & RC'
    | 'AC & Power'
    | 'Semiconductors'
    | 'Digital Logic'
    | 'Protection & Wiring';
  summary: string;
  data: CircuitData;
  initialProbes?: string[];
  timebaseMs?: number;
}

export interface SavedCircuit {
  id: string;
  name: string;
  updatedAt: number;
  data: CircuitData;
}
