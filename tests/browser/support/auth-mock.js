// Replaces the Auth SDK only. cloud.js and its account checks are real.
const auth = { currentUser: null };
export const browserLocalPersistence = {};
export const getAuth = () => auth;
export class GoogleAuthProvider { setCustomParameters() {} }
export const setPersistence = async () => {};
export const onAuthStateChanged = (_, callback) => {
  window.authListener = callback;
  callback(auth.currentUser);
  return () => {};
};
export async function signOut() {
  auth.currentUser = null;
  window.authListener?.(null);
}
export async function signInWithPopup() {
  window.popupCalls = (window.popupCalls || 0) + 1;
  window.activeGesture = navigator.userActivation.isActive;
  if (window.mockError) throw { code: window.mockError };
  auth.currentUser = window.mockUser || { uid: 'fake-owner', email: 'lucassdyas9@gmail.com', emailVerified: true };
  window.authListener?.(auth.currentUser);
  return { user: auth.currentUser };
}
