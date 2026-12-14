/**
 * Setting up test data through NekoCap's public API — the same cloud
 * functions the extension and website call — instead of writing to the
 * database. Tests use this to create the world they need (captioners,
 * captions, roles) quickly, then exercise the website through the browser.
 *
 * Sign-in goes through the Firebase Auth emulator, exactly like the site.
 * The master key is used in one place only: granting the first admin role,
 * which in production is done by hand in the database too.
 */
import { stackConfig, urls } from "../stack/config";

export type Session = {
  email: string;
  displayName: string;
  userId: string;
  sessionToken: string;
};

type ParseError = { code?: number; error?: string };

async function parseRequest<T>(
  path: string,
  body: unknown,
  options: { sessionToken?: string; masterKey?: boolean; method?: string } = {},
): Promise<T> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    "X-Parse-Application-Id": stackConfig.parseAppId,
  };
  if (options.sessionToken)
    headers["X-Parse-Session-Token"] = options.sessionToken;
  if (options.masterKey)
    headers["X-Parse-Master-Key"] = stackConfig.parseMasterKey;
  const response = await fetch(`${urls.parse}${path}`, {
    method: options.method ?? "POST",
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = (await response.json()) as T & ParseError;
  if (!response.ok) {
    throw new Error(
      `Parse ${path} failed (${response.status}): ${
        json.error ?? JSON.stringify(json)
      }`,
    );
  }
  return json;
}

/** Signs a fake Google account into the Auth emulator; same identity the browser prompt creates. */
export async function firebaseSignIn(
  email: string,
  displayName = email.split("@")[0],
) {
  const idToken = JSON.stringify({
    sub: email,
    email,
    email_verified: true,
    name: displayName,
  });
  const response = await fetch(
    `${urls.authEmulator}/identitytoolkit.googleapis.com/v1/accounts:signInWithIdp?key=e2e-fake-api-key`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        postBody: `id_token=${encodeURIComponent(
          idToken,
        )}&providerId=google.com`,
        requestUri: "http://localhost",
        returnIdpCredential: true,
        returnSecureToken: true,
      }),
    },
  );
  const json = (await response.json()) as {
    localId: string;
    idToken: string;
    error?: unknown;
  };
  if (!response.ok)
    throw new Error(
      `Auth emulator sign-in failed: ${JSON.stringify(json.error)}`,
    );
  return { uid: json.localId, idToken: json.idToken };
}

/** Logs into NekoCap with a Firebase identity, exactly as the website does. */
export async function signIn(
  email: string,
  displayName?: string,
): Promise<Session> {
  const { uid, idToken } = await firebaseSignIn(email, displayName);
  const user = await parseRequest<{ objectId: string; sessionToken: string }>(
    "/users",
    {
      authData: { firebase: { id: uid, access_token: idToken } },
    },
  );
  return {
    email,
    displayName: displayName ?? email.split("@")[0],
    userId: user.objectId,
    sessionToken: user.sessionToken,
  };
}

export async function callFunction<T = Record<string, unknown>>(
  name: string,
  params: Record<string, unknown>,
  session?: Session,
): Promise<T> {
  const { result } = await parseRequest<{ result: T }>(
    `/functions/${name}`,
    params,
    {
      sessionToken: session?.sessionToken,
    },
  );
  const maybeError = result as unknown as { status?: string; error?: string };
  if (maybeError && maybeError.status === "error") {
    throw new Error(`${name} returned an error: ${maybeError.error}`);
  }
  return result;
}

async function retry<T>(
  fn: () => Promise<T>,
  attempts = 20,
  delayMs = 250,
): Promise<T> {
  let lastError: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      return await fn();
    } catch (error) {
      lastError = error;
      await new Promise((r) => setTimeout(r, delayMs));
    }
  }
  throw lastError;
}

/** Signs up and fills in the captioner profile (name + languages). */
export async function createCaptioner(options: {
  email: string;
  name: string;
  languages?: string[];
  profileMessage?: string;
}): Promise<Session> {
  const session = await signIn(options.email, options.name);
  // The server creates the captioner record right after sign-up, a moment later.
  await retry(() =>
    callFunction(
      "updateCaptionerProfile",
      {
        name: options.name,
        languageCodes: options.languages ?? ["en"],
        profileMessage: options.profileMessage ?? "",
        donationLink: "",
      },
      session,
    ),
  );
  return session;
}

