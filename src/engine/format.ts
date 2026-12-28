export function formatEng(value: number, unit: string, decimals = 2): { num: string; unit: string } {
  if (!Number.isFinite(value)) return { num: '0.00', unit };
  const abs = Math.abs(value);
  if (abs === 0) return { num: (0).toFixed(decimals), unit };
  if (abs >= 1e6) return { num: (value / 1e6).toFixed(decimals), unit: `M${unit}` };
  if (abs >= 1e3) return { num: (value / 1e3).toFixed(decimals), unit: `k${unit}` };
  if (abs >= 1) return { num: value.toFixed(decimals), unit };
  if (abs >= 1e-3) return { num: (value * 1e3).toFixed(abs >= 0.01 ? 1 : 2), unit: `m${unit}` };
  if (abs >= 1e-6) return { num: (value * 1e6).toFixed(1), unit: `μ${unit}` };
  if (abs >= 1e-9) return { num: (value * 1e9).toFixed(1), unit: `n${unit}` };
  return { num: (0).toFixed(decimals), unit };
}

export function formatVoltage(v: number): string {
  const abs = Math.abs(v);
  if (abs < 1e-4) return '0.00 V';
  if (abs < 1) return `${(v * 1000).toFixed(1)} mV`;
  if (abs >= 100) return `${v.toFixed(1)} V`;
  return `${v.toFixed(2)} V`;
}

export function formatCurrent(a: number): string {
  const abs = Math.abs(a);
  if (abs < 1e-6) return '0.0 mA';
  if (abs < 1e-3) return `${(a * 1e6).toFixed(1)} μA`;
  if (abs < 1) return `${(a * 1e3).toFixed(2)} mA`;
  return `${a.toFixed(2)} A`;
}

export function formatPower(w: number): string {
  const abs = Math.abs(w);
  if (abs < 1e-6) return '0.0 mW';
  if (abs < 1) return `${(w * 1e3).toFixed(1)} mW`;
  return `${w.toFixed(2)} W`;
}

export function formatComponentValue(type: string, value: number, secondary?: number): string {
  switch (type) {
    case 'battery':
      return `${value % 1 === 0 ? value : value.toFixed(1)}V`;
    case 'vcc':
      return `+${value % 1 === 0 ? value : value.toFixed(1)}V`;
    case 'ac_source':
    case 'square_source':
    case 'triangle_source':
      return `${value % 1 === 0 ? value : value.toFixed(1)}V · ${(secondary ?? 2).toFixed(1)}Hz`;
    case 'resistor':
    case 'lamp':
    case 'motor':
    case 'buzzer':
    case 'speaker':
    case 'relay': {
      const e = formatEng(value, 'Ω', value >= 1000 ? 1 : 0);
      return `${e.num.replace(/\.0$/, '')}${e.unit}`;
    }
    case 'potentiometer': {
      const pct = Math.round((secondary ?? 0.5) * 100);
      const eff = value * Math.max(0.01, secondary ?? 0.5);
      const e = formatEng(eff, 'Ω', 1);
      return `${e.num.replace(/\.0$/, '')}${e.unit} (${pct}%)`;
    }
    case 'ldr':
      return `${Math.round((secondary ?? 0.35) * 100)}% light`;
    case 'thermistor':
      return `${Math.round(secondary ?? 25)}°C`;
    case 'capacitor':
    case 'electrolytic_cap': {
      const e = formatEng(value, 'F', 0);
      return `${e.num}${e.unit}`;
    }
    case 'inductor': {
      const e = formatEng(value, 'H', 1);
      return `${e.num.replace(/\.0$/, '')}${e.unit}`;
    }
    case 'fuse':
    case 'mcb': {
      const e = formatEng(value, 'A', value < 1 ? 0 : 1);
      return `${e.num}${e.unit}`;
    }
    case 'mov':
      return `±${Math.round(value)}V`;
    case 'current_source': {
      const e = formatEng(value, 'A', value < 1 ? 0 : 2);
      return `${e.num}${e.unit}`;
    }
    case 'transformer':
      return `${value}:1`;
    case 'npn':
    case 'pnp':
      return `β=${Math.round(value)}`;
    case 'nmos':
    case 'pmos':
      return `Vth=${value.toFixed(1)}V`;
    case 'scr':
      return `Vgt=${value.toFixed(1)}V`;
    case 'zener':
      return `${value.toFixed(1)}V`;
    case 'vreg':
      return `${value.toFixed(1)}V`;
    case 'opamp':
      return `±${Math.round(value)}V`;
    case 'clock':
      return `${(secondary ?? 1).toFixed(1)}Hz`;
    case 'diode':
    case 'schottky':
      return `${value.toFixed(2)}V`;
    default:
      return '';
  }
}
