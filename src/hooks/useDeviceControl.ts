import axios from "axios";
import {
  configure,
  DeviceInfoType,
  IgnitionSubPhase,
  NEW_API_URL,
  OLD_API_URL,
  OperationalPhase,
} from "edilkamin";
import {
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useTranslation } from "react-i18next";

import { useBluetooth } from "@/context/bluetooth";
import { ErrorContext } from "@/context/error";
import { useNetwork } from "@/context/network";
import { TokenContext } from "@/context/token";
import {
  readAutoMode,
  readFan1Speed,
  readPowerLevel,
  readPowerState,
  readTemperature,
  setAutoMode as setBtAutoMode,
  setFan1Speed as setBtFan1Speed,
  setPower as setBtPower,
  setPowerLevel as setBtPowerLevel,
  setTemperature as setBtTemperature,
} from "@/utils/bluetooth";
import { useTokenRefresh } from "@/utils/hooks";
import { isNativePlatform } from "@/utils/platform";

/**
 * Maps library phase values to i18n translation keys.
 * Uses lazy evaluation to ensure enums are available at runtime.
 */
const getPhaseTranslationKey = (
  info: DeviceInfoType | null,
): string | undefined => {
  const state = info?.status?.state;
  if (state?.operational_phase === undefined) return undefined;

  const { operational_phase, sub_operational_phase } = state;

  // Maps operational phase values to i18n translation keys
  const phaseKeys: Record<OperationalPhase, string> = {
    [OperationalPhase.OFF]: "phase.off",
    [OperationalPhase.IGNITION]: "phase.ignition",
    [OperationalPhase.ON]: "phase.on",
    [OperationalPhase.SHUTTING_DOWN]: "phase.shuttingDown",
    [OperationalPhase.COOLING]: "phase.cooling",
    [OperationalPhase.FINAL_CLEANING]: "phase.finalCleaning",
  };

  // Maps ignition sub-phase values to i18n translation keys
  const ignitionSubPhaseKeys: Record<IgnitionSubPhase, string> = {
    [IgnitionSubPhase.HOT_STOVE_CLEANING]: "phase.ignitionHotStoveCleaning",
    [IgnitionSubPhase.CLEANING_WITHOUT_CLEANER]:
      "phase.ignitionCleaningWithoutCleaner",
    [IgnitionSubPhase.CLEANING_WITH_CLEANER]:
      "phase.ignitionCleaningWithCleaner",
    [IgnitionSubPhase.PELLET_LOAD]: "phase.ignitionPelletLoad",
    [IgnitionSubPhase.LOADING_BREAK]: "phase.ignitionLoadingBreak",
    [IgnitionSubPhase.SMOKE_TEMP_CHECK]: "phase.ignitionSmokeCheck",
    [IgnitionSubPhase.THRESHOLD_CHECK]: "phase.ignitionThresholdCheck",
    [IgnitionSubPhase.WARMUP]: "phase.ignitionWarmup",
  };

  if (operational_phase === OperationalPhase.IGNITION) {
    return (
      ignitionSubPhaseKeys[sub_operational_phase as IgnitionSubPhase] ??
      "phase.ignition"
    );
  }

  return phaseKeys[operational_phase as OperationalPhase] ?? "phase.unknown";
};

type StatusWithTimestamp = DeviceInfoType["status"] & {
  timestamp?: unknown;
};

const getStatusTimestamp = (info: DeviceInfoType): number | undefined => {
  const timestamp = (info.status as StatusWithTimestamp).timestamp;
  return typeof timestamp === "number" && Number.isFinite(timestamp)
    ? timestamp
    : undefined;
};

const isValidAlarmCode = (code: unknown): code is number =>
  typeof code === "number" && Number.isInteger(code) && code >= 0;

export interface DeviceControlState {
  info: DeviceInfoType | null;
  alarmCode: number | undefined;
  alarmStatusUnavailable: boolean;
  powerState: boolean;
  temperature: number;
  powerLevel: number;
  isAuto: boolean;
  fan1Speed: number;
  fan2Speed: number;
  fan3Speed: number;
  loading: boolean;
  environmentTemperature: number | undefined;
  isPelletInReserve: boolean | undefined;
  pelletAutonomyTime: number | undefined;
  lastUpdated: Date | null;
  phaseKey: string | undefined;
}

