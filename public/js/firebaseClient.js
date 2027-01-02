import { state } from './state.js';

const FIREBASE_SDK_VERSION = '11.0.2';
const FIREBASE_APP_URL = `https://www.gstatic.com/firebasejs/${FIREBASE_SDK_VERSION}/firebase-app.js`;
const FIREBASE_AUTH_URL = `https://www.gstatic.com/firebasejs/${FIREBASE_SDK_VERSION}/firebase-auth.js`;

let firebasePromise = null;

export function isFirebaseConfigured() {
  const cfg = state.firebaseConfig;
  return Boolean(cfg && cfg.apiKey && cfg.authDomain && cfg.projectId);
}

async function loadFirebase() {
  if (!isFirebaseConfigured()) {
    const err = new Error('Firebase authentication is not configured yet.');
    err.code = 'auth/not-configured';
    throw err;
  }
  if (!firebasePromise) {
    firebasePromise = (async () => {
      const [appMod, authMod] = await Promise.all([
        import(FIREBASE_APP_URL),
        import(FIREBASE_AUTH_URL),
      ]);
      const existing = appMod.getApps();
      const app = existing.length ? existing[0] : appMod.initializeApp(state.firebaseConfig);
      const auth = authMod.getAuth(app);
      return { auth, authMod };
    })();
  }
  try {
    return await firebasePromise;
  } catch (err) {
    firebasePromise = null;
    throw err;
  }
}

export async function getFirebaseAuth() {
  const { auth } = await loadFirebase();
  return auth;
}

export async function googleSignInToken() {
  const { auth, authMod } = await loadFirebase();
  const provider = new authMod.GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  const cred = await authMod.signInWithPopup(auth, provider);
  const idToken = await cred.user.getIdToken(true);
  return {
    idToken,
    email: cred.user.email || '',
    name: cred.user.displayName || '',
    picture: cred.user.photoURL || '',
  };
}

export async function emailSignInToken(email, password) {
  const { auth, authMod } = await loadFirebase();
  const cred = await authMod.signInWithEmailAndPassword(auth, email, password);
  const idToken = await cred.user.getIdToken(true);
  return { idToken, user: cred.user };
}

export async function emailSignUpToken(email, password) {
  const { auth, authMod } = await loadFirebase();
  const cred = await authMod.createUserWithEmailAndPassword(auth, email, password);
  const idToken = await cred.user.getIdToken(true);
  return { idToken, user: cred.user };
}

export async function getFirebaseSignInProviders() {
  if (!isFirebaseConfigured()) return [];
  try {
    const { auth } = await loadFirebase();
    if (typeof auth.authStateReady === 'function') {
      await auth.authStateReady();
    }
    return (auth.currentUser?.providerData || []).map((p) => p.providerId).filter(Boolean);
  } catch {
    return [];
  }
}

export async function changeFirebasePassword(email, currentPassword, newPassword) {
  const { auth, authMod } = await loadFirebase();
  if (typeof auth.authStateReady === 'function') {
    await auth.authStateReady();
  }
  const targetEmail = String(email || '').trim().toLowerCase();
  let user = auth.currentUser;
  if (user && user.email && user.email.toLowerCase() === targetEmail) {
    const cred = authMod.EmailAuthProvider.credential(user.email, currentPassword);
    await authMod.reauthenticateWithCredential(user, cred);
  } else {
    const out = await authMod.signInWithEmailAndPassword(auth, targetEmail, currentPassword);
    user = out.user;
  }
  await authMod.updatePassword(user, newPassword);
}

export async function firebaseSignOut() {
  if (!firebasePromise) return;
  try {
    const { auth, authMod } = await firebasePromise;
    await authMod.signOut(auth);
  } catch {
    // Ignore sign-out errors if Firebase was unreachable or uninitialized
  }
}

export function friendlyFirebaseError(err) {
  const code = err?.code || '';
  switch (code) {
    case 'auth/popup-closed-by-user':
      return 'Google sign-in popup was closed before finishing.';
    case 'auth/cancelled-popup-request':
      return 'Sign-in request was cancelled. Please try again.';
    case 'auth/popup-blocked':
      return 'Your browser blocked the Google sign-in popup. Please allow popups and try again.';
    case 'auth/email-already-in-use':
      return 'This email is already registered. Please sign in instead.';
    case 'auth/weak-password':
      return 'Password is too weak. Please use at least 6 characters.';
    case 'auth/invalid-email':
      return 'Please enter a valid email address.';
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Invalid email or password.';
    case 'auth/too-many-requests':
      return 'Too many failed attempts. Please wait a moment and try again.';
    case 'auth/network-request-failed':
      return 'Network error while connecting to Firebase. Check your internet connection.';
    case 'auth/unauthorized-domain':
      return 'This domain is not authorized in Firebase Console (Authentication -> Settings -> Authorized domains).';
    case 'auth/operation-not-allowed':
    case 'auth/configuration-not-found':
      return 'This sign-in method is not enabled yet. Enable Google and Email/Password in Firebase Console -> Authentication -> Sign-in method.';
    case 'auth/requires-recent-login':
      return 'Please enter your current password and try again.';
    case 'auth/not-configured':
      return 'Firebase authentication is not configured yet.';
    default:
      return err?.message || 'Authentication failed. Please try again.';
  }
}
