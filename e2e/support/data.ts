/** Unique, readable names so parallel tests never see each other's data. */
let counter = 0;
const run = Date.now().toString(36).slice(-5);

export function uniqueId(prefix = "e2e") {
  counter += 1;
  return `${prefix}-${run}-${process.env.TEST_WORKER_INDEX ?? 0}-${counter}`;
}

/** An email address for a brand new Google account in the auth emulator. */
export function newEmail(prefix = "user") {
  return `${uniqueId(prefix)}@example.com`;
}

/** Display names must be short and simple. */
export function newName(prefix = "Cap") {
  counter += 1;
  return `${prefix}${run}${process.env.TEST_WORKER_INDEX ?? 0}${counter}`.slice(
    0,
    20,
  );
}

/** A YouTube-style 11 character video id. */
export function newVideoId() {
  counter += 1;
  return `${run}${process.env.TEST_WORKER_INDEX ?? 0}${counter}`
    .padEnd(11, "x")
    .slice(0, 11);
}
