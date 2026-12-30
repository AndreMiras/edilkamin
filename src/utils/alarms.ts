import { AlarmCode, AlarmDescriptions, DeviceInfoType } from "edilkamin";
import type { TFunction } from "i18next";

export interface AlarmReading {
  code: number;
  expiresAt: number;
}

export const expiredAlarm = (previous?: AlarmReading) =>
  previous && { ...previous, expiresAt: 0 };

// Keep the last known fault until a fresh report explicitly clears it.
// The Cloud timestamp is in milliseconds and is absent on some responses.
export const readAlarm = (
  status: DeviceInfoType["status"] & { timestamp?: number },
  receivedAt: number,
  previous?: AlarmReading,
): AlarmReading | undefined => {
  const code = status.state?.alarm_type;
  if (!Number.isInteger(code)) return expiredAlarm(previous);

  const reportedAt = Math.min(status.timestamp ?? receivedAt, receivedAt);
  const expiresAt = reportedAt + 30_000; // Three missed Cloud polls
  if (expiresAt <= receivedAt) {
    return expiredAlarm(previous ?? { code, expiresAt });
  }
  return { code, expiresAt };
};

export const getAlarmDescription = (code: number, t: TFunction<"stove">) =>
  t(`alarmHistory.alarms.${code}`, {
    defaultValue:
      AlarmDescriptions[code as AlarmCode] ?? t("alarmHistory.unknown"),
  });
