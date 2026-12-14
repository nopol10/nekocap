/**
 * Signing in through the website, the way a person does.
 *
 * Authentication is the one thing the suite mocks: the stack runs the Firebase
 * Auth emulator, and in that mode the site's "Sign in with Google" button asks
 * for an email address in a browser prompt instead of opening Google's popup.
 * Everything after that (the Parse session, the captioner profile, the
 * dashboard) is the real code path.
 */
import type { Page } from "@playwright/test";
import { expect } from "../framework/test";
import { note } from "../framework/recorder";

export async function signInThroughSite(page: Page, email: string) {
  if (!/^https?:/.test(page.url())) await page.goto("/");
  const header = page.getByRole("banner");
  await header.getByRole("button", { name: "Dashboard" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("Log in to access your dashboard");
  page.once("dialog", (prompt) => void prompt.accept(email));
  await note(page, "Mocked sign-in", `Google account: ${email}`);
  await dialog.getByRole("button", { name: "Sign in with Google" }).click();
  await expect(header.getByRole("button", { name: "Logout" })).toBeVisible();
}

export async function signOutThroughSite(page: Page) {
  const header = page.getByRole("banner");
  await header.getByRole("button", { name: "Logout" }).click();
  await expect(header.getByRole("button", { name: "Logout" })).toBeHidden();
}
