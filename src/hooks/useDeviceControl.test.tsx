import { renderHook, waitFor } from "@testing-library/react";
import {
  configure,
  getSession,
  IgnitionSubPhase,
  OperationalPhase,
} from "edilkamin";
import { act, ReactNode } from "react";
import { I18nextProvider } from "react-i18next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { BluetoothProvider, useBluetooth } from "../context/bluetooth";
import { ErrorContextProvider } from "../context/error";
import { TokenContextProvider } from "../context/token";
import i18n from "../i18n";
import { useDeviceControl } from "./useDeviceControl";

// Mock next/router
vi.mock("next/router", () => {
  const router = { push: vi.fn() };
  return { useRouter: () => router };
});

// Mock edilkamin library with required constants and enums
vi.mock("edilkamin", () => ({
  configure: vi.fn(),
  getSession: vi.fn(),
  NEW_API_URL: "https://api.edilkamin.com/",
  OLD_API_URL:
    "https://fxtj7xkgc6.execute-api.eu-central-1.amazonaws.com/prod/",
  OperationalPhase: {
    OFF: 0,
    IGNITION: 1,
    ON: 2,
    SHUTTING_DOWN: 3,
    COOLING: 4,
    FINAL_CLEANING: 5,
  },
  IgnitionSubPhase: {
    HOT_STOVE_CLEANING: 0,
    CLEANING_WITHOUT_CLEANER: 1,
    CLEANING_WITH_CLEANER: 2,
    PELLET_LOAD: 3,
    LOADING_BREAK: 4,
    SMOKE_TEMP_CHECK: 5,
    THRESHOLD_CHECK: 6,
    WARMUP: 7,
  },
}));

// Mock platform utility
vi.mock("../utils/platform", () => ({
  isNativePlatform: () => false,
}));

// Mock bluetooth utilities
vi.mock("../utils/bluetooth", () => ({
  isBluetoothSupported: () => false,
  connectToDevice: vi.fn(),
  disconnectFromDevice: vi.fn(),
  readPowerState: vi.fn(),
  readTemperature: vi.fn(),
  readPowerLevel: vi.fn(),
  readFan1Speed: vi.fn(),
  readAutoMode: vi.fn(),
  setPower: vi.fn(),
  setTemperature: vi.fn(),
  setPowerLevel: vi.fn(),
  setFan1Speed: vi.fn(),
}));

const mockDeviceInfo = vi.fn();
const mockSetPower = vi.fn();
const mockSetTargetTemperature = vi.fn();
const mockSetPowerLevel = vi.fn();
const mockSetAuto = vi.fn();
const mockSetFanSpeed = vi.fn();

vi.mocked(configure).mockReturnValue({
  deviceInfo: mockDeviceInfo,
  setPower: mockSetPower,
  setTargetTemperature: mockSetTargetTemperature,
  setPowerLevel: mockSetPowerLevel,
  setAuto: mockSetAuto,
  setFanSpeed: mockSetFanSpeed,
  signIn: vi.fn(),
  getSession: vi.fn(),
} as unknown as ReturnType<typeof configure>);

const mockDeviceData = {
  status: {
    commands: { power: true },
    temperatures: { enviroment: 22.5 },
    flags: { is_pellet_in_reserve: false },
    pellet: { autonomy_time: 24 },
    state: {
      operational_phase: OperationalPhase.ON,
      sub_operational_phase: IgnitionSubPhase.HOT_STOVE_CLEANING,
    },
  },
  nvm: {
    user_parameters: {
      enviroment_1_temperature: 21,
      manual_power: 3,
      is_auto: true,
      fan_1_ventilation: 2,
      fan_2_ventilation: 1,
      fan_3_ventilation: 0,
    },
  },
};

const offWithAlarm = {
  ...mockDeviceData,
  status: {
    ...mockDeviceData.status,
    commands: { power: false },
    state: { operational_phase: 0, stove_state: 7, alarm_type: 3 },
  },
};

