import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import { AlarmCode } from "edilkamin";
import Link from "next/link";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { getAlarmDescription } from "@/utils/alarms";

export interface ActiveAlarmProps {
  code: number;
  stale: boolean;
  onRefresh: () => Promise<void>;
  history: string | (() => void);
}

const ActiveAlarm = ({
  code,
  stale,
  phase,
  onRefresh,
  history,
}: ActiveAlarmProps & { phase: string }) => {
  const { t } = useTranslation("stove");
  const [refreshing, setRefreshing] = useState(false);

  const refresh = async () => {
    setRefreshing(true);
    try {
      await onRefresh();
    } finally {
      setRefreshing(false);
    }
  };

  const historyLabel = t("activeAlarm.viewHistory");
  const historyStyle =
    "cursor-pointer py-2 underline underline-offset-4 hover:no-underline";

  return (
    <div className="-mx-3 -mt-3 mb-3 rounded-2xl border border-red-200 bg-red-50 p-4 text-red-950 dark:border-red-900 dark:bg-red-950/40 dark:text-red-100">
      <div role="alert" aria-atomic="true">
        <div className="flex items-center gap-2 text-sm font-medium text-red-700 dark:text-red-300">
          <FontAwesomeIcon icon="triangle-exclamation" />
          {stale
            ? t("activeAlarm.lastReported", { code })
            : t("activeAlarm.title", { phase, code })}
        </div>
        <p className="mt-1 text-lg font-semibold leading-snug">
          {getAlarmDescription(code, t)}
        </p>
        <p className="mt-1 text-sm">
          {stale
            ? t("activeAlarm.unavailable")
            : code === AlarmCode.END_PELLET
              ? t("activeAlarm.flameOut")
              : t("activeAlarm.checkPanel")}
        </p>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm font-medium">
        <button
          type="button"
          className="flex cursor-pointer items-center gap-2 rounded-full bg-card px-3 py-2 text-card-foreground shadow-sm hover:bg-accent disabled:cursor-wait"
          onClick={refresh}
          disabled={refreshing}
        >
          <FontAwesomeIcon icon="arrows-rotate" spin={refreshing} />
          {refreshing ? t("refreshing") : t("refresh")}
        </button>
        {typeof history === "string" ? (
          <Link className={historyStyle} href={history}>
            {historyLabel}
          </Link>
        ) : (
          <button type="button" className={historyStyle} onClick={history}>
            {historyLabel}
          </button>
        )}
      </div>
    </div>
  );
};

export default ActiveAlarm;
