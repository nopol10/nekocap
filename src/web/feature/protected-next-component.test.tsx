import { render, screen } from "@testing-library/react";
import Router from "next/router";
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AutoLoginContext } from "./common/contexts/auto-login-context";

const state = {
  isLoggedIn: true,
  isLoggingIn: false,
  captioner: {} as { captioner?: { name?: string } },
  pathname: "/dashboard",
};

vi.mock("next/router", () => ({
  default: { push: vi.fn() },
  useRouter: () => ({ pathname: state.pathname }),
}));

vi.mock("react-redux", () => ({
  useSelector: (selector: () => unknown) => selector(),
}));

vi.mock("@/common/feature/login/selectors", () => ({
  isLoggedInSelector: () => state.isLoggedIn,
}));

vi.mock("@/common/feature/captioner/selectors", () => ({
  captionerSelector: () => state.captioner,
}));

vi.mock("@/common/feature/login/actions", () => ({
  webAutoLogin: { isLoading: () => () => state.isLoggingIn },
}));

vi.mock("./common/contexts/auto-login-context", async () => {
  const { createContext } = await import("react");
  return { AutoLoginContext: createContext(false) };
});

// Imported after the mocks so that they apply
import ProtectedNextComponent from "./protected-next-component";

const renderProtected = () =>
  render(
    <AutoLoginContext.Provider value={true}>
      <ProtectedNextComponent>
        <div data-testid="protected-page" />
      </ProtectedNextComponent>
    </AutoLoginContext.Provider>,
  );

describe("ProtectedNextComponent", () => {
  beforeEach(() => {
    state.isLoggedIn = true;
    state.isLoggingIn = false;
    state.captioner = {};
    state.pathname = "/dashboard";
  });

  afterEach(() => {
    vi.mocked(Router.push).mockClear();
  });

  it("shows the page to a captioner with a profile", () => {
    state.captioner = { captioner: { name: "Nyan" } };
    renderProtected();
    expect(screen.getByTestId("protected-page")).toBeTruthy();
    expect(Router.push).not.toHaveBeenCalled();
  });

  it("sends a user without a profile to the profile form without rendering the page", () => {
    state.captioner = { captioner: {} };
    renderProtected();
    expect(screen.queryByTestId("protected-page")).toBeNull();
    expect(Router.push).toHaveBeenCalledWith("/new-capper");
  });

  it("shows the profile form itself to a user without a profile", () => {
    state.captioner = { captioner: {} };
    state.pathname = "/new-capper";
    renderProtected();
    expect(screen.getByTestId("protected-page")).toBeTruthy();
    expect(Router.push).not.toHaveBeenCalled();
  });

  it("sends a signed-out visitor to the home page", () => {
    state.isLoggedIn = false;
    renderProtected();
    expect(screen.queryByTestId("protected-page")).toBeNull();
    expect(Router.push).toHaveBeenCalledWith("/");
  });
});
