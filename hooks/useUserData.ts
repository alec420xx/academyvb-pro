import { useState, useEffect, useCallback, useRef, MutableRefObject } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { loadUserData, saveUserData, subscribeUserData, UserData } from '../services/storage';
import { Team, Lineup, ScoutOpponent } from '../types';

type Updater<T> = T | ((prev: T) => T);

/**
 * One signed-in coach's data: their teams, lineups and scouting.
 * Lives in users/{uid}; nobody else can read or write it (Firestore rules).
 *
 * Setters accept either a value or a `prev => next` function. Several updates in
 * one click compose correctly because each resolves against the latest ref,
 * not a stale render closure.
 */
export function useUserData() {
    const { user } = useAuth();
    const [teams, setTeamsState] = useState<Team[]>([]);
    const [lineups, setLineupsState] = useState<Lineup[]>([]);
    const [scoutOpponents, setScoutState] = useState<ScoutOpponent[]>([]);
    const [isLoading, setIsLoading] = useState(true);
    const [isSaving, setIsSaving] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [loadComplete, setLoadComplete] = useState(false);
    /** Bumps whenever data written by another device/tab is applied. */
    const [remoteVersion, setRemoteVersion] = useState(0);

    const teamsRef = useRef<Team[]>([]);
    const lineupsRef = useRef<Lineup[]>([]);
    const scoutRef = useRef<ScoutOpponent[]>([]);
    const loadCompleteRef = useRef(false);
    const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const dirtyRef = useRef(false);
    /** lastUpdated stamp of the newest version this device has seen or written. */
    const versionRef = useRef(0);

    const apply = (data: UserData) => {
        teamsRef.current = data.teams;
        lineupsRef.current = data.lineups;
        scoutRef.current = data.scoutOpponents;
        setTeamsState(data.teams);
        setLineupsState(data.lineups);
        setScoutState(data.scoutOpponents);
        versionRef.current = data.lastUpdated || 0;
    };

    const loadData = useCallback(async () => {
        if (!user) return;
        setIsLoading(true);
        setError(null);
        setLoadComplete(false);
        loadCompleteRef.current = false;
        try {
            apply(await loadUserData(user.uid));
            loadCompleteRef.current = true;
            setLoadComplete(true);
        } catch (err: any) {
            // Leave loadComplete false so nothing can overwrite the stored data.
            setError(err.message || 'Failed to load data');
        } finally {
            setIsLoading(false);
        }
    }, [user]);

    useEffect(() => {
        if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
        dirtyRef.current = false;
        apply({ teams: [], lineups: [], scoutOpponents: [], lastUpdated: 0 });
        if (!user) {
            setIsLoading(false);
            setLoadComplete(false);
            loadCompleteRef.current = false;
            return;
        }
        loadData();
    }, [user, loadData]);

    const doSave = useCallback(async () => {
        saveTimerRef.current = null;
        if (!user || !loadCompleteRef.current || !dirtyRef.current) return;
        dirtyRef.current = false;
        const stamp = Math.max(Date.now(), versionRef.current + 1);
        versionRef.current = stamp;
        setIsSaving(true);
        try {
            await saveUserData(user.uid, {
                teams: teamsRef.current,
                lineups: lineupsRef.current,
                scoutOpponents: scoutRef.current,
                lastUpdated: stamp,
            });
            setError(null);
        } catch (err: any) {
            dirtyRef.current = true; // keep it pending so the next change or retry resends it
            const msg = String(err?.message || err);
            setError(/exceeds the maximum|too large|1048576/i.test(msg)
                ? 'Too much data to save in one account document. Delete old lineups or scouting sets, then try again.'
                : msg || 'Failed to save');
        } finally {
            setIsSaving(false);
        }
    }, [user]);

    const scheduleSave = useCallback((immediate = false) => {
        dirtyRef.current = true;
        if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
        saveTimerRef.current = setTimeout(doSave, immediate ? 0 : 500);
    }, [doSave]);

    const makeSetter = <T,>(ref: MutableRefObject<T[]>, set: (v: T[]) => void) =>
        (next: Updater<T[]>) => {
            const prev = ref.current;
            const value = typeof next === 'function' ? (next as (p: T[]) => T[])(prev) : next;
            if (value === prev) return;
            ref.current = value;
            set(value);
            scheduleSave(value.length !== prev.length);
        };

    // eslint-disable-next-line react-hooks/exhaustive-deps
    const setTeams = useCallback(makeSetter(teamsRef, setTeamsState), [scheduleSave]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
    const setLineups = useCallback(makeSetter(lineupsRef, setLineupsState), [scheduleSave]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
    const setScoutOpponents = useCallback(makeSetter(scoutRef, setScoutState), [scheduleSave]);

    const forceSave = useCallback(async () => {
        if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
        await doSave();
    }, [doSave]);

    // Live sync: pick up edits made on another device or tab.
    useEffect(() => {
        if (!user || !loadComplete) return;
        return subscribeUserData(user.uid, (data) => {
            if (!data || (data.lastUpdated || 0) <= versionRef.current) return;
            if (dirtyRef.current || saveTimerRef.current) return; // local edits win; they save next
            apply(data);
            setRemoteVersion(v => v + 1);
        });
    }, [user, loadComplete]);

    // Flush pending edits when the tab is hidden or closed.
    useEffect(() => {
        const flush = () => { if (dirtyRef.current) forceSave(); };
        const onVisibility = () => { if (document.visibilityState === 'hidden') flush(); };
        const onBeforeUnload = (e: BeforeUnloadEvent) => {
            if (!dirtyRef.current) return;
            flush();
            e.preventDefault();
            e.returnValue = '';
        };
        document.addEventListener('visibilitychange', onVisibility);
        window.addEventListener('pagehide', flush);
        window.addEventListener('beforeunload', onBeforeUnload);
        return () => {
            document.removeEventListener('visibilitychange', onVisibility);
            window.removeEventListener('pagehide', flush);
            window.removeEventListener('beforeunload', onBeforeUnload);
        };
    }, [forceSave]);

    return {
        user,
        teams,
        lineups,
        scoutOpponents,
        setTeams,
        setLineups,
        setScoutOpponents,
        isLoading,
        isSaving,
        error,
        loadComplete,
        remoteVersion,
        retry: loadData,
        retrySave: forceSave,
        forceSave,
    };
}
