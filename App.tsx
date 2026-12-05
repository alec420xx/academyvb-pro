import React, { useState, useRef, useEffect, useCallback } from 'react';
import { Users, Pencil, Move, Trash2, Undo, Redo, ChevronRight, UserPlus, X, RefreshCw, Camera, FolderOpen, Plus, Download, Trophy, Shield, Loader2, Hexagon, Layout, FileText, LogIn, LogOut, Copy, Type } from 'lucide-react';
import { Player, PlayerRole, DrawingPath, PlayerPosition, Team, Lineup, SavedRotationData, GameMode } from './types';
import { OFFENSE_PHASES, DEFENSE_PHASES, DEFAULT_ROSTER, getRoleColor, DRAWING_COLORS } from './constants';
import { generateId, getStorageKey, getPlayerZone, calculateDefaultPositions, isFrontRow, isPointInPolygon, distToSegment, getCentroid } from './utils';
import { Court } from './components/Court';
import { PlayerToken } from './components/PlayerToken';
import { MobileControls } from './components/MobileControls';
import { Sidebar } from './components/Sidebar';
import { RosterView } from './components/RosterView';
import { RotationSquare } from './components/RotationSquare';
import { GamePlanPrintView } from './components/GamePlanPrintView';
import { ClubLogo, CustomArrowIcon, DiagonalLineIcon, CourtIcon } from './components/Icons';
import { useUserData } from './hooks/useUserData';
import { useAuth } from './contexts/AuthContext';
import { ScoutPage } from './components/scout/ScoutPage';
import { Splash, Amp, FieldInput, GoogleG } from './components/Shell';
import { NewLineupForm } from './components/managers/NewLineupForm';
// import { deepEqual } from './utils'; // We'll assume a helper or just use JSON.stringify inline for now

// Simple deep equal helper for now
const deepEqual = (obj1: any, obj2: any) => JSON.stringify(obj1) === JSON.stringify(obj2);

