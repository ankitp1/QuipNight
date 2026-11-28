import { initializeApp, getApps } from 'firebase/app';
import {
  getAuth,
  signInAnonymously,
  onAuthStateChanged,
  connectAuthEmulator,
  type User,
} from 'firebase/auth';
import {
  getDatabase,
  connectDatabaseEmulator,
  ref,
  onValue,
} from 'firebase/database';

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY || 'demo-api-key',
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || 'quip-night-dev.firebaseapp.com',
  databaseURL:
    import.meta.env.VITE_FIREBASE_DATABASE_URL ||
    'https://quip-night-dev-default-rtdb.firebaseio.com',
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID || 'quip-night-dev',
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET || 'quip-night-dev.appspot.com',
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID || '000000000000',
  appId: import.meta.env.VITE_FIREBASE_APP_ID || '1:000000000000:web:000000000000',
};

export const app = getApps().length ? getApps()[0] : initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getDatabase(app);

let emulatorsConnected = false;
if (import.meta.env.VITE_USE_EMULATORS === 'true' && !emulatorsConnected) {
  emulatorsConnected = true;
  connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
  connectDatabaseEmulator(db, '127.0.0.1', 9000);
}

let authPromise: Promise<User> | null = null;

export function ensureAnonymousAuth(): Promise<User> {
  if (auth.currentUser) {
    return Promise.resolve(auth.currentUser);
  }
  if (authPromise) {
    return authPromise;
  }
  authPromise = new Promise<User>((resolve, reject) => {
    const unsub = onAuthStateChanged(
      auth,
      async (user) => {
        if (user) {
          unsub();
          resolve(user);
          return;
        }
        try {
          const cred = await signInAnonymously(auth);
          unsub();
          resolve(cred.user);
        } catch (err) {
          unsub();
          authPromise = null;
          reject(err);
        }
      },
      (err) => {
        unsub();
        authPromise = null;
        reject(err);
      }
    );
  });
  return authPromise;
}

let cachedServerOffsetMs = 0;
let offsetListenerAttached = false;

export function startServerOffsetListener(): void {
  if (offsetListenerAttached) return;
  offsetListenerAttached = true;
  const offsetRef = ref(db, '.info/serverTimeOffset');
  onValue(offsetRef, (snap) => {
    const val = snap.val();
    if (typeof val === 'number') {
      cachedServerOffsetMs = val;
    }
  });
}

export function getEstimatedServerNow(): number {
  return Date.now() + cachedServerOffsetMs;
}
