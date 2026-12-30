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
const mockRouter = { push: vi.fn() };
vi.mock("next/router", () => ({
  useRouter: () => mockRouter,
}));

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

  describe("alarmCode", () => {
    const reportAlarm = (code: number) => ({
      ...mockDeviceData,
      status: {
        ...mockDeviceData.status,
        state: { ...mockDeviceData.status.state, alarm_type: code },
      },
    });

    it("keeps the last explicit alarm through missing data and rejects a late snapshot after it clears", async () => {
      const slowRead = Promise.withResolvers<typeof mockDeviceData>();
      const staleReport = reportAlarm(3);
      staleReport.status.commands = { power: false };
      const clearReport = reportAlarm(0);
      mockDeviceInfo
        .mockResolvedValueOnce(reportAlarm(3))
        .mockReturnValueOnce(slowRead.promise)
        .mockResolvedValueOnce(mockDeviceData)
        .mockResolvedValue(clearReport);
      const { result } = renderHook(() => useDeviceControl("ABC123456789"), {
        wrapper,
      });
      await waitFor(() => expect(result.current.alarmCode).toBe(3));

      act(() => {
        void result.current.refreshDeviceInfo();
      });
      await act(() => result.current.refreshDeviceInfo());
      expect(result.current.alarmCode).toBe(3);
      expect(result.current.alarmStatusUnavailable).toBe(false);

      await act(() => result.current.refreshDeviceInfo());
      expect(result.current.alarmCode).toBeUndefined();
      expect(result.current.alarmStatusUnavailable).toBe(false);
      await act(async () => slowRead.resolve(staleReport));
      expect(result.current.alarmCode).toBeUndefined();
      expect(result.current.info).toBe(clearReport);
      expect(result.current.powerState).toBe(true);
    });

    it("accepts an explicit alarm without replacing a newer snapshot that omitted the code", async () => {
      const slowRead = Promise.withResolvers<typeof mockDeviceData>();
      mockDeviceInfo
        .mockReturnValueOnce(slowRead.promise)
        .mockResolvedValue(mockDeviceData);
      const { result } = renderHook(() => useDeviceControl("ABC123456789"), {
        wrapper,
      });
      await waitFor(() => expect(mockDeviceInfo).toHaveBeenCalledTimes(1));
      await act(() => result.current.refreshDeviceInfo());
      expect(result.current.alarmStatusUnavailable).toBe(true);

      await act(async () => slowRead.resolve(reportAlarm(3)));
      expect(result.current.alarmCode).toBe(3);
      expect(result.current.alarmStatusUnavailable).toBe(false);
      expect(result.current.info).toBe(mockDeviceData);
    });

    it("reports unavailable when a later read is incomplete or fails after a clear", async () => {
      const consoleError = vi
        .spyOn(console, "error")
        .mockImplementation(() => {});
      mockDeviceInfo
        .mockResolvedValueOnce(reportAlarm(0))
        .mockResolvedValueOnce(mockDeviceData)
        .mockRejectedValueOnce(new Error("network error"))
        .mockResolvedValueOnce(reportAlarm(0));
      const { result } = renderHook(() => useDeviceControl("ABC123456789"), {
        wrapper,
      });
      await waitFor(() => expect(result.current.loading).toBe(false));
      expect(result.current.alarmStatusUnavailable).toBe(false);

      await act(() => result.current.refreshDeviceInfo());
      expect(result.current.alarmCode).toBeUndefined();
      expect(result.current.alarmStatusUnavailable).toBe(true);

      await act(() => result.current.refreshDeviceInfo());
      expect(result.current.alarmCode).toBeUndefined();
      expect(result.current.alarmStatusUnavailable).toBe(true);

      await act(() => result.current.refreshDeviceInfo());
      expect(result.current.alarmStatusUnavailable).toBe(false);
      consoleError.mockRestore();
    });

    it("does not let an older clear hide a newer incomplete read", async () => {
      const slowClear = Promise.withResolvers<typeof mockDeviceData>();
      mockDeviceInfo
        .mockReturnValueOnce(slowClear.promise)
        .mockResolvedValueOnce(mockDeviceData);
      const { result } = renderHook(() => useDeviceControl("ABC123456789"), {
        wrapper,
      });
      await waitFor(() => expect(mockDeviceInfo).toHaveBeenCalledTimes(1));
      await act(() => result.current.refreshDeviceInfo());
      expect(result.current.alarmStatusUnavailable).toBe(true);

      await act(async () => slowClear.resolve(reportAlarm(0)));
      expect(result.current.alarmCode).toBeUndefined();
      expect(result.current.alarmStatusUnavailable).toBe(true);
    });

    it("ignores a later request carrying an older device snapshot", async () => {
      const newerSnapshot = {
        ...reportAlarm(3),
        status: {
          ...reportAlarm(3).status,
          timestamp: 2_000,
        },
      };
      const olderSnapshot = {
        ...reportAlarm(0),
        status: {
          ...reportAlarm(0).status,
          commands: { power: false },
          timestamp: 1_000,
        },
      };
      mockDeviceInfo
        .mockResolvedValueOnce(newerSnapshot)
        .mockResolvedValueOnce(olderSnapshot);
      const { result } = renderHook(() => useDeviceControl("ABC123456789"), {
        wrapper,
      });
      await waitFor(() => expect(result.current.alarmCode).toBe(3));

      await act(() => result.current.refreshDeviceInfo());
      expect(result.current.alarmCode).toBe(3);
      expect(result.current.powerState).toBe(true);
      expect(result.current.info).toBe(newerSnapshot);
    });

    it("ignores an old stove's report and hides the Cloud alarm in Bluetooth mode", async () => {
      const oldStove = Promise.withResolvers<typeof mockDeviceData>();
      mockDeviceInfo
        .mockReturnValueOnce(oldStove.promise)
        .mockResolvedValue(reportAlarm(4));
      const { result, rerender } = renderHook(
        (mac: string) => ({
          device: useDeviceControl(mac),
          bluetooth: useBluetooth(),
        }),
        { wrapper, initialProps: "ABC123456789" },
      );
      await waitFor(() => expect(mockDeviceInfo).toHaveBeenCalledTimes(1));
      rerender("112233445566");
      await waitFor(() => expect(result.current.device.alarmCode).toBe(4));
      await act(async () => oldStove.resolve(reportAlarm(3)));
      expect(result.current.device.alarmCode).toBe(4);
      expect(result.current.device.info?.status.state.alarm_type).toBe(4);

      await act(async () => result.current.bluetooth.setConnectionMode("ble"));
      expect(result.current.device.alarmCode).toBeUndefined();
      expect(result.current.device.alarmStatusUnavailable).toBe(false);
    });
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

    it.each([undefined, { alarm_type: 0 }])(
      "should return undefined when the operating phase is missing from %j",
      async (state) => {
        mockDeviceInfo.mockResolvedValue({
          ...mockDeviceData,
          status: {
            ...mockDeviceData.status,
            state,
          },
        });

        const { result } = renderHook(() => useDeviceControl("ABC123456789"), {
          wrapper,
        });

        await waitFor(() => {
          expect(result.current.loading).toBe(false);
        });

        expect(result.current.phaseKey).toBeUndefined();
      },
    );
  });
});
