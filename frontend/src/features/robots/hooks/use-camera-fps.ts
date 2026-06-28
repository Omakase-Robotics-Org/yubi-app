"use client";

import { useEffect, useRef, useState } from "react";

/**
 * Per-camera health derived from the live MJPEG stream.
 *
 * Why fetch + ReadableStream instead of counting <img> onLoad events:
 * web_video_server serves `/stream` as `multipart/x-mixed-replace`, so an
 * <img> tag fires `onLoad` only ONCE (when the stream opens) — it never fires
 * per frame. To measure the real frame-arrival rate in the browser we read the
 * multipart body as a byte stream and count JPEG start-of-image markers
 * (0xFF 0xD8). We never decode the JPEGs, so the cost is just scanning bytes
 * of a low-quality/low-resolution preview stream (the same downscaled preview
 * the operator already sees). No backend change required.
 *
 * The visible thumbnail is still rendered with a normal <img>; this hook only
 * opens one extra lightweight connection per camera purely to count frames.
 */

export type CameraHealthState = "healthy" | "degraded" | "down" | "connecting";

export interface CameraFpsResult {
  /** Rolling frames-per-second over the sampling window. */
  fps: number;
  state: CameraHealthState;
}

const SOI_BYTE_1 = 0xff;
const SOI_BYTE_2 = 0xd8;

interface UseCameraFpsOptions {
  /** FPS at or below which the camera is considered DOWN (red). */
  downThreshold?: number;
  /** FPS at or below which the camera is considered DEGRADED (amber). */
  degradedThreshold?: number;
  /** How often (ms) to recompute the rolling FPS. */
  sampleIntervalMs?: number;
  /** Sliding window (ms) over which frames are counted. */
  windowMs?: number;
}

/**
 * Measure the live frame-arrival rate of an MJPEG stream URL.
 *
 * Pass `enabled = false` to skip opening the connection (e.g. robot not
 * operating). Returns FPS = 0 and state = "down" once frames stop arriving.
 */
export function useCameraFps(
  streamUrl: string | undefined,
  enabled: boolean = true,
  options: UseCameraFpsOptions = {}
): CameraFpsResult {
  const {
    downThreshold = 1,
    degradedThreshold = 5,
    sampleIntervalMs = 1000,
    windowMs = 2000,
  } = options;

  const [fps, setFps] = useState(0);
  const [state, setState] = useState<CameraHealthState>("connecting");

  // Timestamps (ms) of recently observed frames, trimmed to `windowMs`.
  const frameTimestamps = useRef<number[]>([]);

  useEffect(() => {
    if (!enabled || !streamUrl) {
      frameTimestamps.current = [];
      setFps(0);
      setState(enabled ? "connecting" : "down");
      return;
    }

    let cancelled = false;
    const controller = new AbortController();
    frameTimestamps.current = [];
    setState("connecting");
    setFps(0);

    // Track the trailing byte across chunk boundaries so an SOI marker split
    // between two reads is still counted.
    let prevByte = -1;

    async function readStream() {
      try {
        const res = await fetch(streamUrl!, {
          signal: controller.signal,
          cache: "no-store",
        });
        if (!res.body) throw new Error("no stream body");
        const reader = res.body.getReader();

        for (;;) {
          const { done, value } = await reader.read();
          if (done || cancelled) break;
          if (!value) continue;

          const now = performance.now();
          for (let i = 0; i < value.length; i++) {
            const b = value[i]!;
            if (prevByte === SOI_BYTE_1 && b === SOI_BYTE_2) {
              frameTimestamps.current.push(now);
            }
            prevByte = b;
          }
        }
      } catch {
        // Aborted on cleanup, or the stream errored (camera gone). Either way,
        // the staleness check below will drive state -> "down".
      }
    }

    void readStream();

    const interval = setInterval(() => {
      if (cancelled) return;
      const now = performance.now();
      const cutoff = now - windowMs;
      frameTimestamps.current = frameTimestamps.current.filter(
        (ts) => ts >= cutoff
      );
      const count = frameTimestamps.current.length;
      const currentFps = (count / windowMs) * 1000;
      const rounded = Math.round(currentFps * 10) / 10;
      setFps(rounded);

      if (count === 0) {
        setState("down");
      } else if (currentFps <= downThreshold) {
        setState("down");
      } else if (currentFps <= degradedThreshold) {
        setState("degraded");
      } else {
        setState("healthy");
      }
    }, sampleIntervalMs);

    return () => {
      cancelled = true;
      controller.abort();
      clearInterval(interval);
    };
  }, [
    streamUrl,
    enabled,
    downThreshold,
    degradedThreshold,
    sampleIntervalMs,
    windowMs,
  ]);

  return { fps, state };
}
