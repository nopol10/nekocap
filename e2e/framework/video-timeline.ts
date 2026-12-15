/**
 * One video per test, even when the test uses several browsers or tabs.
 *
 * Playwright records each page into its own file. A test where an admin acts
 * in one browser and a volunteer in another would otherwise give two videos,
 * each frozen while the other person acts. This keeps a timeline of which
 * page showed an action or a check, then cuts the page videos together with
 * ffmpeg so the finished video always shows the page where things happen.
 *
 * Without ffmpeg, or when nothing was recorded on the timeline, each page's
 * video is saved on its own instead.
 */
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import type { Page } from "@playwright/test";

type Part = {
  page: Page;
  /** When the page was created (ms since epoch). */
  opened: number;
  /** When the page was closed, which is when its video stops. */
  closed?: number;
  file?: string;
  duration?: number;
  /** Absolute time the video's first frame shows. */
  start?: number;
};

/** Switch to a page a little before its action starts, so the glide shows. */
const LEAD_MS = 300;
/** Shorter cuts than this are folded into the one before (no flicker). */
const MIN_SEGMENT_MS = 500;
const TICK_MS = 50;

export class VideoTimeline {
  private parts: Part[] = [];
  private events: { at: number; page: Page }[] = [];

  addPage(page: Page) {
    if (this.parts.some((p) => p.page === page)) return;
    this.parts.push({ page, opened: Date.now() });
  }

  activity(page: Page) {
    this.events.push({ at: Date.now(), page });
  }

  /** Close the page and keep its video as a part of the test's video. */
  async closeAndKeep(page: Page, partFile: string) {
    const part = this.parts.find((p) => p.page === page);
    const video = page.video();
    if (part) part.closed = Date.now();
    await page.close().catch(() => undefined);
    if (!part || !video) return;
    try {
      await video.saveAs(partFile);
      part.file = partFile;
    } catch {
      // The page never rendered; nothing to keep.
    }
  }

  /** Write the test's video(s) to `dir` as `<baseName>.webm`. */
  async save(dir: string, baseName: string): Promise<string[]> {
    const parts = this.parts.filter((p) => p.file);
    if (!parts.length) return [];
    fs.mkdirSync(dir, { recursive: true });
    const target = path.join(dir, `${baseName}.webm`);
    if (parts.length === 1) {
      fs.copyFileSync(parts[0].file!, target);
      return [target];
    }
    const ffmpeg = findTool("ffmpeg");
    const ffprobe = findTool("ffprobe");
    if (ffmpeg && ffprobe && this.events.length) {
      try {
        for (const part of parts) {
          part.duration = probeDuration(ffprobe, part.file!);
          // The video ends when the page closes; that pins down when it began.
          part.start =
            part.closed !== undefined && part.duration !== undefined
              ? part.closed - part.duration
              : part.opened;
        }
        await this.cut(ffmpeg, parts, target);
        return [target];
      } catch (error) {
        console.warn(
          `Couldn't join the videos of "${baseName}" (${String(
            error,
          )}); saving each page's video on its own.`,
        );
      }
    } else if (!ffmpeg || !ffprobe) {
      console.warn(
        "ffmpeg/ffprobe not found (set E2E_FFMPEG / E2E_FFPROBE); saving each page's video on its own.",
      );
    }
    return parts.map((part, i) => {
      const file = path.join(
        dir,
        `${baseName}${i ? `-page-${i + 1}` : ""}.webm`,
      );
      fs.copyFileSync(part.file!, file);
      return file;
    });
  }

