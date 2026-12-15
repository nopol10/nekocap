import { test, expect } from "../framework/test";
import * as seed from "../support/seed";
import { uniqueId } from "../support/data";
import type { Page } from "@playwright/test";

/** The header search box stays folded until its search button is clicked. */
async function searchFromHeader(page: Page, text: string) {
  const header = page.getByRole("banner");
  await header.getByRole("button", { name: "search" }).click();
  const box = header.getByRole("textbox", { name: "Search for a video" });
  await box.fill(text);
  await box.press("Enter");
  await expect(page).toHaveURL(/\/search\//);
  // The results page has its own search form with an Advanced button.
  await expect(
    page.getByRole("main").getByRole("button", { name: "Advanced" }),
  ).toBeVisible();
}

test.describe("Browsing and searching captions", () => {
  test("a newly published caption appears in Browse and opens in the viewer", async ({
    page,
    step,
  }) => {
    const { author, published } = await step(
      "Set up: a captioner publishes a caption",
      async () => {
        const author = await seed.captioner({ prefix: "Brw" });
        const published = await seed.caption(author, { language: "fr" });
        return { author, published };
      },
    );

    await step("Open Browse from the header", async () => {
      await page.goto("/");
      await page
        .getByRole("banner")
        .getByRole("link", { name: "Browse" })
        .click();
      await expect(page).toHaveURL(/\/browse\/1$/);
      await expect(
        page.getByRole("heading", { name: "Browse all captions" }),
      ).toBeVisible();
    });

    const row = page.getByRole("row").filter({ hasText: published.title });
    await step("Find the new caption in the list", async () => {
      await expect(row).toBeVisible();
      await expect(row).toContainText(published.videoName);
      await expect(row).toContainText("French");
      await expect(row).toContainText("YouTube");
      await expect(row).toContainText(author.name);
    });

    const viewer = await step(
      "Open it in the caption viewer (it opens in a new tab)",
      async () => {
        const newTab = page.context().waitForEvent("page");
        await row.getByRole("link", { name: "eye" }).click();
        const viewer = await newTab;
        await expect(viewer).toHaveURL(new RegExp(`/view/${published.id}$`));
        await expect(viewer.getByRole("main")).toContainText(published.title);
        await expect(viewer.getByRole("main")).toContainText(
          published.videoName,
        );
        return viewer;
      },
    );

    await step(
      "Follow the captioner's name to their public profile",
      async () => {
        await viewer
          .getByRole("main")
          .getByRole("link", { name: author.name })
          .click();
        await expect(viewer).toHaveURL(new RegExp(`/capper/${author.userId}$`));
        await expect(
          viewer.getByRole("heading", { name: "Contributed captions" }),
        ).toBeVisible();
        await expect(
          viewer.getByRole("row").filter({ hasText: published.title }),
        ).toBeVisible();
      },
    );
  });

  test("searching from the header finds a video and lists all of its captions", async ({
    page,
    step,
  }) => {
    const videoName = `Search target ${uniqueId("s")}`;
    const { english, japanese } = await step(
      "Set up: two captioners caption the same video",
      async () => {
        const first = await seed.captioner({ prefix: "SrA" });
        const second = await seed.captioner({ prefix: "SrB" });
        const english = await seed.caption(first, {
          videoName,
          language: "en",
        });
        const japanese = await seed.caption(second, {
          videoName,
          videoId: english.videoId,
          language: "ja_JP",
        });
        return {
          english: { ...english, author: first },
          japanese: { ...japanese, author: second },
        };
      },
    );

    await step(
      "Open the header search box, type the video name and press Enter",
      async () => {
        await page.goto("/");
        await searchFromHeader(page, videoName);
      },
    );

    // The video name is unique, so it is the only result.
    const results = page.getByRole("main");
    await step("The video is listed with a count of two captions", async () => {
      await expect(results.getByRole("img", { name: videoName })).toBeVisible();
      await expect(results).toContainText("2 caption(s)");
    });

    await step(
      "Hover the info icon to see which languages are available",
      async () => {
        await results.getByRole("img", { name: "info-circle" }).hover();
        const languages = page
          .getByRole("tooltip")
          .filter({ hasText: "Captions" });
        await expect(languages).toContainText("English - 1");
        await expect(languages).toContainText("Japanese (Japan) - 1");
      },
    );

    await step("Click the video's picture to list its captions", async () => {
      // Move off the info icon first so its popup closes and uncovers the picture.
      await results
        .getByRole("textbox", { name: "Search for a video" })
        .hover();
      await expect(
        page.getByRole("tooltip").filter({ hasText: "Captions" }),
      ).toBeHidden();
      await results.getByRole("img", { name: videoName }).click();
      const dialog = page.getByRole("dialog", { name: "Available captions" });
      await expect(dialog).toBeVisible();
      await expect(
        dialog.getByRole("row").filter({ hasText: english.author.name }),
      ).toContainText("English");
      await expect(
        dialog.getByRole("row").filter({ hasText: japanese.author.name }),
      ).toContainText("Japanese");
    });
  });

  test("a search with no matches says so", async ({ page, step }) => {
    await step(
      "Search the header for a video nobody has captioned",
      async () => {
        await page.goto("/");
        await searchFromHeader(page, `nothing-${uniqueId("q")}`);
      },
    );

    await step("The results say no videos were found", async () => {
      await expect(page.getByRole("main")).toContainText("No videos found :(");
    });
  });

  test("a captioner's profile pages through more than twenty captions", async ({
    page,
    step,
  }) => {
    const { author, titles } = await step(
      "Set up: a prolific captioner with 22 captions",
      async () => {
        const author = await seed.captioner({ prefix: "Many" });
        const titles: string[] = [];
        for (let i = 1; i <= 22; i += 1) {
          const c = await seed.caption(author, {
            translatedTitle: `Episode ${String(i).padStart(2, "0")} ${uniqueId(
              "p",
            )}`,
          });
          titles.push(c.title);
        }
        return { author, titles };
      },
    );

    await step("Open the captioner's public profile", async () => {
      await page.goto(`/capper/${author.userId}`);
      await expect(page.getByRole("main").first()).toContainText(author.name);
    });

    const list = page.getByRole("main").getByRole("table");
    await step(
      "The first page shows twenty captions and the total",
      async () => {
        await expect(
          page.getByRole("listitem").filter({ hasText: /^22 captions$/ }),
        ).toBeVisible();
        await expect(
          list.getByRole("row").filter({ hasText: "Episode" }),
        ).toHaveCount(20);
      },
    );

    await step("Go to page 2 and see the remaining two", async () => {
      await page.getByRole("listitem", { name: "2" }).click();
      await expect(
        list.getByRole("row").filter({ hasText: "Episode" }),
      ).toHaveCount(2);
      // Newest first, so page 2 holds the two oldest.
      await expect(list).toContainText(titles[0]);
      await expect(list).toContainText(titles[1]);
    });
  });

  test("a captioner's profile filters captions by title", async ({
    page,
    step,
  }) => {
    const { author, keep, other } = await step(
      "Set up: a captioner with differently named captions",
      async () => {
        const author = await seed.captioner({ prefix: "Flt" });
        const keep = await seed.caption(author, {
          translatedTitle: `Opening theme ${uniqueId("f")}`,
        });
        const other = await seed.caption(author, {
          translatedTitle: `Ending theme ${uniqueId("f")}`,
        });
        return { author, keep, other };
      },
    );

    await step("Open the captioner's public profile", async () => {
      await page.goto(`/capper/${author.userId}`);
      await expect(
        page.getByRole("row").filter({ hasText: keep.title }),
      ).toBeVisible();
      await expect(
        page.getByRole("row").filter({ hasText: other.title }),
      ).toBeVisible();
    });

    await step("Type part of a title into the filter", async () => {
      await page
        .getByRole("textbox", {
          name: "Filter by video title (original or translated)",
        })
        .fill("Opening");
    });

    await step("Only the matching caption is left", async () => {
      await expect(
        page.getByRole("row").filter({ hasText: other.title }),
      ).toBeHidden();
      await expect(
        page.getByRole("row").filter({ hasText: keep.title }),
      ).toBeVisible();
    });
  });
});
