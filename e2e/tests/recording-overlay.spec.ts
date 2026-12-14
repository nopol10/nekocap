/**
 * Checks the test framework itself: the recording overlay must be invisible
 * to the site under test, survive page loads, and be completely absent when
 * recording is off.
 */
import { test, expect } from "../framework/test";
import type { Page } from "@playwright/test";

const overlayHost = (page: Page) => page.locator("nekocap-e2e-overlay");

test.describe("Recording overlay (framework self-test)", () => {
  test.describe("with recording off", () => {
    test.use({ recordActions: false });

    test("adds nothing to the page", async ({ page, step }) => {
      await step("Open a page and click a link", async () => {
        await page.goto("/privacy");
        await page
          .getByRole("banner")
          .getByRole("link", { name: "Browse" })
          .click();
        await expect(page).toHaveURL(/\/browse\/1$/);
      });

      await step("No overlay element or script is present", async () => {
        await expect(overlayHost(page)).toHaveCount(0);
        expect(await page.evaluate(() => "__nekocapE2EOverlay" in window)).toBe(
          false,
        );
      });
    });
  });

  test.describe("with recording on", () => {
    test.use({ recordActions: true, actionPace: "fast" });

    test("stays out of the site's way and survives navigation", async ({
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
        "The overlay covers the page but is hidden from assistive technology",
        async () => {
          await expect(overlayHost(page)).toHaveCount(1);
          await expect(overlayHost(page)).toHaveAttribute(
            "aria-hidden",
            "true",
          );
          const snapshot = await page.locator("body").ariaSnapshot();
          expect(snapshot).not.toContain("Open the privacy policy");
        },
      );

      await step("Clicks pass straight through it", async () => {
        const link = page
          .getByRole("banner")
          .getByRole("link", { name: "Browse" });
        const box = (await link.boundingBox())!;
        const hit = await page.evaluate(
          ([x, y]) =>
            document.elementFromPoint(x, y)?.closest("a")?.textContent ?? null,
          [box.x + box.width / 2, box.y + box.height / 2],
        );
        expect(hit).toBe("Browse");
        await link.click();
        await expect(page).toHaveURL(/\/browse\/1$/);
      });

      await step(
        "After the page load the overlay and step caption are back",
        async () => {
          await expect(overlayHost(page)).toHaveCount(1);
          await expect
            .poll(() =>
              page.evaluate(
                () => (window as any).__nekocapE2EOverlay?.getStep()?.title,
              ),
            )
            .toBe("After the page load the overlay and step caption are back");
        },
      );

      await step(
        "The virtual cursor ends where the last click happened",
        async () => {
          const heading = page.getByRole("heading", {
            name: "Browse all captions",
          });
          await heading.click();
          const box = (await heading.boundingBox())!;
          const cursor = await page.evaluate(() =>
            (window as any).__nekocapE2EOverlay.getCursor(),
          );
          expect(Math.abs(cursor.x - (box.x + box.width / 2))).toBeLessThan(2);
          expect(Math.abs(cursor.y - (box.y + box.height / 2))).toBeLessThan(2);
        },
      );
    });
  });
});
