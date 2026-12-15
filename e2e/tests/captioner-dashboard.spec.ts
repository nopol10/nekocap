import { test, expect } from "../framework/test";
import { signInThroughSite } from "../support/auth";
import * as seed from "../support/seed";
import * as api from "../support/api";

test.describe("A captioner's own dashboard", () => {
  test("edit the About text and languages, and see them on the public profile", async ({
    page,
    step,
  }) => {
    const me = await step("Set up: a captioner account", async () =>
      seed.captioner({
        prefix: "Edit",
        profileMessage: "Old message",
        languages: ["en"],
      }),
    );

    await step("Sign in and open the dashboard", async () => {
      await page.goto("/");
      await signInThroughSite(page, me.email);
      await page
        .getByRole("banner")
        .getByRole("button", { name: "Dashboard" })
        .click();
      await expect(page.getByRole("main").first()).toContainText("Old message");
    });

    await step("Switch the profile into edit mode", async () => {
      await page.getByRole("img", { name: "edit" }).click();
      await expect(page.getByRole("button", { name: "Save" })).toBeVisible();
    });

    await step("Rewrite the About text", async () => {
      const about = page
        .getByRole("complementary")
        .getByRole("textbox")
        .first();
      await about.fill("Now captioning **live concerts**.");
    });

    await step("Add French to the languages", async () => {
      const languages = page.getByRole("complementary").getByRole("combobox");
      await languages.click();
      await languages.pressSequentially("French");
      await languages.press("Enter");
      await page.keyboard.press("Escape");
    });

    await step("Save and see the confirmation", async () => {
      await page.getByRole("button", { name: "Save" }).click();
      await expect(page.getByText("Profile updated!")).toBeVisible();
      await expect(page.getByRole("button", { name: "Save" })).toBeHidden();
    });

    await step(
      "The public profile shows the new details to everyone",
      async () => {
        await page.goto(`/capper/${me.userId}`);
        const sidebar = page.getByRole("complementary");
        await expect(sidebar.getByRole("strong")).toHaveText("live concerts");
        await expect(
          sidebar.getByRole("listitem").filter({ hasText: "French" }),
        ).toBeVisible();
        await expect(
          sidebar.getByRole("listitem").filter({ hasText: "English" }),
        ).toBeVisible();
      },
    );
  });

  test("cancel an edit and keep the old profile", async ({ page, step }) => {
    const me = await step("Set up: a captioner account", async () =>
      seed.captioner({ prefix: "Keep", profileMessage: "Keep this text" }),
    );

    await step("Sign in and open the dashboard", async () => {
      await page.goto("/");
      await signInThroughSite(page, me.email);
      await page.goto("/dashboard");
    });

    await step("Start editing and type something else", async () => {
      await page.getByRole("img", { name: "edit" }).click();
      await page
        .getByRole("complementary")
        .getByRole("textbox")
        .first()
        .fill("This should not be saved");
    });

    await step("Cancel", async () => {
      await page.getByRole("button", { name: "Cancel" }).click();
      await expect(page.getByRole("complementary")).toContainText(
        "Keep this text",
      );
    });

    await step("A reload shows nothing changed on the server", async () => {
      await page.reload();
      await expect(page.getByRole("complementary")).toContainText(
        "Keep this text",
      );
      await expect(page.getByRole("complementary")).not.toContainText(
        "should not be saved",
      );
    });
  });

  test("delete one of your captions", async ({ page, step }) => {
    const { me, doomed, kept } = await step(
      "Set up: a captioner with two captions",
      async () => {
        const me = await seed.captioner({ prefix: "Del" });
        const doomed = await seed.caption(me);
        const kept = await seed.caption(me);
        return { me, doomed, kept };
      },
    );

    await step("Sign in and open the dashboard", async () => {
      await page.goto("/");
      await signInThroughSite(page, me.email);
      await page.goto("/dashboard");
      await expect(
        page.getByRole("row").filter({ hasText: doomed.title }),
      ).toBeVisible();
    });

    await step("Click the delete icon on one caption and confirm", async () => {
      await page
        .getByRole("row")
        .filter({ hasText: doomed.title })
        .getByRole("img", { name: "delete" })
        .click();
      const confirm = page
        .getByRole("tooltip")
        .filter({ hasText: "Are you sure you want to delete this caption?" });
      await expect(confirm).toBeVisible();
      await confirm.getByRole("button", { name: /OK|Yes/ }).click();
    });

    await step("The site confirms and the row disappears", async () => {
      await expect(page.getByText("Caption deleted! :(")).toBeVisible();
      await expect(
        page.getByRole("row").filter({ hasText: doomed.title }),
      ).toBeHidden();
      await expect(
        page.getByRole("row").filter({ hasText: kept.title }),
      ).toBeVisible();
    });

    await step(
      "The deletion reached the server: its viewer page no longer shows it",
      async () => {
        const result = await api
          .loadCaption(doomed.id)
          .catch((error: Error) => ({ status: "error", error }));
        expect(
          result.status === "error" ||
            !("caption" in result) ||
            !result.caption,
        ).toBeTruthy();
        await page.goto(`/capper/${me.userId}`);
        await expect(
          page.getByRole("row").filter({ hasText: kept.title }),
        ).toBeVisible();
        await expect(
          page.getByRole("row").filter({ hasText: doomed.title }),
        ).toBeHidden();
      },
    );
  });

  test("copy the public profile link", async ({ page, context, step }) => {
    const me = await step("Set up: a captioner account", async () =>
      seed.captioner({ prefix: "Link" }),
    );
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);

    await step("Sign in and open the dashboard", async () => {
      await page.goto("/");
      await signInThroughSite(page, me.email);
      await page.goto("/dashboard");
    });

    await step("Click the copy icon next to the name", async () => {
      await page.getByRole("img", { name: "copy" }).click();
      await expect(
        page.getByText("Profile link copied to clipboard!"),
      ).toBeVisible();
    });

    await step(
      "The clipboard holds a link that opens the public profile",
      async () => {
        const copied = await page.evaluate(() =>
          navigator.clipboard.readText(),
        );
        expect(copied).toContain(`/capper/${me.userId}`);
        await page.goto(new URL(copied).pathname);
        await expect(page.getByRole("main").first()).toContainText(me.name);
        await expect(page.getByRole("img", { name: "edit" })).toBeHidden();
      },
    );
  });

  test("open settings from the dashboard", async ({ page, step }) => {
    const me = await step("Set up: a captioner account", async () =>
      seed.captioner({ prefix: "Set" }),
    );

    await step("Sign in and open the dashboard", async () => {
      await page.goto("/");
      await signInThroughSite(page, me.email);
      await page.goto("/dashboard");
    });

    await step("Click the settings icon", async () => {
      await page.getByRole("img", { name: "setting" }).click();
    });

    await step("The settings page lists caption tags", async () => {
      await expect(page).toHaveURL(/\/settings$/);
      await expect(
        page.getByRole("heading", { name: "Settings", level: 1 }),
      ).toBeVisible();
      await expect(page.getByRole("heading", { name: "Tags" })).toBeVisible();
    });
  });
});
