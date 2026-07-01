/**
 * Tracking Health Card
 *
 * Operator data-quality panel (sibling of the Camera Health card): one chip per
 * Quest signal — LEFT controller, RIGHT controller, HMD — showing a green lamp
 * when tracking is healthy and turning AMBER with a "⚠ tracking lost" banner
 * when a controller reports valid=false / tracked=false, or its flags go stale
 * (the bridge stopped publishing, which is exactly when the hand TF
 * `quest_origin -> {left,right}_hand_root` drops).
 *
 * This is the failure that silently ruins bimanual EE episodes: conversion dies
 * later with `RuntimeError: no TF 'quest_origin -> left_hand_root'`. Surfacing
 * it DURING recording lets the operator re-do the take.
 *
 * WARNING is intentionally non-blocking (amber, not a hard error) — matches the
 * camera-health "degraded" treatment. Signal is read straight from the robot's
 * rosbridge (see use-quest-tracking-health.ts); no backend change required.
 */

"use client";

import { AlertTriangle, Hand, Radio } from "lucide-react";
import { useTranslation } from "react-i18next";

import { cn } from "@/shared/lib/utils";
import { Card, CardContent, CardHeader, CardTitle } from "@/shared/ui/card";

import {
  useQuestTrackingHealth,
  type HandTrackingHealth,
  type HmdTrackingHealth,
} from "../hooks/use-quest-tracking-health";

interface TrackingHealthCardProps {
  host?: string;
  rosbridgePort?: number;
  /** Whether to actively measure (robot operating / page visible). */
  enabled?: boolean;
}

export function TrackingHealthCard({
  host,
  rosbridgePort,
  enabled = true,
}: TrackingHealthCardProps) {
  const { t } = useTranslation();

  const health = useQuestTrackingHealth(host, enabled && !!host, {
    rosbridgePort,
  });

  const anyWarning =
    health.left.state === "warning" ||
    health.right.state === "warning" ||
    health.hmd.state === "warning";

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-base font-medium flex items-center gap-2">
          <Radio className="h-5 w-5" />
          {t("trackingHealth.title")}
        </CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-2">
        {/* Top-level warning banner (non-blocking) */}
        {anyWarning && (
          <div className="flex items-center gap-2 rounded-md border border-amber-400 bg-amber-50 px-3 py-2 text-sm font-semibold text-amber-700 dark:bg-amber-950/40 dark:text-amber-400">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>{t("trackingHealth.warningBanner")}</span>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          <HandChip
            label={t("trackingHealth.slot.left")}
            health={health.left}
          />
          <HandChip
            label={t("trackingHealth.slot.right")}
            health={health.right}
          />
          <HmdChip label={t("trackingHealth.slot.hmd")} health={health.hmd} />
        </div>
      </CardContent>
    </Card>
  );
}

function lampClassFor(state: "ok" | "warning" | "connecting") {
  return cn(
    "h-3 w-3 rounded-full shrink-0",
    state === "ok" && "bg-green-500",
    state === "warning" && "bg-amber-500 animate-pulse",
    state === "connecting" && "bg-gray-400 animate-pulse"
  );
}

function borderClassFor(state: "ok" | "warning" | "connecting") {
  return cn(
    "rounded-lg border p-2 flex flex-col gap-1 transition-colors",
    state === "ok" && "border-gray-200 dark:border-gray-700",
    state === "warning" && "border-amber-400 bg-amber-50 dark:bg-amber-950/40",
    state === "connecting" && "border-gray-200 dark:border-gray-700"
  );
}

function HandChip({
  label,
  health,
}: {
  label: string;
  health: HandTrackingHealth;
}) {
  const { t } = useTranslation();
  const isWarning = health.state === "warning";

  // Explain WHY it's a warning: stale stream vs an explicit false flag.
  const reason = health.stale
    ? t("trackingHealth.reason.stale")
    : health.valid === false
      ? t("trackingHealth.reason.invalid")
      : health.tracked === false
        ? t("trackingHealth.reason.untracked")
        : null;

  return (
    <div className={borderClassFor(health.state)}>
      <div className="flex items-center gap-2 min-w-0">
        <span className={lampClassFor(health.state)} />
        <Hand className="h-4 w-4 text-gray-400 shrink-0" />
        <p className="text-sm font-medium truncate">{label}</p>
      </div>
      <div className="text-xs">
        {health.state === "connecting" ? (
          <span className="text-gray-400">…</span>
        ) : isWarning ? (
          <span className="flex items-center gap-1 font-semibold text-amber-600 dark:text-amber-400">
            <AlertTriangle className="h-3 w-3 shrink-0" />
            {reason ?? t("trackingHealth.trackingLost")}
          </span>
        ) : (
          <span className="font-semibold text-green-600 dark:text-green-400">
            {t("trackingHealth.tracking")}
          </span>
        )}
      </div>
    </div>
  );
}

function HmdChip({
  label,
  health,
}: {
  label: string;
  health: HmdTrackingHealth;
}) {
  const { t } = useTranslation();
  const isWarning = health.state === "warning";

  return (
    <div className={borderClassFor(health.state)}>
      <div className="flex items-center gap-2 min-w-0">
        <span className={lampClassFor(health.state)} />
        <Radio className="h-4 w-4 text-gray-400 shrink-0" />
        <p className="text-sm font-medium truncate">{label}</p>
      </div>
      <div className="text-xs">
        {health.state === "connecting" ? (
          <span className="text-gray-400">…</span>
        ) : isWarning ? (
          <span className="flex items-center gap-1 font-semibold text-amber-600 dark:text-amber-400">
            <AlertTriangle className="h-3 w-3 shrink-0" />
            {t("trackingHealth.reason.stale")}
          </span>
        ) : (
          <span className="font-semibold text-green-600 dark:text-green-400">
            {t("trackingHealth.tracking")}
          </span>
        )}
      </div>
    </div>
  );
}
