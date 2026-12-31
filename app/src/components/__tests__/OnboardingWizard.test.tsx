import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  OnboardingWizard,
  type OnboardingWizardProps,
} from "../OnboardingWizard";

const asyncNoop = async () => {};
const noop = () => {};

function buildProps(
  overrides?: Partial<OnboardingWizardProps>
): OnboardingWizardProps {
  return {
    open: true,
    appVersion: "7.3.8",
    dark: true,
    isWindows: true,
    bridgeStatus: null,
    bridgeBusy: false,
    installingBepInEx: false,
    bepinexProgress: null,
    bridgeErrorMessage: null,
    fmProcessRunning: false,
    launchingGame: false,
    isConnected: false,
    isReady: false,
    status: null,
    onRefreshGameDetection: asyncNoop,
    onPickGameFolder: asyncNoop,
    onInstallBepInEx: asyncNoop,
    onSyncBridgeNow: asyncNoop,
    onSaveAndCloseGame: asyncNoop,
    onToggleBepInExConsole: asyncNoop,
    onLaunchGame: noop,
    onComplete: noop,
    ...overrides,
  };
}

describe("OnboardingWizard", () => {
  it("renders nothing when closed", () => {
    const html = renderToStaticMarkup(
      <OnboardingWizard {...buildProps({ open: false })} />
    );
    expect(html).toBe("");
  });

  it("renders welcome hero and 3-step onboarding entry when open", () => {
    const html = renderToStaticMarkup(<OnboardingWizard {...buildProps()} />);
    expect(html).toContain("Chào mừng đến với FM27 Studio");
    expect(html).toContain("v7.3.8");
    expect(html).toContain("Bắt đầu thiết lập");
    expect(html).toContain("Bỏ qua, vào thẳng app");
    expect(html).toContain("Genie Scout");
    expect(html).toContain("Auto-Sim");
  });
});