describe("useDeviceControl", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.setItem("edilkamin-token", "test-token");
    // Mock getSession to return the token (required by TokenContextProvider)
    vi.mocked(getSession).mockResolvedValue("test-token");
    // Set document visibility to visible by default
    Object.defineProperty(document, "visibilityState", {
      writable: true,
      configurable: true,
      value: "visible",
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
    localStorage.clear();
  });

  const wrapper = ({ children }: { children: ReactNode }) => (
    <I18nextProvider i18n={i18n}>
      <TokenContextProvider>
        <BluetoothProvider>
          <ErrorContextProvider>{children}</ErrorContextProvider>
        </BluetoothProvider>
      </TokenContextProvider>
    </I18nextProvider>
  );

  describe("initial fetch", () => {
    it("should fetch device info on mount", async () => {
      mockDeviceInfo.mockResolvedValue(mockDeviceData);

      const { result } = renderHook(() => useDeviceControl("ABC123456789"), {
        wrapper,
      });

      await waitFor(() => {
        expect(mockDeviceInfo).toHaveBeenCalledWith(
          "test-token",
          "ABC123456789",
        );
        expect(result.current.loading).toBe(false);
      });
    });

    it("should set lastUpdated timestamp after successful fetch", async () => {
      mockDeviceInfo.mockResolvedValue(mockDeviceData);

      const { result } = renderHook(() => useDeviceControl("ABC123456789"), {
        wrapper,
      });

      await waitFor(() => {
        expect(result.current.lastUpdated).toBeInstanceOf(Date);
        expect(result.current.lastUpdated).not.toBeNull();
      });
    });

    it("should not fetch when mac is missing", async () => {
      mockDeviceInfo.mockResolvedValue(mockDeviceData);

      renderHook(() => useDeviceControl(undefined), { wrapper });

      // Wait a short time to ensure no fetch is triggered
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 100));
      });

      expect(mockDeviceInfo).not.toHaveBeenCalled();
    });

    it("should not fetch when token is missing", async () => {
      localStorage.removeItem("edilkamin-token");
      vi.mocked(getSession).mockResolvedValue(null as unknown as string);
      mockDeviceInfo.mockResolvedValue(mockDeviceData);

      renderHook(() => useDeviceControl("ABC123456789"), { wrapper });

      // Wait a short time to ensure no fetch is triggered
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 100));
      });

      expect(mockDeviceInfo).not.toHaveBeenCalled();
    });

    it("should return null lastUpdated initially", async () => {
      mockDeviceInfo.mockImplementation(() => new Promise(() => {})); // Never resolves

      const { result } = renderHook(() => useDeviceControl("ABC123456789"), {
        wrapper,
      });

      // Wait for context providers to settle
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 50));
      });

      expect(result.current.lastUpdated).toBeNull();
    });
  });

  describe("refreshDeviceInfo", () => {
    it("should expose refreshDeviceInfo function", async () => {
      mockDeviceInfo.mockResolvedValue(mockDeviceData);

      const { result } = renderHook(() => useDeviceControl("ABC123456789"), {
        wrapper,
      });

      await waitFor(() => {
        expect(result.current.loading).toBe(false);
      });

      expect(typeof result.current.refreshDeviceInfo).toBe("function");
    });
  });

  describe("active alarms", () => {
    it("requires a fresh clear code after a missing or stale report", async () => {
      const clear = { ...offWithAlarm.status.state, alarm_type: 0 };
      mockDeviceInfo
        .mockResolvedValueOnce(offWithAlarm)
        .mockResolvedValueOnce(mockDeviceData)
        .mockResolvedValueOnce({
          ...offWithAlarm,
          status: {
            ...offWithAlarm.status,
            state: clear,
            timestamp: Date.now() - 60_000,
          },
        })
        .mockResolvedValue({
          ...offWithAlarm,
          status: { ...offWithAlarm.status, state: clear },
        });
      const { result } = renderHook(() => useDeviceControl("ABC123456789"), {
        wrapper,
      });
      await waitFor(() =>
        expect(result.current.alarm).toEqual({ code: 3, stale: false }),
      );

      await act(() => result.current.onPowerChange(1));
      expect(mockSetPower).not.toHaveBeenCalled();
      await act(() => result.current.refreshDeviceInfo());
      expect(result.current.alarm).toEqual({ code: 3, stale: true });
      await act(() => result.current.refreshDeviceInfo());
      expect(result.current.alarm).toEqual({ code: 3, stale: true });
      await act(() => result.current.refreshDeviceInfo());
      expect(result.current.alarm).toBeUndefined();
      expect(result.current.alarmUnavailable).toBe(false);
    });

    it("labels the last alarm as stale after polling stops", async () => {
      vi.useFakeTimers();
      Object.defineProperty(document, "visibilityState", { value: "hidden" });
      mockDeviceInfo.mockResolvedValue(offWithAlarm);
      const { result } = renderHook(() => useDeviceControl("ABC123456789"), {
        wrapper,
      });
      await act(() => vi.advanceTimersByTimeAsync(0));
      expect(result.current.alarm).toEqual({ code: 3, stale: false });

      await act(() => vi.advanceTimersByTimeAsync(31_000));
      expect(result.current.alarm).toEqual({ code: 3, stale: true });
    });

    it("does not present an outstanding Cloud read as a Bluetooth alarm", async () => {
      const pending = Promise.withResolvers<typeof offWithAlarm>();
      mockDeviceInfo
        .mockResolvedValueOnce(offWithAlarm)
        .mockReturnValue(pending.promise);
      const { result } = renderHook(
        () => ({
          device: useDeviceControl("ABC123456789"),
          bluetooth: useBluetooth(),
        }),
        { wrapper },
      );
      await waitFor(() => expect(result.current.device.alarm?.code).toBe(3));
      act(() => result.current.bluetooth.setBleDeviceId("test-ble"));
      await act(async () => {
        result.current.bluetooth.setConnectionMode("ble");
        await result.current.bluetooth.connect();
      });
      await act(async () => pending.resolve(offWithAlarm));
      expect(result.current.device.alarm).toBeUndefined();
      expect(result.current.device.phaseKey).toBeUndefined();
    });
  });

  it("keeps a newer power report when a slow command times out and refreshes without retrying", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const command = Promise.withResolvers<void>();
    const refresh = Promise.withResolvers<typeof mockDeviceData>();
    mockSetPower.mockReturnValueOnce(command.promise);
    mockDeviceInfo
      .mockResolvedValueOnce({
        ...mockDeviceData,
        status: { ...mockDeviceData.status, commands: { power: false } },
      })
      .mockResolvedValueOnce(mockDeviceData)
      .mockReturnValue(refresh.promise);
    const { result } = renderHook(() => useDeviceControl("ABC123456789"), {
      wrapper,
    });
    await waitFor(() => expect(result.current.loading).toBe(false));
    let update: Promise<void>;
    act(() => {
      update = result.current.onPowerChange(1);
    });
    await act(() => result.current.refreshDeviceInfo());
    await act(() => result.current.onPowerChange(1));
    await act(async () =>
      command.reject(new Error("HTTP 504: Gateway Timeout")),
    );
    expect(mockDeviceInfo).toHaveBeenCalledTimes(3);
    expect(result.current.powerState).toBe(true);
    await act(async () => {
      refresh.resolve(mockDeviceData);
      await update;
    });
    expect(result.current.powerPending).toBe(false);
    expect(mockSetPower).toHaveBeenCalledTimes(1);
  });

  describe("event listeners and cleanup", () => {
    it("should add visibility change event listener on mount", async () => {
      const addEventListenerSpy = vi.spyOn(document, "addEventListener");
      mockDeviceInfo.mockResolvedValue(mockDeviceData);

      const { unmount } = renderHook(() => useDeviceControl("ABC123456789"), {
        wrapper,
      });

      await waitFor(() => {
        expect(mockDeviceInfo).toHaveBeenCalled();
      });

      expect(addEventListenerSpy).toHaveBeenCalledWith(
        "visibilitychange",
        expect.any(Function),
      );

      // Clean up to prevent interference with other tests
      unmount();
    });

    it("should clean up interval and event listener on unmount", async () => {
      const clearIntervalSpy = vi.spyOn(global, "clearInterval");
      const removeEventListenerSpy = vi.spyOn(document, "removeEventListener");
      mockDeviceInfo.mockResolvedValue(mockDeviceData);

      const { unmount } = renderHook(() => useDeviceControl("ABC123456789"), {
        wrapper,
      });

      await waitFor(() => {
        expect(mockDeviceInfo).toHaveBeenCalled();
      });

      // Unmount should trigger cleanup
      unmount();

      expect(clearIntervalSpy).toHaveBeenCalled();
      expect(removeEventListenerSpy).toHaveBeenCalledWith(
        "visibilitychange",
        expect.any(Function),
      );
    });
  });

  describe("phaseKey", () => {
    it("should return phase.on when operational_phase is ON", async () => {
      mockDeviceInfo.mockResolvedValue({
        ...mockDeviceData,
        status: {
          ...mockDeviceData.status,
          state: {
            operational_phase: OperationalPhase.ON,
            sub_operational_phase: IgnitionSubPhase.HOT_STOVE_CLEANING,
          },
        },
      });

      const { result } = renderHook(() => useDeviceControl("ABC123456789"), {
        wrapper,
      });

      await waitFor(() => {
        expect(result.current.loading).toBe(false);
      });

      expect(result.current.phaseKey).toBe("phase.on");
    });

    it("should return phase.off when operational_phase is OFF", async () => {
      mockDeviceInfo.mockResolvedValue({
        ...mockDeviceData,
        status: {
          ...mockDeviceData.status,
          state: {
            operational_phase: OperationalPhase.OFF,
            sub_operational_phase: IgnitionSubPhase.HOT_STOVE_CLEANING,
          },
        },
      });

      const { result } = renderHook(() => useDeviceControl("ABC123456789"), {
        wrapper,
      });

      await waitFor(() => {
        expect(result.current.loading).toBe(false);
      });

      expect(result.current.phaseKey).toBe("phase.off");
    });

    it("should return ignition sub-phase key when operational_phase is IGNITION", async () => {
      mockDeviceInfo.mockResolvedValue({
        ...mockDeviceData,
        status: {
          ...mockDeviceData.status,
          state: {
            operational_phase: OperationalPhase.IGNITION,
            sub_operational_phase: IgnitionSubPhase.PELLET_LOAD,
          },
        },
      });

      const { result } = renderHook(() => useDeviceControl("ABC123456789"), {
        wrapper,
      });

      await waitFor(() => {
        expect(result.current.loading).toBe(false);
      });

      expect(result.current.phaseKey).toBe("phase.ignitionPelletLoad");
    });

    it("should return phase.shuttingDown when operational_phase is SHUTTING_DOWN", async () => {
      mockDeviceInfo.mockResolvedValue({
        ...mockDeviceData,
        status: {
          ...mockDeviceData.status,
          state: {
            operational_phase: OperationalPhase.SHUTTING_DOWN,
            sub_operational_phase: IgnitionSubPhase.HOT_STOVE_CLEANING,
          },
        },
      });

      const { result } = renderHook(() => useDeviceControl("ABC123456789"), {
        wrapper,
      });

      await waitFor(() => {
        expect(result.current.loading).toBe(false);
      });

      expect(result.current.phaseKey).toBe("phase.shuttingDown");
    });

    it("should return phase.cooling when operational_phase is COOLING", async () => {
      mockDeviceInfo.mockResolvedValue({
        ...mockDeviceData,
        status: {
          ...mockDeviceData.status,
          state: {
            operational_phase: OperationalPhase.COOLING,
            sub_operational_phase: IgnitionSubPhase.HOT_STOVE_CLEANING,
          },
        },
      });

      const { result } = renderHook(() => useDeviceControl("ABC123456789"), {
        wrapper,
      });

      await waitFor(() => {
        expect(result.current.loading).toBe(false);
      });

      expect(result.current.phaseKey).toBe("phase.cooling");
    });

    it("should return phase.finalCleaning when operational_phase is FINAL_CLEANING", async () => {
      mockDeviceInfo.mockResolvedValue({
        ...mockDeviceData,
        status: {
          ...mockDeviceData.status,
          state: {
            operational_phase: OperationalPhase.FINAL_CLEANING,
            sub_operational_phase: IgnitionSubPhase.HOT_STOVE_CLEANING,
          },
        },
      });

      const { result } = renderHook(() => useDeviceControl("ABC123456789"), {
        wrapper,
      });

      await waitFor(() => {
        expect(result.current.loading).toBe(false);
      });

      expect(result.current.phaseKey).toBe("phase.finalCleaning");
    });

    it("should return undefined when state is not available", async () => {
      mockDeviceInfo.mockResolvedValue({
        ...mockDeviceData,
        status: {
          ...mockDeviceData.status,
          state: undefined,
        },
      });

      const { result } = renderHook(() => useDeviceControl("ABC123456789"), {
        wrapper,
      });

      await waitFor(() => {
        expect(result.current.loading).toBe(false);
      });

      expect(result.current.phaseKey).toBeUndefined();
      expect(result.current.alarmUnavailable).toBe(true);
      expect(result.current.alarm).toBeUndefined();
    });
  });
});
