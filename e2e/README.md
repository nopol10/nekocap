# NekoCap end-to-end tests

Playwright tests that drive the real NekoCap website against the real
nekocap-server, a real MongoDB and the Firebase Auth emulator. The only thing
that is mocked is signing in with Google.

Every test can be recorded. In recording mode each test's video shows:

- a caption at the bottom left with the current step ("3. Delete one of your
  captions"),
- a virtual mouse cursor that glides to each element before it is clicked, with
  a ripple on the click,
- a speech bubble with the text being typed, key presses as key caps, a toast
  for page loads,
- a green outline on whatever an assertion checks.

With recording off none of this is added to the page.

## What runs

`npm test` starts the whole stack for you, runs the tests, and stops it again:

| Piece          | How it runs                                                                                  | Port   |
| -------------- | -------------------------------------------------------------------------------------------- | ------ |
| MongoDB        | `mongodb-memory-server` (or your own with `E2E_MONGO_URI`)                                   | random |
| Firebase Auth  | the Firebase emulator (`firebase-tools`), project `demo-nekocap-e2e`                         | 9199   |
| nekocap-server | built from the sibling `../nekocap-server` checkout with its webpack config, run with `node` | 4450   |
| Website        | `next build` + `next start` into `.next-e2e` (or `next dev` with `E2E_WEB_MODE=dev`)         | 12400  |

The database starts empty with the server's schema each time the stack starts.
Tests make their own uniquely named users and captions, so they run in parallel
and never depend on each other.

### How sign-in is mocked

The website talks to the Firebase Auth emulator when
`NEXT_PUBLIC_FIREBASE_AUTH_EMULATOR_HOST` is set. In that mode, "Sign in with
Google" asks for an email address in a browser prompt (tests answer it) instead
of opening Google's popup, and signs in with an emulator Google credential. The
server's Firebase auth adapter checks that token against the same emulator
(`FIREBASE_AUTH_EMULATOR_HOST`). Everything after that, the Parse session, the
captioner profile and every API call, is the production code path. Without the
environment variable the site behaves exactly as before.

## Setup (once)

```bash
# Next to this repo, check out and install the server
git clone https://github.com/nopol10/nekocap-server ../nekocap-server
(cd ../nekocap-server && npm ci)

# In this repo
npm ci
cd e2e
npm ci
npx playwright install chromium
```

`mongodb-memory-server` downloads a MongoDB binary the first time. If your
network blocks that, point it at a local `mongod` with
`MONGOMS_SYSTEM_BINARY=/path/to/mongod`, or use your own database with
`E2E_MONGO_URI=mongodb://localhost:27017`.

## Running

```bash
cd e2e
npm test                          # everything, headless
npm test -- tests/sign-in.spec.ts # one file
npm test -- -g "delete"           # tests whose name matches
npm run test:ui                   # Playwright's UI mode
npm run report                    # open the last HTML report
```

The first run builds the server and the website, which takes a few minutes. To
keep the stack running between runs, start it in another terminal; the tests
reuse it:

```bash
npm run stack                         # Ctrl+C stops it
E2E_SKIP_WEB_BUILD=1 npm run stack    # reuse the last website build
E2E_SKIP_SERVER_BUILD=1 npm run stack # reuse the last server build
```

Logs from every piece are in `e2e/.stack/logs/`.

## Recording videos

Recording is one switch:

```bash
npm run test:video                          # all tests
npm run test:video -- tests/moderation.spec.ts
E2E_VIDEO=1 npx playwright test             # same thing
E2E_VIDEO_PACE=slow npm run test:video      # fast | normal | slow
```

Videos land in `e2e/videos/`, one per test, named after the spec file and test
title. When a test uses a second tab or a second browser, their recordings are
cut together into that one video, which switches to whichever page shows an
action or a check. Each browser is named in the corner of its pages ("Admin's
browser", "Volunteer's browser") so you can tell whose screen you're seeing.
Joining needs `ffmpeg` and `ffprobe` on the `PATH` (or `E2E_FFMPEG` and
`E2E_FFPROBE`); without them each page's video is saved on its own
(`…-page-2.webm`). Recording runs with 2 workers so the animations stay smooth.

Playwright 1.66 also has a built-in action overlay
(`video: { show: { actions } }`). This suite draws its own so it can show named
steps, typed text and checks, and so the overlay survives page loads in a
predictable way.

## Writing a test

```ts
import { test, expect } from "../framework/test";
import { signInThroughSite } from "../support/auth";
import * as seed from "../support/seed";

test("delete one of your captions", async ({ page, step }) => {
  const { me, doomed } = await step(
    "Set up: a captioner with a caption",
    async () => {
      const me = await seed.captioner();
      return { me, doomed: await seed.caption(me) };
    },
  );

  await step("Sign in and open the dashboard", async () => {
    await page.goto("/");
    await signInThroughSite(page, me.email);
    await page.goto("/dashboard");
  });

  await step("Delete the caption", async () => {
    await page
      .getByRole("row")
      .filter({ hasText: doomed.title })
      .getByRole("img", { name: "delete" })
      .click();
    await page.getByRole("button", { name: "OK" }).click();
    await expect(page.getByText("Caption deleted! :(")).toBeVisible();
  });
});
```

Guidelines:

- Import `test` and `expect` from `framework/test`, not from `@playwright/test`.
- Wrap each meaningful part in `step("…", async () => …)`. Steps nest (`2.1`,
  `2.2`) and their titles are what viewers read in the video, so write them as
  plain sentences about what the user does or sees.
- Find elements the way a person would: `getByRole`, `getByLabel`,
  `getByPlaceholder`, `getByText`. Don't use CSS classes or test ids.
- Use the normal Playwright API. In recording mode `click`, `fill`, `press`,
  `hover`, `check`, `selectOption` and friends are animated automatically, and
  so are `page.mouse` and `page.keyboard`.
- Set up data with `support/seed.ts` (it uses the server's public API, the same
  calls the extension makes). Give everything a unique name (`support/data.ts`),
  and don't rely on exact counts in shared lists like Browse.
- `signInThroughSite(page, email)` signs in through the site. An email that
  `seed` already used signs in as that user.
- `openSecondBrowser({ label, firstLabel })` gives you a separate, signed-out
  browser for tests with two people (an admin and a reviewer, say). The labels
  name each browser in the video, such as `"Volunteer's browser"` and
  `"Admin's browser"`.
- `note(page, label, text)` from `framework/recorder` puts a short message in
  the video for something a video can't show, such as a native dialog.

## Settings

| Variable                                                    | Default                               | What it does                                                                                       |
| ----------------------------------------------------------- | ------------------------------------- | -------------------------------------------------------------------------------------------------- |
| `E2E_VIDEO`                                                 | off                                   | Recording mode: videos, step captions, cursor and effects                                          |
| `E2E_VIDEO_PACE`                                            | `normal`                              | Animation speed in recording mode: `fast`, `normal`, `slow`                                        |
| `E2E_WORKERS`                                               | Playwright default (2 when recording) | Parallel workers                                                                                   |
| `E2E_WEB_MODE`                                              | `prod`                                | `dev` runs `next dev` instead of a production build                                                |
| `E2E_SKIP_WEB_BUILD` / `E2E_SKIP_SERVER_BUILD`              | off                                   | Reuse the last build                                                                               |
| `E2E_SERVER_DIR`                                            | `../nekocap-server`                   | Where the server checkout is                                                                       |
| `E2E_MONGO_URI`                                             | in-memory                             | Use an existing MongoDB                                                                            |
| `MONGOMS_SYSTEM_BINARY`                                     | download                              | Local `mongod` for the in-memory database                                                          |
| `E2E_WEB_PORT`, `E2E_SERVER_PORT`, `E2E_AUTH_EMULATOR_PORT` | 12400, 4450, 9199                     | Ports                                                                                              |
| `E2E_ALLOW_EXTERNAL`                                        | off                                   | Let pages reach the internet (blocked by default so tests don't depend on YouTube, Google or CDNs) |

## How it fits together

```
e2e/
  playwright.config.ts   the E2E_VIDEO switch, the stack as webServer
  stack/                 starts MongoDB, the auth emulator, the server and the website
  framework/
    test.ts              the extended `test`: step(), openSecondBrowser(), network rules
    recorder.ts          per-page recorder: pacing, cursor, notes
    overlay-runtime.ts   the drawing code, injected into the page
    instrument-locators.ts  animates Locator actions in recording mode
    video-timeline.ts    joins a test's page videos into one that follows the action
    fresh-pages.ts       asks Next.js to re-render cached pages on every request
  support/
    api.ts               the server's public API (and the master key, only to make the first admin)
    seed.ts              scenario builders: admin, captioner, caption, reviewer
    auth.ts              signing in and out through the site
    data.ts              unique names
  tests/                 the specs
```

The overlay is a custom element on `<html>` with a closed shadow root, fixed
over the whole viewport with `pointer-events: none`, the highest `z-index`,
`aria-hidden`, and its own styles, so it can't change the page's layout, catch
clicks, or show up in accessibility queries. It is injected with
`addInitScript`, so it comes back on every page load, and it re-attaches itself
if the page removes it.

The production build caches pages such as `/browse/1` for 60 seconds. Tests add
Next.js' own on-demand revalidation header to page requests so they always see
current data (`framework/fresh-pages.ts`).

## Changes to the app for testing

- `NEXT_PUBLIC_FIREBASE_AUTH_EMULATOR_HOST` connects Firebase Auth to the
  emulator and swaps the Google popup for the email prompt (no effect when
  unset).
- The content security policy also allows the API, Parse and emulator addresses
  that the site is configured with, so a local server is reachable.
- `NEXT_DIST_DIR` lets the test build use its own folder next to `.next`.
- Accessibility: the "Sign in with Google" button has a name, the new-profile
  form's labels are linked to their fields, and search-result pictures have alt
  text. Tests find these the way a screen reader would.

## Bugs the suite found

The suite first found two bugs a new user hit. Both are fixed, and the tests in
`tests/sign-in.spec.ts` that describe them are no longer marked `test.fail`:

- **Profile form after first sign-in:** the address changed to `/new-capper` but
  the home page stayed on screen, because the login saga navigated with its own
  `history` object that Next's router never saw. It now uses Next's router.
- **Dashboard before making a profile:** a new user who clicked Dashboard got
  "Application error: a client-side exception", because `profile-sidebar.tsx`
  mapped over a missing `languageCodes`. The sidebar now treats a missing list
  as empty, and protected pages no longer render for a user without a profile
  while they are sent to the profile form.
