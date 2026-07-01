import { describe, expect, it } from "vitest";

import { computeTrackingHealth } from "./use-quest-tracking-health";

// Simulated Quest tracking status, verified WITHOUT a running rig. These drive
// the exact failure mode that produces
//   RuntimeError: no TF 'quest_origin -> left_hand_root'
// during conversion: a controller goes valid/tracked = false, or its flag
// stream goes stale (bridge stopped publishing → hand TF drops).

const NOW = 100_000; // arbitrary performance.now()-style ms
const FRESH = NOW - 100; // 100ms ago → not stale
const STALE = NOW - 5_000; // 5s ago → stale

describe("computeTrackingHealth", () => {
  it("reports OK when both controllers + HMD are valid, tracked, and fresh", () => {
    const h = computeTrackingHealth(
      {
        left: { valid: true, tracked: true, lastMsgAt: FRESH },
        right: { valid: true, tracked: true, lastMsgAt: FRESH },
        hmd: { lastMsgAt: FRESH },
      },
      NOW,
      true
    );
    expect(h.left.state).toBe("ok");
    expect(h.right.state).toBe("ok");
    expect(h.hmd.state).toBe("ok");
  });

  it("WARNS the left hand when valid=false (the failing-episode case)", () => {
    const h = computeTrackingHealth(
      {
        left: { valid: false, tracked: true, lastMsgAt: FRESH },
        right: { valid: true, tracked: true, lastMsgAt: FRESH },
        hmd: { lastMsgAt: FRESH },
      },
      NOW,
      true
    );
    expect(h.left.state).toBe("warning");
    // Non-blocking: the right hand and HMD stay OK.
    expect(h.right.state).toBe("ok");
    expect(h.hmd.state).toBe("ok");
  });

  it("WARNS a hand when tracked=false", () => {
    const h = computeTrackingHealth(
      {
        right: { valid: true, tracked: false, lastMsgAt: FRESH },
      },
      NOW,
      true
    );
    expect(h.right.state).toBe("warning");
  });

  it("WARNS a hand when its flag stream goes stale (bridge stopped publishing)", () => {
    // valid/tracked were last true, but no message for 5s → the hand TF is
    // dropping. This is exactly what silently breaks the mcap.
    const h = computeTrackingHealth(
      {
        left: { valid: true, tracked: true, lastMsgAt: STALE },
      },
      NOW,
      true
    );
    expect(h.left.stale).toBe(true);
    expect(h.left.state).toBe("warning");
  });

  it("WARNS the HMD when its pose stream goes stale", () => {
    const h = computeTrackingHealth({ hmd: { lastMsgAt: STALE } }, NOW, true);
    expect(h.hmd.state).toBe("warning");
  });

  it("stays 'connecting' before any message arrives", () => {
    const h = computeTrackingHealth({}, NOW, true);
    expect(h.left.state).toBe("connecting");
    expect(h.right.state).toBe("connecting");
    expect(h.hmd.state).toBe("connecting");
  });

  it("respects a custom staleness window", () => {
    const sample = { valid: true, tracked: true, lastMsgAt: NOW - 800 };
    // 800ms old: fresh under default 1500ms, stale under a 500ms window.
    expect(computeTrackingHealth({ left: sample }, NOW, true).left.state).toBe(
      "ok"
    );
    expect(
      computeTrackingHealth({ left: sample }, NOW, true, { handStaleMs: 500 })
        .left.state
    ).toBe("warning");
  });
});
