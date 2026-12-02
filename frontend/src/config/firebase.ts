import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  onAuthStateChanged,
  type User as FirebaseUser,
} from 'firebase/auth';
import firebaseConfig from './firebase-applet-config.json';

const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);

const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({
  prompt: 'select_account',
});

export interface GoogleAccountProfile {
  uid: string;
  name: string;
  email: string;
  photoURL?: string | null;
  idToken?: string;
}

export async function signInWithGooglePopup(): Promise<GoogleAccountProfile> {
  const result = await signInWithPopup(auth, googleProvider);
  const user = result.user;
  if (!user.email) {
    throw new Error('No se pudo obtener el correo electrónico de tu cuenta de Google.');
  }
  const idToken = await user.getIdToken().catch(() => undefined);
  return {
    uid: user.uid,
    name: user.displayName || user.email.split('@')[0] || 'Usuario Google',
    email: user.email,
    photoURL: user.photoURL,
    idToken,
  };
}

export async function firebaseSignOut(): Promise<void> {
  try {
    await signOut(auth);
  } catch {
    // Ignore sign-out errors if not signed in via Firebase
  }
}

export function subscribeToFirebaseAuth(
  callback: (user: FirebaseUser | null) => void,
) {
  return onAuthStateChanged(auth, callback);
}