export default function App() {
    // --- AUTH & DATA ---
    const { user, teams, lineups, scoutOpponents, setTeams, setLineups, setScoutOpponents, isLoading, isSaving, error: dataError, loadComplete, retry, retrySave, remoteVersion } = useUserData();
    const { signInWithGoogle, logout, signInDemo, authError } = useAuth();

    const [activeTab, setActiveTab] = useState<'roster' | 'board' | 'export' | 'scout'>('board');
    const [gameMode, setGameMode] = useState<GameMode>('offense');
    const [currentRotation, setCurrentRotation] = useState(1);
    const [currentPhase, setCurrentPhase] = useState('receive1');
    const [mode, setMode] = useState<'move' | 'draw' | 'line' | 'arrow' | 'polygon' | 'rect' | 'triangle' | 'text'>('move');
    const [drawColor, setDrawColor] = useState('#000000');
    const [isExporting, setIsExporting] = useState(false);
    const [selectedShapeIndex, setSelectedShapeIndex] = useState<number | null>(null);
    // Persistent Phase Selection State
    const [visiblePhasesMap, setVisiblePhasesMap] = useState<{ offense: string[], defense: string[] }>({
        offense: OFFENSE_PHASES.map(p => p.id),
        defense: DEFENSE_PHASES.map(p => p.id)
    });

    const printViewVisiblePhases = visiblePhasesMap[gameMode]; // Derived for current view

    // Mobile Export View State
    const [mobilePlanRotation, setMobilePlanRotation] = useState(1);
    const [printViewStartRotation, setPrintViewStartRotation] = useState(1);

    // --- ACTIVE SELECTION STATE ---
    const [currentTeamId, setCurrentTeamId] = useState<string | null>(null);
    const [currentLineupId, setCurrentLineupId] = useState<string | null>(null);

    // --- UI STATE ---
    const [isLineupManagerOpen, setIsLineupManagerOpen] = useState(false);
    const [isTeamManagerOpen, setIsTeamManagerOpen] = useState(false);
    const [newItemName, setNewItemName] = useState('');
    const [editId, setEditId] = useState<string | null>(null);
    const [editName, setEditName] = useState('');
    const [isEditingHeaderTeam, setIsEditingHeaderTeam] = useState(false);
    const [isEditingHeaderLineup, setIsEditingHeaderLineup] = useState(false);

    const [roster, setRoster] = useState<Player[]>(DEFAULT_ROSTER);
    const [savedRotations, setSavedRotations] = useState<Record<string, SavedRotationData>>({});
    const [activePlayerIds, setActivePlayerIds] = useState<string[]>([]);
    const [playerPositions, setPlayerPositions] = useState<Record<string, PlayerPosition>>({});
    const [paths, setPaths] = useState<DrawingPath[]>([]);
    const [currentNotes, setCurrentNotes] = useState('');
    const [history, setHistory] = useState<any[]>([]);
    const [future, setFuture] = useState<any[]>([]); // Redo stack

    // --- INITIALIZE ACTIVE TEAM/LINEUP WHEN DATA LOADS ---
    useEffect(() => {
        if (teams.length > 0 && !currentTeamId) {
            setCurrentTeamId(teams[0].id);
        }
    }, [teams, currentTeamId]);

    useEffect(() => {
        if (!currentTeamId || lineups.length === 0) return;

        const teamLineups = lineups.filter(l => l.teamId === currentTeamId);
        if (teamLineups.length > 0 && !currentLineupId) {
            loadLineup(teamLineups[0].id);
        }
    }, [lineups, currentTeamId, currentLineupId]);

    // Roster comes from the lineup (loadLineup); edits flow back to lineup + team below.

    // --- APPLY EDITS FROM ANOTHER DEVICE / TAB ---
    useEffect(() => {
        if (!remoteVersion) return;
        if (currentTeamId && !teams.some(t => t.id === currentTeamId)) {
            setCurrentTeamId(teams[0]?.id ?? null);
            setCurrentLineupId(null);
            return;
        }
        const current = lineups.find(l => l.id === currentLineupId);
        if (!current) { setCurrentLineupId(null); return; }
        setSavedRotations(current.rotations || {});
        if (current.roster?.length) setRoster(current.roster);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [remoteVersion]);

    // Interaction
    const [draggedPlayer, setDraggedPlayer] = useState<{ id: string, isBench: boolean } | null>(null);
    const [selectedBenchPlayerId, setSelectedBenchPlayerId] = useState<string | null>(null);
    // Court-to-court drag: where the dragged player started, and who they'd swap rotation spots with if dropped now
    const dragOriginRef = useRef<PlayerPosition | null>(null);
    const [swapTargetId, setSwapTargetId] = useState<string | null>(null);
    const [mousePos, setMousePos] = useState({ x: 0, y: 0, cx: 0, cy: 0 });
    const mousePosRef = useRef({ x: 0, y: 0, cx: 0, cy: 0 });
    const [isDrawing, setIsDrawing] = useState(false);
    const [currentPath, setCurrentPath] = useState<DrawingPath | null>(null);

    const [hoveredElement, setHoveredElement] = useState<any>(null);
    // Text tool state
    const [textInputPosition, setTextInputPosition] = useState<{x: number, y: number} | null>(null);
    const [textInputValue, setTextInputValue] = useState('');
    const [draggedVertex, setDraggedVertex] = useState<{ pathIndex: number, vertexIndex: number } | null>(null);
    const [resizingText, setResizingText] = useState<{ pathIndex: number, startY: number, startFontSize: number } | null>(null);

    const courtRef = useRef<HTMLDivElement>(null);
    const saveInProgressRef = useRef<boolean>(false);

    // --- CONSTRAINT HELPERS ---
    const getPlayerIdInZone = (targetZone: number) => {
        for (let i = 0; i < 6; i++) {
            const zone = getPlayerZone(i, currentRotation);
            if (zone === targetZone) return activePlayerIds[i];
        }
        return null;
    };

    const getConstraints = (playerId: string) => {
        const playerIdx = activePlayerIds.indexOf(playerId);
        if (playerIdx === -1) return { minX: 0, maxX: 100, minY: 0, maxY: 100 };
        const logicalZone = getPlayerZone(playerIdx, currentRotation);
        const neighbors = { left: [] as number[], right: [] as number[], front: [] as number[], back: [] as number[] };

        if (logicalZone === 1) { neighbors.left.push(6); neighbors.front.push(2); }
        if (logicalZone === 2) { neighbors.left.push(3); neighbors.back.push(1); }
        if (logicalZone === 3) { neighbors.left.push(4); neighbors.right.push(2); neighbors.back.push(6); }
        if (logicalZone === 4) { neighbors.right.push(3); neighbors.back.push(5); }
        if (logicalZone === 5) { neighbors.right.push(6); neighbors.front.push(4); }
        if (logicalZone === 6) { neighbors.left.push(5); neighbors.right.push(1); neighbors.front.push(3); }

        let limits = { minX: 0, maxX: 100, minY: 0, maxY: 100 };
        const padding = 2;

        // Helper: only respect neighbors that are actually on the court
        const isValidPos = (pos: PlayerPosition) => pos && pos.x >= 0 && pos.x <= 100 && pos.y >= 0 && pos.y <= 100;

        neighbors.left.forEach(z => {
            const nId = getPlayerIdInZone(z);
            if (nId && playerPositions[nId] && isValidPos(playerPositions[nId])) {
                limits.minX = Math.max(limits.minX, playerPositions[nId].x + padding);
            }
        });
        neighbors.right.forEach(z => {
            const nId = getPlayerIdInZone(z);
            if (nId && playerPositions[nId] && isValidPos(playerPositions[nId])) {
                limits.maxX = Math.min(limits.maxX, playerPositions[nId].x - padding);
            }
        });
        neighbors.front.forEach(z => {
            const nId = getPlayerIdInZone(z);
            if (nId && playerPositions[nId] && isValidPos(playerPositions[nId])) {
                limits.minY = Math.max(limits.minY, playerPositions[nId].y + padding);
            }
        });
        neighbors.back.forEach(z => {
            const nId = getPlayerIdInZone(z);
            if (nId && playerPositions[nId] && isValidPos(playerPositions[nId])) {
                limits.maxY = Math.min(limits.maxY, playerPositions[nId].y - padding);
            }
        });

        // --- ANTI-LOCKING LOGIC ---
        // If the constraints are impossible (min > max), or if they pin the player 
        // to the extreme edge (e.g. maxY <= 0), we relax the constraints to allow movement.

        // 1. Fix inverted ranges (squeeze)
        if (limits.minX > limits.maxX) { limits.minX = 0; limits.maxX = 100; }
        if (limits.minY > limits.maxY) { limits.minY = 0; limits.maxY = 100; }

        // 2. Fix pinned to top
        if (limits.maxY <= 1) limits.maxY = 100;

        return limits;
    };

    const shouldEnforceRules = (phase: string) => ['receive1', 'receive2'].includes(phase);

    // Helper to calculate shape center for UI buttons
    const getShapeCenter = (path: DrawingPath, drawPoints: {x: number, y: number}[], s: number) => {
        let center = { x: 0, y: 0 };
        if (path.type === 'line') {
            center = {
                x: (drawPoints[0].x + drawPoints[drawPoints.length - 1].x) / 2,
                y: (drawPoints[0].y + drawPoints[drawPoints.length - 1].y) / 2
            };
        } else if (path.type === 'arrow' || path.type === 'draw') {
            const midIdx = Math.floor(drawPoints.length / 2);
            center = drawPoints[midIdx] || drawPoints[0];
        } else if (path.type === 'text' && path.text) {
            // For text, place buttons at top-left corner (offset above text start)
            const fontSize = (path.fontSize || 16) * s;
            center = { x: drawPoints[0].x, y: drawPoints[0].y - 20 * s };
        } else {
            center = getCentroid(drawPoints);
        }
        return center;
    };

    // New Hit Test Logic
    const performHitTest = (cx: number, cy: number, width: number, height: number) => {
        const absX = (cx / 100) * width;
        const absY = (cy / 100) * height;

        // Scale factor to match Court.tsx rendering
        const s = width / 600;
        const btnRadius = 12 * s;
        const spacing = 18 * s;

        // 1. Check UI Controls for hovered element first (for visual consistency)
        if (hoveredElement && hoveredElement.type !== 'vertex') {
            const path = paths[hoveredElement.index];
            if (path) {
                let drawPoints = path.points.map(p => ({ x: (p.x / 100) * width, y: (p.y / 100) * height }));
                const center = getShapeCenter(path, drawPoints, s);
                const delX = center.x + spacing, delY = center.y;
                const moveX = center.x - spacing, moveY = center.y;
                const distToDel = Math.sqrt(Math.pow(absX - delX, 2) + Math.pow(absY - delY, 2));
                const distToMove = Math.sqrt(Math.pow(absX - moveX, 2) + Math.pow(absY - moveY, 2));
                if (distToDel < btnRadius) return { type: 'delete', index: hoveredElement.index };
                if (distToMove < btnRadius) return { type: 'move-shape', index: hoveredElement.index };
                const distToCenter = Math.sqrt(Math.pow(absX - center.x, 2) + Math.pow(absY - center.y, 2));
                if (distToCenter < 50 * s) return { type: 'ui-proximity', index: hoveredElement.index };
            }
        }

        // 1b. Also check UI controls for ALL shapes (needed for touch/click without prior hover)
        for (let i = paths.length - 1; i >= 0; i--) {
            const path = paths[i];
            const drawPoints = path.points.map(p => ({ x: (p.x / 100) * width, y: (p.y / 100) * height }));
            const center = getShapeCenter(path, drawPoints, s);
            const delX = center.x + spacing, delY = center.y;
            const moveX = center.x - spacing, moveY = center.y;
            const distToDel = Math.sqrt(Math.pow(absX - delX, 2) + Math.pow(absY - delY, 2));
            const distToMove = Math.sqrt(Math.pow(absX - moveX, 2) + Math.pow(absY - moveY, 2));
            if (distToDel < btnRadius) return { type: 'delete', index: i };
            if (distToMove < btnRadius) return { type: 'move-shape', index: i };

            // Check resize handle for text (bottom-right corner of text)
            if (path.type === 'text' && path.text) {
                const fontSize = (path.fontSize || 16) * s;
                const textWidth = path.text.length * fontSize * 0.6;
                const textHeight = fontSize * 1.2;
                const resizeX = drawPoints[0].x + textWidth + 8 * s;
                const resizeY = drawPoints[0].y + textHeight + 8 * s;
                const distToResize = Math.sqrt(Math.pow(absX - resizeX, 2) + Math.pow(absY - resizeY, 2));
                if (distToResize < btnRadius) return { type: 'resize-text', index: i };
            }
        }

        // 2. Check Vertices
        for (let i = 0; i < paths.length; i++) {
            const path = paths[i];
            if (path.type === 'polygon' || path.type === 'line' || path.type === 'triangle') {
                for (let j = 0; j < path.points.length; j++) {
                    const p = path.points[j];
                    const absXVertex = (p.x / 100) * width;
                    const absYVertex = (p.y / 100) * height;
                    const dist = Math.sqrt(Math.pow(absX - absXVertex, 2) + Math.pow(absY - absYVertex, 2));
                    if (dist < 10) return { type: 'vertex', index: i, vertexIndex: j };
                }
            }
        }

        // 3. Check Bodies
        for (let i = paths.length - 1; i >= 0; i--) {
            const path = paths[i];
            let hit = false;
            const absPoints = path.points.map(p => ({ x: (p.x / 100) * width, y: (p.y / 100) * height }));
            const pt = { x: absX, y: absY };

            if (path.type === 'polygon' || path.type === 'triangle') {
                if (isPointInPolygon(pt, absPoints)) hit = true;
            } else if (path.type === 'line' || path.type === 'arrow' || path.type === 'draw') {
                for (let k = 0; k < absPoints.length - 1; k++) {
                    if (distToSegment(pt, absPoints[k], absPoints[k + 1]) < 15) hit = true;
                }
            } else if (path.type === 'rect') {
                const minX = Math.min(absPoints[0].x, absPoints[1].x);
                const maxX = Math.max(absPoints[0].x, absPoints[1].x);
                const minY = Math.min(absPoints[0].y, absPoints[1].y);
                const maxY = Math.max(absPoints[0].y, absPoints[1].y);
                if (pt.x >= minX && pt.x <= maxX && pt.y >= minY && pt.y <= maxY) hit = true;
            } else if (path.type === 'text' && path.text) {
                // Hit test for text - approximate bounding box
                const s = width / 600;
                const fontSize = (path.fontSize || 16) * s;
                const textWidth = path.text.length * fontSize * 0.6;
                const textHeight = fontSize * 1.2;
                const pos = absPoints[0];
                if (pt.x >= pos.x && pt.x <= pos.x + textWidth && pt.y >= pos.y && pt.y <= pos.y + textHeight) hit = true;
            }
            if (hit) return { type: 'shape', index: i };
        }
        return null;
    };

    // Ensure active lineup is selected when team changes or lineups load
    useEffect(() => {
        if (!currentTeamId) return;

        const teamLineups = lineups.filter(l => l.teamId === currentTeamId);
        if (teamLineups.length > 0) {
            const belongsToTeam = currentLineupId && teamLineups.find(l => l.id === currentLineupId);
            if (!currentLineupId || !belongsToTeam) {
                loadLineup(teamLineups[0].id, lineups);
            }
        }
    }, [currentTeamId, lineups]);

    // v4: RE-ENABLED AUTO-POPULATE
    useEffect(() => {
        if (Object.keys(playerPositions).length === 0 && roster.length > 0) {
            initRotationDefaults(currentRotation, roster);
        }
    }, [roster, currentRotation]);

    const saveTeamsToStorage = (newTeams: Team[]) => {
        // Deprecated: We now save individually, but for local state updates we might still use setTeams?
        // Actually, we should call saveTeam for the specific change.
        // But for backwards compatibility with existing UI logic (which manually creates array),
        // we might leave this or update call sites.
        // Let's UPDATE CALL SITES instead.
        setTeams(newTeams);
    };

    const saveLineupsToStorage = async (newLineups: Lineup[]) => {
        setLineups(newLineups);
    };

    // DEPRECATED
    /*
    const saveRotationsDirectly = async (newRotations: Record<string, SavedRotationData>) => {
        return saveData(user?.uid, STORAGE_KEYS.ROTATIONS, newRotations);
    };
    */

    const saveCurrentState = (overrides?: {
        paths?: DrawingPath[],
        positions?: Record<string, PlayerPosition>,
        activePlayers?: string[]
    }) => {
        if (!currentLineupId) return;
        const key = getStorageKey(currentRotation, currentPhase, gameMode);

        // Use overrides if provided, otherwise use current state
        const pathsToSave = overrides?.paths ?? paths;
        const positionsToSave = overrides?.positions ?? playerPositions;
        const activePlayersToSave = overrides?.activePlayers ?? activePlayerIds;

        // Clean undefineds to avoid sync mismatches
        const cleanPositions = JSON.parse(JSON.stringify(positionsToSave));
        const cleanPaths = JSON.parse(JSON.stringify(pathsToSave));

        let newRotations = {
            ...savedRotations,
            [key]: {
                positions: cleanPositions,
                paths: cleanPaths,
                activePlayers: activePlayersToSave,
                notes: currentNotes
            }
        };

        // If activePlayers changed (a sub), propagate to ALL rotations and ALL phases (offense + defense)
        if (overrides?.activePlayers) {
            const oldActivePlayers = activePlayerIds;
            const newActivePlayers = overrides.activePlayers;

            // Find the swapped players
            let oldPlayerId: string | null = null;
            let newPlayerId: string | null = null;
            for (let i = 0; i < 6; i++) {
                if (oldActivePlayers[i] !== newActivePlayers[i]) {
                    oldPlayerId = oldActivePlayers[i];
                    newPlayerId = newActivePlayers[i];
                    break;
                }
            }

            if (oldPlayerId && newPlayerId) {
                const oldId = oldPlayerId;
                const newId = newPlayerId;
                const newIsLibero = roster.find(p => p.id === newId)?.role === 'L';

                // Propagate to ALL rotations, BOTH offense and defense phases
                for (let rot = 1; rot <= 6; rot++) {
                    [...OFFENSE_PHASES, ...DEFENSE_PHASES].forEach(phase => {
                        const phaseMode = OFFENSE_PHASES.includes(phase) ? 'offense' : 'defense';
                        const phaseKey = getStorageKey(rot, phase.id, phaseMode);

                        // Skip the current key (already updated above)
                        if (phaseKey === key) return;

                        const existingData = newRotations[phaseKey];
                        const hasData = !!(existingData && existingData.activePlayers?.length && existingData.positions && Object.keys(existingData.positions).length > 0);
                        const baseActivePlayers = hasData ? existingData.activePlayers : oldActivePlayers;

                        const slot = baseActivePlayers.indexOf(oldId);
                        // Nothing to replace, or the new player is already on court here
                        if (slot === -1 || baseActivePlayers.includes(newId)) return;
                        // A libero only goes in where that spot is in the back row
                        if (newIsLibero && isFrontRow(getPlayerZone(slot, rot))) return;

                        const updatedActivePlayers = baseActivePlayers.map(id => id === oldId ? newId : id);

                        let newPositions: Record<string, PlayerPosition>;
                        if (hasData) {
                            newPositions = {};
                            Object.entries(existingData.positions).forEach(([id, pos]: [string, PlayerPosition]) => {
                                newPositions[id === oldId ? newId : id] = pos;
                            });
                        } else {
                            // No saved layout yet: default zones for the players actually on court
                            const players = updatedActivePlayers.map(id => roster.find(p => p.id === id)).filter((p): p is Player => !!p);
                            newPositions = calculateDefaultPositions(rot, players);
                        }

                        newRotations[phaseKey] = {
                            positions: newPositions,
                            paths: existingData?.paths || [],
                            activePlayers: updatedActivePlayers,
                            notes: existingData?.notes || ''
                        };
                    });
                }
            }
        }

        // Update local state
        setSavedRotations(newRotations);

        // Update lineups - this will trigger auto-save via useUserData
        setLineups(prev => prev.map(l => l.id === currentLineupId ? { ...l, rotations: newRotations, roster: roster } : l));

        return newRotations;
    };

    // Find the court player (other than draggedId) under a drop point, within token radius
    const findSwapTarget = (draggedId: string, cx: number, cy: number) => {
        let nearestId: string | null = null;
        let minDist = 6;
        activePlayerIds.forEach(id => {
            const pos = playerPositions[id];
            if (id === draggedId || !pos) return;
            const dist = Math.sqrt(Math.pow(pos.x - cx, 2) + Math.pow(pos.y - cy, 2));
            if (dist < minDist) { minDist = dist; nearestId = id; }
        });
        return nearestId;
    };

    // Swap two court players' rotation spots across every rotation and phase (offense + defense)
    const swapRotationSpots = (aId: string, bId: string, aOrigin: PlayerPosition) => {
        const swapIds = (ids: string[]) => ids.map(id => id === aId ? bId : id === bId ? aId : id);
        const swapPositions = (positions: Record<string, PlayerPosition>) => {
            const next = { ...positions };
            delete next[aId];
            delete next[bId];
            if (positions[bId]) next[aId] = positions[bId];
            if (positions[aId]) next[bId] = positions[aId];
            return next;
        };

        const newActive = swapIds(activePlayerIds);
        const newPositions = { ...playerPositions, [aId]: playerPositions[bId], [bId]: aOrigin };

        const newRotations: Record<string, SavedRotationData> = {};
        Object.entries(savedRotations).forEach(([key, data]: [string, SavedRotationData]) => {
            newRotations[key] = {
                ...data,
                activePlayers: swapIds(data.activePlayers || []),
                positions: swapPositions(data.positions || {})
            };
        });
        newRotations[getStorageKey(currentRotation, currentPhase, gameMode)] = {
            positions: JSON.parse(JSON.stringify(newPositions)),
            paths: JSON.parse(JSON.stringify(paths)),
            activePlayers: newActive,
            notes: currentNotes
        };

        // Keep roster starter order in step so rotations without saved data default correctly
        let newRoster = roster;
        const ia = roster.findIndex(p => p.id === aId);
        const ib = roster.findIndex(p => p.id === bId);
        if (ia > -1 && ib > -1 && ia < 6 && ib < 6) {
            newRoster = [...roster];
            [newRoster[ia], newRoster[ib]] = [newRoster[ib], newRoster[ia]];
        }

        setActivePlayerIds(newActive);
        setPlayerPositions(newPositions);
        setRoster(newRoster);
        setSavedRotations(newRotations);
        setLineups(prev => prev.map(l => l.id === currentLineupId ? { ...l, rotations: newRotations, roster: newRoster } : l));
        // Undo only covers the current view, so it can't cleanly revert a lineup-wide swap
        setHistory([]);
        setFuture([]);
    };

    // --- REAL-TIME VIEW SYNC ---
    // Update active view when cloud/local storage updates (via savedRotations)
    useEffect(() => {
        // Skip if no user (local mode handles its own state usually, but persistence logic is same)

        const key = getStorageKey(currentRotation, currentPhase, gameMode);
        const data = savedRotations[key];

        if (data) {
            // Only update if not currently interacting to avoid jitter/interruptions
            if (!draggedPlayer && !isDrawing) {
                // Use JSON stringify for simple deep comparison to avoid loops/unnecessary renders
                if (JSON.stringify(playerPositions) !== JSON.stringify(data.positions)) {
                    setPlayerPositions(data.positions);
                }
                if (JSON.stringify(paths) !== JSON.stringify(data.paths)) {
                    setPaths(data.paths);
                }
                if (JSON.stringify(activePlayerIds) !== JSON.stringify(data.activePlayers)) {
                    setActivePlayerIds(data.activePlayers);
                }
                if (currentNotes !== (data.notes || '')) {
                    setCurrentNotes(data.notes || '');
                }
            }
        }
    }, [savedRotations, currentRotation, currentPhase, gameMode, draggedPlayer, isDrawing]);

    // --- SYNC ROSTER CHANGES BACK TO TEAM ---
    useEffect(() => {
        if (!currentTeamId || teams.length === 0) return;
        const timer = setTimeout(() => {
            setTeams(prev => {
                const t = prev.find(t => t.id === currentTeamId);
                if (!t) return prev;
                // Team roster = same players, but each keeps their MAIN position (lineups hold their own).
                const merged = roster.map(lp => {
                    const tp = (t.roster || []).find(p => p.id === lp.id);
                    return tp ? withInfo(tp, lp) : { ...lp };
                });
                return deepEqual(t.roster, merged) ? prev : prev.map(x => x.id === currentTeamId ? { ...x, roster: merged } : x);
            });
            if (currentLineupId) {
                setLineups(prev => {
                    const l = prev.find(l => l.id === currentLineupId);
                    return l && l.teamId === currentTeamId && !deepEqual(l.roster, roster)
                        ? prev.map(x => x.id === currentLineupId ? { ...x, roster } : x) : prev;
                });
            }
        }, 400);
        return () => clearTimeout(timer);
    }, [roster, currentTeamId, currentLineupId]);

    // --- ROSTER: team-wide details vs. per-lineup positions ---
    /** Copy name/number/alt position from `src` onto `p`, keeping p's role. */
    const withInfo = (p: Player, src: Player): Player => {
        const out: Player = { ...p, name: src.name, number: src.number };
        if (src.altRole) out.altRole = src.altRole; else delete out.altRole;
        return out;
    };
    const teamRoster = teams.find(t => t.id === currentTeamId)?.roster || [];
    /** Everyone on the team with their main position, for pickers. */
    const teamPlayers: Player[] = [
        ...roster.map(p => { const tp = teamRoster.find(t => t.id === p.id); return tp ? withInfo(tp, p) : p; }),
        ...teamRoster.filter(t => !roster.some(p => p.id === t.id)),
    ];

    const updatePlayerInfo = (id: string, patch: Partial<Pick<Player, 'name' | 'number' | 'role' | 'altRole'>>) => {
        if (patch.number !== undefined && patch.number.length > 4) return;
        if ('role' in patch && patch.role) {
            // Main position is team-wide. If they're playing their old main here, move them with it.
            const newMain = patch.role;
            const oldMain = teamRoster.find(p => p.id === id)?.role ?? roster.find(p => p.id === id)?.role;
            setTeams(prev => prev.map(t => t.id !== currentTeamId ? t : {
                ...t, roster: (t.roster.some(p => p.id === id) ? t.roster : [...t.roster, roster.find(p => p.id === id)!])
                    .map(p => {
                        if (p.id !== id) return p;
                        const out = { ...p, role: newMain };
                        if (out.altRole === newMain) delete out.altRole;
                        return out;
                    }),
            }));
            setRoster(prev => prev.map(p => {
                if (p.id !== id) return p;
                const out = { ...p, role: p.role === oldMain ? newMain : p.role };
                if (out.altRole === newMain) delete out.altRole;
                return out;
            }));
            return;
        }
        const apply = (p: Player): Player => {
            if (p.id !== id) return p;
            const out = { ...p, ...patch } as Player;
            if (!out.altRole) delete out.altRole;
            return out;
        };
        setRoster(prev => prev.map(apply));
        // Name / number / alt are the same in every lineup of this team.
        setLineups(prev => prev.map(l => l.teamId === currentTeamId && l.id !== currentLineupId && l.roster?.some(p => p.id === id)
            ? { ...l, roster: l.roster.map(apply) } : l));
    };

    const setLineupRole = (id: string, role: PlayerRole) => {
        setRoster(prev => prev.map(p => p.id === id ? { ...p, role } : p));
    };

    const addPlayer = () => {
        setRoster(prev => [...prev, { id: generateId('p'), role: 'DS', name: 'New', number: '' }]);
    };

    // --- APP ACTIONS ---
    const createTeam = () => {
        const name = newItemName.trim() || 'New Team';
        const newTeam: Team = { id: generateId('team'), name, roster: DEFAULT_ROSTER };
        // Auto-create a default lineup for the new team
        const defaultLineup: Lineup = {
            id: generateId('lineup'),
            name: 'Starting Lineup',
            teamId: newTeam.id,
            rotations: {},
            roster: DEFAULT_ROSTER
        };
        if (currentLineupId) saveCurrentState(); // keep the board edits of the team we're leaving
        setTeams(prev => [...prev, newTeam]);
        setLineups(prev => [...prev, defaultLineup]);
        setCurrentTeamId(newTeam.id);
        loadLineup(defaultLineup.id, [defaultLineup]);

        setNewItemName('');
        setIsTeamManagerOpen(false);
    };

    const switchTeam = (teamId: string) => {
        if (teamId === currentTeamId) { setIsTeamManagerOpen(false); return; }
        if (currentLineupId) saveCurrentState();
        setCurrentTeamId(teamId);
        setCurrentLineupId(null); // the effect below loads this team's first lineup
        setIsTeamManagerOpen(false);
    };

    const deleteTeam = (id: string) => {
        if (teams.length <= 1) return alert("Cannot delete last team.");
        const team = teams.find(t => t.id === id);
        if (!confirm(`Delete "${team?.name}"? This will also delete all lineups for this team.`)) return;
        const nextTeam = teams.find(t => t.id !== id)!;
        setTeams(prev => prev.filter(t => t.id !== id));
        setLineups(prev => prev.filter(l => l.teamId !== id));
        if (currentTeamId === id) {
            setCurrentTeamId(nextTeam.id);
            setCurrentLineupId(null);
        }
    };

    const renameTeam = (id: string, newName: string) => {
        const targetTeam = teams.find(t => t.id === id);
        if (!targetTeam) return;
        const updatedTeam = { ...targetTeam, name: newName };
        setTeams(prev => prev.map(t => t.id === id ? updatedTeam : t));
        setEditId(null);
    };

    const renameLineup = (id: string, newName: string) => {
        const targetLineup = lineups.find(l => l.id === id);
        if (!targetLineup) return;
        const updatedLineup = { ...targetLineup, name: newName };
        setLineups(prev => prev.map(l => l.id === id ? updatedLineup : l));
        setEditId(null);
    };

    const createLineup = (name: string, rosterToUse: Player[], teamId = currentTeamId, _currentLineupsList?: Lineup[]) => {
        if (!teamId) return;
        const safeRoster = (rosterToUse && rosterToUse.length > 0) ? rosterToUse : DEFAULT_ROSTER;
        const newLineup: Lineup = { id: generateId('lineup'), teamId: teamId, name: name, roster: JSON.parse(JSON.stringify(safeRoster)), rotations: {} };
        if (currentLineupId && teamId === currentTeamId) saveCurrentState();
        setLineups(prev => [...prev, newLineup]);

        if (teamId === currentTeamId) {
            loadLineup(newLineup.id, [newLineup]);
        }
        setIsLineupManagerOpen(false);
        setNewItemName('');
    };

    const loadLineup = (id: string, sourceLineups = lineups) => {
        const target = sourceLineups.find(l => l.id === id);
        if (!target) return;
        setCurrentLineupId(id);
        const tRoster = teams.find(t => t.id === target.teamId)?.roster || [];
        const validRoster = ((target.roster && target.roster.length > 0) ? target.roster : DEFAULT_ROSTER)
            .map(p => { const tp = tRoster.find(t => t.id === p.id); return tp ? withInfo(p, tp) : p; });
        setRoster(validRoster);
        setSavedRotations(target.rotations || {});
        setCurrentRotation(1);
        setGameMode('offense');
        setCurrentPhase('receive1');
        setHistory([]);
        setFuture([]);
        setIsLineupManagerOpen(false);
        setSelectedBenchPlayerId(null);
        const key = getStorageKey(1, 'receive1', 'offense');
        const data = target.rotations?.[key];
        if (data && data.activePlayers && data.activePlayers.length > 0) {
            setPlayerPositions(data.positions);
            setPaths(data.paths);
            setActivePlayerIds(data.activePlayers);
            setCurrentNotes(data.notes || '');
        } else {
            initRotationDefaults(1, validRoster);
        }
    };

    const deleteLineup = (id: string) => {
        const teamLineups = lineups.filter(l => l.teamId === currentTeamId);
        if (teamLineups.length <= 1) return alert("Must have at least one lineup.");
        const lineup = lineups.find(l => l.id === id);
        if (!confirm(`Delete "${lineup?.name}"?`)) return;
        const newLineups = lineups.filter(l => l.id !== id);
        setLineups(prev => prev.filter(l => l.id !== id));

        if (currentLineupId === id) {
            const remaining = newLineups.filter(l => l.teamId === currentTeamId);
            if (remaining.length > 0) loadLineup(remaining[0].id, newLineups);
        }
    };

    const duplicateLineup = (id: string) => {
        const source = lineups.find(l => l.id === id);
        if (!source) return;
        const newLineup: Lineup = {
            id: generateId('lineup'),
            teamId: source.teamId,
            name: `${source.name} (Copy)`,
            roster: JSON.parse(JSON.stringify(source.roster)),
            rotations: JSON.parse(JSON.stringify(source.rotations || {}))
        };
        setLineups(prev => [...prev, newLineup]);
        loadLineup(newLineup.id, [newLineup]);
    };

    const initRotationDefaults = (rotNum: number, currentRoster: Player[], keepDrawings = false) => {
        const positions = calculateDefaultPositions(rotNum, currentRoster);
        const newActiveIds = Object.keys(positions);
        setActivePlayerIds(newActiveIds);
        setPlayerPositions(positions);
        if (!keepDrawings) {
            setPaths([]);
        }
        setCurrentNotes('');
    };

    const handleResetPositions = () => {
        // Reset the players currently on court (keeps subs) to their default zones for this rotation
        const activePlayers = activePlayerIds.map(id => roster.find(p => p.id === id)).filter((p): p is Player => !!p);
        const positions = calculateDefaultPositions(currentRotation, activePlayers.length === 6 ? activePlayers : roster);
        saveToHistory();
        setPlayerPositions(positions);
        // Save with the new positions explicitly; state hasn't updated yet in this closure
        saveCurrentState({ positions });
    };

    const handleViewChange = (newRot: number, newPhase: string, newMode: GameMode = gameMode) => {
        const updatedRotations = saveCurrentState() || savedRotations;
        const nextKey = getStorageKey(newRot, newPhase, newMode);
        if (updatedRotations[nextKey]) {
            const data = updatedRotations[nextKey];
            setPlayerPositions(data.positions);
            setPaths(data.paths);
            setActivePlayerIds(data.activePlayers);
            setCurrentNotes(data.notes || '');
        } else {
            initRotationDefaults(newRot, roster);
        }
        setCurrentRotation(newRot);
        setCurrentPhase(newPhase);
        setGameMode(newMode);
        setHistory([]);
        setFuture([]);
        setSelectedBenchPlayerId(null);
    };

    const handleExport = (elementId: string, filename: string) => {
        const element = document.getElementById(elementId);
        // @ts-ignore
        if (!element || !window.html2canvas) return;
        setIsExporting(true);

        const clone = element.cloneNode(true) as HTMLElement;
        const rect = element.getBoundingClientRect();
        clone.style.position = 'fixed';
        clone.style.top = '0';
        clone.style.left = '0';
        clone.style.width = `${rect.width}px`;
        clone.style.height = `${rect.height}px`;
        clone.style.zIndex = '-9999';
        clone.style.backgroundColor = '#ffffff';

        document.body.appendChild(clone);

        const originalCanvases = element.querySelectorAll('canvas');
        const clonedCanvases = clone.querySelectorAll('canvas');
        originalCanvases.forEach((orig, i) => {
            const cloneCanvas = clonedCanvases[i];
            if (cloneCanvas) {
                cloneCanvas.width = orig.width;
                cloneCanvas.height = orig.height;
                if (orig.width > 0 && orig.height > 0) {
                    const ctx = cloneCanvas.getContext('2d');
                    if (ctx) ctx.drawImage(orig, 0, 0);
                }
            }
        });

        setTimeout(() => {
            // @ts-ignore
            window.html2canvas(clone, {
                scale: 2,
                useCORS: false,
                backgroundColor: '#ffffff',
                windowWidth: document.documentElement.scrollWidth,
                windowHeight: document.documentElement.scrollHeight
            }).then((canvas: HTMLCanvasElement) => {
                const link = document.createElement('a');
                link.download = `${filename}.png`;
                link.href = canvas.toDataURL();
                document.body.appendChild(link);
                link.click();
                document.body.removeChild(link);
                document.body.removeChild(clone);
                setIsExporting(false);
            }).catch(() => {
                if (document.body.contains(clone)) document.body.removeChild(clone);
                setIsExporting(false);
            });
        }, 100);
    };

    const getCoords = (e: any) => {
        // Priority to touches list for drag/move events
        if (e.touches && e.touches.length > 0) {
            return { x: e.touches[0].clientX, y: e.touches[0].clientY };
        }
        // Fallback to changedTouches (e.g. touchend)
        if (e.changedTouches && e.changedTouches.length > 0) {
            return { x: e.changedTouches[0].clientX, y: e.changedTouches[0].clientY };
        }
        // Fallback to mouse (check if clientX is defined)
        if (e.clientX !== undefined) {
            return { x: e.clientX, y: e.clientY };
        }
        // If no coordinates found, return null to signal invalid input
        return null;
    };

    useEffect(() => {
        const handleWindowMove = (e: any) => {
            const coords = getCoords(e);
            if (!coords) return;

            const { x, y } = coords;
            const rect = courtRef.current?.getBoundingClientRect();

            // Safety check for invalid rect
            if (!rect || rect.width === 0 || rect.height === 0) return;

            const cx = ((x - rect.left) / rect.width) * 100;
            const cy = ((y - rect.top) / rect.height) * 100;

            // CRITICAL: Safety check for invalid coordinates or out of bounds (ghost touches at 0,0)
            // If coords are wildly outside the court (e.g. >50% margin), ignore them to prevent snapping
            if (isNaN(cx) || isNaN(cy) || !isFinite(cx) || !isFinite(cy) || cx < -50 || cx > 150 || cy < -50 || cy > 150) return;

            const dx = cx - (mousePosRef.current.cx || cx);
            const dy = cy - (mousePosRef.current.cy || cy);

            // Update both ref (for immediate sync reads) and state (for re-renders)
            mousePosRef.current = { x, y, cx, cy };
            setMousePos({ x, y, cx, cy });

            if (mode === 'move' && !draggedPlayer && !draggedVertex && !isDrawing && selectedShapeIndex === null && !resizingText) {
                const hit = performHitTest(cx, cy, rect.width, rect.height);
                if (window.matchMedia("(hover: hover)").matches) {
                    setHoveredElement(hit);
                }
            }

            if (mode === 'move' && draggedVertex) {
                e.preventDefault();
                setPaths(prev => {
                    const newPaths = [...prev];
                    const path = { ...newPaths[draggedVertex.pathIndex] };
                    const newPoints = [...path.points];
                    newPoints[draggedVertex.vertexIndex] = { x: cx, y: cy };
                    path.points = newPoints;
                    newPaths[draggedVertex.pathIndex] = path;
                    return newPaths;
                });
            }

            // Handle text resizing
            if (mode === 'move' && resizingText) {
                e.preventDefault();
                const deltaY = cy - resizingText.startY;
                const newFontSize = Math.max(10, Math.min(80, resizingText.startFontSize + deltaY * 1.0));
                setPaths(prev => {
                    const newPaths = [...prev];
                    const path = { ...newPaths[resizingText.pathIndex] };
                    path.fontSize = newFontSize;
                    newPaths[resizingText.pathIndex] = path;
                    return newPaths;
                });
            }

            if (mode === 'move' && selectedShapeIndex !== null) {
                e.preventDefault();
                setPaths(prev => {
                    const newPaths = [...prev];
                    const path = { ...newPaths[selectedShapeIndex] };
                    path.points = path.points.map(p => ({ x: p.x + dx, y: p.y + dy }));
                    newPaths[selectedShapeIndex] = path;
                    return newPaths;
                });
            }

            if (mode === 'move' && draggedPlayer) {
                e.preventDefault();

                if (!draggedPlayer.isBench) {
                    let newX = cx;
                    let newY = cy;

                    // First, Hard Clamp to prevent off-screen (above/below court)
                    newY = Math.max(0, Math.min(100, newY));
                    newX = Math.max(0, Math.min(100, newX));

                    if (shouldEnforceRules(currentPhase)) {
                        const constraints = getConstraints(draggedPlayer.id);
                        // Apply constraints, but respect the Hard Clamp we just did
                        newX = Math.max(constraints.minX, Math.min(constraints.maxX, newX));
                        newY = Math.max(constraints.minY, Math.min(constraints.maxY, newY));
                    }
                    setPlayerPositions(prev => ({ ...prev, [draggedPlayer.id]: { x: newX, y: newY } }));
                    setSwapTargetId(findSwapTarget(draggedPlayer.id, cx, cy));
                }
            }
            else if (isDrawing && currentPath) {
                e.preventDefault(); // Stop scrolling while drawing
                let pointToAdd = { x: cx, y: cy };
                if (currentPath.anchorId) {
                    const anchorPos = playerPositions[currentPath.anchorId];
                    if (anchorPos) pointToAdd = { x: cx - anchorPos.x, y: cy - anchorPos.y };
                }

                if (mode === 'line') {
                    setCurrentPath(prev => prev ? ({ ...prev, points: [prev.points[0], pointToAdd] }) : null);
                } else if (mode === 'polygon' || mode === 'triangle') {
                    setCurrentPath(prev => {
                        if (!prev) return null;
                        const newPoints = [...prev.points];
                        newPoints[newPoints.length - 1] = pointToAdd;
                        return { ...prev, points: newPoints };
                    });
                } else {
                    if (cx > -20 && cx < 120 && cy > -20 && cy < 120) {
                        setCurrentPath(prev => prev ? ({ ...prev, points: [...prev.points, pointToAdd] }) : null);
                    }
                }
            }
        };

        const handleWindowUp = (e: any) => {
            if (draggedVertex || selectedShapeIndex !== null || resizingText) {
                setDraggedVertex(null);
                setSelectedShapeIndex(null);
                setResizingText(null);
                saveCurrentState();
            }

            if (draggedPlayer) {
                let substitutionData: { positions?: Record<string, PlayerPosition>, activePlayers?: string[] } | null = null;

                if (draggedPlayer.isBench) {
                    const rect = courtRef.current?.getBoundingClientRect();
                    if (rect) {
                        const coords = getCoords(e);
                        if (coords) {
                            const { x, y } = coords;
                            const dropX = ((x - rect.left) / rect.width) * 100;
                            const dropY = ((y - rect.top) / rect.height) * 100;
                            let nearestId: string | null = null;
                            let minDist = 15;
                            Object.entries(playerPositions).forEach(([pid, pos]: [string, any]) => {
                                const dist = Math.sqrt(Math.pow(pos.x - dropX, 2) + Math.pow(pos.y - dropY, 2));
                                if (dist < minDist) { minDist = dist; nearestId = pid; }
                            });

                            if (nearestId) {
                                const targetPlayerIndex = activePlayerIds.indexOf(nearestId);
                                const targetZone = getPlayerZone(targetPlayerIndex, currentRotation);
                                const draggedPlayerRole = roster.find(p => p.id === draggedPlayer.id)?.role;

                                if (draggedPlayerRole === 'L' && isFrontRow(targetZone)) {
                                    alert("Libero cannot replace a front-row player.");
                                } else {
                                    const benchId = draggedPlayer.id;
                                    const newActive = activePlayerIds.map(id => id === nearestId ? benchId : id);

                                    // Compute new positions before setting state
                                    const newPositions = { ...playerPositions };
                                    if (newPositions[nearestId]) {
                                        newPositions[benchId] = { ...newPositions[nearestId] };
                                        delete newPositions[nearestId];
                                    }

                                    setActivePlayerIds(newActive);
                                    setPlayerPositions(newPositions);
                                    setSelectedBenchPlayerId(null);

                                    // Store for saving with correct values
                                    substitutionData = { positions: newPositions, activePlayers: newActive };
                                }
                            }
                        }
                    }
                } else {
                    // Dropped on another court player: swap their rotation spots
                    const rect = courtRef.current?.getBoundingClientRect();
                    const coords = getCoords(e);
                    const origin = dragOriginRef.current;
                    if (rect && coords && origin) {
                        const dropX = ((coords.x - rect.left) / rect.width) * 100;
                        const dropY = ((coords.y - rect.top) / rect.height) * 100;
                        const targetId = findSwapTarget(draggedPlayer.id, dropX, dropY);
                        if (targetId) {
                            const roles = [draggedPlayer.id, targetId].map(id => roster.find(p => p.id === id)?.role);
                            setDraggedPlayer(null);
                            setSwapTargetId(null);
                            dragOriginRef.current = null;
                            if (roles.includes('L')) {
                                alert("The libero can't swap rotation spots. Sub the libero in from the bench instead.");
                                const restored = { ...playerPositions, [draggedPlayer.id]: origin };
                                setPlayerPositions(restored);
                                saveCurrentState({ positions: restored });
                            } else {
                                swapRotationSpots(draggedPlayer.id, targetId, origin);
                            }
                            return;
                        }
                    }
                }
                setDraggedPlayer(null);
                setSwapTargetId(null);
                dragOriginRef.current = null;
                // Pass overrides if we did a substitution, otherwise save current state
                if (substitutionData) {
                    saveCurrentState(substitutionData);
                } else {
                    saveCurrentState();
                }
            } else if (isDrawing && (mode === 'line' || mode === 'arrow' || mode === 'draw')) {
                setIsDrawing(false);
                if (currentPath && currentPath.points.length > 1) {
                    const newPaths = [...paths, currentPath];
                    setPaths(newPaths);
                    saveCurrentState({ paths: newPaths });
                }
                setCurrentPath(null);
            }
        };

        window.addEventListener('mousemove', handleWindowMove);
        window.addEventListener('mouseup', handleWindowUp);
        window.addEventListener('mouseleave', handleWindowUp);
        window.addEventListener('touchmove', handleWindowMove, { passive: false });
        window.addEventListener('touchend', handleWindowUp);

        return () => {
            window.removeEventListener('mousemove', handleWindowMove);
            window.removeEventListener('mouseup', handleWindowUp);
            window.removeEventListener('mouseleave', handleWindowUp);
            window.removeEventListener('touchmove', handleWindowMove);
            window.removeEventListener('touchend', handleWindowUp);
        };
    }, [mode, draggedPlayer, isDrawing, currentPath, playerPositions, activePlayerIds, savedRotations, draggedVertex, hoveredElement, selectedShapeIndex, mousePos, resizingText]);

    const handleTokenDown = (e: any, playerId: string, isBench: boolean) => {
        e.stopPropagation();
        // Important for reliable dragging on touch devices
        if (e.cancelable && e.type === 'touchstart') e.preventDefault();

        if (isBench) {
            if (selectedBenchPlayerId === playerId) setSelectedBenchPlayerId(null);
            else setSelectedBenchPlayerId(playerId);
            saveToHistory();
            setDraggedPlayer({ id: playerId, isBench });
            return;
        }

        if (mode === 'move') {
            if (selectedBenchPlayerId) {
                const benchId = selectedBenchPlayerId;
                const courtId = playerId;
                if (benchId === courtId) { setSelectedBenchPlayerId(null); return; }

                const benchPlayer = roster.find(p => p.id === benchId);
                const courtPlayerIndex = activePlayerIds.indexOf(courtId);
                const targetZone = getPlayerZone(courtPlayerIndex, currentRotation);

                if (benchPlayer?.role === 'L' && isFrontRow(targetZone)) {
                    alert("Libero cannot replace a front-row player.");
                    setSelectedBenchPlayerId(null);
                    return;
                }

                const newActive = activePlayerIds.map(id => id === courtId ? benchId : id);

                // Compute new positions before setting state
                const newPositions = { ...playerPositions };
                newPositions[benchId] = newPositions[courtId];
                delete newPositions[courtId];

                setActivePlayerIds(newActive);
                setPlayerPositions(newPositions);
                setSelectedBenchPlayerId(null);
                saveCurrentState({ positions: newPositions, activePlayers: newActive });
            } else {
                saveToHistory();
                dragOriginRef.current = playerPositions[playerId] || null;
                setDraggedPlayer({ id: playerId, isBench });
            }
        }
        else if (mode === 'arrow' && !isBench) {
            saveToHistory();
            setIsDrawing(true);
            setCurrentPath({ points: [{ x: 0, y: 0 }], color: drawColor, type: 'arrow', anchorId: playerId });
        }
    };

    const handleCourtDown = (e: any) => {
        // Prevent default scrolling immediately on touch
        if (e.cancelable && e.type === 'touchstart') e.preventDefault();

        const coords = getCoords(e);
        if (!coords) return;
        const { x, y } = coords;

        if (!courtRef.current) return;
        const rect = courtRef.current.getBoundingClientRect();
        const cx = ((x - rect.left) / rect.width) * 100;
        const cy = ((y - rect.top) / rect.height) * 100;

        if (mode === 'move') {
            // FIX: Always perform hit test on touch/click to check for UI buttons (move/delete)
            // or new shape selections. Don't rely on 'hoveredElement' state alone.
            let hit = performHitTest(cx, cy, rect.width, rect.height);

            // For mouse clicks, update hoveredElement before checking hit type
            // This ensures delete/move buttons work on first click
            if (e.type !== 'touchstart' && hit) {
                setHoveredElement(hit);
            }

            // If no immediate hit, but we have a hover element, we might be clicking "off" it
            // checking specifically for UI proximity or button clicks was done by performHitTest
            // utilizing the current hoveredElement state internally.

            if (!hit && e.type === 'touchstart') {
                // If we missed everything, clear selection
                setHoveredElement(null);
            } else if (e.type === 'touchstart') {
                // Update hover on touch
                setHoveredElement(hit);
            }

            if (hit) {
                if (hit.type === 'delete') {
                    saveToHistory();
                    const newPaths = paths.filter((_, i) => i !== hit.index);
                    setPaths(newPaths);
                    setHoveredElement(null);
                    saveCurrentState({ paths: newPaths });
                    return;
                }
                if (hit.type === 'move-shape') {
                    setSelectedShapeIndex(hit.index);
                    // Initialize mousePos ref immediately to prevent jump on first move
                    mousePosRef.current = { x, y, cx, cy };
                    setMousePos({ x, y, cx, cy });
                    saveToHistory();
                    return;
                }
                if (hit.type === 'vertex') {
                    setDraggedVertex({ pathIndex: hit.index, vertexIndex: hit.vertexIndex });
                    // Initialize mousePos ref immediately to prevent jump on first move
                    mousePosRef.current = { x, y, cx, cy };
                    setMousePos({ x, y, cx, cy });
                    saveToHistory();
                    return;
                }
                if (hit.type === 'resize-text') {
                    const path = paths[hit.index];
                    setResizingText({ pathIndex: hit.index, startY: cy, startFontSize: path.fontSize || 20 });
                    // Initialize mousePos ref immediately to prevent jump on first move
                    mousePosRef.current = { x, y, cx, cy };
                    setMousePos({ x, y, cx, cy });
                    saveToHistory();
                    return;
                }
                if ((hit.type === 'shape' || hit.type === 'ui-proximity') && e.type === 'touchstart') {
                    setHoveredElement(hit);
                    return;
                }
            }
            if (!hit && e.type === 'touchstart') setHoveredElement(null);
            setSelectedBenchPlayerId(null);
        }
        else if (['draw', 'arrow'].includes(mode)) {
            saveToHistory();
            setIsDrawing(true);
            setCurrentPath({
                points: [{ x: cx, y: cy }],
                color: drawColor,
                // @ts-ignore
                type: mode,
                anchorId: null,
                modifiers: { shift: e.shiftKey }
            });
        } else if (mode === 'line') {
            saveToHistory();
            setIsDrawing(true);
            setCurrentPath({
                points: [{ x: cx, y: cy }, { x: cx, y: cy }],
                color: drawColor,
                type: 'line'
            });
        } else if (mode === 'polygon') {
            e.stopPropagation();
            const newPoint = { x: cx, y: cy };

            if (!isDrawing) {
                saveToHistory();
                setIsDrawing(true);
                setCurrentPath({
                    points: [newPoint, newPoint],
                    color: drawColor,
                    type: 'polygon',
                    anchorId: null
                });
            } else {
                // @ts-ignore
                const startPoint = currentPath.points[0];
                const dist = Math.sqrt(Math.pow(newPoint.x - startPoint.x, 2) + Math.pow(newPoint.y - startPoint.y, 2));

                // @ts-ignore
                if (dist < 3 && currentPath.points.length > 2) {
                    // @ts-ignore
                    const newPath = { ...currentPath, points: currentPath.points.slice(0, -1) };
                    const newPaths = [...paths, newPath];
                    setPaths(newPaths);
                    saveCurrentState({ paths: newPaths });
                    setCurrentPath(null);
                    setIsDrawing(false);
                    return;
                }

                setCurrentPath(prev => {
                    if (!prev) return null;
                    const newPoints = [...prev.points];
                    newPoints[newPoints.length - 1] = newPoint;
                    return { ...prev, points: [...newPoints, newPoint] };
                });
            }
        } else if (mode === 'text') {
            // Open text input at clicked position
            setTextInputPosition({ x: cx, y: cy });
            setTextInputValue('');
        }
    };

    // Handle text input submission
    const handleTextSubmit = () => {
        if (textInputPosition && textInputValue.trim()) {
            saveToHistory();
            const newPath: DrawingPath = {
                points: [{ x: textInputPosition.x, y: textInputPosition.y }],
                color: drawColor,
                type: 'text',
                text: textInputValue.trim(),
                fontSize: 20
            };
            const newPaths = [...paths, newPath];
            setPaths(newPaths);
            saveCurrentState({ paths: newPaths });
        }
        setTextInputPosition(null);
        setTextInputValue('');
    };

    // Handle text input cancel
    const handleTextCancel = () => {
        setTextInputPosition(null);
        setTextInputValue('');
    };

    const handleDoubleClick = (e: any) => {
        if (mode === 'polygon' && isDrawing) {
            e.preventDefault(); e.stopPropagation();
            if (!currentPath) return;
            let finalPoints = [...currentPath.points];
            finalPoints.pop();
            const uniquePoints = [];
            if (finalPoints.length > 0) uniquePoints.push(finalPoints[0]);
            for (let i = 1; i < finalPoints.length; i++) {
                const p = finalPoints[i];
                const prev = uniquePoints[uniquePoints.length - 1];
                if (Math.sqrt(Math.pow(p.x - prev.x, 2) + Math.pow(p.y - prev.y, 2)) > 0.5) uniquePoints.push(p);
            }
            if (uniquePoints.length >= 3) {
                const newPath = { ...currentPath, points: uniquePoints };
                const newPaths = [...paths, newPath];
                setPaths(newPaths);
                saveCurrentState({ paths: newPaths });
            }
            setCurrentPath(null);
            setIsDrawing(false);
        }
    };

    const saveToHistory = () => {
        const currentState = {
            playerPositions: JSON.parse(JSON.stringify(playerPositions)),
            paths: JSON.parse(JSON.stringify(paths)),
            activePlayers: [...activePlayerIds]
        };
        setHistory(prev => [...prev, currentState]);
        setFuture([]);
        if (history.length > 20) setHistory(prev => prev.slice(1));
    };

    const undo = () => {
        if (history.length === 0) return;
        const currentState = {
            playerPositions: JSON.parse(JSON.stringify(playerPositions)),
            paths: JSON.parse(JSON.stringify(paths)),
            activePlayers: [...activePlayerIds]
        };
        setFuture(prev => [currentState, ...prev]);
        const previousState = history[history.length - 1];
        setPlayerPositions(previousState.playerPositions);
        setPaths(previousState.paths);
        setActivePlayerIds(previousState.activePlayers);
        setHistory(prev => prev.slice(0, -1));
        saveCurrentState({ positions: previousState.playerPositions, paths: previousState.paths, activePlayers: previousState.activePlayers });
    };

    const redo = () => {
        if (future.length === 0) return;
        const currentState = {
            playerPositions: JSON.parse(JSON.stringify(playerPositions)),
            paths: JSON.parse(JSON.stringify(paths)),
            activePlayers: [...activePlayerIds]
        };
        setHistory(prev => [...prev, currentState]);
        const nextState = future[0];
        setPlayerPositions(nextState.playerPositions);
        setPaths(nextState.paths);
        setActivePlayerIds(nextState.activePlayers);
        setFuture(prev => prev.slice(1));
        saveCurrentState({ positions: nextState.playerPositions, paths: nextState.paths, activePlayers: nextState.activePlayers });
    };

    // Keyboard shortcuts
    useEffect(() => {
        const handleKeyDown = (e: KeyboardEvent) => {
            // Don't trigger shortcuts when typing in inputs
            if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;

            // Escape - Cancel drawing or deselect
            if (e.key === 'Escape') {
                if (textInputPosition) {
                    handleTextCancel();
                }
                if (isDrawing) {
                    setCurrentPath(null);
                    setIsDrawing(false);
                }
                if (selectedShapeIndex !== null) {
                    setSelectedShapeIndex(null);
                }
                if (hoveredElement) {
                    setHoveredElement(null);
                }
            }

            // Delete or Backspace - Delete selected shape
            if (e.key === 'Delete' || e.key === 'Backspace') {
                if (selectedShapeIndex !== null) {
                    const newPaths = paths.filter((_, i) => i !== selectedShapeIndex);
                    setPaths(newPaths);
                    setSelectedShapeIndex(null);
                    saveCurrentState({ paths: newPaths });
                } else if (hoveredElement && hoveredElement.type !== 'vertex') {
                    const newPaths = paths.filter((_, i) => i !== hoveredElement.index);
                    setPaths(newPaths);
                    setHoveredElement(null);
                    saveCurrentState({ paths: newPaths });
                }
            }

            // Ctrl/Cmd + Z - Undo
            if ((e.ctrlKey || e.metaKey) && e.key === 'z' && !e.shiftKey) {
                e.preventDefault();
                undo();
            }

            // Ctrl/Cmd + Shift + Z or Ctrl/Cmd + Y - Redo
            if ((e.ctrlKey || e.metaKey) && (e.key === 'y' || (e.key === 'z' && e.shiftKey))) {
                e.preventDefault();
                redo();
            }
        };

        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [isDrawing, selectedShapeIndex, hoveredElement, paths, undo, redo, textInputPosition]);

    // Handle mode change - complete polygon if switching away while drawing
    useEffect(() => {
        if (isDrawing && mode === 'polygon' && currentPath && currentPath.points.length > 2) {
            const newPath = { ...currentPath, points: currentPath.points.slice(0, -1) };
            const newPaths = [...paths, newPath];
            setPaths(newPaths);
            saveCurrentState({ paths: newPaths });
            setCurrentPath(null);
            setIsDrawing(false);
        } else if (isDrawing) {
            setCurrentPath(null);
            setIsDrawing(false);
        }
    }, [mode]);

    const deletePlayer = (id: string) => {
        const player = roster.find(p => p.id === id);
        const onCourt = activePlayerIds.includes(id) || Object.values(savedRotations).some((r: SavedRotationData) => r.activePlayers?.includes(id));
        if (onCourt) {
            alert(`${player?.number ? '#' + player.number + ' ' : ''}${player?.name || 'This player'} is on the court in your rotations. Sub them out on the Court tab first, then delete.`);
            return;
        }
        setRoster(prev => prev.filter(p => p.id !== id));
    };

    const currentPhasesList = gameMode === 'offense' ? OFFENSE_PHASES : DEFENSE_PHASES;
    const currentAttacker = currentPhasesList.find(p => p.id === currentPhase)?.attacker;

    // --- LOGIN SCREEN ---
    if (!user) {
        return (
            <Splash
                eyebrow="Washington Volleyball Academy · Coaches"
                title={<>Lineups <Amp /> Rotations</>}
                lede="Drag your six around the court for serve receive, offense and defense, then save it per team. Every coach gets their own account, teams and lineups."
            >
                <div className="grid gap-3 max-w-md">
                    <button onClick={() => signInWithGoogle().catch(() => {})} className="pill-btn h-14 bg-slate-100 text-slate-950 hover:bg-white text-[15px]">
                        <GoogleG /> Sign in with Google
                    </button>
                    {signInDemo && (
                        <div className="flex gap-2">
                            {['Coach-A', 'Coach-B'].map(n => (
                                <button key={n} onClick={() => signInDemo(n)} className="pill-ghost h-11 flex-1 text-xs">Dev: {n}</button>
                            ))}
                        </div>
                    )}
                    {authError && <p className="text-sm text-red-400">{authError}</p>}
                    <p className="eyebrow mt-2">Your data syncs across every device you sign in on.</p>
                </div>
            </Splash>
        );
    }

    // --- LOADING SCREEN ---
    if (isLoading) {
        return (
            <div className="min-h-screen bg-slate-950 flex items-center justify-center">
                <div className="text-center">
                    <div className="animate-spin rounded-full h-10 w-10 border-2 border-slate-700 border-t-red-600 mx-auto mb-4"></div>
                    <p className="eyebrow">Loading your teams</p>
                </div>
            </div>
        );
    }

    // --- ERROR SCREEN (load failed) ---
    if (dataError && !loadComplete) {
        return (
            <Splash eyebrow="Connection problem" title={<>Couldn’t load <span className="text-red-600">your data</span></>} lede={<>Nothing was changed or lost. Check your connection and try again.<span className="block mt-2 font-mono text-xs text-slate-500">{dataError}</span></>}>
                <div className="flex flex-wrap gap-3">
                    <button onClick={retry} className="pill-primary h-14 px-7 text-[15px]"><RefreshCw size={18} /> Try again</button>
                    <button onClick={logout} className="pill-ghost h-14 px-7 text-[15px]">Sign out</button>
                </div>
            </Splash>
        );
    }


    // Check if user needs to complete setup (logged in, load succeeded, but no data)
    const needsSetup = loadComplete && (teams.length === 0 || !currentLineupId);

    // Dynamic cursor logic
    let cursorClass = 'cursor-default';
    if (mode === 'move') {
        if (draggedPlayer && !draggedPlayer.isBench) {
            cursorClass = 'cursor-move';
        } else if (selectedShapeIndex !== null || draggedVertex) {
            cursorClass = 'cursor-move';
        } else if (hoveredElement) {
            if (hoveredElement.type === 'delete') cursorClass = 'cursor-pointer';
            else if (hoveredElement.type === 'vertex') cursorClass = 'cursor-move'; // Grab logic
            else if (hoveredElement.type === 'move-shape' || hoveredElement.type === 'shape') cursorClass = 'cursor-move';
            else cursorClass = 'cursor-default';
        }
    } else {
        cursorClass = 'cursor-crosshair';
    }

    // Setup screen when user needs to create team/lineup
    if (needsSetup) {
        const teamName = teams.find(t => t.id === currentTeamId)?.name;
        return (
            <Splash
                eyebrow={teams.length === 0 ? 'Step 01 · Your team' : `Step 02 · ${teamName ?? 'Lineup'}`}
                title={teams.length === 0 ? <>Name your <span className="text-red-600">team</span></> : <>First <span className="text-red-600">lineup</span></>}
                lede={teams.length === 0
                    ? 'Each team keeps its own roster and its own lineups. You can add more teams later from the team menu.'
                    : 'A lineup is a starting six plus every rotation, phase and drawing you plan for it.'}
            >
                <form
                    className="grid gap-4 max-w-md"
                    onSubmit={(e) => {
                        e.preventDefault();
                        if (teams.length === 0) { if (newItemName.trim()) createTeam(); }
                        else createLineup(newItemName.trim() || 'Lineup 1', roster, currentTeamId, lineups);
                    }}
                >
                    <FieldInput
                        label={teams.length === 0 ? 'Team name' : 'Lineup name'}
                        placeholder={teams.length === 0 ? 'e.g. 16 Black' : 'e.g. 5-1 vs. strong servers'}
                        value={newItemName}
                        autoFocus
                        onChange={(e) => setNewItemName(e.target.value)}
                    />
                    <button
                        type="submit"
                        disabled={teams.length === 0 && !newItemName.trim()}
                        className="pill-primary h-14 text-[15px] disabled:opacity-40 disabled:shadow-none"
                    >
                        <Plus size={18} /> {teams.length === 0 ? 'Create team' : 'Create lineup'}
                    </button>
                    <button type="button" onClick={logout} className="eyebrow justify-self-start hover:text-slate-100 transition-colors">
                        Sign out · {user.email}
                    </button>
                </form>
            </Splash>
        );
    }

    return (
        <div className="min-h-screen bg-slate-950 text-slate-100 font-sans pb-20 md:pb-0 overflow-x-hidden w-full">
            {draggedPlayer && draggedPlayer.isBench && (
                <PlayerToken player={roster.find(p => p.id === draggedPlayer.id)!} isDragging={true} isBench={true} style={{ position: 'fixed', left: mousePos.x, top: mousePos.y }} />
            )}

            {dataError && loadComplete && (
                <div role="alert" className="sticky top-0 z-[60] flex flex-wrap items-center justify-center gap-3 px-4 py-2 bg-red-600 text-white text-sm font-bold">
                    <span>Not saved: {dataError}</span>
                    <button onClick={() => retrySave()} disabled={isSaving} className="px-3 py-1 rounded-full bg-white text-red-700 text-xs font-extrabold uppercase disabled:opacity-60">
                        {isSaving ? 'Saving…' : 'Retry'}
                    </button>
                </div>
            )}

            {/* --- DESKTOP/TABLET HEADER --- */}
            <header className="hidden md:block glass-bar border-b border-slate-800 px-4 py-3 sticky top-0 z-50">
                <div className="max-w-7xl mx-auto relative flex items-center justify-between h-12">

                    {/* LEFT: LOGO & TITLE */}
                    <div className="flex-1 flex justify-start items-center gap-2 lg:gap-3">
                        <img src="/wvba-logo-white.png" alt="WVBA" width={34} height={38} className="h-10 w-auto" />
                        <div>
                            <h1 className="eyebrow leading-none">AcademyVB Pro</h1>
                            <div className="flex items-center gap-1 lg:gap-2 text-[10px] lg:text-xs text-slate-400 mt-1 max-w-[400px]">
                                {isEditingHeaderTeam ? (
                                    <input
                                        className="bg-slate-800 border border-blue-500 rounded px-1 py-0.5 text-white font-bold w-[120px] outline-none"
                                        value={editName}
                                        onChange={(e) => setEditName(e.target.value)}
                                        onBlur={() => {
                                            if (currentTeamId) renameTeam(currentTeamId, editName);
                                            setIsEditingHeaderTeam(false);
                                        }}
                                        onKeyDown={(e) => {
                                            if (e.key === 'Enter' && currentTeamId) {
                                                renameTeam(currentTeamId, editName);
                                                setIsEditingHeaderTeam(false);
                                            }
                                        }}
                                        autoFocus
                                    />
                                ) : (
                                    <div className="flex items-center gap-1 group cursor-pointer" onClick={() => {
                                        const t = teams.find(t => t.id === currentTeamId);
                                        if (t) { setEditName(t.name); setIsEditingHeaderTeam(true); }
                                    }}>
                                        <span className="font-bold text-white group-hover:text-blue-400 max-w-[150px] truncate">{teams.find(t => t.id === currentTeamId)?.name}</span>
                                        <Pencil size={10} className="opacity-0 group-hover:opacity-100 transition-opacity" />
                                    </div>
                                )}

                                <ChevronRight size={10} />

                                {isEditingHeaderLineup ? (
                                    <input
                                        className="bg-slate-800 border border-red-500 rounded px-1 py-0.5 text-white font-bold w-[120px] outline-none"
                                        value={editName}
                                        onChange={(e) => setEditName(e.target.value)}
                                        onBlur={() => {
                                            if (currentLineupId) renameLineup(currentLineupId, editName);
                                            setIsEditingHeaderLineup(false);
                                        }}
                                        onKeyDown={(e) => {
                                            if (e.key === 'Enter' && currentLineupId) {
                                                renameLineup(currentLineupId, editName);
                                                setIsEditingHeaderLineup(false);
                                            }
                                        }}
                                        autoFocus
                                    />
                                ) : (
                                    <div className="flex items-center gap-1 group cursor-pointer" onClick={() => {
                                        const l = lineups.find(l => l.id === currentLineupId);
                                        if (l) { setEditName(l.name); setIsEditingHeaderLineup(true); }
                                    }}>
                                        <span className="font-bold text-slate-300 group-hover:text-red-400 max-w-[150px] truncate">{lineups.find(l => l.id === currentLineupId)?.name || 'Untitled'}</span>
                                        <Pencil size={10} className="opacity-0 group-hover:opacity-100 transition-opacity" />
                                    </div>
                                )}
                            </div>
                        </div>
                    </div>

                    {/* CENTER: NAV ABSOLUTE POSITIONED */}
                    <div className="absolute left-1/2 top-1/2 transform -translate-x-1/2 -translate-y-1/2">
                        <div className="flex bg-slate-900 rounded-full p-1 border border-slate-800">
                            <button onClick={() => setActiveTab('roster')} className={`flex items-center gap-2 px-3 py-1.5 lg:px-4 lg:py-2 rounded-full text-sm font-bold transition-all ${activeTab === 'roster' ? 'bg-red-600 text-white shadow-lg' : 'text-slate-400 hover:text-white hover:bg-slate-700'}`}>
                                <Users size={16} />
                                <span className="hidden lg:inline">Roster</span>
                            </button>
                            <button onClick={() => setActiveTab('board')} className={`flex items-center gap-2 px-3 py-1.5 lg:px-4 lg:py-2 rounded-full text-sm font-bold transition-all ${activeTab === 'board' ? 'bg-red-600 text-white shadow-lg' : 'text-slate-400 hover:text-white hover:bg-slate-700'}`}>
                                <CourtIcon size={16} />
                                <span className="hidden lg:inline">Court</span>
                            </button>
                            <button onClick={() => { setActiveTab('export'); saveCurrentState(); }} className={`flex items-center gap-2 px-3 py-1.5 lg:px-4 lg:py-2 rounded-full text-sm font-bold transition-all ${activeTab === 'export' ? 'bg-red-600 text-white shadow-lg' : 'text-slate-400 hover:text-white hover:bg-slate-700'}`}>
                                <Trophy size={16} />
                                <span className="hidden lg:inline">Plan</span>
                            </button>
                            <button onClick={() => setActiveTab('scout')} className={`flex items-center gap-2 px-3 py-1.5 lg:px-4 lg:py-2 rounded-full text-sm font-bold transition-all ${activeTab === 'scout' ? 'bg-amber-600 text-white shadow-lg' : 'text-slate-400 hover:text-white hover:bg-slate-700'}`}>
                                <Shield size={16} />
                                <span className="hidden lg:inline">Scout</span>
                            </button>
                        </div>
                    </div>

                    {/* CENTER: AUTH ACTIONS */}
                    <div className="flex items-center gap-3">
                        {/* AUTH ACTIONS */}
                        {user ? (
                            <div className="flex items-center gap-3 pl-3 border-l border-slate-800">
                                {user.photoURL ? (
                                    <img src={user.photoURL} alt="" referrerPolicy="no-referrer" className="w-8 h-8 rounded-full" />
                                ) : (
                                    <div className="w-8 h-8 rounded-full bg-red-600 flex items-center justify-center font-bold text-white">{user.email?.[0].toUpperCase()}</div>
                                )}
                                <div className="text-xs text-right hidden lg:block">
                                    <div className="font-bold text-white leading-none">{user.displayName || user.email}</div>
                                    <button onClick={() => logout()} className="text-[10px] text-slate-400 hover:text-red-400 leading-none mt-1">Sign Out</button>
                                </div>
                            </div>
                        ) : (
                            <button onClick={signInWithGoogle} className="flex items-center gap-2 px-3 py-2 bg-blue-600 hover:bg-blue-500 text-white rounded-lg font-bold text-sm transition-colors mr-2">
                                <LogIn size={16} />
                                <span>Sign In</span>
                            </button>
                        )}

                        <button onClick={() => setIsTeamManagerOpen(true)} className="px-4 py-2 rounded-full border border-slate-700 text-sm font-bold text-slate-200 hover:border-slate-400 hover:text-white transition-colors" title="Teams">
                            <span>Teams</span>
                        </button>
                        <button onClick={() => setIsLineupManagerOpen(true)} className="px-4 py-2 rounded-full border border-slate-700 text-sm font-bold text-slate-200 hover:border-slate-400 hover:text-white transition-colors" title="Lineups">
                            <span>Lineups</span>
                        </button>
                    </div>
                </div>
            </header>

            {/* --- MOBILE HEADER --- */}
            {/* ADDED: pt-[calc(0.75rem+env(safe-area-inset-top))] to respect notch area */}
            <header className="md:hidden glass-bar border-b border-slate-800 px-3 pb-3 pt-[calc(0.75rem+env(safe-area-inset-top))] sticky top-0 z-50 flex justify-between items-center shadow-lg">
                <div className="flex items-center gap-2">
                    <img src="/wvba-logo-white.png" alt="WVBA" width={26} height={29} className="h-8 w-auto" />
                    <div className="leading-none">
                        <div className="eyebrow !text-[10px]">AcademyVB Pro</div>
                        <div className="flex items-center gap-1 mt-0.5">
                            <div className="text-[10px] text-slate-400 font-bold truncate max-w-[100px]" onClick={() => setIsTeamManagerOpen(true)}>{teams.find(t => t.id === currentTeamId)?.name}</div>
                            <span className="text-[8px] text-slate-600">/</span>
                            <div className="text-[10px] text-red-500 font-bold truncate max-w-[100px]" onClick={() => setIsLineupManagerOpen(true)}>{lineups.find(l => l.id === currentLineupId)?.name || 'Lineup'}</div>
                        </div>
                    </div>
                </div>

                {activeTab === 'export' ? (
                    <div className="flex gap-2 items-center">
                        <div className="flex bg-slate-800 rounded p-0.5 border border-slate-700">
                            <button onClick={() => setGameMode('offense')} className={`px-2 py-1 rounded text-[10px] font-bold ${gameMode === 'offense' ? 'bg-red-600 text-white' : 'text-slate-400'}`}>OFF</button>
                            <button onClick={() => setGameMode('defense')} className={`px-2 py-1 rounded text-[10px] font-bold ${gameMode === 'defense' ? 'bg-slate-100 text-slate-950' : 'text-slate-400'}`}>DEF</button>
                        </div>
                        <button onClick={() => handleExport('full-report-grid', `GamePlan-${gameMode}`)} disabled={isExporting} className={`${gameMode === 'offense' ? 'bg-red-600' : 'bg-slate-100 !text-slate-950'} text-white p-1.5 rounded border border-white/10 shadow-lg`}><Download size={16} /></button>
                    </div>
                ) : (
                    <div className="flex gap-2 items-center">
                        {user ? (
                            <button onClick={() => logout()} className="w-8 h-8 rounded-full bg-slate-800 border border-slate-600 overflow-hidden">
                                {user.photoURL ? <img src={user.photoURL} className="w-full h-full object-cover" /> : <span className="text-xs font-bold text-white">{user.email?.[0].toUpperCase()}</span>}
                            </button>
                        ) : (
                            <button onClick={signInWithGoogle} className="p-1.5 bg-blue-600 rounded text-white"><LogIn size={16} /></button>
                        )}
                        <button onClick={() => setIsTeamManagerOpen(true)} className="px-2 py-1.5 bg-slate-800 rounded text-slate-300 border border-slate-700 text-[10px] font-bold">Teams</button>
                        <button onClick={() => setIsLineupManagerOpen(true)} className="px-2 py-1.5 bg-slate-800 rounded text-slate-300 border border-slate-700 text-[10px] font-bold">Lineups</button>
                    </div>
                )}
            </header>

            {/* MODALS */}
            {isTeamManagerOpen && (
                <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/80 backdrop-blur-sm p-4">
                    <div className="bg-slate-900 border border-slate-700 p-0 rounded-xl shadow-2xl w-full max-w-[500px] overflow-hidden">
                        <div className="p-4 md:p-6 border-b border-slate-700 flex justify-between items-center bg-slate-800">
                            <h2 className="text-lg md:text-xl font-bold text-white">My Teams</h2>
                            <button onClick={() => setIsTeamManagerOpen(false)} className="text-slate-400 hover:text-white"><X size={20} /></button>
                        </div>
                        <div className="p-4 max-h-[50vh] overflow-y-auto space-y-2">
                            {teams.map(t => (
                                <div key={t.id} className={`flex items-center justify-between p-3 rounded-lg border transition-all ${currentTeamId === t.id ? 'bg-blue-900/20 border-blue-500/50' : 'bg-slate-800 border-slate-700 hover:border-slate-500'}`}>
                                    {editId === t.id ? (
                                        <input
                                            className="bg-slate-900 border border-blue-500 rounded px-2 py-1 text-sm text-white flex-1 mr-2"
                                            value={editName}
                                            onChange={(e) => setEditName(e.target.value)}
                                            onBlur={() => renameTeam(t.id, editName)}
                                            onKeyDown={(e) => e.key === 'Enter' && renameTeam(t.id, editName)}
                                            autoFocus
                                        />
                                    ) : (
                                        <button onClick={() => switchTeam(t.id)} className="flex-1 text-left font-bold text-sm text-slate-200">{t.name}</button>
                                    )}
                                    <div className="flex items-center gap-2">
                                        {currentTeamId === t.id && <span className="text-[10px] font-bold bg-blue-500 text-white px-2 py-0.5 rounded-full">ACTIVE</span>}
                                        <button onClick={(e) => { e.stopPropagation(); setEditId(t.id); setEditName(t.name); }} className="p-2 text-slate-500 hover:text-blue-400"><Pencil size={14} /></button>
                                        <button onClick={(e) => { e.stopPropagation(); deleteTeam(t.id); }} className="p-2 text-slate-500 hover:text-red-500"><Trash2 size={14} /></button>
                                    </div>
                                </div>
                            ))}
                        </div>
                        <div className="p-4 md:p-6 bg-slate-800 border-t border-slate-700">
                            <div className="flex gap-2 mb-4">
                                <input type="text" placeholder="New Team Name" className="flex-1 p-2 bg-slate-900 border border-slate-600 rounded-lg text-white text-sm outline-none" value={newItemName} onChange={(e) => setNewItemName(e.target.value)} />
                                <button onClick={createTeam} className="p-2 bg-blue-600 hover:bg-blue-500 text-white rounded-lg font-bold text-sm flex items-center gap-2"><Plus size={16} /> Create</button>
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {isLineupManagerOpen && (
                <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/80 backdrop-blur-sm p-4">
                    <div className="bg-slate-900 border border-slate-700 p-0 rounded-[22px] shadow-2xl w-full max-w-[520px] max-h-[92vh] overflow-y-auto">
                        <div className="p-4 md:p-6 border-b border-slate-700 flex justify-between items-center bg-slate-800">
                            <h2 className="text-lg md:text-xl font-bold text-white">Lineups</h2>
                            <button onClick={() => setIsLineupManagerOpen(false)} className="text-slate-400 hover:text-white"><X size={20} /></button>
                        </div>
                        <div className="p-4 overflow-y-auto flex-1 space-y-2 max-h-[50vh]">
                            {lineups.filter(l => l.teamId === currentTeamId).map(l => (
                                <div key={l.id} className={`flex items-center justify-between p-3 rounded-lg border transition-all ${currentLineupId === l.id ? 'bg-red-900/20 border-red-500/50' : 'bg-slate-800 border-slate-700 hover:border-slate-500'}`}>
                                    {editId === l.id ? (
                                        <input
                                            className="bg-slate-900 border border-blue-500 rounded px-2 py-1 text-sm text-white flex-1 mr-2"
                                            value={editName}
                                            onChange={(e) => setEditName(e.target.value)}
                                            onBlur={() => renameLineup(l.id, editName)}
                                            onKeyDown={(e) => e.key === 'Enter' && renameLineup(l.id, editName)}
                                            autoFocus
                                        />
                                    ) : (
                                        <button onClick={() => { if (l.id !== currentLineupId) { saveCurrentState(); loadLineup(l.id); } else setIsLineupManagerOpen(false); }} className="flex-1 text-left font-bold text-sm text-slate-200">{l.name}</button>
                                    )}
                                    <div className="flex items-center gap-2">
                                        {currentLineupId === l.id && <span className="text-[10px] font-bold bg-red-500 text-white px-2 py-0.5 rounded-full">ACTIVE</span>}
                                        <button onClick={(e) => { e.stopPropagation(); setEditId(l.id); setEditName(l.name); }} className="p-3 text-slate-500 hover:text-blue-400 bg-slate-900/50 rounded-lg ml-1" title="Rename"><Pencil size={18} /></button>
                                        <button onClick={(e) => { e.stopPropagation(); duplicateLineup(l.id); }} className="p-3 text-slate-500 hover:text-green-400 bg-slate-900/50 rounded-lg" title="Duplicate"><Copy size={18} /></button>
                                        <button onClick={(e) => { e.stopPropagation(); deleteLineup(l.id); }} className="p-3 text-slate-500 hover:text-red-500 bg-slate-900/50 rounded-lg" title="Delete"><Trash2 size={18} /></button>
                                    </div>
                                </div>
                            ))}
                        </div>
                        <div className="p-4 md:p-6 bg-slate-800 border-t border-slate-700">
                            <NewLineupForm
                                key={currentLineupId ?? 'none'}
                                players={teamPlayers}
                                defaultStarters={roster.slice(0, 6).map(p => p.id)}
                                defaultLiberoId={roster.find((p, i) => i >= 6 && p.role === 'L')?.id ?? null}
                                onCreate={(name, r) => createLineup(name, r)}
                            />
                        </div>
                    </div>
                </div>
            )}

            <main className="max-w-7xl mx-auto md:p-6 h-full pb-48">
                {/* --- BOARD VIEW --- */}
                {activeTab === 'board' && (
                    <div className="flex flex-col min-h-full">
                        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 p-4 md:p-0">
                            {/* Sidebar Controls (Desktop) */}
                            <div className="hidden lg:block lg:col-span-3 space-y-4">
                                <div className="bg-slate-800 p-5 rounded-2xl border border-slate-700 shadow-xl">
                                    <h3 className="text-xs font-black text-slate-500 uppercase tracking-widest mb-4">Rotation</h3>
                                    <div className="grid grid-cols-3 gap-3">
                                        {[1, 2, 3, 4, 5, 6].map(num => (
                                            <button key={num} onClick={() => handleViewChange(num, currentPhase)} className={`py-3 rounded-xl font-black text-lg transition-all ${currentRotation === num ? (gameMode === 'offense' ? 'bg-red-600 text-white shadow-lg ring-2 ring-red-400' : 'bg-blue-600 text-white shadow-lg ring-2 ring-blue-400') : 'bg-slate-900 text-slate-400 hover:bg-slate-700'}`}>{num}</button>
                                        ))}
                                    </div>
                                </div>
                                <div className="bg-slate-800 p-5 rounded-2xl border border-slate-700 shadow-xl">
                                    <div className="flex justify-between items-center mb-4">
                                        <h3 className="text-xs font-black text-slate-500 uppercase tracking-widest">Phase</h3>
                                        <div className="flex bg-slate-900 rounded-md p-0.5 border border-slate-700">
                                            <button onClick={() => handleViewChange(currentRotation, 'receive1', 'offense')} className={`px-2 py-1 rounded text-[10px] font-bold ${gameMode === 'offense' ? 'bg-red-600 text-white' : 'text-slate-400'}`}>OFF</button>
                                            <button onClick={() => handleViewChange(currentRotation, 'base', 'defense')} className={`px-2 py-1 rounded text-[10px] font-bold ${gameMode === 'defense' ? 'bg-slate-100 text-slate-950' : 'text-slate-400'}`}>DEF</button>
                                        </div>
                                    </div>
                                    <div className="flex flex-col gap-2 mb-4">
                                        {currentPhasesList.map(p => (
                                            <button key={p.id} onClick={() => handleViewChange(currentRotation, p.id)} className={`flex items-center justify-between px-4 py-3 rounded-lg text-sm font-bold transition-all ${currentPhase === p.id ? 'bg-slate-100 text-slate-900' : 'bg-slate-900 text-slate-400 hover:bg-slate-700'}`}>
                                                {p.label}
                                                {currentPhase === p.id && <div className={`w-2 h-2 rounded-full ${gameMode === 'offense' ? 'bg-red-500' : 'bg-blue-500'}`} />}
                                            </button>
                                        ))}
                                    </div>
                                    <div className="pt-2 border-t border-slate-700">
                                        <h3 className="text-xs font-black text-slate-500 uppercase tracking-widest mb-2 flex items-center gap-2">
                                            <FileText size={12} /> Phase Notes
                                        </h3>
                                        <textarea
                                            value={currentNotes}
                                            onChange={(e) => setCurrentNotes(e.target.value)}
                                            onBlur={() => saveCurrentState()}
                                            className="w-full bg-slate-900 border border-slate-600 rounded-lg p-2 text-sm text-white resize-none h-24 focus:outline-none focus:border-slate-400"
                                            placeholder="Add notes for this phase..."
                                        />
                                    </div>
                                </div>
                            </div>

                            {/* MAIN COURT */}
                            <div className="lg:col-span-6 flex flex-col items-center w-full">
                                {/* Toolbar: order-2 on mobile (below court), order-1 on desktop (above court) */}
                                <div className="w-full flex flex-wrap gap-2 justify-between items-center mb-4 lg:mb-6 mt-4 lg:mt-0 px-1 relative z-0 order-2 lg:order-1">
                                    {/* Left Side: Camera, Undo/Redo, Tools */}
                                    <div className="flex items-center gap-2">
                                        <button onClick={() => handleExport('court-capture-area', `Rotation-${currentRotation}-${currentPhase}`)} disabled={isExporting} className="p-2 bg-slate-800 rounded-lg border border-slate-700 text-white hover:bg-slate-700 shadow-sm">
                                            {isExporting ? <Loader2 size={18} className="animate-spin" /> : <Camera size={18} />}
                                        </button>

                                        <div className="flex gap-1">
                                            <button onClick={undo} disabled={history.length === 0} className={`p-2 rounded-lg border border-slate-700 ${history.length === 0 ? 'bg-slate-800 text-slate-600' : 'bg-slate-800 text-white'}`}><Undo size={18} /></button>
                                            <button onClick={redo} disabled={future.length === 0} className={`p-2 rounded-lg border border-slate-700 ${future.length === 0 ? 'bg-slate-800 text-slate-600' : 'bg-slate-800 text-white'}`}><Redo size={18} /></button>
                                        </div>

                                        <div className="flex items-center bg-slate-800 rounded-lg p-1 border border-slate-700 overflow-x-auto no-scrollbar max-w-[200px] md:max-w-none">
                                            <button onClick={() => setMode('move')} className={`p-1.5 rounded-md ${mode === 'move' ? 'bg-slate-600 text-white' : 'text-slate-400'}`}><Move size={18} /></button>
                                            <button onClick={() => setMode('draw')} className={`p-1.5 rounded-md ${mode === 'draw' ? 'bg-slate-600 text-white' : 'text-slate-400'}`}><Pencil size={18} /></button>
                                            <button onClick={() => setMode('line')} className={`p-1.5 rounded-md ${mode === 'line' ? 'bg-slate-600 text-white' : 'text-slate-400'}`}><DiagonalLineIcon size={18} /></button>
                                            <button onClick={() => setMode('arrow')} className={`p-1.5 rounded-md ${mode === 'arrow' ? 'bg-slate-600 text-white' : 'text-slate-400'}`}><CustomArrowIcon size={18} /></button>
                                            <button onClick={() => setMode('polygon')} className={`p-1.5 rounded-md ${mode === 'polygon' ? 'bg-slate-600 text-white' : 'text-slate-400'}`}><Hexagon size={18} /></button>
                                            <button onClick={() => setMode('text')} className={`p-1.5 rounded-md ${mode === 'text' ? 'bg-slate-600 text-white' : 'text-slate-400'}`} title="Text"><Type size={18} /></button>
                                        </div>
                                    </div>

                                    {/* Right Side: Colors Only */}
                                    <div className="flex items-center gap-2">
                                        {['draw', 'arrow', 'line', 'rect', 'polygon', 'text'].includes(mode) && (
                                            <div className="flex items-center gap-1">
                                                {DRAWING_COLORS.map(c => (
                                                    <button key={c} onClick={() => setDrawColor(c)} className={`w-5 h-5 rounded-full border border-white transition-transform hover:scale-110 flex-shrink-0 ${drawColor === c ? 'ring-2 ring-offset-1 ring-white scale-110' : ''}`} style={{ backgroundColor: c }} />
                                                ))}
                                            </div>
                                        )}
                                    </div>
                                </div>

                                {/* Court Wrapper: order-1 on mobile (top), order-2 on desktop (below toolbar) */}
                                {/* Reduced margin to mt-4 and relying on robust touch/coordinate handling */}
                                <div className="w-full bg-slate-800 p-1 md:p-2 rounded-xl shadow-2xl ring-1 ring-slate-700 relative z-10 order-1 lg:order-2 mt-4 lg:mt-0">
                                    <Court courtRef={courtRef} paths={paths} currentPath={currentPath} onMouseDown={handleCourtDown} onDoubleClick={handleDoubleClick} playerPositions={playerPositions} attacker={currentAttacker} hoveredElement={hoveredElement} cursor={cursorClass}>
                                        {Object.entries(playerPositions).map(([id, pos]: [string, any]) => {
                                            const player = roster.find(p => p.id === id);
                                            if (!player) return null;
                                            return <PlayerToken key={id} player={player} x={pos.x} y={pos.y} isDragging={draggedPlayer?.id === id && !draggedPlayer?.isBench} isSelected={swapTargetId === id} isBench={false} isInteractive={mode === 'move'} onStartInteraction={handleTokenDown} />;
                                        })}
                                    </Court>

                                    {/* OVERLAY BUTTONS FOR COURT ACTIONS (Inside Court Container to be relative) */}
                                    <div className="absolute bottom-4 left-1/2 transform -translate-x-1/2 flex gap-2 z-40">
                                        {['draw', 'line', 'arrow', 'polygon', 'rect', 'triangle', 'text'].includes(mode) && (
                                            <button onClick={() => { saveToHistory(); setPaths([]); saveCurrentState({ paths: [] }); }} className="text-[10px] md:text-xs text-rose-500 flex items-center gap-1 px-3 py-1.5 bg-white/90 rounded-full border border-slate-200 shadow-sm hover:bg-white"><Trash2 size={12} /> Clear Drawing</button>
                                        )}
                                        {mode === 'move' && (
                                            <button onClick={handleResetPositions} className="text-[10px] md:text-xs text-slate-500 flex items-center gap-1 px-3 py-1.5 bg-white/90 rounded-full border border-slate-200 shadow-sm hover:bg-white"><RefreshCw size={12} /> Reset Pos</button>
                                        )}
                                    </div>

                                    {/* TEXT INPUT OVERLAY */}
                                    {textInputPosition && (
                                        <div
                                            className="absolute z-50 bg-white rounded-lg shadow-xl border border-slate-300 p-3 min-w-[180px]"
                                            style={{
                                                left: `${Math.min(Math.max(textInputPosition.x, 5), 70)}%`,
                                                top: `${Math.min(Math.max(textInputPosition.y, 5), 75)}%`,
                                                transform: 'translate(-4px, -4px)'
                                            }}
                                        >
                                            {/* Text input */}
                                            <input
                                                type="text"
                                                value={textInputValue}
                                                onChange={(e) => setTextInputValue(e.target.value)}
                                                onKeyDown={(e) => {
                                                    if (e.key === 'Enter' && textInputValue.trim()) handleTextSubmit();
                                                    if (e.key === 'Escape') handleTextCancel();
                                                }}
                                                placeholder="Type text..."
                                                autoFocus
                                                className="w-full px-3 py-2 text-base border border-slate-300 rounded focus:outline-none focus:ring-2 focus:ring-blue-500"
                                                style={{ color: drawColor, fontSize: '16px' }}
                                            />
                                            {/* Buttons */}
                                            <div className="flex gap-2 mt-2">
                                                <button
                                                    onClick={handleTextSubmit}
                                                    disabled={!textInputValue.trim()}
                                                    className="flex-1 px-4 py-2.5 bg-blue-500 text-white text-sm font-medium rounded hover:bg-blue-600 active:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed"
                                                >
                                                    Add
                                                </button>
                                                <button
                                                    onClick={handleTextCancel}
                                                    className="px-4 py-2.5 bg-slate-200 text-slate-700 text-sm font-medium rounded hover:bg-slate-300 active:bg-slate-400"
                                                >
                                                    Cancel
                                                </button>
                                            </div>
                                        </div>
                                    )}
                                </div>

                                {/* MOBILE & TABLET: BENCH STRIP (Visible below lg screens) - order-3 */}
                                <div className="lg:hidden w-full bg-slate-900 border-b border-slate-800 py-4 px-2 overflow-x-auto no-scrollbar flex items-center gap-3 mt-4 min-h-[80px] order-3">
                                    {roster.filter(p => !activePlayerIds.includes(p.id)).map(player => (
                                        <div key={player.id} className={`flex-none w-10 h-10 rounded-full border-2 flex flex-col items-center justify-center relative ${selectedBenchPlayerId === player.id ? 'ring-4 ring-blue-500 z-10' : ''} ${getRoleColor(player.role)} touch-none`} onMouseDown={(e) => handleTokenDown(e, player.id, true)} onTouchStart={(e) => handleTokenDown(e, player.id, true)}>
                                            <span className="text-[10px] font-black leading-none">{player.number}</span>
                                            <span className="text-[7px] font-bold uppercase leading-none opacity-90">{player.role}</span>
                                        </div>
                                    ))}
                                </div>

                                {/* MOBILE & TABLET: CONTROL CENTER (Visible below lg screens) - order-4 */}
                                <MobileControls
                                    currentRotation={currentRotation}
                                    handleViewChange={handleViewChange}
                                    currentPhase={currentPhase}
                                    gameMode={gameMode}
                                    currentPhasesList={currentPhasesList}
                                    currentNotes={currentNotes}
                                    setCurrentNotes={setCurrentNotes}
                                    onNotesBlur={() => saveCurrentState()}
                                />
                            </div>

                            {/* Sidebar Bench (Desktop) */}
                            <Sidebar
                                roster={roster}
                                activePlayerIds={activePlayerIds}
                                handleTokenDown={handleTokenDown}
                            />
                        </div>
                    </div>
                )}

                {/* Export View Container */}
                <div className={activeTab === 'export' ? 'block' : 'hidden'}>
                    <div className="bg-slate-950 min-h-screen pb-40">
                        <div className="max-w-7xl mx-auto p-4 md:p-6">
                            {/* PLAN SETTINGS HEADER */}
                            <div className="hidden md:flex justify-between items-center mb-6 bg-slate-900 p-4 rounded-xl border border-slate-800 max-w-[850px] mx-auto shadow-2xl">
                                <div className="flex items-center gap-4">
                                    <div className="text-sm font-bold text-slate-400 uppercase tracking-widest">Start Rotation:</div>
                                    <div className="flex gap-2">
                                        {[1, 2, 3, 4, 5, 6].map(r => (
                                            <button
                                                key={r}
                                                onClick={() => setPrintViewStartRotation(r)}
                                                className={`w-8 h-8 rounded-lg font-black text-sm flex items-center justify-center transition-all ${printViewStartRotation === r ? 'bg-red-600 text-white shadow-lg scale-110' : 'bg-slate-800 text-slate-500 border border-slate-700 hover:text-white'}`}
                                            >
                                                {r}
                                            </button>
                                        ))}
                                    </div>
                                </div>

                                <div className="flex items-center gap-4">
                                    {/* Offense/Defense Toggle */}
                                    <div className="flex bg-slate-800 rounded-lg p-1 border border-slate-700">
                                        <button
                                            onClick={() => setGameMode('offense')}
                                            className={`px-4 py-2 rounded-md text-xs font-bold transition-all ${gameMode === 'offense' ? 'bg-red-600 text-white shadow-sm' : 'text-slate-400 hover:text-white'}`}
                                        >
                                            OFF
                                        </button>
                                        <button
                                            onClick={() => setGameMode('defense')}
                                            className={`px-4 py-2 rounded-md text-xs font-bold transition-all ${gameMode === 'defense' ? 'bg-slate-100 text-slate-950 shadow-sm' : 'text-slate-400 hover:text-white'}`}
                                        >
                                            DEF
                                        </button>
                                    </div>

                                    {/* Phase Selection Toggles */}
                                    <div className="flex bg-slate-800 rounded-lg p-1 border border-slate-700 gap-1">
                                        {currentPhasesList.map(p => (
                                            <button
                                                key={p.id}
                                                onClick={() => {
                                                    setVisiblePhasesMap(prev => {
                                                        const currentList = prev[gameMode];
                                                        let newList;
                                                        if (currentList.includes(p.id)) {
                                                            const filtered = currentList.filter(id => id !== p.id);
                                                            newList = filtered.length ? filtered : [p.id];
                                                        } else {
                                                            newList = [...currentList, p.id];
                                                        }
                                                        return { ...prev, [gameMode]: newList };
                                                    });
                                                }}
                                                className={`w-8 h-8 flex items-center justify-center rounded-md text-xs font-bold transition-all ${printViewVisiblePhases.includes(p.id) ? 'bg-slate-700 text-white shadow-sm' : 'text-slate-500 hover:text-slate-400'}`}
                                                title={p.label}
                                            >
                                                {p.label.split(' ')[0].substring(0, 1) + (p.label.split(' ')[1] || '').substring(0, 1)}
                                            </button>
                                        ))}
                                    </div>

                                    {/* Download Button */}
                                    <button
                                        onClick={() => handleExport('full-report-grid', `Start_Rot_${printViewStartRotation}_${gameMode.toUpperCase()}_Plan`)}
                                        className={`flex items-center justify-center w-10 h-10 rounded-lg transition-all text-white shadow-lg border border-white/10 ${gameMode === 'offense' ? 'bg-red-600 hover:bg-red-500' : 'bg-blue-600 hover:bg-blue-500'}`}
                                        title="Download Plan"
                                    >
                                        <Download size={20} />
                                    </button>
                                </div>
                            </div>

                            {/* DESKTOP/TABLET PREVIEW */}
                            <div className="hidden md:flex justify-center">
                                <div className="relative overflow-hidden shadow-2xl border border-slate-700 rounded-lg bg-white" style={{ width: '100%', maxWidth: '850px', aspectRatio: '1224/1584' }}>
                                    <div className="w-full h-full transform origin-top-left scale-[0.55] lg:scale-[0.69]">
                                        <GamePlanPrintView
                                            teams={teams}
                                            currentTeamId={currentTeamId}
                                            lineups={lineups}
                                            currentLineupId={currentLineupId}
                                            roster={roster}
                                            savedRotations={savedRotations}
                                            currentRotation={currentRotation}
                                            currentPhase={currentPhase}
                                            playerPositions={playerPositions}
                                            paths={paths}
                                            activePlayerIds={activePlayerIds}
                                            gameMode={gameMode}
                                            startRotation={printViewStartRotation}
                                            visiblePhases={printViewVisiblePhases}
                                        />
                                    </div>
                                </div>
                            </div>

                            {/* MOBILE PREVIEW */}
                            <div className="md:hidden space-y-6">
                                {/* NEW: Report Start Selector */}
                                <div className="bg-slate-900 border border-slate-800 p-4 rounded-xl">
                                    <div className="text-xs font-bold text-slate-400 uppercase tracking-widest mb-3">Report Start Rotation</div>
                                    <div className="flex gap-2 justify-between">
                                        {[1, 2, 3, 4, 5, 6].map(r => (
                                            <button
                                                key={r}
                                                onClick={() => setPrintViewStartRotation(r)}
                                                className={`w-10 h-10 rounded-lg font-black text-lg flex items-center justify-center transition-all ${printViewStartRotation === r ? 'bg-red-600 text-white shadow-lg' : 'bg-slate-800 text-slate-500 border border-slate-700'}`}
                                            >
                                                {r}
                                            </button>
                                        ))}
                                    </div>
                                </div>



                                {/* NEW: Mobile Phase Selection for Report */}
                                <div className="bg-slate-900 border border-slate-800 p-4 rounded-xl">
                                    <div className="text-xs font-bold text-slate-400 uppercase tracking-widest mb-3">Include in Report</div>
                                    <div className="flex flex-wrap gap-2">
                                        {currentPhasesList.map(p => (
                                            <button
                                                key={p.id}
                                                onClick={() => {
                                                    setVisiblePhasesMap(prev => {
                                                        const currentList = prev[gameMode];
                                                        let newList;
                                                        if (currentList.includes(p.id)) {
                                                            const filtered = currentList.filter(id => id !== p.id);
                                                            newList = filtered.length ? filtered : [p.id];
                                                        } else {
                                                            newList = [...currentList, p.id];
                                                        }
                                                        return { ...prev, [gameMode]: newList };
                                                    });
                                                }}
                                                className={`px-3 py-2 rounded-lg text-xs font-bold transition-all flex items-center gap-2 ${printViewVisiblePhases.includes(p.id) ? 'bg-slate-700 text-white border border-slate-500 shadow-md' : 'bg-slate-950 text-slate-600 border border-slate-900'}`}
                                            >
                                                <div className={`w-2 h-2 rounded-full ${printViewVisiblePhases.includes(p.id) ? 'bg-emerald-400' : 'bg-slate-800'}`} />
                                                {p.label}
                                            </button>
                                        ))}
                                    </div>
                                </div>

                                {/* Mobile Rotation Selector (Existing Preview) */}
                                <div>
                                    <div className="text-[10px] font-bold text-slate-500 uppercase tracking-widest mb-2 px-1">Preview Rotation</div>
                                    <div className="bg-slate-800 p-2 rounded-xl border border-slate-700 flex justify-between gap-1 overflow-x-auto">
                                        {[1, 2, 3, 4, 5, 6].map(r => (
                                            <button key={r} onClick={() => setMobilePlanRotation(r)} className={`flex-1 min-w-[40px] h-10 rounded-lg font-black text-lg flex items-center justify-center ${mobilePlanRotation === r ? (gameMode === 'offense' ? 'bg-red-600 text-white shadow-lg' : 'bg-blue-600 text-white shadow-lg') : 'bg-slate-900 text-slate-500'}`}>{r}</button>
                                        ))}
                                    </div>
                                </div>

                                {/* Mobile Single Rotation View */}
                                <div key={mobilePlanRotation} className="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden shadow-lg">
                                    <div className="bg-slate-800 p-3 flex items-center justify-between border-b border-slate-700">
                                        <h3 className="font-black text-white text-lg">Rotation {mobilePlanRotation}</h3>
                                        <div className="w-20 h-20 bg-white rounded overflow-hidden"><RotationSquare rotation={mobilePlanRotation} roster={roster} /></div>
                                    </div>
                                    <div className="p-3 grid grid-cols-2 gap-3">
                                        {currentPhasesList.map(phase => {
                                            const key = getStorageKey(mobilePlanRotation, phase.id, gameMode);
                                            let data = savedRotations[key];
                                            if (mobilePlanRotation === currentRotation && phase.id === currentPhase && gameMode === gameMode) {
                                                data = { positions: playerPositions, paths: paths, activePlayers: activePlayerIds, notes: currentNotes };
                                            }
                                            let validData = true;
                                            if (data && data.positions) {
                                                const savedIDs = Object.keys(data.positions);
                                                const existingCount = savedIDs.filter(id => roster.find(p => p.id === id)).length;
                                                if (existingCount < 6) validData = false;
                                            } else validData = false;
                                            if (!validData) data = { positions: calculateDefaultPositions(mobilePlanRotation, roster), paths: [], activePlayers: [] };

                                            return (
                                                <div key={phase.id} className="flex flex-col">
                                                    <div className="aspect-square bg-white rounded-lg border border-slate-700 relative overflow-hidden mb-2">
                                                        <Court small={true} paths={data.paths || []} readOnly={true} playerPositions={data.positions || {}} attacker={phase.attacker}>
                                                            {Object.entries(data.positions || {}).map(([id, pos]: [string, any]) => {
                                                                const player = roster.find(p => p.id === id);
                                                                if (!player) return null;
                                                                return <PlayerToken key={id} player={player} x={pos.x} y={pos.y} small={true} />;
                                                            })}
                                                        </Court>
                                                    </div>
                                                    <div className="text-center font-bold text-xs text-slate-400 uppercase">{phase.label}</div>
                                                </div>
                                            )
                                        })}
                                    </div>
                                </div>
                            </div>


                        </div>

                        {/* HIDDEN EXPORT CANVAS */}
                        <div className="fixed -left-[9999px] top-0 overflow-hidden">
                            <div id="full-report-grid">
                                <GamePlanPrintView
                                    teams={teams}
                                    currentTeamId={currentTeamId}
                                    lineups={lineups}
                                    currentLineupId={currentLineupId}
                                    roster={roster}
                                    savedRotations={savedRotations}
                                    currentRotation={currentRotation}
                                    currentPhase={currentPhase}
                                    playerPositions={playerPositions}
                                    paths={paths}
                                    activePlayerIds={activePlayerIds}
                                    gameMode={gameMode}
                                    startRotation={printViewStartRotation}
                                    visiblePhases={printViewVisiblePhases}
                                />
                            </div>
                        </div>
                    </div>
                </div >

                {/* --- ROSTER VIEW --- */}
                {activeTab === 'roster' && (
                    <RosterView
                        roster={roster}
                        teamRoster={teamRoster}
                        lineupName={lineups.find(l => l.id === currentLineupId)?.name || 'this lineup'}
                        onAddPlayer={addPlayer}
                        onUpdateInfo={updatePlayerInfo}
                        onSetLineupRole={setLineupRole}
                        deletePlayer={deletePlayer}
                    />
                )}

                {/* --- SCOUT VIEW --- */}
                {activeTab === 'scout' && (
                    <ScoutPage
                        opponents={scoutOpponents}
                        setOpponents={setScoutOpponents}
                    />
                )}

            </main >

            {/* --- MOBILE BOTTOM NAVIGATION --- */}
            < div className="md:hidden fixed bottom-0 left-0 right-0 bg-slate-900 border-t border-slate-800 pb-safe z-50" >
                <div className="flex justify-around items-center h-16">
                    <button onClick={() => setActiveTab('roster')} className={`flex flex-col items-center justify-center w-full h-full ${activeTab === 'roster' ? 'text-red-500' : 'text-slate-500'}`}><Users size={20} className={activeTab === 'roster' ? 'fill-current' : ''} /><span className="text-[10px] font-bold mt-1">Roster</span></button>
                    <button onClick={() => setActiveTab('board')} className={`flex flex-col items-center justify-center w-full h-full ${activeTab === 'board' ? 'text-red-500' : 'text-slate-500'}`}><CourtIcon size={20} /><span className="text-[10px] font-bold mt-1">Court</span></button>
                    <button onClick={() => { setActiveTab('export'); saveCurrentState(); }} className={`flex flex-col items-center justify-center w-full h-full ${activeTab === 'export' ? 'text-red-500' : 'text-slate-500'}`}><Trophy size={20} /><span className="text-[10px] font-bold mt-1">Plan</span></button>
                    <button onClick={() => setActiveTab('scout')} className={`flex flex-col items-center justify-center w-full h-full ${activeTab === 'scout' ? 'text-amber-500' : 'text-slate-500'}`}><Shield size={20} /><span className="text-[10px] font-bold mt-1">Scout</span></button>
                </div>
            </div >
            {/* Ghost Player Token for Dragging */}
            {
                draggedPlayer && (
                    <PlayerToken
                        player={roster.find(p => p.id === draggedPlayer.id) || DEFAULT_ROSTER[0]}
                        style={{
                            position: 'fixed',
                            left: mousePos.x,
                            top: mousePos.y,
                            transform: 'translate(-50%, -50%)',
                            pointerEvents: 'none',
                            zIndex: 9999
                        }}
                        isDragging={true}
                        small={false}
                    />
                )
            }
        </div >
    );
}