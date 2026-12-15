"use client";

/**
 * Confirmación antes de escribir en la agenda: contadores del diff, aviso de
 * los trabajos que ya están en camino o en progreso y aviso de que se enviarán
 * notificaciones.
 */

import { useI18n } from "@/i18n/client";
import ConfirmDialog from "@/components/ui/ConfirmDialog";
import type { DraftDiff } from "@/lib/routing/draft";
import { formatChangesSummary } from "./format";

type ApplyConfirmDialogProps = {
  readonly open: boolean;
  readonly diff: DraftDiff;
  readonly activeStopCount: number;
  readonly applying: boolean;
  readonly error: string | null;
  readonly propagate: boolean;
  readonly onPropagateChange: (value: boolean) => void;
  readonly onConfirm: () => void;
  readonly onCancel: () => void;
};

export default function ApplyConfirmDialog({
  open,
  diff,
  activeStopCount,
  applying,
  error,
  propagate,
  onPropagateChange,
  onConfirm,
  onCancel,
}: ApplyConfirmDialogProps) {
  const { t } = useI18n();

  return (
    <ConfirmDialog
      open={open}
      busy={applying}
      error={error}
      title={t.plural("admin.routes.assistant.apply.confirmTitle", diff.total)}
      description={t("admin.routes.assistant.apply.dayDescription")}
      confirmLabel={t("admin.routes.assistant.actions.applyCount", {
        count: diff.total,
      })}
      onConfirm={onConfirm}
      onCancel={onCancel}
    >
      <ul className="mt-4 space-y-1 text-sm text-slate-600">
        <li>{formatChangesSummary(t, diff)}</li>
        {activeStopCount > 0 ? (
          <li className="font-medium text-amber-700">
            {t.plural("admin.routes.assistant.apply.warningActive", activeStopCount)}
          </li>
        ) : null}
        <li>{t("admin.routes.assistant.apply.warningNotifications")}</li>
      </ul>
      <label className="mt-4 flex items-start gap-2 text-sm text-slate-700">
        <input
          type="checkbox"
          checked={propagate}
          disabled={applying}
          onChange={(event) => onPropagateChange(event.currentTarget.checked)}
          className="mt-0.5 h-4 w-4 rounded border-slate-300"
        />
        <span>
          <span className="font-medium">
            {t("admin.routes.assistant.apply.propagateLabel")}
          </span>
          <span className="block text-xs text-slate-500">
            {t("admin.routes.assistant.apply.propagateHint")}
          </span>
        </span>
      </label>
    </ConfirmDialog>
  );
}
