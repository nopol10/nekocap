/**
 * The production build caches pages like /browse/1 and /view/<id> for 60
 * seconds (Next.js incremental static regeneration). A test that creates a
 * caption and then opens the browse page would see the cached copy.
 *
 * Next.js has its own way to refresh a cached page on demand: a request that
 * carries the build's preview id in the `x-prerender-revalidate` header is
 * rendered fresh. We add that header to page and page-data requests made to
 * the local website, so tests always see what the server holds right now —
 * what a real visitor sees once the cache expires. Nothing in the app changes.
 */
import fs from "node:fs";
import path from "node:path";
import type { BrowserContext } from "@playwright/test";
import { stackConfig, urls } from "../stack/config";

let cachedId: string | null | undefined;

function previewModeId(): string | null {
  if (cachedId !== undefined) return cachedId;
  cachedId = null;
  if (stackConfig.webMode === "dev") return cachedId; // dev mode never caches
  try {
    const manifest = JSON.parse(
      fs.readFileSync(
        path.join(
          stackConfig.frontendRoot,
          ".next-e2e",
          "prerender-manifest.json",
        ),
        "utf8",
      ),
    );
    cachedId = manifest?.preview?.previewModeId ?? null;
  } catch {
    cachedId = null;
  }
  return cachedId ?? null;
}

export async function alwaysRenderFresh(context: BrowserContext) {
  const id = previewModeId();
  if (!id) return;
  await context.route(
    (url) => url.origin === urls.web,
    async (route) => {
      const request = route.request();
      const isPage =
        request.resourceType() === "document" ||
        new URL(request.url()).pathname.startsWith("/_next/data/");
      if (!isPage || request.method() !== "GET") return route.fallback();
      await route.continue({
        headers: { ...request.headers(), "x-prerender-revalidate": id },
      });
    },
  );
}
