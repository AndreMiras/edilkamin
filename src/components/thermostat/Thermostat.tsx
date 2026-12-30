import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { AlarmCode } from "edilkamin";
import { ReactNode } from "react";
import { useTranslation } from "react-i18next";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";

import { COLORS } from "../../utils/colors";
import PelletWarning from "../PelletWarning";
import PowerLevelControl from "../PowerLevelControl";
import { MAX_TEMP, MIN_TEMP, TEMP_STEP } from "./constants";

interface ThermostatProps {
  alarmCode?: number;
  alarmStatusUnavailable?: boolean;
  temperature: number;
  environmentTemperature?: number;
  powerState: boolean;
  loading: boolean;
  onTemperatureChange: (temp: number) => void;
  onPowerChange: (value: number) => void;
  children?: ReactNode;
  isPelletInReserve?: boolean;
  pelletAutonomyTime?: number;
  powerLevel?: number;
  onPowerLevelChange?: (level: number) => void;
  isAuto?: boolean;
  phaseKey?: string;
}

const Thermostat = ({
  alarmCode,
  alarmStatusUnavailable,
  temperature,
  environmentTemperature,
  powerState,
  loading,
  onTemperatureChange,
  onPowerChange,
  children,
  isPelletInReserve,
  pelletAutonomyTime,
  powerLevel,
  onPowerLevelChange,
  isAuto = false,
  phaseKey,
}: ThermostatProps) => {
  const { t } = useTranslation("stove");
  const flameWentOut = alarmCode === AlarmCode.END_PELLET;

  return (
    <div
      className={`flex flex-col items-center justify-center p-4 touch-manipulation ${loading ? "opacity-50 pointer-events-none" : ""}`}
    >
      <div className="w-full max-w-[340px] bg-card text-card-foreground rounded-3xl p-8 shadow-[0_10px_40px_rgba(0,0,0,0.1)]">
        {alarmCode !== undefined && (
          <Alert
            className="mb-4 border-red-700 [&>svg]:text-red-700 dark:border-red-400 dark:[&>svg]:text-red-400"
            aria-atomic="true"
          >
            <FontAwesomeIcon icon="triangle-exclamation" />
            <AlertTitle>
              {t("activeAlarm.title", { code: alarmCode })}
            </AlertTitle>
            <AlertDescription>
              <p className="font-semibold">
                {flameWentOut
                  ? t("activeAlarm.flameOut")
                  : t([
                      `alarmHistory.alarms.${alarmCode}`,
                      "activeAlarm.unknown",
                    ])}
              </p>
              <p className="mt-1">
                {t(
                  flameWentOut
                    ? "activeAlarm.checkPellets"
                    : "activeAlarm.checkPanel",
                )}
              </p>
            </AlertDescription>
          </Alert>
        )}
        {alarmStatusUnavailable && (
          <p role="status" className="mb-4 text-sm text-muted-foreground">
            {t("activeAlarm.unavailable")}
          </p>
        )}
        {isPelletInReserve && pelletAutonomyTime !== undefined && (
          <PelletWarning autonomyTime={pelletAutonomyTime} />
        )}
        <div className="flex justify-center mb-6">
          <button
            className={`px-8 py-3 rounded-full border-0 text-base font-medium cursor-pointer flex items-center gap-3 transition-all ${
              powerState
                ? "bg-linear-to-br from-orange-500 to-orange-600 text-white shadow-[0_4px_15px_rgba(249,115,22,0.3)]"
                : "bg-secondary text-secondary-foreground"
            }`}
            onClick={() => onPowerChange(powerState ? 0 : 1)}
            disabled={loading}
          >
            <FontAwesomeIcon icon="power-off" />
            {powerState ? t("on") : t("off")}
          </button>
        </div>

        <div className="flex items-center justify-center gap-2 font-medium mb-4">
          <FontAwesomeIcon
            icon="fire"
            className={`text-2xl ${
              powerState
                ? `${COLORS.accent.primary.text} animate-flicker`
                : "text-muted-foreground"
            }`}
          />
          <span>
            {phaseKey ? t(phaseKey) : powerState ? t("heating") : t("standby")}
          </span>
        </div>

        {/* Temperature controls when auto mode is ON */}
        {isAuto && (
          <div className="text-center py-8">
            <div className="text-[5rem] font-extralight leading-none">
              {temperature.toFixed(1)}
              <span className="text-[2rem] align-super opacity-50">°C</span>
            </div>
            {environmentTemperature !== undefined && (
              <div className="mt-4 flex items-center justify-center gap-2 text-muted-foreground">
                <FontAwesomeIcon icon="thermometer-half" className="text-lg" />
                <span className="text-base">
                  {t("currentTemp")}: {environmentTemperature.toFixed(1)}°C
                </span>
              </div>
            )}
          </div>
        )}

        {/* Power level controls when auto mode is OFF */}
        {!isAuto && powerLevel !== undefined && onPowerLevelChange && (
          <PowerLevelControl
            level={powerLevel}
            environmentTemperature={environmentTemperature}
            onLevelChange={onPowerLevelChange}
            loading={loading}
          />
        )}

        {isAuto && (
          <div className="flex items-center justify-center gap-4 pt-4 border-t border-border">
            <button
              className={`w-12 h-12 rounded-xl border-0 bg-secondary text-secondary-foreground text-xl cursor-pointer transition-all ${COLORS.controls.hover.bg} ${COLORS.controls.hover.text} disabled:opacity-40 disabled:cursor-not-allowed`}
              onClick={() => onTemperatureChange(temperature - TEMP_STEP)}
              disabled={loading || temperature <= MIN_TEMP}
              aria-label={t("decreaseTemp")}
            >
              <FontAwesomeIcon icon="minus" />
            </button>
            <button
              className={`w-12 h-12 rounded-xl border-0 bg-secondary text-secondary-foreground text-xl cursor-pointer transition-all ${COLORS.controls.hover.bg} ${COLORS.controls.hover.text} disabled:opacity-40 disabled:cursor-not-allowed`}
              onClick={() => onTemperatureChange(temperature + TEMP_STEP)}
              disabled={loading || temperature >= MAX_TEMP}
              aria-label={t("increaseTemp")}
            >
              <FontAwesomeIcon icon="plus" />
            </button>
          </div>
        )}
      </div>
      {children}
    </div>
  );
};

export default Thermostat;
