import { ensureRoles } from "../support/api";

/**
 * Runs once before the tests, after the stack is up: creates the user roles
 * the server expects to exist (in production these are made by hand).
 */
export default async function globalSetup() {
  await ensureRoles();
}