export interface DeviceControlHandlers {
  onPowerChange: (value: number) => Promise<void>;
  onTemperatureChange: (newTemperature: number) => Promise<void>;
  onPowerLevelChange: (level: number) => Promise<void>;
  onAutoModeToggle: (enabled: boolean) => Promise<void>;
  onFanSpeedChange: (fanNumber: 1 | 2 | 3, speed: number) => Promise<void>;
  refreshDeviceInfo: () => Promise<void>;
}

export function useDeviceControl(
  mac: string | undefined,
): DeviceControlState & DeviceControlHandlers {
  const { t } = useTranslation("stove");
  const [info, setInfo] = useState<DeviceInfoType | null>(null);
  const [powerState, setPowerState] = useState(false);
  const [temperature, setTemperature] = useState<number>(0);
  const [powerLevel, setPowerLevelState] = useState<number>(1);
  const [isAuto, setIsAutoState] = useState<boolean>(false);
  const [fan1Speed, setFan1SpeedState] = useState<number>(0);
  const [fan2Speed, setFan2SpeedState] = useState<number>(0);
  const [fan3Speed, setFan3SpeedState] = useState<number>(0);
  const [loading, setLoading] = useState(true);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const { token } = useContext(TokenContext);
  const { addError } = useContext(ErrorContext);
  const { withRetry } = useTokenRefresh();
  const { connectionMode, bleDeviceId, isConnected } = useBluetooth();
  const { isOnline, reportOnline, reportOffline } = useNetwork();
  const isBleMode = connectionMode === "ble" && isConnected && !!bleDeviceId;

  const cloudSource = useMemo(
    () => (mac && token && !isBleMode ? { mac, connectionMode } : null),
    [mac, token, connectionMode, isBleMode],
  );
  type CloudSource = NonNullable<typeof cloudSource>;
  const [alarmReport, setAlarmReport] = useState<{
    source: CloudSource;
    code: number;
  }>();
  const cloudReads = useRef<{
    source: CloudSource;
    started: number;
    latestSnapshotRequest: number;
    latestSnapshotTimestamp: number | undefined;
    latestAlarmRequest: number;
  } | null>(null);

  // Invalidate in-flight reads when the current stove, session, or mode changes.
  useLayoutEffect(() => {
    if (!cloudSource) return;

    cloudReads.current = {
      source: cloudSource,
      started: 0,
      latestSnapshotRequest: 0,
      latestSnapshotTimestamp: undefined,
      latestAlarmRequest: 0,
    };
    return () => {
      cloudReads.current = null;
    };
  }, [cloudSource]);

  const baseUrl = isNativePlatform()
    ? process.env.NEXT_PUBLIC_USE_LEGACY_API === "true"
      ? OLD_API_URL
      : NEW_API_URL
    : "/api/proxy/";

  // Memoize the API functions to prevent infinite re-renders
  // baseUrl is derived from environment variables and won't change during component lifecycle
  const api = useMemo(() => configure(baseUrl), [baseUrl]);
  const {
    deviceInfo,
    setPower,
    setTargetTemperature,
    setPowerLevel,
    setAuto,
    setFanSpeed,
  } = api;

  const fetchDeviceInfo = useCallback(async () => {
    const reads = cloudReads.current;
    if (!cloudSource || !token || reads?.source !== cloudSource) return;

    const { mac, connectionMode } = cloudSource;
    const request = ++reads.started;
    try {
      const data = await withRetry(token, (t) => deviceInfo(t, mac));
      if (cloudReads.current !== reads) return;

      const statusTimestamp = getStatusTimestamp(data);
      if (
        statusTimestamp !== undefined &&
        reads.latestSnapshotTimestamp !== undefined &&
        statusTimestamp < reads.latestSnapshotTimestamp
      ) {
        reportOnline();
        return;
      }

      const code = data.status.state?.alarm_type;
      // An incomplete snapshot does not supersede an explicit alarm code.
      // A stale clear, however, must not hide a newer incomplete read.
      if (
        connectionMode === "cloud" &&
        request > reads.latestAlarmRequest &&
        isValidAlarmCode(code) &&
        (code > 0 || request > reads.latestSnapshotRequest)
      ) {
        reads.latestAlarmRequest = request;
        setAlarmReport({ source: cloudSource, code });
      }

      if (request <= reads.latestSnapshotRequest) return;

      if (!isValidAlarmCode(code)) {
        setAlarmReport((current) =>
          current?.source === cloudSource && current.code > 0
            ? current
            : undefined,
        );
      }

      setInfo(data);
      setPowerState(data.status.commands.power);
      setTemperature(data.nvm.user_parameters.enviroment_1_temperature);
      setPowerLevelState(data.nvm.user_parameters.manual_power);
      setIsAutoState(data.nvm.user_parameters.is_auto);
      setFan1SpeedState(data.nvm.user_parameters.fan_1_ventilation);
      setFan2SpeedState(data.nvm.user_parameters.fan_2_ventilation);
      setFan3SpeedState(data.nvm.user_parameters.fan_3_ventilation);
      reads.latestSnapshotRequest = request;
      if (statusTimestamp !== undefined) {
        reads.latestSnapshotTimestamp = statusTimestamp;
      }
      setLastUpdated(new Date());
      setLoading(false);
      // Successfully fetched - we're online
      reportOnline();
    } catch (error: unknown) {
      if (
        cloudReads.current !== reads ||
        request <= reads.latestSnapshotRequest
      ) {
        return;
      }

      setAlarmReport((current) =>
        current?.source === cloudSource && current.code > 0
          ? current
          : undefined,
      );
      console.error(error);
      setLoading(false);

      // Detect network errors (no response received)
      const isAxiosNetworkError =
        axios.isAxiosError(error) && !error.response && error.request;
      const isFetchError =
        error instanceof TypeError &&
        error.message.toLowerCase().includes("fetch");
      if (isAxiosNetworkError || isFetchError) {
        reportOffline();
      }

      if (axios.isAxiosError(error) && error?.response?.status === 404) {
        addError({
          title: t("errors.deviceNotFound"),
          body: t("errors.deviceNotFoundBody", { mac }),
        });
      } else if (
        axios.isAxiosError(error) &&
        error?.response?.data?.message !== undefined
      ) {
        addError({
          title: t("errors.couldntFetchInfo"),
          body: error.response.data.message,
        });
      } else if (error instanceof Error) {
        addError({
          title: t("errors.couldntFetchInfo"),
          body: error.message,
        });
      } else {
        addError({ body: t("errors.couldntFetchInfo") });
      }
    }
  }, [
    cloudSource,
    token,
    withRetry,
    deviceInfo,
    t,
    addError,
    reportOnline,
    reportOffline,
  ]);

  const fetchDeviceInfoBle = useCallback(async () => {
    if (!bleDeviceId || !isConnected) return;

    try {
      const [power, temp, level, fan, auto] = await Promise.all([
        readPowerState(bleDeviceId),
        readTemperature(bleDeviceId),
        readPowerLevel(bleDeviceId),
        readFan1Speed(bleDeviceId),
        readAutoMode(bleDeviceId),
      ]);

      setPowerState(power);
      setTemperature(temp);
      setPowerLevelState(level);
      setFan1SpeedState(fan);
      setIsAutoState(auto);
      setLastUpdated(new Date());
      setLoading(false);
    } catch (error) {
      console.error("BLE fetch error:", error);
      addError({
        title: t("errors.couldntFetchInfo"),
        body:
          error instanceof Error ? error.message : t("errors.couldntFetchInfo"),
      });
      setLoading(false);
    }
  }, [bleDeviceId, isConnected, t, addError]);

  useEffect(() => {
    if (!mac) return;

    const fetchFn = isBleMode ? fetchDeviceInfoBle : fetchDeviceInfo;
    const pollInterval = isBleMode ? 30 * 1000 : 10 * 1000; // 30s BLE, 10s Cloud

    if (isBleMode) {
      fetchFn();
    } else if (token && isOnline) {
      fetchFn();
    } else {
      // Skip polling if no token or offline
      return;
    }

    // Set up polling interval
    const intervalId = setInterval(() => {
      if (document.visibilityState === "visible") {
        // Skip cloud polling when offline
        if (!isBleMode && !isOnline) return;
        fetchFn();
      }
    }, pollInterval);

    // Handle visibility changes - refresh immediately when tab becomes visible
    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        fetchFn();
      }
    };
    document.addEventListener("visibilitychange", handleVisibilityChange);

    // Cleanup on unmount
    return () => {
      clearInterval(intervalId);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [mac, token, isBleMode, fetchDeviceInfo, fetchDeviceInfoBle, isOnline]);

  const refreshDeviceInfo = useCallback(async () => {
    if (isBleMode) {
      await fetchDeviceInfoBle();
    } else {
      await fetchDeviceInfo();
    }
  }, [isBleMode, fetchDeviceInfo, fetchDeviceInfoBle]);

  const onPowerChange = async (value: number) => {
    const previousState = powerState;
    setPowerState(Boolean(value));
    try {
      if (connectionMode === "ble" && bleDeviceId && isConnected) {
        await setBtPower(bleDeviceId, Boolean(value));
      } else {
        await withRetry(token!, (t) => setPower(t, mac!, value));
      }
    } catch (error) {
      console.error(error);
      addError({
        title: t("errors.powerUpdateFailed"),
        body: t("errors.powerUpdateBody"),
      });
      setPowerState(previousState);
    }
  };

  const onTemperatureChange = async (newTemperature: number) => {
    const previousTemperature = temperature;
    setTemperature(newTemperature);
    try {
      if (connectionMode === "ble" && bleDeviceId && isConnected) {
        await setBtTemperature(bleDeviceId, newTemperature);
      } else {
        await withRetry(token!, (t) =>
          setTargetTemperature(t, mac!, 1, newTemperature),
        );
      }
    } catch (error) {
      console.error(error);
      addError({
        title: t("errors.temperatureUpdateFailed"),
        body: t("errors.temperatureUpdateBody"),
      });
      setTemperature(previousTemperature);
    }
  };

  const onPowerLevelChange = async (level: number) => {
    const previousLevel = powerLevel;
    setPowerLevelState(level);
    try {
      if (connectionMode === "ble" && bleDeviceId && isConnected) {
        await setBtPowerLevel(bleDeviceId, level);
      } else {
        await withRetry(token!, (t) => setPowerLevel(t, mac!, level));
      }
    } catch (error) {
      console.error(error);
      addError({
        title: t("errors.powerLevelUpdateFailed"),
        body: t("errors.powerLevelUpdateBody"),
      });
      setPowerLevelState(previousLevel);
    }
  };

  const onAutoModeToggle = async (enabled: boolean) => {
    const previousAuto = isAuto;
    setIsAutoState(enabled);
    try {
      if (connectionMode === "ble" && bleDeviceId && isConnected) {
        await setBtAutoMode(bleDeviceId, enabled);
      } else {
        await withRetry(token!, (t) => setAuto(t, mac!, enabled));
      }
    } catch (error) {
      console.error(error);
      addError({
        title: t("errors.autoModeUpdateFailed"),
        body: t("errors.autoModeUpdateBody"),
      });
      setIsAutoState(previousAuto);
    }
  };

  const onFanSpeedChange = async (fanNumber: 1 | 2 | 3, speed: number) => {
    const setters = {
      1: setFan1SpeedState,
      2: setFan2SpeedState,
      3: setFan3SpeedState,
    };
    const previousSpeeds = { 1: fan1Speed, 2: fan2Speed, 3: fan3Speed };
    const previousSpeed = previousSpeeds[fanNumber];

    setters[fanNumber](speed);
    try {
      if (connectionMode === "ble" && bleDeviceId && isConnected) {
        // BLE only supports fan 1 control
        if (fanNumber === 1) {
          await setBtFan1Speed(bleDeviceId, speed);
        } else {
          throw new Error("BLE mode only supports fan 1 control");
        }
      } else {
        await withRetry(token!, (t) => setFanSpeed(t, mac!, fanNumber, speed));
      }
    } catch (error) {
      console.error(error);
      addError({
        title: t("errors.fanSpeedUpdateFailed"),
        body: t("errors.fanSpeedUpdateBody"),
      });
      setters[fanNumber](previousSpeed);
    }
  };

  const reportedAlarmCode =
    alarmReport?.source === cloudSource ? alarmReport.code : undefined;

  return {
    info,
    alarmCode: reportedAlarmCode === 0 ? undefined : reportedAlarmCode,
    alarmStatusUnavailable:
      cloudSource?.connectionMode === "cloud" &&
      !loading &&
      reportedAlarmCode === undefined,
    powerState,
    temperature,
    powerLevel,
    isAuto,
    fan1Speed,
    fan2Speed,
    fan3Speed,
    loading,
    environmentTemperature: info?.status.temperatures.enviroment,
    isPelletInReserve: info?.status.flags.is_pellet_in_reserve,
    pelletAutonomyTime: info?.status.pellet.autonomy_time,
    phaseKey: getPhaseTranslationKey(info),
    lastUpdated,
    onPowerChange,
    onTemperatureChange,
    onPowerLevelChange,
    onAutoModeToggle,
    onFanSpeedChange,
    refreshDeviceInfo,
  };
}
