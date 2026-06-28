/**
 * Camera Health Card
 *
 * Operator data-quality panel: one tile per camera showing a green/red lamp,
 * the live FPS number, and a small live MJPEG thumbnail. Turns red with a
 * warning when frames stop or FPS drops below a threshold — so the operator
 * instantly sees if a camera died mid-recording (the USB-dropout failure that
 * silently lost ~22% of episodes).
 *
 * FPS is derived purely on the frontend from the MJPEG stream's real
 * frame-arrival rate (see use-camera-fps.ts). No backend change required.
 */

"use client";

import { AlertTriangle, Video, VideoOff } from "lucide-react";
import { useTranslation } from "react-i18next";

import { buildMjpegStreamUrl } from "@/shared/lib/mjpeg";
import { cn } from "@/shared/lib/utils";
import { Card, CardContent, CardHeader, CardTitle } from "@/shared/ui/card";

import { useCameraFps } from "../hooks/use-camera-fps";

import type { Camera, StreamConfig } from "../lib/camera-utils";

/** Order + display labels for the three YUBI cameras. */
const CAMERA_SLOTS = [
  { key: "center", matches: ["head", "center", "main", "top"] },
  { key: "left", matches: ["left"] },
  { key: "right", matches: ["right"] },
] as const;

type SlotKey = (typeof CAMERA_SLOTS)[number]["key"];

function resolveSlotCamera(
  matches: readonly string[],
  cameras: Camera[]
): Camera | undefined {
  const lower = (s: string | undefined) => s?.toLowerCase() ?? "";
  return cameras.find((c) =>
    matches.some(
      (m) => lower(c.name).includes(m) || lower(c.namespace).includes(m)
    )
  );
}

interface CameraHealthCardProps {
  cameras: Camera[];
  host?: string;
  port?: number;
  streamConfig?: StreamConfig;
  /** Whether to actively measure streams (robot operating / page visible). */
  enabled?: boolean;
}

export function CameraHealthCard({
  cameras,
  host,
  port,
  streamConfig,
  enabled = true,
}: CameraHealthCardProps) {
  const { t } = useTranslation();

  // Map each slot to a resolved camera; unresolved slots that have no match
  // still render a tile so a totally missing camera is also visible.
  const slots: { key: SlotKey; camera?: Camera }[] = CAMERA_SLOTS.map(
    (slot) => ({
      key: slot.key,
      camera: resolveSlotCamera(slot.matches, cameras),
    })
  );

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-base font-medium flex items-center gap-2">
          <Video className="h-5 w-5" />
          {t("cameraHealth.title")}
        </CardTitle>
      </CardHeader>
      <CardContent>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {slots.map((slot) => (
            <CameraHealthTile
              key={slot.key}
              slotKey={slot.key}
              camera={slot.camera}
              host={host}
              port={port}
              streamConfig={streamConfig}
              enabled={enabled && !!host && !!port}
            />
          ))}
        </div>
      </CardContent>
    </Card>
  );
}

function CameraHealthTile({
  slotKey,
  camera,
  host,
  port,
  streamConfig,
  enabled,
}: {
  slotKey: SlotKey;
  camera?: Camera;
  host?: string;
  port?: number;
  streamConfig?: StreamConfig;
  enabled: boolean;
}) {
  const { t } = useTranslation();

  const streamUrl =
    camera && host && port
      ? buildMjpegStreamUrl({
          host,
          port,
          namespace: camera.namespace,
          ...streamConfig,
        })
      : undefined;

  const { fps, state } = useCameraFps(streamUrl, enabled && !!streamUrl);

  const label = t(`cameraHealth.slot.${slotKey}`);
  const cameraName = camera?.name || camera?.namespace;

  // A configured-but-not-present camera is the dangerous case (USB dropout).
  const isMissing = !camera;
  const isDown = state === "down";
  const isDegraded = state === "degraded";
  const isHealthy = state === "healthy";

  const lampClass = cn(
    "h-3 w-3 rounded-full shrink-0",
    isHealthy && "bg-green-500",
    isDegraded && "bg-amber-500 animate-pulse",
    (isDown || isMissing) && "bg-red-500 animate-pulse",
    state === "connecting" && !isMissing && "bg-gray-400 animate-pulse"
  );

  const borderClass = cn(
    "rounded-lg border p-2 flex flex-col gap-2 transition-colors",
    isHealthy && "border-gray-200 dark:border-gray-700",
    isDegraded && "border-amber-400 bg-amber-50 dark:bg-amber-950/40",
    (isDown || isMissing) && "border-red-500 bg-red-50 dark:bg-red-950/40",
    state === "connecting" &&
      !isMissing &&
      "border-gray-200 dark:border-gray-700"
  );

  return (
    <div className={borderClass}>
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className={lampClass} />
          <div className="min-w-0">
            <p className="text-sm font-medium truncate">{label}</p>
            {cameraName && (
              <p className="text-[10px] text-gray-400 truncate">{cameraName}</p>
            )}
          </div>
        </div>
        <div className="text-right shrink-0">
          {isMissing ? (
            <span className="text-xs font-semibold text-red-600 dark:text-red-400">
              {t("cameraHealth.noCamera")}
            </span>
          ) : (
            <span
              className={cn(
                "text-sm font-mono font-semibold tabular-nums",
                isHealthy && "text-green-600 dark:text-green-400",
                isDegraded && "text-amber-600 dark:text-amber-400",
                isDown && "text-red-600 dark:text-red-400",
                state === "connecting" && "text-gray-400"
              )}
            >
              {state === "connecting"
                ? "…"
                : t("cameraHealth.fps", { fps: fps.toFixed(1) })}
            </span>
          )}
        </div>
      </div>

      {/* Live thumbnail */}
      <div className="relative aspect-video rounded bg-gray-900 overflow-hidden">
        {streamUrl ? (
          <>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={streamUrl}
              alt={cameraName ?? label}
              className="w-full h-full object-cover"
            />
            {(isDown || isDegraded) && (
              <div className="absolute inset-0 flex items-center justify-center bg-black/50">
                <span className="flex items-center gap-1 text-xs font-bold text-white bg-red-600/90 px-2 py-1 rounded">
                  <AlertTriangle className="h-3 w-3" />
                  {isDown
                    ? t("cameraHealth.frameStopped")
                    : t("cameraHealth.lowFps")}
                </span>
              </div>
            )}
          </>
        ) : (
          <div className="absolute inset-0 flex flex-col items-center justify-center text-gray-500">
            <VideoOff className="h-6 w-6" />
            <span className="text-[10px] mt-1">
              {t("cameraHealth.noCamera")}
            </span>
          </div>
        )}
      </div>
    </div>
  );
}
