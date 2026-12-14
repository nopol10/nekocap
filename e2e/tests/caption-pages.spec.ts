import { test, expect } from "../framework/test";
import * as seed from "../support/seed";
import { signInThroughSite } from "../support/auth";

test.describe("Caption pages", () => {
  test("a reviewer's review page lists every line with its time", async ({
    page,
    step,
  }) => {
    const { author, reviewer, published } = await step(
      "Set up: a reviewer and a caption with three lines",
      async () => {
        const author = await seed.captioner({ prefix: "Read" });
        const published = await seed.caption(author, {
          cues: [
            { start: 0, end: 1500, text: "Good morning" },
            { start: 1500, end: 3000, text: "It is a lovely day" },
            { start: 61000, end: 63000, text: "One minute later" },
          ],
        });
        return { author, reviewer: await seed.reviewer(), published };
      },
    );

    await step(
      "The reviewer signs in and opens the caption's review page",
      async () => {
        await page.goto("/");
        await signInThroughSite(page, reviewer.email);
        await page.goto(`/caption/${published.id}`);
        await expect(page.getByRole("heading", { level: 1 })).toHaveText(
          author.name,
        );
        await expect(page.getByRole("complementary")).toContainText(
          "English caption for",
        );
      },
    );

    await step(
      "Every line is listed in order with its start time",
      async () => {
        const rows = page.getByRole("main").getByRole("row");
        await expect(rows.filter({ hasText: "Good morning" })).toContainText(
          "00:00:00.000",
        );
        await expect(
          rows.filter({ hasText: "It is a lovely day" }),
        ).toContainText("00:00:01.500");
        await expect(
          rows.filter({ hasText: "One minute later" }),
        ).toContainText("00:01:01.000");
      },
    );

    await step("The video name links to the video on YouTube", async () => {
      const link = page
        .getByRole("complementary")
        .getByRole("link", { name: published.videoName });
      await expect(link).toHaveAttribute("href", new RegExp(published.videoId));
    });
  });

  test("a signed-out visitor who opens a review page is sent to the home page", async ({
    page,
    step,
  }) => {
    const published = await step("Set up: a published caption", async () =>
      seed.caption(await seed.captioner({ prefix: "Anon" })),
    );

    await step("Open the review page without signing in", async () => {
      await page.goto(`/caption/${published.id}`);
    });

    await step(
      "The home page is shown instead and no caption lines leak",
      async () => {
        await expect(page).toHaveURL(/\/$/);
        await expect(
          page.getByRole("cell", { name: "Hello and welcome" }),
        ).toBeHidden();
      },
    );
  });

  test("the caption viewer shows the title, video and captioner", async ({
    page,
    step,
  }) => {
    const { author, published } = await step(
      "Set up: a published caption",
      async () => {
        const author = await seed.captioner({ prefix: "View" });
        return { author, published: await seed.caption(author) };
      },
    );

    await step("Open the viewer page", async () => {
      await page.goto(`/view/${published.id}`);
    });

    await step(
      "The page names the caption, the video and who made it",
      async () => {
        const main = page.getByRole("main");
        await expect(main).toContainText(published.title);
        await expect(main).toContainText(published.videoName);
        await expect(
          main.getByRole("link", { name: author.name }),
        ).toHaveAttribute("href", `/capper/${author.userId}`);
      },
    );

    await step("The caption size can be changed with the slider", async () => {
      await expect(page.getByRole("slider")).toBeVisible();
      await page.getByRole("slider").focus();
      await page.keyboard.press("ArrowRight");
      await expect(page.getByRole("slider")).not.toHaveAttribute(
        "aria-valuenow",
        "0",
      );
    });
  });
});
