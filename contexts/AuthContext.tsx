import React, { createContext, useContext, useEffect, useState } from 'react';
import {
    User,
    signInWithPopup,
    signOut,
    onAuthStateChanged
} from 'firebase/auth';
import { auth, googleProvider } from '../lib/firebase';

interface AuthContextType {
    user: User | null;
    loading: boolean;
    signInWithGoogle: () => Promise<void>;
    logout: () => Promise<void>;
    authError: string | null;
    /** Dev builds only: sign in as a local fake user whose data lives in localStorage. */
    signInDemo?: (name: string) => void;
}

const DEMO_KEY = 'avb_demo_user';
const isDev = import.meta.env.DEV;
const demoUser = (name: string) => ({ uid: `demo-${name.toLowerCase()}`, email: `${name.toLowerCase()}@demo.local`, displayName: name, photoURL: null } as unknown as User);

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
    const [user, setUser] = useState<User | null>(null);
    const [loading, setLoading] = useState(true);
    const [authError, setAuthError] = useState<string | null>(null);

    // Listen for auth state changes
    useEffect(() => {
        console.log('AuthProvider: Setting up auth listener');

        // Add timeout in case Firebase auth hangs
        const timeout = setTimeout(() => {
            console.warn('AuthProvider: Auth initialization timeout, continuing anyway');
            setLoading(false);
        }, 10000); // 10 second timeout

        const unsubscribe = onAuthStateChanged(auth, (currentUser) => {
            clearTimeout(timeout);
            const demoName = isDev ? localStorage.getItem(DEMO_KEY) : null;
            setUser(currentUser ?? (demoName ? demoUser(demoName) : null));
            setLoading(false);
        }, (error) => {
            console.error('AuthProvider: Auth state error', error);
            clearTimeout(timeout);
            setAuthError(error.message);
            setLoading(false);
        });

        return () => {
            clearTimeout(timeout);
            unsubscribe();
        };
    }, []);

    const signInWithGoogle = async () => {
        try {
            setAuthError(null);
            console.log('AuthProvider: Starting Google sign-in...');
            // Force account selection every time
            googleProvider.setCustomParameters({
                prompt: 'select_account'
            });
            const result = await signInWithPopup(auth, googleProvider);
            console.log('AuthProvider: Sign-in successful', result.user.email);
        } catch (error: any) {
            console.error("AuthProvider: Sign-in error", error.code, error.message);
            setAuthError(error.message || 'Sign-in failed');
            throw error;
        }
    };

    const signInDemo = isDev ? (name: string) => {
        localStorage.setItem(DEMO_KEY, name);
        setUser(demoUser(name));
    } : undefined;

    const logout = async () => {
        if (isDev && localStorage.getItem(DEMO_KEY)) {
            localStorage.removeItem(DEMO_KEY);
            setUser(null);
            return;
        }
        try {
            await signOut(auth);
        } catch (error) {
            console.error("Error signing out", error);
        }
    };

    if (loading) {
        return (
            <div className="min-h-screen bg-slate-950 flex items-center justify-center">
                <div className="text-center">
                    <div className="animate-spin rounded-full h-10 w-10 border-2 border-slate-700 border-t-red-600 mx-auto mb-4"></div>
                    <p className="eyebrow">Loading</p>
                </div>
            </div>
        );
    }

    return (
        <AuthContext.Provider value={{ user, loading, signInWithGoogle, logout, authError, signInDemo }}>
            {children}
        </AuthContext.Provider>
    );
};

export const useAuth = () => {
    const context = useContext(AuthContext);
    if (!context) {
        throw new Error("useAuth must be used within an AuthProvider");
    }
    return context;
};
