import { test, expect } from "../framework/test";
import * as api from "../support/api";
import { signInThroughSite, signOutThroughSite } from "../support/auth";
import { newEmail, newName } from "../support/data";

test.describe("Signing in", () => {
  test("a signed-out visitor is asked to log in before seeing the dashboard", async ({
    page,
    step,
  }) => {
    await step("Open the home page", async () => {
      await page.goto("/");
      await expect(page.getByRole("heading", { level: 1 })).toContainText(
        "community-made captions",
      );
    });

    await step("Click Dashboard in the header", async () => {
      await page
        .getByRole("banner")
        .getByRole("button", { name: "Dashboard" })
        .click();
    });

    await step(
      "The log-in dialog explains why and offers Google sign-in",
      async () => {
        const dialog = page.getByRole("dialog");
        await expect(dialog).toContainText("Log in to access your dashboard");
        await expect(
          dialog.getByRole("button", { name: "Sign in with Google" }),
        ).toBeVisible();
      },
    );

    await step("Close the dialog", async () => {
      await page
        .getByRole("dialog")
        .getByRole("button", { name: "Close" })
        .click();
      await expect(page.getByRole("dialog")).toBeHidden();
      await expect(
        page.getByRole("banner").getByRole("button", { name: "Logout" }),
      ).toBeHidden();
    });
  });

  test("opening the dashboard address while signed out goes back to the home page", async ({
    page,
    step,
  }) => {
    await step("Go straight to /dashboard", async () => {
      await page.goto("/dashboard");
    });

    await step("The site sends the visitor to the home page", async () => {
      await expect(page).toHaveURL(/\/$/);
      await expect(
        page.getByRole("banner").getByRole("button", { name: "Dashboard" }),
      ).toBeVisible();
    });
  });

  test("a returning captioner signs in, stays signed in after a reload, and signs out", async ({
    page,
    step,
  }) => {
    const email = newEmail("returning");
    const name = newName("Back");

    await step("Set up: a captioner account already exists", async () => {
      await api.createCaptioner({ email, name, languages: ["en", "ja_JP"] });
    });

    await step("Sign in with Google from the home page", async () => {
      await page.goto("/");
      await signInThroughSite(page, email);
    });

    await step("Open the dashboard and see your own profile", async () => {
      await page
        .getByRole("banner")
        .getByRole("button", { name: "Dashboard" })
        .click();
      await expect(page).toHaveURL(/\/dashboard$/);
      await expect(page.getByRole("main").first()).toContainText(name);
      await expect(
        page.getByRole("heading", { name: "Contributed captions" }),
      ).toBeVisible();
    });

    await step("Reload the page and stay signed in", async () => {
      await page.reload();
      await expect(page.getByRole("main").first()).toContainText(name);
      await expect(
        page.getByRole("banner").getByRole("button", { name: "Logout" }),
      ).toBeVisible();
    });

    await step("Log out", async () => {
      await signOutThroughSite(page);
      await expect(page).toHaveURL(/\/$/);
    });

    await step("Dashboard asks to log in again", async () => {
      await page
        .getByRole("banner")
        .getByRole("button", { name: "Dashboard" })
        .click();
      await expect(page.getByRole("dialog")).toContainText(
        "Log in to access your dashboard",
      );
    });
  });
});

test.describe("New captioner sign-up", () => {
  test("a new user fills in a captioner profile and lands on their dashboard", async ({
    page,
    step,
  }) => {
    const email = newEmail("newcomer");
    const name = newName("New");

    await step(
      "Sign in with a Google account that has never used NekoCap",
      async () => {
        await page.goto("/");
        await signInThroughSite(page, email);
      },
    );

    await step(
      "Reload: the address bar already points at the profile form",
      async () => {
        // A new user is sent to /new-capper, but because of two known bugs
        // (see the tests at the end of this file) the form only appears after a
        // reload, so that is what a real user would end up doing.
        await expect(page).toHaveURL(/\/new-capper$/);
        await page.reload();
        await expect(
          page.getByRole("heading", { name: "Welcome to NekoCap!" }),
        ).toBeVisible();
      },
    );

    await step("Fill in the profile", async () => {
      await step("Type a display name", async () => {
        await page.getByLabel("Display name").fill(name);
      });
      await step("Pick two proficient languages", async () => {
        const languages = page.getByLabel("Proficient languages");
        await languages.click();
        await languages.pressSequentially("Japanese (Japan)");
        await languages.press("Enter");
        await languages.pressSequentially("English");
        await languages.press("Enter");
        await page.keyboard.press("Escape");
      });
      await step("Write a short profile message", async () => {
        await page
          .getByLabel(/Profile Message/)
          .fill("I caption **anime** openings.");
      });
    });

    await step("Submit and arrive on the dashboard", async () => {
      await page.getByRole("button", { name: "Submit" }).click();
      await expect(page).toHaveURL(/\/dashboard$/);
      await expect(page.getByRole("main").first()).toContainText(name);
      await expect(
        page.getByRole("main").getByRole("strong").filter({ hasText: "anime" }),
      ).toBeVisible();
    });

    await step(
      "The profile is public: a signed-out visitor can see it",
      async () => {
        const captioner = await api.signIn(email);
        await signOutThroughSite(page);
        await page.goto(`/capper/${captioner.userId}`);
        await expect(page.getByRole("main").first()).toContainText(name);
        const languages = page
          .getByRole("heading", { name: "Proficient languages" })
          .locator("xpath=following-sibling::*[1]");
        await expect(languages).toContainText("Japanese (Japan)");
        await expect(languages).toContainText("English");
      },
    );
  });

  test("right after a first sign-in, the profile form is shown", async ({
    page,
    step,
  }) => {
    test.fail(
      true,
      "Known bug: after a first sign-in the address changes to /new-capper but the home page stays on screen. " +
        "The sign-in code uses its own browser-history object, which the Next.js router doesn't follow. " +
        "When this test starts passing, remove this test.fail line.",
    );
    await step("Sign in with a brand new Google account", async () => {
      await page.goto("/");
      await signInThroughSite(page, newEmail("firsttime"));
    });

    await step(
      "The welcome form appears without any further clicks",
      async () => {
        await expect(
          page.getByRole("heading", { name: "Welcome to NekoCap!" }),
        ).toBeVisible({ timeout: 10_000 });
      },
    );
  });

  test("a new user who clicks Dashboard before making a profile is sent to the profile form", async ({
    page,
    step,
  }) => {
    test.fail(
      true,
      "Known bug: the dashboard page crashes with 'Application error: a client-side exception has occurred' " +
        "for a user without a profile, because the profile sidebar reads the missing language list. " +
        "When this test starts passing, remove this test.fail line.",
    );
    await step("Sign in with a brand new Google account", async () => {
      await page.goto("/");
      await signInThroughSite(page, newEmail("eager"));
    });

    await step("Click Dashboard in the header", async () => {
      await page
        .getByRole("banner")
        .getByRole("button", { name: "Dashboard" })
        .click();
    });

    await step(
      "The site shows the welcome form instead of an error",
      async () => {
        await expect(
          page.getByRole("heading", { name: /Application error/ }),
        ).toBeHidden();
        await expect(
          page.getByRole("heading", { name: "Welcome to NekoCap!" }),
        ).toBeVisible({ timeout: 10_000 });
      },
    );
  });
});
