"use client";

import { useEffect, useRef, useState } from "react";

/**
 * Quest controller / HMD TRACKING health, read live from the robot's rosbridge.
 *
 * WHY THIS EXISTS
 * ---------------
 * Bimanual EE episodes are converted by joining, per frame, the TF
 * `quest_origin -> {left,right}_hand_root`. When a controller loses tracking
 * mid-recording, the quest bridge STOPS publishing that hand TF (it only
 * publishes "the next sample with valid data"), and the `.../valid` /
 * `.../tracked` flags for that hand go false. The episode then fails
 * conversion late with:
 *
 *     RuntimeError: no TF 'quest_origin -> left_hand_root'
 *
 * ...and is unusable. The operator had no way to notice DURING the take. This
 * hook surfaces the same signal live so the operator can re-do the take.
 *
 * HOW IT READS THE SIGNAL (mirrors camera-health's "talk straight to the rig")
 * ---------------------------------------------------------------------------
 * camera-health derives FPS straight from the robot's MJPEG stream — no backend
 * change. We do the analogous thing for tracking: connect straight to the
 * robot's rosbridge (the same `ws://host:9090` the TF visualizer already uses)
 * and subscribe to the bridge's own health topics:
 *
 *   /quest/controller/left/valid    std_msgs/Bool   (mirror of state.valid)
 *   /quest/controller/left/tracked  std_msgs/Bool   (mirror of state.tracked)
 *   /quest/controller/right/valid   std_msgs/Bool
 *   /quest/controller/right/tracked std_msgs/Bool
 *   /quest/hmd/state                airoa_quest_msgs/QuestHmd  (freshness only)
 *
 * A hand is WARNING when its controller reports valid=false or tracked=false,
 * OR when its flags go STALE (bridge stopped publishing — the same condition
 * that drops the hand TF). HMD is WARNING when /quest/hmd/state goes stale.
 *
 * We speak the rosbridge v2 JSON protocol over a plain WebSocket, so no new npm
 * dependency (roslib) is added — consistent with the rest of the frontend.
 */

/** Per-signal tracking state. */
export type TrackingState = "ok" | "warning" | "connecting";

export interface HandTrackingHealth {
  /** Last received `valid` flag (undefined until first message). */
  valid?: boolean;
  /** Last received `tracked` flag (undefined until first message). */
  tracked?: boolean;
  /** true when no flag message has arrived within the staleness window. */
  stale: boolean;
  state: TrackingState;
}

export interface HmdTrackingHealth {
  stale: boolean;
  state: TrackingState;
}

export interface QuestTrackingHealth {
  left: HandTrackingHealth;
  right: HandTrackingHealth;
  hmd: HmdTrackingHealth;
  /** Whether the rosbridge socket is currently open. */
  connected: boolean;
}

/** Raw last-seen samples fed into the pure health computation. */
export interface TrackingSample {
  valid?: boolean;
  tracked?: boolean;
  /** performance.now() timestamp of the last flag message; undefined if none. */
  lastMsgAt?: number;
}

export interface HmdSample {
  lastMsgAt?: number;
}

export interface ComputeHealthOptions {
  /**
   * If a hand's flags haven't updated within this window it's considered stale
   * (bridge stopped publishing → the hand TF is dropping too). The bridge
   * publishes flags at its stream rate; 1.5s is comfortably above one frame.
   */
  handStaleMs?: number;
  /** HMD pose staleness window (HMD streams continuously when worn). */
  hmdStaleMs?: number;
}

const DEFAULT_HAND_STALE_MS = 1500;
const DEFAULT_HMD_STALE_MS = 1500;

function computeHandHealth(
  sample: TrackingSample | undefined,
  now: number,
  connected: boolean,
  staleMs: number
): HandTrackingHealth {
  // No message ever seen yet.
  if (!sample || sample.lastMsgAt === undefined) {
    return {
      valid: sample?.valid,
      tracked: sample?.tracked,
      stale: false,
      state: connected ? "connecting" : "connecting",
    };
  }

  const stale = now - sample.lastMsgAt > staleMs;
  // A dropped/false flag OR a stale stream both mean the hand TF is (about to
  // be) missing → WARNING. Otherwise OK.
  const bad = stale || sample.valid === false || sample.tracked === false;

  return {
    valid: sample.valid,
    tracked: sample.tracked,
    stale,
    state: bad ? "warning" : "ok",
  };
}

function computeHmdHealth(
  sample: HmdSample | undefined,
  now: number,
  connected: boolean,
  staleMs: number
): HmdTrackingHealth {
  if (!sample || sample.lastMsgAt === undefined) {
    return { stale: false, state: "connecting" };
  }
  const stale = now - sample.lastMsgAt > staleMs;
  return { stale, state: stale ? "warning" : "ok" };
}

/**
 * Pure health derivation — no React, no sockets — so it is unit-testable
 * without a running Quest. Given the last-seen samples and "now", decide OK vs
 * WARNING per hand and for the HMD.
 */
export function computeTrackingHealth(
  samples: {
    left?: TrackingSample;
    right?: TrackingSample;
    hmd?: HmdSample;
  },
  now: number,
  connected: boolean,
  options: ComputeHealthOptions = {}
): QuestTrackingHealth {
  const handStaleMs = options.handStaleMs ?? DEFAULT_HAND_STALE_MS;
  const hmdStaleMs = options.hmdStaleMs ?? DEFAULT_HMD_STALE_MS;

  return {
    left: computeHandHealth(samples.left, now, connected, handStaleMs),
    right: computeHandHealth(samples.right, now, connected, handStaleMs),
    hmd: computeHmdHealth(samples.hmd, now, connected, hmdStaleMs),
    connected,
  };
}

