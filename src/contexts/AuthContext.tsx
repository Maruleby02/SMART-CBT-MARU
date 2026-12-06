import React, { createContext, useContext, useEffect, useState } from 'react';
import {
  onAuthStateChanged,
  signInWithPopup,
  signOut as firebaseSignOut,
  type User,
} from 'firebase/auth';
import { doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import { auth, BOOTSTRAPPED_ADMIN_EMAIL, db, googleProvider } from '../firebase/config';
import { formatUserFriendlyError, handleFirestoreError, OperationType } from '../firebase/errorHandler';
import { ensureSchoolSettings, recordAuditLog } from '../services/cbtService';
import type { UserProfile } from '../types/cbt';

interface AuthContextValue {
  firebaseUser: User | null;
  profile: UserProfile | null;
  authReady: boolean;
  authError: string | null;
  isAdmin: boolean;
  isActiveTeacher: boolean;
  signInWithGoogle: () => Promise<void>;
  signOut: () => Promise<void>;
  refreshProfile: () => Promise<void>;
  clearAuthError: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const loadOrBootstrapProfile = async (user: User): Promise<UserProfile | null> => {
    const userRef = doc(db, 'users', user.uid);
    try {
      const snap = await getDoc(userRef);
      if (snap.exists()) {
        return snap.data() as UserProfile;
      }

      const isBootstrapAdmin =
        user.emailVerified &&
        (user.email ?? '').toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase();

      const newProfilePayload = {
        uid: user.uid,
        email: (user.email ?? 'guru@sdn04popayatobarat.sch.id').slice(0, 160),
        displayName: (user.displayName ?? 'Guru Administrator').slice(0, 120),
        role: isBootstrapAdmin ? ('admin' as const) : ('pending' as const),
        nip: '',
        phone: '',
        schoolName: 'SDN 04 POPAYATO BARAT',
        photoURL: (user.photoURL ?? '').slice(0, 500),
        isActive: isBootstrapAdmin,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };

      await setDoc(userRef, newProfilePayload);
      const createdSnap = await getDoc(userRef);
      const createdProfile = createdSnap.data() as UserProfile;

      if (isBootstrapAdmin) {
        await ensureSchoolSettings(user.uid);
        await recordAuditLog({
          actorUid: user.uid,
          actorEmail: createdProfile.email,
          action: 'ADMIN_BOOTSTRAP',
          targetCollection: 'users',
          targetId: user.uid,
          summary: `Akun administrator utama ${createdProfile.displayName} aktif untuk SDN 04 Popayato Barat.`,
        });
      }

      return createdProfile;
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `users/${user.uid}`);
    }
  };

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      if (!user) {
        setProfile(null);
        setAuthReady(true);
        return;
      }

      try {
        const userProfile = await loadOrBootstrapProfile(user);
        setProfile(userProfile);
        setAuthError(null);
      } catch (err) {
        setAuthError(formatUserFriendlyError(err));
        setProfile(null);
      } finally {
        setAuthReady(true);
      }
    });

    return unsubscribe;
  }, []);

  const signInWithGoogle = async () => {
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      setAuthError(formatUserFriendlyError(err));
    }
  };

  const signOut = async () => {
    setAuthError(null);
    await firebaseSignOut(auth);
    setProfile(null);
  };

  const refreshProfile = async () => {
    if (!firebaseUser) return;
    const snap = await getDoc(doc(db, 'users', firebaseUser.uid));
    if (snap.exists()) {
      setProfile(snap.data() as UserProfile);
    }
  };

  const isAdmin = Boolean(
    profile &&
      ((profile.isActive && profile.role === 'admin') ||
        (firebaseUser?.emailVerified &&
          (firebaseUser.email ?? '').toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase()))
  );

  const isActiveTeacher = Boolean(
    profile && (isAdmin || (profile.isActive && profile.role === 'teacher'))
  );

  return (
    <AuthContext.Provider
      value={{
        firebaseUser,
        profile,
        authReady,
        authError,
        isAdmin,
        isActiveTeacher,
        signInWithGoogle,
        signOut,
        refreshProfile,
        clearAuthError: () => setAuthError(null),
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth harus digunakan di dalam AuthProvider.');
  }
  return ctx;
}
