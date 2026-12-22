"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

import { useT } from "@/app/lib/i18n/I18nProvider";
import { Vow, listVows, vowToday } from "@/app/lib/offline/vows";

/** Home page: today's portion of each running parayana vow. Nothing if none. */
export default function TodayVow() {
  const { t } = useT();
  const [vows, setVows] = useState<Vow[]>([]);

  useEffect(() => {
    listVows()
      .then((list) => setVows(list.filter((v) => !v.completedAt && vowToday(v).started)))
      .catch(() => undefined);
  }, []);

  if (vows.length === 0) return null;

  return (
    <div className="today-vows">
      {vows.slice(0, 3).map((v) => {
        const d = vowToday(v);
        return (
          <div key={v.id} className={`today-vow${d.doneToday ? " is-done" : ""}`}>
            <span className="today-vow__icon" aria-hidden="true">🪔</span>
            <span className="today-vow__body">
              <span className="today-vow__label">{t("vows.title")}</span>
              <strong>{v.title}</strong>
              <span>
                {v.total === 0
                  ? t("vows.openOnce")
                  : d.doneToday
                    ? t("vows.todayDone", { day: Math.min(d.day, v.days), days: v.days })
                    : t("vows.today", { day: Math.min(d.day, v.days), days: v.days, from: d.from, to: d.to })}
              </span>
            </span>
            <Link
              href={v.total ? `/reader/${v.downloadId}?page=${Math.max(1, d.from)}` : `/reader/${v.downloadId}`}
              className="btn btn-primary"
            >
              {d.doneToday ? t("vows.readMore") : t("vows.readNow")}
            </Link>
          </div>
        );
      })}
    </div>
  );
}
