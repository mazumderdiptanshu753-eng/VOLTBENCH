import type { ComponentType } from '../types/circuit';

interface SymbolSvgProps {
  type: ComponentType;
  className?: string;
}

export function SymbolSvg({ type, className = 'w-10 h-6' }: SymbolSvgProps) {
  return (
    <svg
      viewBox="-36 -20 72 40"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      {type === 'battery' && (
        <>
          <line x1={-32} y1={0} x2={-6} y2={0} />
          <line x1={6} y1={0} x2={32} y2={0} />
          <line x1={-6} y1={-13} x2={-6} y2={13} strokeWidth={2.5} />
          <line x1={6} y1={-6} x2={6} y2={6} strokeWidth={3.5} />
          <text x={-16} y={-8} fontSize={9} fill="currentColor" stroke="none" fontWeight={700}>+</text>
        </>
      )}
      {type === 'ac_source' && (
        <>
          <line x1={-32} y1={0} x2={-14} y2={0} />
          <line x1={14} y1={0} x2={32} y2={0} />
          <circle cx={0} cy={0} r={14} />
          <path d="M-8 0 C-5 -8, -1 -8, 0 0 C1 8, 5 8, 8 0" strokeWidth={1.8} />
        </>
      )}
      {type === 'ground' && (
        <>
          <line x1={0} y1={-16} x2={0} y2={0} />
          <line x1={-14} y1={0} x2={14} y2={0} strokeWidth={2.2} />
          <line x1={-9} y1={6} x2={9} y2={6} strokeWidth={2} />
          <line x1={-4} y1={12} x2={4} y2={12} strokeWidth={1.8} />
        </>
      )}
      {type === 'resistor' && (
        <>
          <line x1={-32} y1={0} x2={-20} y2={0} />
          <line x1={20} y1={0} x2={32} y2={0} />
          <path d="M-20 0 L-16 -8 L-9 8 L-2 -8 L5 8 L12 -8 L17 8 L20 0" />
        </>
      )}
      {type === 'potentiometer' && (
        <>
          <line x1={-32} y1={0} x2={-20} y2={0} />
          <line x1={20} y1={0} x2={32} y2={0} />
          <path d="M-20 0 L-16 -7 L-9 7 L-2 -7 L5 7 L12 -7 L17 7 L20 0" />
          <line x1={0} y1={-16} x2={0} y2={-6} />
          <path d="M-4 -10 L0 -5 L4 -10" />
        </>
      )}
      {type === 'capacitor' && (
        <>
          <line x1={-32} y1={0} x2={-5} y2={0} />
          <line x1={5} y1={0} x2={32} y2={0} />
          <line x1={-5} y1={-12} x2={-5} y2={12} strokeWidth={2.6} />
          <line x1={5} y1={-12} x2={5} y2={12} strokeWidth={2.6} />
        </>
      )}
      {type === 'inductor' && (
        <>
          <line x1={-32} y1={0} x2={-20} y2={0} />
          <line x1={20} y1={0} x2={32} y2={0} />
          <path d="M-20 0 A5 6 0 0 1 -10 0 A5 6 0 0 1 0 0 A5 6 0 0 1 10 0 A5 6 0 0 1 20 0" />
        </>
      )}
      {type === 'switch' && (
        <>
          <line x1={-32} y1={0} x2={-12} y2={0} />
          <line x1={12} y1={0} x2={32} y2={0} />
          <line x1={-12} y1={0} x2={11} y2={-11} strokeWidth={2.2} />
          <circle cx={-12} cy={0} r={2.5} fill="currentColor" />
          <circle cx={12} cy={0} r={2.5} fill="currentColor" />
        </>
      )}
      {type === 'button' && (
        <>
          <line x1={-32} y1={0} x2={-12} y2={0} />
          <line x1={12} y1={0} x2={32} y2={0} />
          <line x1={-14} y1={-8} x2={14} y2={-8} strokeWidth={2.2} />
          <line x1={0} y1={-8} x2={0} y2={-15} />
          <circle cx={-12} cy={0} r={2.5} fill="currentColor" />
          <circle cx={12} cy={0} r={2.5} fill="currentColor" />
        </>
      )}
      {type === 'fuse' && (
        <>
          <line x1={-32} y1={0} x2={-18} y2={0} />
          <line x1={18} y1={0} x2={32} y2={0} />
          <rect x={-18} y={-7} width={36} height={14} rx={2} />
          <path d="M-18 0 C-9 -6, -3 -6, 0 0 C3 6, 9 6, 18 0" strokeWidth={1.6} />
        </>
      )}
      {type === 'diode' && (
        <>
          <line x1={-32} y1={0} x2={-10} y2={0} />
          <line x1={10} y1={0} x2={32} y2={0} />
          <path d="M-10 -10 L10 0 L-10 10 Z" fill="currentColor" fillOpacity={0.22} />
          <line x1={10} y1={-10} x2={10} y2={10} strokeWidth={2.5} />
        </>
      )}
      {type === 'led' && (
        <>
          <line x1={-32} y1={0} x2={-10} y2={0} />
          <line x1={10} y1={0} x2={32} y2={0} />
          <path d="M-10 -9 L10 0 L-10 9 Z" fill="currentColor" fillOpacity={0.22} />
          <line x1={10} y1={-9} x2={10} y2={9} strokeWidth={2.4} />
          <path d="M2 -12 L9 -18 M6 -18 L9 -18 L9 -15" strokeWidth={1.5} />
          <path d="M10 -8 L17 -14 M14 -14 L17 -14 L17 -11" strokeWidth={1.5} />
        </>
      )}
      {type === 'npn' && (
        <>
          <circle cx={4} cy={0} r={14} strokeWidth={1.6} strokeOpacity={0.7} />
          <line x1={-24} y1={0} x2={-2} y2={0} />
          <line x1={-2} y1={-10} x2={-2} y2={10} strokeWidth={2.6} />
          <line x1={-2} y1={-5} x2={12} y2={-14} />
          <line x1={12} y1={-14} x2={12} y2={-19} />
          <line x1={-2} y1={5} x2={12} y2={14} />
          <line x1={12} y1={14} x2={12} y2={19} />
          <path d="M6 12 L11 13.5 L8.5 8.5" fill="currentColor" stroke="none" />
        </>
      )}
      {type === 'lamp' && (
        <>
          <line x1={-32} y1={0} x2={-13} y2={0} />
          <line x1={13} y1={0} x2={32} y2={0} />
          <circle cx={0} cy={0} r={13} />
          <line x1={-9} y1={-9} x2={9} y2={9} strokeWidth={1.6} />
          <line x1={-9} y1={9} x2={9} y2={-9} strokeWidth={1.6} />
        </>
      )}
      {type === 'motor' && (
        <>
          <line x1={-32} y1={0} x2={-13} y2={0} />
          <line x1={13} y1={0} x2={32} y2={0} />
          <circle cx={0} cy={0} r={13} />
          <text x={0} y={4.5} textAnchor="middle" fontSize={13} fill="currentColor" stroke="none" fontWeight={700}>
            M
          </text>
        </>
      )}
      {type === 'buzzer' && (
        <>
          <line x1={-32} y1={0} x2={-12} y2={0} />
          <line x1={12} y1={0} x2={32} y2={0} />
          <rect x={-12} y={-11} width={24} height={22} rx={4} />
          <path d="M-4 -4 L2 -4 L6 -8 L6 8 L2 4 L-4 4 Z" fill="currentColor" fillOpacity={0.25} />
        </>
      )}
      {type === 'voltmeter' && (
        <>
          <line x1={-32} y1={0} x2={-13} y2={0} />
          <line x1={13} y1={0} x2={32} y2={0} />
          <circle cx={0} cy={0} r={13} />
          <text x={0} y={4.5} textAnchor="middle" fontSize={13} fill="currentColor" stroke="none" fontWeight={700}>
            V
          </text>
        </>
      )}
      {type === 'ammeter' && (
        <>
          <line x1={-32} y1={0} x2={-13} y2={0} />
          <line x1={13} y1={0} x2={32} y2={0} />
          <circle cx={0} cy={0} r={13} />
          <text x={0} y={4.5} textAnchor="middle" fontSize={13} fill="currentColor" stroke="none" fontWeight={700}>
            A
          </text>
        </>
      )}
      {type === 'current_source' && (
        <>
          <line x1={-32} y1={0} x2={-13} y2={0} />
          <line x1={13} y1={0} x2={32} y2={0} />
          <circle cx={0} cy={0} r={13} />
          <line x1={-7} y1={0} x2={6} y2={0} strokeWidth={2} />
          <path d="M2 -4 L7 0 L2 4" fill="none" strokeWidth={2} />
        </>
      )}
      {type === 'transformer' && (
        <>
          <line x1={-30} y1={-11} x2={-12} y2={-11} />
          <line x1={-30} y1={11} x2={-12} y2={11} />
          <line x1={12} y1={-11} x2={30} y2={-11} />
          <line x1={12} y1={11} x2={30} y2={11} />
          <path d="M-12 -11 A4 4 0 0 1 -12 -3 A4 4 0 0 1 -12 5 A4 4 0 0 1 -12 11" />
          <path d="M12 -11 A4 4 0 0 0 12 -3 A4 4 0 0 0 12 5 A4 4 0 0 0 12 11" />
          <line x1={-2} y1={-13} x2={-2} y2={13} strokeWidth={1.6} />
          <line x1={2} y1={-13} x2={2} y2={13} strokeWidth={1.6} />
        </>
      )}
      {type === 'spdt' && (
        <>
          <line x1={-32} y1={0} x2={-12} y2={0} />
          <line x1={12} y1={-10} x2={32} y2={-10} />
          <line x1={12} y1={10} x2={32} y2={10} />
          <line x1={-12} y1={0} x2={11} y2={-9} strokeWidth={2.2} />
          <circle cx={-12} cy={0} r={2.3} fill="currentColor" />
          <circle cx={12} cy={-10} r={2.3} fill="currentColor" />
          <circle cx={12} cy={10} r={2.3} fill="currentColor" />
        </>
      )}
      {type === 'zener' && (
        <>
          <line x1={-32} y1={0} x2={-10} y2={0} />
          <line x1={10} y1={0} x2={32} y2={0} />
          <path d="M-10 -10 L10 0 L-10 10 Z" fill="currentColor" fillOpacity={0.22} />
          <path d="M6 -12 L10 -10 L10 10 L14 12" strokeWidth={2.3} />
        </>
      )}
      {type === 'pnp' && (
        <>
          <circle cx={4} cy={0} r={14} strokeWidth={1.6} strokeOpacity={0.7} />
          <line x1={-24} y1={0} x2={-2} y2={0} />
          <line x1={-2} y1={-10} x2={-2} y2={10} strokeWidth={2.6} />
          <line x1={-2} y1={-5} x2={12} y2={-14} />
          <line x1={12} y1={-14} x2={12} y2={-19} />
          <line x1={-2} y1={5} x2={12} y2={14} />
          <line x1={12} y1={14} x2={12} y2={19} />
          <path d="M1 -8 L6 -12 L8 -6" fill="currentColor" stroke="none" />
        </>
      )}
      {type === 'opamp' && (
        <>
          <line x1={-32} y1={-9} x2={-16} y2={-9} />
          <line x1={-32} y1={9} x2={-16} y2={9} />
          <line x1={18} y1={0} x2={32} y2={0} />
          <path d="M-16 -16 L18 0 L-16 16 Z" />
          <text x={-12} y={-5} fontSize={10} fill="currentColor" stroke="none" fontWeight={700}>+</text>
          <text x={-12} y={12} fontSize={11} fill="currentColor" stroke="none" fontWeight={700}>−</text>
        </>
      )}
      {type === 'logic_in' && (
        <>
          <rect x={-26} y={-12} width={28} height={24} rx={4} />
          <line x1={2} y1={0} x2={30} y2={0} />
          <text x={-12} y={4.5} textAnchor="middle" fontSize={11} fill="currentColor" stroke="none" fontWeight={700}>
            1/0
          </text>
        </>
      )}
      {type === 'clock' && (
        <>
          <rect x={-26} y={-12} width={28} height={24} rx={4} />
          <line x1={2} y1={0} x2={30} y2={0} />
          <path d="M-21 5 L-21 -5 L-13 -5 L-13 5 L-5 5 L-5 -5" strokeWidth={1.8} />
        </>
      )}
      {type === 'logic_out' && (
        <>
          <line x1={-30} y1={0} x2={-12} y2={0} />
          <circle cx={4} cy={0} r={14} />
          <text x={4} y={4.5} textAnchor="middle" fontSize={11} fill="currentColor" stroke="none" fontWeight={700}>
            Q
          </text>
        </>
      )}
      {(type === 'and_gate' || type === 'nand_gate') && (
        <>
          <line x1={-32} y1={-9} x2={-16} y2={-9} />
          <line x1={-32} y1={9} x2={-16} y2={9} />
          <path d="M-16 -14 L0 -14 A14 14 0 0 1 0 14 L-16 14 Z" />
          {type === 'nand_gate' && <circle cx={18} cy={0} r={3.5} />}
          <line x1={type === 'nand_gate' ? 21.5 : 14} y1={0} x2={32} y2={0} />
        </>
      )}
      {(type === 'or_gate' || type === 'nor_gate' || type === 'xor_gate') && (
        <>
          <line x1={-32} y1={-9} x2={-13} y2={-9} />
          <line x1={-32} y1={9} x2={-13} y2={9} />
          {type === 'xor_gate' && <path d="M-20 -14 Q-12 0 -20 14" strokeWidth={1.8} />}
          <path d="M-15 -14 Q-6 0 -15 14 Q4 14 15 0 Q4 -14 -15 -14 Z" />
          {type === 'nor_gate' && <circle cx={19} cy={0} r={3.5} />}
          <line x1={type === 'nor_gate' ? 22.5 : 15} y1={0} x2={32} y2={0} />
        </>
      )}
      {type === 'not_gate' && (
        <>
          <line x1={-32} y1={0} x2={-14} y2={0} />
          <path d="M-14 -12 L10 0 L-14 12 Z" />
          <circle cx={14} cy={0} r={3.5} />
          <line x1={17.5} y1={0} x2={32} y2={0} />
        </>
      )}
      {type === 'buffer_gate' && (
        <>
          <line x1={-32} y1={0} x2={-14} y2={0} />
          <path d="M-14 -12 L14 0 L-14 12 Z" />
          <line x1={14} y1={0} x2={32} y2={0} />
        </>
      )}
      {type === 'xnor_gate' && (
        <>
          <line x1={-32} y1={-9} x2={-13} y2={-9} />
          <line x1={-32} y1={9} x2={-13} y2={9} />
          <path d="M-20 -14 Q-12 0 -20 14" strokeWidth={1.8} />
          <path d="M-15 -14 Q-6 0 -15 14 Q4 14 14 0 Q4 -14 -15 -14 Z" />
          <circle cx={18} cy={0} r={3.5} />
          <line x1={21.5} y1={0} x2={32} y2={0} />
        </>
      )}
      {type === 'vcc' && (
        <>
          <line x1={0} y1={-2} x2={0} y2={16} />
          <path d="M-10 -2 L10 -2" strokeWidth={2.6} />
          <text x={0} y={-7} textAnchor="middle" fontSize={9} fill="currentColor" stroke="none" fontWeight={700}>+V</text>
        </>
      )}
      {type === 'square_source' && (
        <>
          <line x1={-32} y1={0} x2={-14} y2={0} />
          <line x1={14} y1={0} x2={32} y2={0} />
          <circle cx={0} cy={0} r={14} />
          <path d="M-8 4 L-8 -4 L0 -4 L0 4 L8 4 L8 -4" strokeWidth={1.7} />
        </>
      )}
      {type === 'triangle_source' && (
        <>
          <line x1={-32} y1={0} x2={-14} y2={0} />
          <line x1={14} y1={0} x2={32} y2={0} />
          <circle cx={0} cy={0} r={14} />
          <path d="M-9 3 L-3 -5 L3 5 L9 -3" strokeWidth={1.7} />
        </>
      )}
      {type === 'electrolytic_cap' && (
        <>
          <line x1={-32} y1={0} x2={-5} y2={0} />
          <line x1={5} y1={0} x2={32} y2={0} />
          <line x1={-5} y1={-12} x2={-5} y2={12} strokeWidth={2.4} />
          <path d="M8 -12 Q2 0 8 12" strokeWidth={2.4} />
          <text x={-16} y={-5} fontSize={10} fill="currentColor" stroke="none" fontWeight={700}>+</text>
        </>
      )}
      {type === 'ldr' && (
        <>
          <line x1={-32} y1={0} x2={-18} y2={0} />
          <line x1={18} y1={0} x2={32} y2={0} />
          <path d="M-18 0 L-14 -7 L-7 7 L0 -7 L7 7 L14 -7 L18 0" />
          <path d="M-8 -16 L-2 -10 M-5 -10 L-2 -10 L-2 -13" strokeWidth={1.4} />
          <path d="M2 -16 L8 -10 M5 -10 L8 -10 L8 -13" strokeWidth={1.4} />
        </>
      )}
      {type === 'thermistor' && (
        <>
          <line x1={-32} y1={0} x2={-18} y2={0} />
          <line x1={18} y1={0} x2={32} y2={0} />
          <rect x={-18} y={-7} width={36} height={14} rx={1.5} />
          <path d="M-14 12 L10 -12 L16 -12" strokeWidth={1.7} />
        </>
      )}
      {type === 'dpst' && (
        <>
          <line x1={-30} y1={-9} x2={-10} y2={-9} />
          <line x1={10} y1={-9} x2={30} y2={-9} />
          <line x1={-10} y1={-9} x2={9} y2={-16} strokeWidth={2} />
          <line x1={-30} y1={9} x2={-10} y2={9} />
          <line x1={10} y1={9} x2={30} y2={9} />
          <line x1={-10} y1={9} x2={9} y2={2} strokeWidth={2} />
          <line x1={0} y1={-12} x2={0} y2={6} strokeDasharray="2 2" strokeWidth={1.4} />
        </>
      )}
      {type === 'relay' && (
        <>
          <rect x={-20} y={-14} width={40} height={28} rx={3} strokeWidth={1.5} />
          <line x1={-30} y1={-8} x2={-12} y2={-8} />
          <line x1={-30} y1={8} x2={-12} y2={8} />
          <rect x={-14} y={-8} width={10} height={16} rx={1} strokeWidth={1.6} />
          <line x1={10} y1={-8} x2={30} y2={-8} />
          <line x1={10} y1={8} x2={30} y2={8} />
          <line x1={10} y1={8} x2={15} y2={-5} strokeWidth={2} />
        </>
      )}
      {type === 'mcb' && (
        <>
          <line x1={-32} y1={0} x2={-16} y2={0} />
          <line x1={16} y1={0} x2={32} y2={0} />
          <rect x={-16} y={-11} width={32} height={22} rx={2} />
          <line x1={-8} y1={5} x2={8} y2={-5} strokeWidth={2.2} />
        </>
      )}
      {type === 'mov' && (
        <>
          <line x1={-32} y1={0} x2={-16} y2={0} />
          <line x1={16} y1={0} x2={32} y2={0} />
          <rect x={-16} y={-7} width={32} height={14} rx={1.5} />
          <path d="M-12 12 L-8 12 L10 -12 L14 -12" strokeWidth={1.7} />
        </>
      )}
      {type === 'schottky' && (
        <>
          <line x1={-32} y1={0} x2={-10} y2={0} />
          <line x1={10} y1={0} x2={32} y2={0} />
          <path d="M-10 -10 L10 0 L-10 10 Z" fill="currentColor" fillOpacity={0.22} />
          <path d="M6 -7 L6 -11 L10 -11 L10 11 L14 11 L14 7" strokeWidth={2.2} />
        </>
      )}
      {(type === 'nmos' || type === 'pmos') && (
        <>
          <circle cx={4} cy={0} r={14} strokeWidth={1.5} strokeOpacity={0.65} />
          <line x1={-24} y1={0} x2={-5} y2={0} />
          <line x1={-5} y1={-9} x2={-5} y2={9} strokeWidth={2.2} />
          <line x1={0} y1={-10} x2={0} y2={10} strokeWidth={2.2} />
          <line x1={0} y1={-7} x2={12} y2={-7} />
          <line x1={12} y1={-7} x2={12} y2={-18} />
          <line x1={0} y1={7} x2={12} y2={7} />
          <line x1={12} y1={7} x2={12} y2={18} />
        </>
      )}
      {type === 'scr' && (
        <>
          <line x1={-22} y1={10} x2={-6} y2={10} />
          <line x1={0} y1={-18} x2={0} y2={18} />
          <path d="M-9 -9 L9 -9 L0 8 Z" fill="currentColor" fillOpacity={0.22} />
          <line x1={-9} y1={8} x2={9} y2={8} strokeWidth={2.4} />
        </>
      )}
      {type === 'vreg' && (
        <>
          <rect x={-16} y={-12} width={32} height={22} rx={2} />
          <line x1={-32} y1={-2} x2={-16} y2={-2} />
          <line x1={16} y1={-2} x2={32} y2={-2} />
          <line x1={0} y1={10} x2={0} y2={19} />
          <text x={0} y={2} textAnchor="middle" fontSize={8} fill="currentColor" stroke="none" fontWeight={700}>78xx</text>
        </>
      )}
      {type === 'd_flipflop' && (
        <>
          <rect x={-16} y={-14} width={32} height={28} rx={2} />
          <line x1={-32} y1={-7} x2={-16} y2={-7} />
          <line x1={-32} y1={7} x2={-16} y2={7} />
          <line x1={16} y1={0} x2={32} y2={0} />
          <text x={-11} y={-4} fontSize={8} fill="currentColor" stroke="none" fontWeight={700}>D</text>
          <text x={6} y={3} fontSize={8} fill="currentColor" stroke="none" fontWeight={700}>Q</text>
          <path d="M-16 4 L-11 7 L-16 10" strokeWidth={1.3} />
        </>
      )}
      {type === 'hex_display' && (
        <>
          <rect x={-12} y={-15} width={26} height={30} rx={3} />
          <line x1={-28} y1={-10} x2={-12} y2={-10} />
          <line x1={-28} y1={-3} x2={-12} y2={-3} />
          <line x1={-28} y1={4} x2={-12} y2={4} />
          <line x1={-28} y1={11} x2={-12} y2={11} />
          <text x={1} y={4} textAnchor="middle" fontSize={14} fill="currentColor" stroke="none" fontWeight={700}>8</text>
        </>
      )}
      {type === 'speaker' && (
        <>
          <line x1={-32} y1={0} x2={-10} y2={0} />
          <line x1={12} y1={0} x2={32} y2={0} />
          <path d="M-10 -6 L-2 -6 L8 -14 L8 14 L-2 6 L-10 6 Z" fill="currentColor" fillOpacity={0.2} />
        </>
      )}
    </svg>
  );
}
