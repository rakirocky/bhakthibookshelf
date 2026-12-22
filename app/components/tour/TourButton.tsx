"use client";

import { useT } from "@/app/lib/i18n/I18nProvider";

import { openTour } from "./SiteTour";

/** "How to use" link that replays the guided tour. */
export default function TourButton({
  className,
  onOpen,
}: {
  className?: string;
  onOpen?: () => void;
}) {
  const { t } = useT();
  return (
    <button
      type="button"
      className={className}
      onClick={() => {
        onOpen?.();
        openTour();
      }}
    >
      {t("tour.name")}
    </button>
  );
}
