import { Phase, PlayerRole, Player, DotType } from './types';

export const OFFENSE_PHASES: Phase[] = [
  { id: 'receive1', label: 'Receive 1' },
  { id: 'receive2', label: 'Receive 2' },
  { id: 'transition', label: 'Transition' },
  { id: 'freeball', label: 'Free Ball' },
];

export const DEFENSE_PHASES: Phase[] = [
  { id: 'base', label: 'Base' },
  { id: 'def_outside', label: 'Outside', attacker: 'left' }, 
  { id: 'def_middle', label: 'Middle', attacker: 'middle' },
  { id: 'def_opp', label: 'Opposite', attacker: 'right' }, 
];

export const DEFAULT_ROSTER: Player[] = [
  { id: 'p1', role: 'S', name: 'Setter', number: '1' },
  { id: 'p2', role: 'OH1', name: 'Outside 1', number: '2' },
  { id: 'p3', role: 'M1', name: 'Middle 1', number: '3' },
  { id: 'p4', role: 'OPP', name: 'Opposite', number: '4' },
  { id: 'p5', role: 'OH2', name: 'Outside 2', number: '5' },
  { id: 'p6', role: 'M2', name: 'Middle 2', number: '6' },
  { id: 'p7', role: 'L', name: 'Libero', number: '9' },
  { id: 'p8', role: 'DS', name: 'Def. Spec', number: '10' },
  { id: 'p9', role: 'DS', name: 'Def. Spec 2', number: '11' },
  { id: 'p10', role: 'OH', name: 'Sub OH', number: '12' },
  { id: 'p11', role: 'S', name: 'Sub Setter', number: '13' },
  { id: 'p12', role: 'M', name: 'Sub Middle', number: '14' },
];

/** Positions a coach can pick, in the order shown in menus. */
export const ROLE_OPTIONS: PlayerRole[] = ['S', 'OH1', 'OH2', 'M1', 'M2', 'OPP', 'L', 'DS', 'OH', 'M'];

export const ROLE_NAMES: Record<string, string> = {
  S: 'Setter', OH: 'Outside', OH1: 'Outside 1', OH2: 'Outside 2', M: 'Middle', M1: 'Middle 1', M2: 'Middle 2',
  OPP: 'Opposite', L: 'Libero', DS: 'Def. spec', Bench: 'Bench', Open: 'Open', '?': '?',
};

/** OH1/OH2/OH are all "OH", M1/M2/M are all "M": used to match players to a spot. */
export const roleFamily = (r?: string) => !r ? '' : r.startsWith('OH') ? 'OH' : r.startsWith('M') ? 'M' : r;

/** Starting spots in rotation order (roster index 0-5 → zones 1,2,3,4,5,6 in rotation 1). */
export const STARTING_SLOTS: { role: PlayerRole; label: string }[] = [
  { role: 'S', label: 'Setter' },
  { role: 'OH1', label: 'Outside 1' },
  { role: 'M1', label: 'Middle 1' },
  { role: 'OPP', label: 'Opposite' },
  { role: 'OH2', label: 'Outside 2' },
  { role: 'M2', label: 'Middle 2' },
];

// Define colors in one place to ensure drawing tools match tokens
export const COLOR_PALETTE = {
  Red: '#dc2626',    // OPP
  Orange: '#f97316', // L
  Yellow: '#facc15', // S
  Green: '#10b981',  // OH
  Blue: '#4f46e5',   // M
  Pink: '#ec4899',   // DS
  Black: '#000000',
  Gray: '#9ca3af',
  White: '#ffffff'
};

export const getRoleColor = (role: string): string => {
  if (role === 'S') return 'bg-yellow-400 text-yellow-950 border-yellow-500'; // Yellow
  if (role === 'L') return 'bg-orange-500 text-white border-orange-700'; // Orange
  if (role === '?' || role === 'Open') return 'bg-slate-200 text-slate-400 border-slate-300 border-dashed';
  if (role.startsWith('M')) return 'bg-indigo-600 text-white border-indigo-700'; // Blue/Indigo
  if (role.startsWith('OH')) return 'bg-emerald-500 text-white border-emerald-700'; // Green
  if (role === 'OPP') return 'bg-red-600 text-white border-red-700'; // Red
  if (role === 'DS') return 'bg-pink-500 text-white border-pink-700'; // Pink
  return 'bg-slate-500 text-white border-slate-600';
};

export const DRAWING_COLORS = [
  COLOR_PALETTE.Red,    // OPP
  COLOR_PALETTE.Orange, // L
  COLOR_PALETTE.Yellow, // S
  COLOR_PALETTE.Green,  // OH
  COLOR_PALETTE.Blue,   // M
  COLOR_PALETTE.Pink,   // DS
  COLOR_PALETTE.Black,
  COLOR_PALETTE.Gray
];

// === SCOUT CONSTANTS ===

// Colors for court dots (where points are scored/lost)
export const SCOUT_DOT_COLORS: Record<DotType, string> = {
  kill: '#10b981',        // Green - successful attack
  error: '#ef4444',       // Red - attack error
  ace: '#3b82f6',         // Blue - service ace
  serviceError: '#f97316', // Orange - service error
  block: '#8b5cf6',       // Purple - block kill
};

// Labels for dot types
export const SCOUT_DOT_LABELS: Record<DotType, string> = {
  kill: 'Kill',
  error: 'Error',
  ace: 'Ace',
  serviceError: 'Svc Err',
  block: 'Block',
};

// Pass grade labels (0-3 scale)
export const PASS_GRADE_LABELS: Record<number, string> = {
  0: '0 - Overpass/Ace',
  1: '1 - Out of System',
  2: '2 - Playable',
  3: '3 - Perfect',
};

// Default zone positions on court (percentage-based)
// These represent typical starting positions for each zone
export const SCOUT_ZONE_POSITIONS: Record<number, { x: number; y: number }> = {
  1: { x: 75, y: 75 },  // Back right (serve position)
  2: { x: 75, y: 25 },  // Front right
  3: { x: 50, y: 25 },  // Front middle
  4: { x: 25, y: 25 },  // Front left
  5: { x: 25, y: 75 },  // Back left
  6: { x: 50, y: 75 },  // Back middle
};