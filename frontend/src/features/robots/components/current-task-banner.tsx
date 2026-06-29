/**
 * Current Task / Subtask Banner
 *
 * Prominent operator-facing banner showing the current TASK and the active
 * SUBTASK during recording, plus a compact list of upcoming subtasks and a
 * double-click boundary guide. This addresses subtask-boundary drift: operators
 * mark transitions with a gripper double-click
 * (`/yubi/gripper/right/double_click_state`) but previously couldn't see which
 * subtask was active, so boundaries drifted.
 *
 * Pure consumer of the existing teleop SSE stream (taskName + episode.subtasks),
 * surfaced via LayoutContext — no new data source.
 */

"use client";

import { CheckCircle2, MousePointerClick } from "lucide-react";
import { useTranslation } from "react-i18next";

import { ParameterizedName } from "@/shared/components/parameterized-name";
import type { LayoutContext } from "@/shared/lib/layout-registry";
import {
  EPISODE_COLLECTION_STATUS,
  SUBTASK_COLLECTION_STATUS,
} from "@/shared/lib/status-constants";
import { cn } from "@/shared/lib/utils";

export function CurrentTaskBanner({ ctx }: { ctx: LayoutContext }) {
  const { t } = useTranslation();

  const parameterValues = ctx.episode?.parameter_values;
  const subtasks = [...(ctx.episode?.subtasks ?? [])].sort(
    (a, b) => a.order_index - b.order_index
  );
  const current = ctx.currentSubtask ?? null;
  const next = ctx.nextSubtask ?? null;
  const isRecording =
    ctx.episode?.status === EPISODE_COLLECTION_STATUS.RECORDING;

  const completedCount = subtasks.filter(
    (s) => s.status === SUBTASK_COLLECTION_STATUS.COMPLETED
  ).length;

  return (
    <div
      className={cn(
        "rounded-lg border p-4",
        isRecording
          ? "border-red-400 bg-red-50 dark:border-red-800 dark:bg-red-950/40"
          : "border-gray-200 bg-gray-50 dark:border-gray-700 dark:bg-gray-800/60"
      )}
    >
      {/* Task name + recording indicator */}
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs uppercase tracking-wide text-gray-500 dark:text-gray-400">
            {t("currentTaskBanner.task")}
          </p>
          <p className="text-xl font-bold truncate text-gray-900 dark:text-gray-100">
            {ctx.taskName ?? t("currentTaskBanner.noTask")}
            {ctx.taskVersion && (
              <span className="ml-2 text-sm font-normal text-gray-400">
                ({ctx.taskVersion})
              </span>
            )}
          </p>
        </div>
        {isRecording && (
          <span className="flex items-center gap-1 text-sm font-bold text-red-600 dark:text-red-400 shrink-0">
            <span className="h-2.5 w-2.5 rounded-full bg-red-600 animate-pulse" />
            {t("currentTaskBanner.recording")}
          </span>
        )}
      </div>

      {/* Current subtask — the prominent piece */}
      <div className="mt-3">
        <p className="text-xs uppercase tracking-wide text-gray-500 dark:text-gray-400">
          {t("currentTaskBanner.currentSubtask")}
          {subtasks.length > 0 && (
            <span className="ml-2 normal-case font-normal">
              {t("currentTaskBanner.progress", {
                completed: completedCount,
                total: subtasks.length,
              })}
            </span>
          )}
        </p>
        {current ? (
          <p className="text-2xl font-bold text-blue-700 dark:text-blue-300">
            {current.order_index + 1}.{" "}
            <ParameterizedName
              name={current.name}
              parameterValues={parameterValues}
            />
          </p>
        ) : (
          <p className="text-lg text-gray-400">
            {t("currentTaskBanner.noActiveSubtask")}
          </p>
        )}
        {next && (
          <p className="mt-0.5 text-sm text-gray-500 dark:text-gray-400">
            {t("currentTaskBanner.next")}: {next.order_index + 1}.{" "}
            <ParameterizedName
              name={next.name}
              parameterValues={parameterValues}
            />
          </p>
        )}
      </div>

      {/* Subtask sequence chips (highlight active) */}
      {subtasks.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-1.5">
          {subtasks.map((s) => {
            const isCurrent = s.order_index === current?.order_index;
            const isCompleted =
              s.status === SUBTASK_COLLECTION_STATUS.COMPLETED;
            return (
              <span
                key={s.id}
                title={s.name}
                className={cn(
                  "inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium border",
                  isCurrent &&
                    "bg-blue-600 text-white border-blue-600 ring-2 ring-blue-300",
                  !isCurrent &&
                    isCompleted &&
                    "bg-green-100 text-green-700 border-green-200 dark:bg-green-950/50 dark:text-green-400 dark:border-green-800",
                  !isCurrent &&
                    !isCompleted &&
                    "bg-white text-gray-600 border-gray-200 dark:bg-gray-800 dark:text-gray-300 dark:border-gray-700"
                )}
              >
                {isCompleted && !isCurrent && (
                  <CheckCircle2 className="h-3 w-3" />
                )}
                {s.order_index + 1}.{" "}
                <ParameterizedName
                  name={s.name}
                  parameterValues={parameterValues}
                />
              </span>
            );
          })}
        </div>
      )}

      {/* Double-click boundary guide */}
      <div className="mt-3 flex items-start gap-2 rounded-md bg-blue-50 dark:bg-blue-950/40 px-3 py-2 text-xs text-blue-800 dark:text-blue-300">
        <MousePointerClick className="h-4 w-4 shrink-0 mt-0.5" />
        <span>{t("currentTaskBanner.doubleClickGuide")}</span>
      </div>
    </div>
  );
}
