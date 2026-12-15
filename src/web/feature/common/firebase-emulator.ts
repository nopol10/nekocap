import { connectAuthEmulator } from "firebase/auth";
import type { Auth } from "firebase/auth";

/**
 * Points the website's Firebase Auth at the local Auth emulator when
 * NEXT_PUBLIC_FIREBASE_AUTH_EMULATOR_HOST is set. Only the end-to-end test
 * stack (e2e/) sets it; real builds leave it empty, so this does nothing there.
 */
export const connectAuthEmulatorIfConfigured = (auth: Auth): void => {
  const host = process.env.NEXT_PUBLIC_FIREBASE_AUTH_EMULATOR_HOST;
  if (!host || auth.emulatorConfig) {
    return;
  }
  connectAuthEmulator(auth, host.startsWith("http") ? host : `http://${host}`, {
    disableWarnings: true,
  });
};
