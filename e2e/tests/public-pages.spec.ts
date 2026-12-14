import { test, expect } from "../framework/test";
import * as seed from "../support/seed";

test.describe("Public pages", () => {
  test("the home page introduces NekoCap and shows live site statistics", async ({
    page,
    step,
  }) => {
    await step("Set up: make sure at least one caption exists", async () => {
      await seed.caption(await seed.captioner({ prefix: "Home" }));
    });

    await step("Open the home page", async () => {
      await page.goto("/");
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(
        "Watch any video with community-made captions.",
      );
    });

    await step("The extension download links are offered", async () => {
      await expect(
        page.getByRole("link", { name: "Add to Chrome" }),
      ).toBeVisible();
      await expect(
        page.getByRole("link", { name: "Add to Firefox" }),
      ).toBeVisible();
    });

    await step(
      "The statistics strip is filled in from the server",
      async () => {
        // The caption and language totals are recounted by a nightly server job,
        // so only the number of supported sites is checked here.
        const sites = page
          .getByText("sites supported", { exact: true })
          .locator("xpath=..");
        await expect(sites.getByRole("strong")).toHaveText(/^[1-9]\d*$/);
      },
    );

    await step("Latest captions from the community are listed", async () => {
      await expect(
        page.getByRole("heading", { name: "Latest from the community" }),
      ).toBeVisible();
      await expect(
        page.getByRole("link", { name: "Watch on YouTube" }).first(),
      ).toBeVisible();
    });

    await step(
      "Features in the header scrolls to the feature list",
      async () => {
        await page
          .getByRole("banner")
          .getByRole("link", { name: "Features" })
          .click();
        await expect(page).toHaveURL(/#features$/);
        await expect(
          page.getByRole("heading", { name: "Captions in-player" }),
        ).toBeInViewport();
      },
    );

    await step("'Browse all captions' leads to the full list", async () => {
      await page
        .getByRole("link", { name: "Browse all captions" })
        .first()
        .click();
      await expect(page).toHaveURL(/\/browse\/1$/);
      await expect(
        page.getByRole("heading", { name: "Browse all captions" }),
      ).toBeVisible();
    });
  });

  test("the privacy policy explains what data is stored", async ({
    page,
    step,
  }) => {
    await step("Open the privacy policy", async () => {
      await page.goto("/privacy");
      await expect(
        page.getByRole("heading", { name: "NekoCap Privacy Policy" }),
      ).toBeVisible();
    });

    await step(
      "The stored-data table says emails are not visible",
      async () => {
        const emailRow = page.getByRole("row").filter({
          has: page.getByRole("cell", { name: "Email", exact: true }),
        });
        await expect(
          emailRow.getByRole("cell", { name: "Not visible" }),
        ).toBeVisible();
      },
    );

    await step("Deletion requests are covered", async () => {
      await expect(
        page.getByRole("heading", { name: "Deletion of data" }),
      ).toBeVisible();
    });
  });

  test("the font list can be searched by name", async ({ page, step }) => {
    await step("Open the font list from the home page", async () => {
      await page.goto("/");
      await page
        .getByRole("link", { name: "View supported custom fonts" })
        .click();
      await expect(page).toHaveURL(/\/fontlist$/);
      await expect(
        page.getByRole("heading", { name: "Available fonts" }),
      ).toBeVisible();
    });

    await step("Both Marvel and Roboto Mono are listed at first", async () => {
      await expect(page.getByText("Marvel", { exact: true })).toBeVisible();
      await expect(
        page.getByText("Roboto Mono", { exact: true }),
      ).toBeVisible();
    });

    await step("Search for Roboto", async () => {
      await page.getByPlaceholder("Search font").fill("Roboto");
    });

    await step("Only Roboto fonts remain", async () => {
      await expect(page.getByText("Marvel", { exact: true })).toBeHidden();
      await expect(
        page.getByText("Roboto Mono", { exact: true }),
      ).toBeVisible();
    });
  });
});
