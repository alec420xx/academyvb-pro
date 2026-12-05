import React, { useMemo, useState } from 'react';
import { Plus } from 'lucide-react';
import { Player, PlayerRole } from '../../types';
import { STARTING_SLOTS, roleFamily, getRoleColor } from '../../constants';

interface Props {
    /** Team players with their main position (role) and alt position. */
    players: Player[];
    /** Player ids in starting-slot order from the lineup we're on, used as the starting point. */
    defaultStarters: (string | null)[];
    defaultLiberoId: string | null;
    onCreate: (name: string, roster: Player[]) => void;
}

const fit = (p: Player, slotRole: PlayerRole) =>
    roleFamily(p.role) === roleFamily(slotRole) ? 'main' : p.altRole && roleFamily(p.altRole) === roleFamily(slotRole) ? 'alt' : null;

const label = (p: Player) => `${p.number ? '#' + p.number + ' ' : ''}${p.name}`;

/**
 * "New lineup" form: name it, then pick who fills each starting spot and libero.
 * Players whose main or alt position fits a spot are listed first for that spot.
 */
export const NewLineupForm: React.FC<Props> = ({ players, defaultStarters, defaultLiberoId, onCreate }) => {
    const [name, setName] = useState('');
    const [starters, setStarters] = useState<(string | null)[]>(() =>
        STARTING_SLOTS.map((_, i) => (defaultStarters[i] && players.some(p => p.id === defaultStarters[i]) ? defaultStarters[i] : null)));
    const [liberoId, setLiberoId] = useState<string | null>(defaultLiberoId && !starters.includes(defaultLiberoId) ? defaultLiberoId : null);

    const byId = useMemo(() => new Map(players.map(p => [p.id, p])), [players]);

    const pick = (slot: number, id: string | null) => {
        setStarters(prev => {
            const next = [...prev];
            const from = id ? next.indexOf(id) : -1;
            if (from > -1 && from !== slot) next[from] = next[slot]; // swap spots
            next[slot] = id;
            return next;
        });
        if (id && id === liberoId) setLiberoId(null);
    };

    const pickLibero = (id: string | null) => {
        if (id) setStarters(prev => prev.map(s => (s === id ? null : s)));
        setLiberoId(id);
    };

    const create = () => {
        const used = new Set<string>();
        const roster: Player[] = [];
        STARTING_SLOTS.forEach((slot, i) => {
            const p = starters[i] ? byId.get(starters[i]!) : undefined;
            if (p) { roster.push({ ...p, role: slot.role }); used.add(p.id); }
        });
        // Empty starting spots get filled from the bench so the court always has six.
        const rest = players.filter(p => !used.has(p.id) && p.id !== liberoId);
        while (roster.length < 6 && rest.length) {
            const p = rest.shift()!;
            roster.push({ ...p, role: STARTING_SLOTS[roster.length].role });
            used.add(p.id);
        }
        const lib = liberoId ? byId.get(liberoId) : undefined;
        if (lib) { roster.push({ ...lib, role: 'L' }); used.add(lib.id); }
        players.forEach(p => { if (!used.has(p.id)) roster.push({ ...p }); });
        onCreate(name.trim() || 'New Lineup', JSON.parse(JSON.stringify(roster)));
        setName('');
    };

    const options = (slotRole: PlayerRole | 'L') => {
        const ranked = players.map(p => ({ p, f: slotRole === 'L' ? (p.role === 'L' ? 'main' : p.altRole === 'L' ? 'alt' : null) : fit(p, slotRole) }));
        const order = { main: 0, alt: 1, null: 2 } as const;
        return ranked.sort((a, b) => order[String(a.f) as keyof typeof order] - order[String(b.f) as keyof typeof order]);
    };

    // Plain function (not a component) so the <select> isn't remounted on every render.
    const Select = ({ value, role, onChange, allowNone }: { value: string | null; role: PlayerRole | 'L'; onChange: (id: string | null) => void; allowNone?: boolean }) => (
        <select
            value={value ?? ''}
            onChange={(e) => onChange(e.target.value || null)}
            className="flex-1 min-w-0 h-10 px-2 bg-slate-950 border border-slate-700 rounded-xl text-sm font-bold text-white focus:outline-none focus:border-slate-300"
        >
            <option value="">{allowNone ? 'No libero' : 'Pick a player…'}</option>
            {options(role).map(({ p, f }) => (
                <option key={p.id} value={p.id}>
                    {label(p)} · {f === 'main' ? p.role : f === 'alt' ? `alt ${p.altRole}` : p.role}
                </option>
            ))}
        </select>
    );

    return (
        <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); create(); }}>
            <label className="grid gap-2">
                <span className="eyebrow">New lineup</span>
                <input
                    type="text"
                    placeholder="e.g. Jade at opposite"
                    className="w-full h-12 px-4 bg-slate-950 border border-slate-700 rounded-xl text-white font-bold outline-none focus:border-slate-300"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                />
            </label>
            <div className="grid gap-2">
                <span className="eyebrow">Starting positions</span>
                {STARTING_SLOTS.map((slot, i) => {
                    const p = starters[i] ? byId.get(starters[i]!) : undefined;
                    const f = p ? fit(p, slot.role) : null;
                    return (
                        <div key={slot.role} className="flex items-center gap-2">
                            <span className={`w-11 h-8 shrink-0 rounded-full grid place-items-center text-[11px] font-black ${getRoleColor(slot.role)}`}>{slot.role}</span>
                            {Select({ value: starters[i], role: slot.role, onChange: (id) => pick(i, id) })}
                            {p && f !== 'main' && (
                                <span className={`text-[10px] font-mono font-semibold uppercase ${f === 'alt' ? 'text-slate-400' : 'text-red-400'}`} title={f === 'alt' ? 'Playing their alt position' : 'Out of position'}>
                                    {f === 'alt' ? 'alt' : 'new'}
                                </span>
                            )}
                        </div>
                    );
                })}
                <div className="flex items-center gap-2">
                    <span className={`w-11 h-8 shrink-0 rounded-full grid place-items-center text-[11px] font-black ${getRoleColor('L')}`}>L</span>
                    {Select({ value: liberoId, role: 'L', onChange: pickLibero, allowNone: true })}
                </div>
            </div>
            <button type="submit" className="pill-primary h-12 text-sm"><Plus size={16} /> Create lineup</button>
        </form>
    );
};
