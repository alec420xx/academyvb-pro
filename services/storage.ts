import { doc, getDoc, setDoc, collection, getDocs, onSnapshot } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { Team, Lineup, ScoutOpponent } from '../types';

// Simple single-document storage
// All user data is stored in one document: users/{uid}

export interface UserData {
    teams: Team[];
    lineups: Lineup[];
    scoutOpponents: ScoutOpponent[];
    lastUpdated: number;
}

const DEFAULT_USER_DATA: UserData = {
    teams: [],
    lineups: [],
    scoutOpponents: [],
    lastUpdated: Date.now()
};

/**
 * Check for and migrate old sub-collection data to new single-document format
 */
const migrateOldData = async (userId: string): Promise<UserData | null> => {
    try {
        console.log('migrateOldData: Checking for old data format...');

        // Check if old teams sub-collection exists
        const teamsRef = collection(db, 'users', userId, 'teams');
        const teamsSnapshot = await getDocs(teamsRef);

        if (teamsSnapshot.empty) {
            console.log('migrateOldData: No old data found');
            return null;
        }

        console.log('migrateOldData: Found old data, migrating...');

        // Get old teams
        const teams: Team[] = [];
        teamsSnapshot.forEach(doc => {
            teams.push({ id: doc.id, ...doc.data() } as Team);
        });

        // Get old lineups
        const lineupsRef = collection(db, 'users', userId, 'lineups');
        const lineupsSnapshot = await getDocs(lineupsRef);
        const lineups: Lineup[] = [];
        lineupsSnapshot.forEach(doc => {
            lineups.push({ id: doc.id, ...doc.data() } as Lineup);
        });

        console.log('migrateOldData: Migrated', teams.length, 'teams,', lineups.length, 'lineups');

        // Save to new format
        const newData: UserData = {
            teams,
            lineups,
            scoutOpponents: [],
            lastUpdated: Date.now()
        };

        const userRef = doc(db, 'users', userId);
        await setDoc(userRef, newData);

        console.log('migrateOldData: Migration complete');
        return newData;
    } catch (error) {
        console.error('migrateOldData: Error', error);
        return null;
    }
};

// Dev-only demo accounts (see AuthContext) keep their data in localStorage.
const isDemo = (userId: string) => import.meta.env.DEV && userId.startsWith('demo-');
const demoKey = (userId: string) => `avb_demo_data_${userId}`;

/**
 * Load all user data from Firestore with timeout
 */
export const loadUserData = async (userId: string): Promise<UserData> => {
    if (isDemo(userId)) {
        const raw = localStorage.getItem(demoKey(userId));
        return raw ? { ...DEFAULT_USER_DATA, ...JSON.parse(raw) } : { ...DEFAULT_USER_DATA, lastUpdated: Date.now() };
    }
    console.log('loadUserData: Loading for user', userId);
    console.log('loadUserData: Online status:', navigator.onLine);

    try {
        // Add timeout to prevent hanging if Firebase is slow/offline
        // Using 10s timeout - if it takes longer, something is wrong
        const timeoutPromise = new Promise<never>((_, reject) => {
            setTimeout(() => {
                console.error('loadUserData: TIMEOUT after 10 seconds');
                reject(new Error('Load timeout after 10s - possible Firestore permission issue or network problem'));
            }, 10000);
        });

        const loadPromise = async (): Promise<UserData> => {
            console.log('loadUserData: Creating user ref for', userId);
            const userRef = doc(db, 'users', userId);
            console.log('loadUserData: Calling getDoc...');
            const snapshot = await getDoc(userRef);
            console.log('loadUserData: getDoc returned, exists:', snapshot.exists());

            if (snapshot.exists()) {
                const data = snapshot.data() as UserData;
                console.log('loadUserData: Found data', {
                    teams: data.teams?.length || 0,
                    lineups: data.lineups?.length || 0,
                    scoutOpponents: data.scoutOpponents?.length || 0
                });
                return {
                    teams: data.teams || [],
                    lineups: data.lineups || [],
                    scoutOpponents: data.scoutOpponents || [],
                    lastUpdated: data.lastUpdated || Date.now()
                };
            } else {
                // No new-format data found - check for old data to migrate
                console.log('loadUserData: No new-format data, checking for old data...');
                const migratedData = await migrateOldData(userId);
                if (migratedData) {
                    return migratedData;
                }
                console.log('loadUserData: No data found, returning defaults');
                return DEFAULT_USER_DATA;
            }
        };

        // Race the load (including migration) against the timeout
        return await Promise.race([loadPromise(), timeoutPromise]);
    } catch (error: any) {
        console.error('loadUserData: Error details:', {
            message: error.message,
            code: error.code,
            name: error.name,
            stack: error.stack
        });

        // Check for specific Firebase errors
        if (error.code === 'permission-denied') {
            throw new Error('Permission denied - Check Firestore security rules');
        } else if (error.code === 'unavailable' || error.message?.includes('client is offline')) {
            throw new Error('Firestore offline - Check: 1) Firestore security rules allow access, 2) Vercel domain is authorized in Firebase Console');
        } else if (error.message?.includes('timeout')) {
            throw new Error('Connection timeout - Check Firestore security rules and Firebase settings');
        }

        // Always throw - don't return defaults on error
        // This prevents the app from showing "create team" and overwriting existing data
        throw error;
    }
};

/**
 * Save all user data to Firestore
 */
export const saveUserData = async (userId: string, data: UserData): Promise<void> => {
    if (isDemo(userId)) {
        localStorage.setItem(demoKey(userId), JSON.stringify(data));
        return;
    }
    try {
        console.log('saveUserData: Saving for user', userId, {
            teams: data.teams?.length || 0,
            lineups: data.lineups?.length || 0,
            scoutOpponents: data.scoutOpponents?.length || 0
        });
        const userRef = doc(db, 'users', userId);
        // JSON round-trip drops `undefined` fields, which Firestore rejects.
        await setDoc(userRef, JSON.parse(JSON.stringify({
            ...data,
            lastUpdated: data.lastUpdated || Date.now()
        })));
        console.log('saveUserData: Success');
    } catch (error: any) {
        console.error('saveUserData: Error', error.message);
        throw error;
    }
};

/**
 * Listen for changes to a user's document (e.g. edits from their other devices).
 * Returns an unsubscribe function.
 */
export const subscribeUserData = (userId: string, onData: (data: UserData | null) => void): (() => void) => {
    const normalize = (d: any): UserData => ({
        teams: d?.teams || [],
        lineups: d?.lineups || [],
        scoutOpponents: d?.scoutOpponents || [],
        lastUpdated: d?.lastUpdated || 0,
    });
    if (isDemo(userId)) {
        const onStorage = (e: StorageEvent) => {
            if (e.key === demoKey(userId) && e.newValue) onData(normalize(JSON.parse(e.newValue)));
        };
        window.addEventListener('storage', onStorage);
        return () => window.removeEventListener('storage', onStorage);
    }
    return onSnapshot(
        doc(db, 'users', userId),
        (snap) => {
            if (snap.metadata.hasPendingWrites) return; // our own local write echoing back
            onData(snap.exists() ? normalize(snap.data()) : null);
        },
        (err) => console.warn('subscribeUserData:', err.message),
    );
};
