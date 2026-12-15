import { routeNames } from "@/web/feature/route-types";
import Router from "next/router";
import { call } from "redux-saga/effects";
import { describe, expect, it, vi } from "vitest";
import { setCaptionerPrivateData } from "../captioner/actions";
import { webLoginSuccess } from "./actions";

vi.mock("next/router", () => ({
  default: { push: vi.fn() },
}));

// Imported after the mocks so that they apply
import { webLoginSuccessSaga } from "./sagas";

const runUntilNavigation = (
  captioner: Record<string, unknown> | undefined,
  isNewUser: boolean,
) => {
  const saga = webLoginSuccessSaga(
    webLoginSuccess({
      userData: { id: "user-1", isNewUser } as never,
      withCaptions: false,
    }),
  );
  saga.next(); // set user data and logged-in state
  saga.next(); // request the captioner's private data
  const take = saga.next().value as { payload: { pattern: unknown } };
  expect(take.payload.pattern).toBe(setCaptionerPrivateData.type);
  saga.next(); // select the captioner
  return saga.next({ captioner } as never);
};

describe("webLoginSuccessSaga", () => {
  it("opens the profile form with Next's router after a first sign-in", () => {
    const result = runUntilNavigation(
      { userId: "user-1", name: undefined },
      true,
    );
    expect(result.value).toEqual(
      call([Router, "push"], routeNames.profile.new),
    );
  });

  it("stays on the current page for a captioner who has a profile", () => {
    const result = runUntilNavigation(
      { userId: "user-1", name: "Nyan" },
      false,
    );
    expect(result.done).toBe(true);
  });
});