  /** Which part to show at each moment, as [from, to) absolute ranges. */
  private plan(parts: Part[]) {
    const covers = (p: Part, t: number) =>
      t >= p.start! && t < p.start! + p.duration!;
    const begin = Math.min(...parts.map((p) => p.start!));
    const end = Math.max(...parts.map((p) => p.start! + p.duration!));
    const events = [...this.events].sort((a, b) => a.at - b.at);
    const segments: { part: Part; from: number; to: number }[] = [];
    let wanted: Part = parts[0];
    let lastShown: Part = parts[0];
    let e = 0;
    for (let t = begin; t < end; t += TICK_MS) {
      while (e < events.length && events[e].at - LEAD_MS <= t) {
        wanted = parts.find((p) => p.page === events[e].page) ?? wanted;
        e++;
      }
      let shown: Part | undefined = covers(wanted, t) ? wanted : undefined;
      if (!shown && covers(lastShown, t)) shown = lastShown;
      if (!shown) shown = parts.find((p) => covers(p, t));
      if (!shown) continue;
      lastShown = shown;
      const last = segments[segments.length - 1];
      if (last && last.part === shown && Math.abs(last.to - t) < 1) {
        last.to = t + TICK_MS;
      } else {
        segments.push({ part: shown, from: t, to: t + TICK_MS });
      }
    }
    // Fold tiny cuts into their neighbour while that page still has video.
    for (let i = 1; i < segments.length; i++) {
      const seg = segments[i];
      const prev = segments[i - 1];
      if (seg.to - seg.from < MIN_SEGMENT_MS && covers(prev.part, seg.to - 1)) {
        prev.to = seg.to;
        segments.splice(i, 1);
        i--;
      }
    }
    for (let i = 1; i < segments.length; i++) {
      if (segments[i].part === segments[i - 1].part) {
        segments[i - 1].to = segments[i].to;
        segments.splice(i, 1);
        i--;
      }
    }
    return segments;
  }

  private async cut(ffmpeg: string, parts: Part[], target: string) {
    const segments = this.plan(parts);
    const size = videoSize(parts[0].page);
    const args = ["-y", "-loglevel", "error"];
    const filters: string[] = [];
    segments.forEach((seg, i) => {
      args.push("-i", seg.part.file!);
      const from = Math.max(0, (seg.from - seg.part.start!) / 1000);
      const to = Math.min(
        seg.part.duration! / 1000,
        (seg.to - seg.part.start!) / 1000,
      );
      filters.push(
        `[${i}:v]trim=start=${from.toFixed(3)}:end=${to.toFixed(
          3,
        )},setpts=PTS-STARTPTS,` +
          `fps=25,scale=${size.width}:${size.height}:force_original_aspect_ratio=decrease,` +
          `pad=${size.width}:${size.height}:(ow-iw)/2:(oh-ih)/2,setsar=1[v${i}]`,
      );
    });
    filters.push(
      `${segments.map((_, i) => `[v${i}]`).join("")}concat=n=${
        segments.length
      }:v=1:a=0[out]`,
    );
    args.push(
      "-filter_complex",
      filters.join(";"),
      "-map",
      "[out]",
      "-c:v",
      "libvpx",
      "-b:v",
      "2M",
      "-crf",
      "8",
      "-deadline",
      "realtime",
      "-cpu-used",
      "8",
      target,
    );
    await run(ffmpeg, args);
  }
}

function videoSize(page: Page) {
  const size = page.viewportSize() ?? { width: 1280, height: 720 };
  // Even sizes keep the encoder happy.
  return { width: size.width & ~1, height: size.height & ~1 };
}

function findTool(name: "ffmpeg" | "ffprobe"): string | undefined {
  const fromEnv = process.env[name === "ffmpeg" ? "E2E_FFMPEG" : "E2E_FFPROBE"];
  if (fromEnv) return fromEnv;
  const found = spawnSync(name, ["-version"], { stdio: "ignore" });
  return found.status === 0 ? name : undefined;
}

function probeDuration(ffprobe: string, file: string): number {
  // Playwright's webm files don't always state a duration, so read the last
  // frame's timestamp instead.
  const out = spawnSync(
    ffprobe,
    [
      "-v",
      "error",
      "-select_streams",
      "v:0",
      "-show_entries",
      "packet=pts_time",
      "-of",
      "csv=p=0",
      file,
    ],
    { encoding: "utf8" },
  );
  const times = out.stdout
    .split("\n")
    .map((line) => parseFloat(line))
    .filter((n) => !Number.isNaN(n));
  if (!times.length) throw new Error(`can't read the length of ${file}`);
  return Math.round((Math.max(...times) + 0.04) * 1000);
}

function run(command: string, args: string[]) {
  return new Promise<void>((resolve, reject) => {
    const child = spawn(command, args, { stdio: ["ignore", "ignore", "pipe"] });
    let stderr = "";
    child.stderr.on("data", (chunk) => (stderr += chunk));
    child.on("error", reject);
    child.on("exit", (code) =>
      code === 0
        ? resolve()
        : reject(new Error(`${command} exited ${code}: ${stderr.slice(-500)}`)),
    );
  });
}
