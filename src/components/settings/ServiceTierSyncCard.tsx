"use client";

/**
 * Aviso de paquetes desalineados: cuenta los planes y trabajos cuyo paquete no
 * es el contratado por su cliente y permite corregirlos de una vez. Si todo
 * coincide no pinta nada.
 */

import { useEffect, useState } from "react";
import { useI18n } from "@/i18n/client";

type SyncCounts = {
  customers: number;
  plans: number;
  jobs: number;
};

type SyncState =
  | { phase: "loading" }
  | { phase: "pending"; counts: SyncCounts }
  | { phase: "syncing"; counts: SyncCounts }
  | { phase: "done"; counts: SyncCounts }
  | { phase: "error"; counts: SyncCounts | null }
  | { phase: "aligned" };

const SYNC_ENDPOINT = "/api/admin/service-tiers/sync";

function readCounts(value: unknown): SyncCounts | null {
  if (!value || typeof value !== "object") {
    return null;
  }
  const { customers, plans, jobs } = value as Record<string, unknown>;
  if (
    typeof customers !== "number" ||
    typeof plans !== "number" ||
    typeof jobs !== "number"
  ) {
    return null;
  }
  return { customers, plans, jobs };
}

const hasMismatches = (counts: SyncCounts) => counts.plans + counts.jobs > 0;

export default function ServiceTierSyncCard() {
  const { t } = useI18n();
  const [state, setState] = useState<SyncState>({ phase: "loading" });

  useEffect(() => {
    const controller = new AbortController();
    fetch(SYNC_ENDPOINT, { signal: controller.signal, cache: "no-store" })
      .then(async (response) => {
        const body: unknown = response.ok ? await response.json() : null;
        const counts = readCounts((body as { pending?: unknown } | null)?.pending);
        if (!counts) {
          setState({ phase: "error", counts: null });
          return;
        }
        setState(hasMismatches(counts) ? { phase: "pending", counts } : { phase: "aligned" });
      })
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === "AbortError") {
          return;
        }
        setState({ phase: "error", counts: null });
      });
    return () => controller.abort();
  }, []);

  const handleSync = async (counts: SyncCounts) => {
    setState({ phase: "syncing", counts });
    try {
      const response = await fetch(SYNC_ENDPOINT, { method: "POST" });
      const body: unknown = response.ok ? await response.json() : null;
      const updated = readCounts((body as { updated?: unknown } | null)?.updated);
      setState(updated ? { phase: "done", counts: updated } : { phase: "error", counts });
    } catch {
      setState({ phase: "error", counts });
    }
  };

  if (state.phase === "loading" || state.phase === "aligned") {
    return null;
  }

  if (state.phase === "done") {
    return (
      <p className="app-callout px-4 py-3 text-sm" data-tone="success" role="status">
        {t("admin.settings.tiers.sync.done", { ...state.counts })}
      </p>
    );
  }

  const counts = state.counts;
  if (!counts) {
    return (
      <p className="app-callout px-4 py-3 text-sm" data-tone="danger" role="alert">
        {t("admin.settings.tiers.sync.loadError")}
      </p>
    );
  }
  const syncing = state.phase === "syncing";

  return (
    <div
      className="app-callout flex flex-col gap-3 px-4 py-3 text-sm sm:flex-row sm:items-center sm:justify-between"
      data-tone="warning"
      data-testid="service-tier-sync"
    >
      <div>
        <p className="font-semibold">{t("admin.settings.tiers.sync.title")}</p>
        <p className="mt-1">{t("admin.settings.tiers.sync.pending", { ...counts })}</p>
        <p className="mt-1 text-xs">{t("admin.settings.tiers.sync.hint")}</p>
        {state.phase === "error" ? (
          <p className="mt-1 font-semibold" role="alert">
            {t("admin.settings.tiers.sync.error")}
          </p>
        ) : null}
      </div>
      <button
        type="button"
        onClick={() => handleSync(counts)}
        disabled={syncing}
        className="app-button-primary w-full px-4 py-2 text-xs font-semibold uppercase tracking-[0.2em] sm:w-auto"
      >
        {syncing
          ? t("admin.settings.tiers.sync.syncing")
          : t("admin.settings.tiers.sync.action")}
      </button>
    </div>
  );
}
