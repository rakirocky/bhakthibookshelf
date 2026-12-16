"use client";

import { useEffect, useState } from "react";

import { useToast } from "@/app/context/ToastContext";

import Spinner from "../ui/Spinner";

type Status = { books: number; onSale: boolean; pending: number };

async function request(method: "GET" | "POST") {
  const response = await fetch("/api/admin/books/play-sync", { method });
  const data = await response.json();
  if (!response.ok || !data.success) {
    throw new Error(data.message ?? "Unable to reach Google Play.");
  }
  return data;
}

const errorText = (e: unknown) =>
  e instanceof Error ? e.message : "Unable to reach Google Play.";

/** Books page: is Google Play up to date with the site, and a button to fix it. */
export default function PlaySyncPanel() {
  const { showToast } = useToast();
  const [status, setStatus] = useState<Status | null>(null);
  const [problem, setProblem] = useState("");
  const [syncing, setSyncing] = useState(false);

  useEffect(() => {
    let stale = false;
    request("GET")
      .then((data) => !stale && setStatus(data))
      .catch((e) => !stale && setProblem(errorText(e)));
    return () => {
      stale = true;
    };
  }, []);

  async function sync() {
    setSyncing(true);
    setProblem("");
    try {
      const report = await request("POST");
      if (report.errors.length > 0) {
        setProblem(report.errors.slice(0, 3).join(" · "));
      } else {
        showToast("Google Play is up to date.");
      }
      setStatus(await request("GET"));
    } catch (e) {
      setProblem(errorText(e));
    } finally {
      setSyncing(false);
    }
  }

  let text = "Checking…";
  if (status) {
    text =
      status.pending === 0
        ? `All ${status.books} published books are up to date.`
        : `${status.pending} ${status.pending === 1 ? "book needs" : "books need"} updating.`;
    if (!status.onSale) text += " Not on sale in the app yet.";
  } else if (problem) {
    text = "Status not available.";
  }

  return (
    <div
      style={{
        display: "flex",
        flexWrap: "wrap",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 12,
        marginBottom: 20,
      }}
    >
      <div role="status">
        <strong>Google Play:</strong> {text}
        {problem && (
          <div style={{ color: "var(--color-danger-text)", marginTop: 4, overflowWrap: "anywhere" }}>
            {problem}
          </div>
        )}
      </div>

      <button
        type="button"
        className="btn btn-outline"
        onClick={sync}
        disabled={syncing}
      >
        {syncing && <Spinner />}
        Sync to Google Play
      </button>
    </div>
  );
}
