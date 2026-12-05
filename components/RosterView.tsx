import React from 'react';
import { Player, PlayerRole } from '../types';
import { getRoleColor, ROLE_OPTIONS, ROLE_NAMES, roleFamily } from '../constants';
import { UserPlus, Trash2, ArrowLeftRight } from 'lucide-react';

interface RosterViewProps {
    /** Players as they are in the current lineup (role = position in this lineup). */
    roster: Player[];
    /** Same players on the team (role = main position). */
    teamRoster: Player[];
    lineupName: string;
    onAddPlayer: () => void;
    /** Team-wide details: name, number, main position (role), alt position. */
    onUpdateInfo: (id: string, patch: Partial<Pick<Player, 'name' | 'number' | 'role' | 'altRole'>>) => void;
    /** Position for this lineup only. */
    onSetLineupRole: (id: string, role: PlayerRole) => void;
    deletePlayer: (id: string) => void;
}

const selectCls = 'w-full h-9 px-2 bg-slate-800 border border-slate-700 rounded-lg text-xs font-bold text-white focus:outline-none focus:border-slate-300';

const Chip: React.FC<{ on: boolean; onClick: () => void; children: React.ReactNode; title?: string }> = ({ on, onClick, children, title }) => (
    <button
        type="button"
        title={title}
        onClick={onClick}
        className={`h-8 px-3 rounded-full text-xs font-extrabold border transition-colors ${on ? 'bg-red-600 border-red-600 text-white' : 'border-slate-700 text-slate-300 hover:border-slate-400'}`}
    >
        {children}
    </button>
);

export const RosterView: React.FC<RosterViewProps> = ({
    roster, teamRoster, lineupName, onAddPlayer, onUpdateInfo, onSetLineupRole, deletePlayer
}) => {
    return (
        <div className="max-w-5xl mx-auto mb-40 px-4 md:px-0">
            <div className="flex flex-wrap items-end justify-between gap-4 py-6">
                <div>
                    <p className="eyebrow">Roster · {lineupName}</p>
                    <h2 className="display text-3xl md:text-5xl mt-2">Who plays <span className="text-red-600">where</span></h2>
                    <p className="text-sm text-slate-400 mt-2 max-w-[60ch]">
                        Name, number, main and alt position are shared by every lineup on this team.
                        <b className="text-slate-200"> In this lineup</b> only changes {lineupName}.
                    </p>
                </div>
                <button onClick={onAddPlayer} className="pill-primary h-11 px-5 text-sm">
                    <UserPlus size={16} /> Add player
                </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                {roster.map((player, idx) => {
                    const team = teamRoster.find(p => p.id === player.id);
                    const main = (team?.role ?? player.role) as PlayerRole;
                    const alt = (team?.altRole ?? player.altRole) as PlayerRole | undefined;
                    const playing = player.role;
                    const onMain = roleFamily(playing) === roleFamily(main);
                    const onAlt = !!alt && !onMain && roleFamily(playing) === roleFamily(alt);
                    const off = !onMain && !onAlt;
                    return (
                        <div key={player.id} className="min-w-0 p-4 border border-slate-800 bg-slate-900 rounded-[22px] grid grid-cols-1 gap-4">
                            <div className="flex items-center justify-between">
                                <span className="eyebrow">{idx < 6 ? `Starter ${idx + 1}` : 'Bench'}</span>
                                {roster.length > 6 && (
                                    <button onClick={() => deletePlayer(player.id)} className="text-slate-500 hover:text-red-500 transition-colors" title="Remove player">
                                        <Trash2 size={14} />
                                    </button>
                                )}
                            </div>

                            <div className="flex items-center gap-3">
                                <div className={`w-12 h-12 shrink-0 rounded-full flex flex-col items-center justify-center font-black ${getRoleColor(playing)}`}>
                                    <span className="text-lg leading-none">{player.number || '#'}</span>
                                    <span className="text-[8px] leading-none mt-0.5 opacity-90">{playing}</span>
                                </div>
                                <input
                                    type="text"
                                    value={player.name}
                                    onChange={(e) => onUpdateInfo(player.id, { name: e.target.value })}
                                    className="flex-1 min-w-0 bg-transparent font-bold text-white border-b border-slate-700 focus:border-red-500 focus:outline-none py-1"
                                    placeholder="Name"
                                    aria-label="Name"
                                />
                                <input
                                    type="text"
                                    value={player.number}
                                    maxLength={4}
                                    onChange={(e) => onUpdateInfo(player.id, { number: e.target.value })}
                                    className="w-14 h-9 bg-slate-800 border border-slate-700 rounded-lg text-sm text-center font-bold text-white focus:outline-none focus:border-slate-300"
                                    placeholder="#"
                                    aria-label="Number"
                                />
                            </div>

                            <div className="grid grid-cols-2 gap-2 min-w-0">
                                <label className="grid gap-1 min-w-0">
                                    <span className="eyebrow !text-[10px]">Main</span>
                                    <select value={main} onChange={(e) => onUpdateInfo(player.id, { role: e.target.value as PlayerRole })} className={selectCls}>
                                        {ROLE_OPTIONS.map(r => <option key={r} value={r}>{r} · {ROLE_NAMES[r]}</option>)}
                                    </select>
                                </label>
                                <label className="grid gap-1 min-w-0">
                                    <span className="eyebrow !text-[10px]">Alt</span>
                                    <select
                                        value={alt ?? ''}
                                        onChange={(e) => onUpdateInfo(player.id, { altRole: (e.target.value || undefined) as PlayerRole | undefined })}
                                        className={selectCls}
                                    >
                                        <option value="">None</option>
                                        {ROLE_OPTIONS.filter(r => r !== main).map(r => <option key={r} value={r}>{r} · {ROLE_NAMES[r]}</option>)}
                                    </select>
                                </label>
                            </div>

                            <div className="grid gap-2 pt-3 border-t border-slate-800">
                                <span className="eyebrow !text-[10px]">In this lineup</span>
                                <div className="flex flex-wrap items-center gap-2">
                                    <Chip on={onMain} onClick={() => !onMain && onSetLineupRole(player.id, main)} title="Play their main position">{onMain ? playing : main}</Chip>
                                    {alt && (
                                        <>
                                            <button
                                                type="button"
                                                onClick={() => onSetLineupRole(player.id, onAlt ? main : alt)}
                                                className="text-slate-500 hover:text-slate-100"
                                                title="Swap main / alt"
                                            >
                                                <ArrowLeftRight size={14} />
                                            </button>
                                            <Chip on={onAlt} onClick={() => !onAlt && onSetLineupRole(player.id, alt)} title="Play their alt position">{onAlt ? playing : alt}</Chip>
                                        </>
                                    )}
                                    <select
                                        value={off ? playing : ''}
                                        onChange={(e) => e.target.value && onSetLineupRole(player.id, e.target.value as PlayerRole)}
                                        className={`h-8 px-2 rounded-full text-xs font-extrabold border bg-transparent focus:outline-none ${off ? 'border-red-600 text-white bg-red-600' : 'border-slate-700 text-slate-400'}`}
                                        aria-label="Other position in this lineup"
                                    >
                                        <option value="">Other…</option>
                                        {ROLE_OPTIONS.filter(r => r !== main && r !== alt).map(r => <option key={r} value={r}>{r}</option>)}
                                    </select>
                                </div>
                            </div>
                        </div>
                    );
                })}
            </div>
        </div>
    );
};