export type CaptionCue = { start: number; end: number; text: string };

export type NewCaption = {
  videoId: string;
  /** Numeric video source as the extension sends it. 0 = YouTube. */
  videoSource?: number;
  videoName: string;
  language: string;
  videoLanguage?: string;
  translatedTitle: string;
  cues?: CaptionCue[];
  unlisted?: boolean;
  hasAudioDescription?: boolean;
};

export const sampleCues: CaptionCue[] = [
  { start: 0, end: 2000, text: "Hello and welcome" },
  { start: 2000, end: 4500, text: "This caption was made by the e2e suite" },
  { start: 4500, end: 7000, text: "Thanks for watching" },
];

/** Submits a caption the same way the extension's editor does. Returns its id. */
export async function submitCaption(
  session: Session,
  caption: NewCaption,
): Promise<string> {
  const videoSource = caption.videoSource ?? 0;
  const result = await callFunction<{
    status: string;
    id?: string;
    captionId?: string;
  }>(
    "submitCaption",
    {
      caption: {
        videoId: caption.videoId,
        videoSource,
        loadedByUser: true,
        userLike: null,
        userDislike: null,
        languageCode: caption.language,
        translatedTitle: caption.translatedTitle,
        data: { tracks: [{ cues: caption.cues ?? sampleCues }] },
      },
      video: {
        id: caption.videoId,
        source: videoSource,
        name: caption.videoName,
        languageCode: caption.videoLanguage ?? "ja_JP",
      },
      hasAudioDescription: !!caption.hasAudioDescription,
      privacy: caption.unlisted ? 1 : 0,
    },
    session,
  );
  const id = result.captionId ?? result.id;
  if (!id)
    throw new Error(`submitCaption returned no id: ${JSON.stringify(result)}`);
  return id;
}

// ---------------------------------------------------------------------------
// Roles. The very first admin can only be made with the master key.
// ---------------------------------------------------------------------------
const ROLE_NAMES = ["admin", "reviewer", "reviewerManager", "superadmin"];

/** Makes sure the roles the server expects exist. Safe to call repeatedly. */
export async function ensureRoles() {
  const { results } = await parseRequest<{ results: { name: string }[] }>(
    "/roles",
    undefined,
    { masterKey: true, method: "GET" },
  );
  const existing = new Set(results.map((r) => r.name));
  for (const name of ROLE_NAMES) {
    if (existing.has(name)) continue;
    await parseRequest(
      "/roles",
      { name, ACL: { "*": { read: true } } },
      { masterKey: true },
    ).catch((error) => {
      // Another worker may have created it at the same time.
      if (!String(error).includes("already exists")) throw error;
    });
  }
}

async function addUserToRole(roleName: string, userId: string) {
  const { results } = await parseRequest<{ results: { objectId: string }[] }>(
    `/roles?where=${encodeURIComponent(JSON.stringify({ name: roleName }))}`,
    undefined,
    { masterKey: true, method: "GET" },
  );
  if (!results[0]) throw new Error(`Role ${roleName} not found`);
  await parseRequest(
    `/roles/${results[0].objectId}`,
    {
      users: {
        __op: "AddRelation",
        objects: [{ __type: "Pointer", className: "_User", objectId: userId }],
      },
    },
    { masterKey: true, method: "PUT" },
  );
}

/** Bootstrap an admin (master key, like the manual step in production). */
export async function makeAdmin(session: Session) {
  await ensureRoles();
  await addUserToRole("admin", session.userId);
}

/** Admin-only public APIs, used to set the scene for reviewer tests. */
export async function assignReviewer(admin: Session, target: Session) {
  await callFunction(
    "assignReviewerRole",
    { targetUserId: target.userId },
    admin,
  );
}

export async function verifyCaptioner(admin: Session, target: Session) {
  await callFunction(
    "verifyCaptioner",
    { targetUserId: target.userId, verified: true },
    admin,
  );
}

export async function likeCaption(session: Session, captionId: string) {
  await callFunction("likeCaption", { captionId }, session);
}

export async function loadCaption(captionId: string, session?: Session) {
  return callFunction<{ status: string; caption?: Record<string, unknown> }>(
    "loadCaption",
    { captionId },
    session,
  );
}
