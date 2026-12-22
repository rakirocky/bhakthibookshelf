"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { CITY_COOKIE } from "@/app/lib/panchanga/constants";

/** City picker (remembered for a year) + "use my location". */
export default function PanchangaControls({
  places,
  current,
  labels,
}: {
  places: { key: string; name: string }[];
  current: string;
  labels: { city: string; locate: string; locating: string; locateFailed: string };
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  function pickCity(key: string) {
    document.cookie = `${CITY_COOKIE}=${encodeURIComponent(key)}; path=/; max-age=${365 * 86400}; samesite=lax`;
    router.push(`/panchanga?city=${encodeURIComponent(key)}`);
  }

  function locate() {
    setError("");
    if (!("geolocation" in navigator)) {
      setError(labels.locateFailed);
      return;
    }
    setBusy(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setBusy(false);
        const lat = pos.coords.latitude.toFixed(2);
        const lon = pos.coords.longitude.toFixed(2);
        router.push(`/panchanga?lat=${lat}&lon=${lon}`);
      },
      () => {
        setBusy(false);
        setError(labels.locateFailed);
      },
      { timeout: 15000, maximumAge: 3600 * 1000 }
    );
  }

  return (
    <div className="panchanga-controls">
      <label className="panchanga-controls__city">
        <span>{labels.city}</span>
        <select value={current === "custom" ? "" : current} onChange={(e) => e.target.value && pickCity(e.target.value)}>
          {current === "custom" && <option value="">—</option>}
          {places.map((p) => (
            <option key={p.key} value={p.key}>
              {p.name}
            </option>
          ))}
        </select>
      </label>
      <button type="button" className="panchanga-controls__locate" onClick={locate} disabled={busy} data-no-native>
        📍 {busy ? labels.locating : labels.locate}
      </button>
      {error && <p className="panchanga-controls__error" role="alert">{error}</p>}
    </div>
  );
}
