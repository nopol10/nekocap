import { test, expect } from "../framework/test";
import { signInThroughSite } from "../support/auth";
import * as seed from "../support/seed";
import * as api from "../support/api";

test.describe("Admin tools on a captioner's profile", () => {
  test("an admin verifies a new captioner, and it sticks after a reload", async ({
    page,
    step,
  }) => {
    const { admin, newcomer } = await step(
      "Set up: an admin and an unverified captioner",
      async () => ({
        admin: await seed.admin(),
        newcomer: await seed.captioner({ prefix: "Unv", verified: false }),
      }),
    );

    await step(
      "The admin signs in and opens the captioner's profile",
      async () => {
        await page.goto("/");
        await signInThroughSite(page, admin.email);
        await page.goto(`/capper/${newcomer.userId}`);
        await expect(
          page.getByRole("heading", { name: "Admin tools" }),
        ).toBeVisible();
      },
    );

    await step("Click Verify", async () => {
      await page.getByRole("button", { name: "Verify", exact: true }).click();
      await expect(page.getByText("Updated!")).toBeVisible();
    });

    await step(
      "The button now offers Unverify, also after a reload",
      async () => {
        await expect(
          page.getByRole("button", { name: "Unverify" }),
        ).toBeVisible();
        await page.reload();
        await expect(
          page.getByRole("button", { name: "Unverify" }),
        ).toBeVisible();
      },
    );
  });

  test("an admin bans and unbans a captioner", async ({ page, step }) => {
    const { admin, target } = await step(
      "Set up: an admin and a captioner",
      async () => ({
        admin: await seed.admin(),
        target: await seed.captioner({ prefix: "Ban" }),
      }),
    );

    await step(
      "The admin signs in and opens the captioner's profile",
      async () => {
        await page.goto("/");
        await signInThroughSite(page, admin.email);
        await page.goto(`/capper/${target.userId}`);
      },
    );

    await step("Ban the captioner", async () => {
      await page.getByRole("button", { name: "Ban", exact: true }).click();
      await expect(page.getByRole("button", { name: "Unban" })).toBeVisible();
    });

    await step("The ban is stored on the server", async () => {
      await page.reload();
      await expect(page.getByRole("button", { name: "Unban" })).toBeVisible();
    });

    await step("Lift the ban", async () => {
      await page.getByRole("button", { name: "Unban" }).click();
      await expect(
        page.getByRole("button", { name: "Ban", exact: true }),
      ).toBeVisible();
      await page.reload();
      await expect(
        page.getByRole("button", { name: "Ban", exact: true }),
      ).toBeVisible();
    });
  });

  test("a regular captioner sees no admin tools on someone else's profile", async ({
    page,
    step,
  }) => {
    const { me, other } = await step(
      "Set up: two ordinary captioners",
      async () => ({
        me: await seed.captioner({ prefix: "Reg" }),
        other: await seed.captioner({ prefix: "Oth" }),
      }),
    );

    await step("Sign in and open the other captioner's profile", async () => {
      await page.goto("/");
      await signInThroughSite(page, me.email);
      await page.goto(`/capper/${other.userId}`);
      await expect(page.getByRole("main").first()).toContainText(other.name);
    });

    await step("There are no admin buttons and no edit icon", async () => {
      await expect(
        page.getByRole("heading", { name: "Admin tools" }),
      ).toBeHidden();
      await expect(
        page.getByRole("button", { name: "Ban", exact: true }),
      ).toBeHidden();
      await expect(page.getByRole("img", { name: "edit" })).toBeHidden();
    });
  });
});

test.describe("Reviewing captions", () => {
  test("an admin makes someone a reviewer, who then verifies a caption", async ({
    page,
    openSecondBrowser,
    step,
  }) => {
    const { admin, helper, published } = await step(
      "Set up: an admin, a volunteer and a caption to review",
      async () => {
        const admin = await seed.admin();
        const helper = await seed.captioner({ prefix: "Vol" });
        const author = await seed.captioner({ prefix: "Aut" });
        const published = await seed.caption(author);
        return { admin, helper, published };
      },
    );

    await step("The admin gives the volunteer the reviewer role", async () => {
      await page.goto("/");
      await signInThroughSite(page, admin.email);
      await page.goto(`/capper/${helper.userId}`);
      await page.getByRole("button", { name: "Assign Reviewer Role" }).click();
      await expect(
        page.getByRole("button", { name: "Remove Reviewer Role" }),
      ).toBeVisible();
    });

    const reviewerPage = await step(
      "The volunteer signs in on their own computer",
      async () => {
        const reviewerPage = await openSecondBrowser({
          label: "Volunteer's browser",
          firstLabel: "Admin's browser",
        });
        await reviewerPage.goto("/");
        await signInThroughSite(reviewerPage, helper.email);
        return reviewerPage;
      },
    );

    await step(
      "The volunteer opens the caption's review page and reads it",
      async () => {
        await reviewerPage.goto(`/caption/${published.id}`);
        await expect(
          reviewerPage.getByRole("cell", { name: "Hello and welcome" }),
        ).toBeVisible();
        await expect(
          reviewerPage.getByRole("cell", { name: "00:00:02.000" }),
        ).toBeVisible();
        await expect(reviewerPage.getByRole("complementary")).toContainText(
          published.videoName,
        );
      },
    );

    await step("Click the verify icon and confirm", async () => {
      await reviewerPage.getByRole("img", { name: "check-square" }).click();
      const confirm = reviewerPage
        .getByRole("tooltip")
        .filter({ hasText: "Verify this caption?" });
      await confirm.getByRole("button", { name: /OK|Yes/ }).click();
      await expect(reviewerPage.getByText("Caption verified!")).toBeVisible();
    });

    await step("The server now reports the caption as verified", async () => {
      await expect
        .poll(
          async () => (await api.loadCaption(published.id)).caption?.verified,
          { timeout: 10_000 },
        )
        .toBe(true);
    });
  });

  test("a reviewer rejects a caption and the reason is recorded", async ({
    page,
    step,
  }) => {
    const { reviewer, published } = await step(
      "Set up: a reviewer and a caption",
      async () => {
        const reviewer = await seed.reviewer();
        const published = await seed.caption(
          await seed.captioner({ prefix: "Rej" }),
        );
        return { reviewer, published };
      },
    );

    await step("The reviewer signs in and opens the review page", async () => {
      await page.goto("/");
      await signInThroughSite(page, reviewer.email);
      await page.goto(`/caption/${published.id}`);
      await expect(
        page.getByRole("cell", { name: "Thanks for watching" }),
      ).toBeVisible();
    });

    await step("Click the reject icon", async () => {
      await page.getByRole("img", { name: "close-square" }).click();
    });

    const reason = "Timing is off by two seconds";
    await step("Give a reason and reject", async () => {
      const dialog = page.getByRole("dialog", { name: "Reject" });
      await expect(dialog).toBeVisible();
      await dialog.getByPlaceholder("Keep to 100 characters!").fill(reason);
      await dialog.getByRole("button", { name: "Reject" }).click();
      await expect(page.getByText("Caption rejected!")).toBeVisible();
      await expect(dialog).toBeHidden();
    });

    await step("The rejection and its reason show in the history", async () => {
      await page.reload();
      await expect(page.getByRole("cell", { name: reason })).toBeVisible();
    });
  });
});