// --- rosbridge topic names (match airoa_quest_bridge defaults) ---

const TOPIC_LEFT_VALID = "/quest/controller/left/valid";
const TOPIC_LEFT_TRACKED = "/quest/controller/left/tracked";
const TOPIC_RIGHT_VALID = "/quest/controller/right/valid";
const TOPIC_RIGHT_TRACKED = "/quest/controller/right/tracked";
const TOPIC_HMD_STATE = "/quest/hmd/state";

const BOOL_TYPE = "std_msgs/Bool";
const HMD_TYPE = "airoa_quest_msgs/QuestHmd";

const RECOMPUTE_INTERVAL_MS = 500;

interface UseQuestTrackingHealthOptions extends ComputeHealthOptions {
  /** rosbridge websocket port (defaults to 9090, same as the TF visualizer). */
  rosbridgePort?: number;
}

/**
 * Subscribe to the robot's rosbridge and expose live per-hand + HMD tracking
 * health. Pass `enabled = false` (e.g. no host / not operating) to skip the
 * connection entirely.
 */
export function useQuestTrackingHealth(
  host: string | undefined,
  enabled: boolean = true,
  options: UseQuestTrackingHealthOptions = {}
): QuestTrackingHealth {
  const { rosbridgePort = 9090, handStaleMs, hmdStaleMs } = options;

  const [health, setHealth] = useState<QuestTrackingHealth>(() =>
    computeTrackingHealth({}, 0, false, { handStaleMs, hmdStaleMs })
  );

  // Last-seen samples, mutated by socket callbacks; read by the recompute tick.
  const samples = useRef<{
    left: TrackingSample;
    right: TrackingSample;
    hmd: HmdSample;
  }>({ left: {}, right: {}, hmd: {} });
  const connectedRef = useRef(false);

  useEffect(() => {
    // Reset on (re)connect or disable.
    samples.current = { left: {}, right: {}, hmd: {} };
    connectedRef.current = false;

    if (!enabled || !host) {
      // Disabled: no socket, but still tick so the UI reflects the reset
      // (disconnected / connecting) state without a synchronous setState here.
      const idle = setInterval(() => {
        setHealth(
          computeTrackingHealth(samples.current, performance.now(), false, {
            handStaleMs,
            hmdStaleMs,
          })
        );
      }, RECOMPUTE_INTERVAL_MS);
      return () => clearInterval(idle);
    }

    const url = `ws://${host}:${rosbridgePort}`;
    let ws: WebSocket | null = null;
    let closed = false;

    const subscribe = (topic: string, type: string) => {
      ws?.send(
        JSON.stringify({ op: "subscribe", topic, type, throttle_rate: 100 })
      );
    };

    try {
      ws = new WebSocket(url);
    } catch {
      // Malformed URL etc — leave state as "connecting"/disconnected.
      return;
    }

    ws.onopen = () => {
      if (closed) return;
      connectedRef.current = true;
      subscribe(TOPIC_LEFT_VALID, BOOL_TYPE);
      subscribe(TOPIC_LEFT_TRACKED, BOOL_TYPE);
      subscribe(TOPIC_RIGHT_VALID, BOOL_TYPE);
      subscribe(TOPIC_RIGHT_TRACKED, BOOL_TYPE);
      subscribe(TOPIC_HMD_STATE, HMD_TYPE);
    };

    ws.onmessage = (event) => {
      if (closed) return;
      let parsed: { op?: string; topic?: string; msg?: { data?: boolean } };
      try {
        parsed = JSON.parse(event.data as string);
      } catch {
        return;
      }
      if (parsed.op !== "publish" || !parsed.topic) return;

      const now = performance.now();
      const flag = parsed.msg?.data;
      switch (parsed.topic) {
        case TOPIC_LEFT_VALID:
          samples.current.left.valid = flag;
          samples.current.left.lastMsgAt = now;
          break;
        case TOPIC_LEFT_TRACKED:
          samples.current.left.tracked = flag;
          samples.current.left.lastMsgAt = now;
          break;
        case TOPIC_RIGHT_VALID:
          samples.current.right.valid = flag;
          samples.current.right.lastMsgAt = now;
          break;
        case TOPIC_RIGHT_TRACKED:
          samples.current.right.tracked = flag;
          samples.current.right.lastMsgAt = now;
          break;
        case TOPIC_HMD_STATE:
          samples.current.hmd.lastMsgAt = now;
          break;
        default:
          break;
      }
    };

    ws.onclose = () => {
      connectedRef.current = false;
    };
    ws.onerror = () => {
      connectedRef.current = false;
    };

    // Recompute on a tick so staleness (bridge stopped publishing) is detected
    // even though no message arrives to trigger it — same idea as the
    // camera-health FPS window.
    const interval = setInterval(() => {
      if (closed) return;
      setHealth(
        computeTrackingHealth(
          samples.current,
          performance.now(),
          connectedRef.current,
          { handStaleMs, hmdStaleMs }
        )
      );
    }, RECOMPUTE_INTERVAL_MS);

    return () => {
      closed = true;
      clearInterval(interval);
      try {
        ws?.close();
      } catch {
        // ignore
      }
    };
  }, [host, enabled, rosbridgePort, handStaleMs, hmdStaleMs]);

  return health;
}
