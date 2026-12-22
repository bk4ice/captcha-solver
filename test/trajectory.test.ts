import { describe, expect, it } from "vitest";
import { humanDragTrajectory } from "../src/core/trajectory";

describe("humanDragTrajectory", () => {
  it("起点与终点正确", () => {
    const pts = humanDragTrajectory({ x: 0, y: 0 }, { x: 200, y: 0 }, "normal");
    expect(pts[0].x).toBe(0);
    expect(pts[0].y).toBe(0);
    const last = pts[pts.length - 1];
    expect(last.x).toBe(200);
    expect(last.y).toBe(0);
  });

  it("时间单调递增且在 profile 范围内", () => {
    for (const profile of ["fast", "normal", "cautious"] as const) {
      const pts = humanDragTrajectory({ x: 0, y: 0 }, { x: 300, y: 50 }, profile);
      for (let i = 1; i < pts.length; i++) {
        expect(pts[i].t).toBeGreaterThanOrEqual(pts[i - 1].t);
      }
      const duration = pts[pts.length - 1].t;
      if (profile === "fast") {
        expect(duration).toBeGreaterThanOrEqual(300);
        expect(duration).toBeLessThanOrEqual(500);
      } else if (profile === "normal") {
        expect(duration).toBeGreaterThanOrEqual(500);
        expect(duration).toBeLessThanOrEqual(1000);
      } else {
        expect(duration).toBeGreaterThanOrEqual(1000);
        expect(duration).toBeLessThanOrEqual(2000);
      }
    }
  });

  it("近零距离返回单点", () => {
    const pts = humanDragTrajectory({ x: 10, y: 10 }, { x: 10, y: 10 }, "fast");
    expect(pts).toHaveLength(1);
  });

  it("路径有弧度（非纯直线）", () => {
    const pts = humanDragTrajectory({ x: 0, y: 0 }, { x: 400, y: 0 }, "cautious");
    const offAxis = pts.some((p) => Math.abs(p.y) > 1);
    expect(offAxis).toBe(true);
  });
});
