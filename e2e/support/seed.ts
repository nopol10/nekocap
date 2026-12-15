/**
 * Scenario builders: set up the data a test needs through the server's public
 * API, as real users would have created it. Each call makes new, uniquely
 * named users and captions, so tests can run in parallel on one database.
 */
import * as api from "./api";
import { newEmail, newName, newVideoId, uniqueId } from "./data";

export type Captioner = api.Session & { name: string };

let adminPromise: Promise<Captioner> | undefined;

/** One admin per worker, made the way production bootstraps its first admin. */
export function admin(): Promise<Captioner> {
  adminPromise ??= (async () => {
    const name = newName("Admin");
    const session = await api.createCaptioner({
      email: newEmail("admin"),
      name,
    });
    await api.makeAdmin(session);
    return { ...session, name };
  })();
  return adminPromise;
}

/**
 * A captioner with a finished profile. Verified captioners can publish
 * several captions in a row; unverified ones must wait between submissions.
 */
export async function captioner(
  options: {
    prefix?: string;
    verified?: boolean;
    languages?: string[];
    profileMessage?: string;
  } = {},
): Promise<Captioner> {
  const name = newName(options.prefix ?? "Cap");
  const session = await api.createCaptioner({
    email: newEmail(options.prefix?.toLowerCase() ?? "cap"),
    name,
    languages: options.languages ?? ["en"],
    profileMessage: options.profileMessage,
  });
  if (options.verified ?? true)
    await api.verifyCaptioner(await admin(), session);
  return { ...session, name };
}

export type PublishedCaption = {
  id: string;
  videoId: string;
  videoName: string;
  title: string;
  language: string;
};

/** Publishes one caption. Video name and title are unique unless given. */
export async function caption(
  author: Captioner,
  options: Partial<api.NewCaption> = {},
): Promise<PublishedCaption> {
  const videoId = options.videoId ?? newVideoId();
  const videoName = options.videoName ?? `Video ${uniqueId("v")}`;
  const title = options.translatedTitle ?? `Title ${uniqueId("t")}`;
  const language = options.language ?? "en";
  const id = await api.submitCaption(author, {
    ...options,
    videoId,
    videoName,
    language,
    translatedTitle: title,
  });
  return { id, videoId, videoName, title, language };
}

export async function reviewer(): Promise<Captioner> {
  const person = await captioner({ prefix: "Rev" });
  await api.assignReviewer(await admin(), person);
  return person;
}
