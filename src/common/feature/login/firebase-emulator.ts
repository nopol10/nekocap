import type { Auth } from "firebase/auth";
import { getWebFirebaseAuth } from "./firebase-utils";

/** True only in builds made by the end-to-end test stack (e2e/). */
export const isUsingAuthEmulator = (): boolean =>
  !!process.env.NEXT_PUBLIC_FIREBASE_AUTH_EMULATOR_HOST;

/**
 * Google sign-in against the Firebase Auth emulator. The real Google popup
 * needs Google's own scripts and accounts, so the test stack asks for an email
 * address instead (a plain browser prompt that tests answer) and signs in a
 * fake Google account with it. The emulator accepts unsigned id tokens.
 */
export const signInWithEmulatorGoogleAccount = async (
  auth: Auth,
): Promise<boolean> => {
  const email = window.prompt(
    "Test sign-in (Firebase Auth emulator): enter an email address",
    "",
  );
  if (!email) {
    return false;
  }
  const { GoogleAuthProvider, signInWithCredential } =
    await getWebFirebaseAuth();
  const name = email.split("@")[0];
  const credential = GoogleAuthProvider.credential(
    JSON.stringify({ sub: email, email, email_verified: true, name }),
  );
  await signInWithCredential(auth, credential);
  return true;
};
