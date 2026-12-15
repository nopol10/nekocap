import { CaptionerFields } from "@/common/feature/captioner/types";
import { render, screen } from "@testing-library/react";
import React from "react";
import { describe, expect, it, vi } from "vitest";

vi.mock("next-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

vi.mock("@/hooks", () => ({
  useSSRMediaQuery: () => true,
}));

// Imported after the mocks so that they apply
import { ProfileSidebar } from "./profile-sidebar";

const noop = () => {
  /**/
};

const renderSidebar = (captioner: Partial<CaptionerFields>) =>
  render(
    <ProfileSidebar
      captioner={captioner as CaptionerFields}
      isLoading={false}
      isEditing={false}
      onAssignReviewerManager={noop}
      onAssignReviewer={noop}
      onVerifyCaptioner={noop}
      onBanCaptioner={noop}
    />,
  );

describe("ProfileSidebar", () => {
  it("renders for a user who has no profile yet", () => {
    renderSidebar({ userId: "user-1" });
    expect(screen.queryByText("profile.proficientLanguages")).toBeNull();
  });

  it("lists the captioner's languages", () => {
    renderSidebar({ userId: "user-1", name: "Nyan", languageCodes: ["en"] });
    expect(screen.getByText("profile.proficientLanguages")).toBeTruthy();
    expect(screen.getByText("English")).toBeTruthy();
  });
});
