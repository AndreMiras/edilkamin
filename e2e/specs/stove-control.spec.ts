import { expect, test } from "@playwright/test";

import { setupApiMocks } from "../mocks/api-handlers";
import { StovePage } from "../pages/stove.page";

test.describe("Stove Control Page", () => {
  test.beforeEach(async ({ page }) => {
    const stovePage = new StovePage(page);
    await stovePage.setupAuth();
  });

  test("displays thermostat with target temperature", async ({ page }) => {
    await setupApiMocks(page, {
      deviceInfo: { power: true, temperature: 22 },
    });

    const stovePage = new StovePage(page);
    await stovePage.gotoStove();
    await stovePage.waitForThermostat();

    // Should display the target temperature
    await stovePage.expectTemperature(22);
  });

  test("shows power button", async ({ page }) => {
    await setupApiMocks(page, {
      deviceInfo: { power: true, temperature: 20 },
    });

    const stovePage = new StovePage(page);
    await stovePage.gotoStove();
    await stovePage.waitForThermostat();

    await expect(stovePage.powerButton).toBeVisible();
  });

  test("shows temperature adjustment buttons", async ({ page }) => {
    await setupApiMocks(page, {
      deviceInfo: { power: true, temperature: 21 },
    });

    const stovePage = new StovePage(page);
    await stovePage.gotoStove();
    await stovePage.waitForThermostat();

    await expect(stovePage.increaseButton).toBeVisible();
    await expect(stovePage.decreaseButton).toBeVisible();
  });

  test("clicking power button sends command", async ({ page }) => {
    await setupApiMocks(page, {
      deviceInfo: { power: true, temperature: 22 },
    });

    const stovePage = new StovePage(page);
    await stovePage.gotoStove();
    await stovePage.waitForThermostat();

    // Set up request listener before clicking
    // The edilkamin library uses PUT for mqtt/command endpoint
    const requestPromise = page.waitForRequest(
      (request) =>
        request.url().includes("/api/proxy/") && request.method() === "PUT",
    );

    await stovePage.togglePower();

    // Should have made a PUT request
    const request = await requestPromise;
    expect(request.method()).toBe("PUT");
  });

  test("displays stove in powered off state", async ({ page }) => {
    await setupApiMocks(page, {
      deviceInfo: { power: false, temperature: 18 },
    });

    const stovePage = new StovePage(page);
    await stovePage.gotoStove();
    await stovePage.waitForThermostat();

    // Temperature should still be visible
    await stovePage.expectTemperature(18);
  });

  test("handles API loading state", async ({ page }) => {
    // Add delay to see loading state
    await setupApiMocks(page, {
      deviceInfo: { power: true, temperature: 22 },
      delay: 500,
    });

    const stovePage = new StovePage(page);
    await stovePage.gotoStove();

    // Eventually thermostat should appear
    await stovePage.waitForThermostat();
    await stovePage.expectTemperature(22);
  });

  test("displays pellet warning when reserve is low", async ({ page }) => {
    await setupApiMocks(page, {
      deviceInfo: {
        power: true,
        temperature: 22,
        pelletInReserve: true,
        autonomyMinutes: 30,
      },
    });

    const stovePage = new StovePage(page);
    await stovePage.gotoStove();
    await stovePage.waitForThermostat();

    // Pellet warning should be visible
    await expect(stovePage.pelletWarning).toBeVisible();
  });

  test("opens alarm history from the dashboard and refreshes without starting the stove", async ({
    page,
  }) => {
    const deviceInfo = {
      power: false,
      state: { operational_phase: 0, stove_state: 7, alarm_type: 3 },
      alarms: [{ type: 3, timestamp: 1704067200 }],
    };
    await setupApiMocks(page, { deviceInfo });
    const commands: string[] = [];
    page.on("request", (request) => {
      if (request.method() === "PUT") commands.push(request.url());
    });

    await page.goto("/");
    const alarm = page.getByRole("alert").filter({ hasText: "Off · Alarm 3" });
    await expect(alarm).toContainText("Flame went out");
    const stovePage = new StovePage(page);
    await expect(stovePage.powerButton).toHaveCount(0);
    await page.getByRole("link", { name: "View history" }).click();
    await expect(page.getByText("Code: 3")).toBeVisible();
    await expect(alarm).toBeVisible();

    deviceInfo.state.alarm_type = 0;
    await page.getByRole("button", { name: "Refresh" }).click();
    await expect(alarm).toHaveCount(0);
    await expect(stovePage.powerButton).toBeEnabled();
    await expect(page.getByText("Code: 3")).toBeVisible();
    expect(commands).toHaveLength(0);
  });
});

test.describe("Stove Control - Error Handling", () => {
  test.beforeEach(async ({ page }) => {
    const stovePage = new StovePage(page);
    await stovePage.setupAuth();
  });

  test("handles 401 unauthorized error", async ({ page }) => {
    await setupApiMocks(page, { unauthorized: true });

    const stovePage = new StovePage(page);
    await stovePage.gotoStove();

    // Should display an error message from the API response
    await expect(page.getByText(/unauthorized/i)).toBeVisible();
  });

  test("checks reported power after a timeout without inventing a stove alarm", async ({
    page,
  }) => {
    await setupApiMocks(page, {
      deviceInfo: { power: false },
      failOperations: ["power"],
      failureStatus: 504,
    });
    const stovePage = new StovePage(page);
    await stovePage.gotoStove();
    await expect(stovePage.powerButton).toBeEnabled();
    const refresh = page.waitForRequest(/\/device\/[^/]+\/info$/);
    await stovePage.togglePower();
    await refresh;
    await expect(page.getByText("Power change not confirmed")).toBeVisible();
    await expect(page.getByText(/Alarm \d+/)).toHaveCount(0);
    await expect(stovePage.powerButton).toHaveText("OFF");
  });
});
