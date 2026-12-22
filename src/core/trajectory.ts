// 人类化鼠标轨迹：Bézier 曲线 + 加速/减速 + 过冲回正 + 随机抖动。
// 参考 Plesner et al. 2024：reCAPTCHA 对轨迹形态敏感。

export interface Point {
  x: number;
  y: number;
  /** 相对起点的毫秒时间 */
  t: number;
}

export type SpeedProfile = "fast" | "normal" | "cautious";

const DURATION: Record<SpeedProfile, [number, number]> = {
  fast: [300, 500],
  normal: [500, 1000],
  cautious: [1000, 2000],
};

function rand(min: number, max: number) {
  return min + Math.random() * (max - min);
}

/** ease-in-out，模拟人手先加速后减速 */
function easeInOut(t: number): number {
  return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
}

export function humanDragTrajectory(
  from: { x: number; y: number },
  to: { x: number; y: number },
  profile: SpeedProfile = "normal",
): Point[] {
  const [minD, maxD] = DURATION[profile];
  const duration = rand(minD, maxD);
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const dist = Math.hypot(dx, dy);
  if (dist < 1) return [{ x: to.x, y: to.y, t: 0 }];

  // 控制点：垂直方向随机偏移，形成弧线
  const steps = Math.max(12, Math.floor(duration / 16));
  const perp = { x: -dy / dist, y: dx / dist };
  const arc = rand(-0.25, 0.25) * Math.min(dist, 120);
  const c1 = {
    x: from.x + dx * rand(0.2, 0.4) + perp.x * arc,
    y: from.y + dy * rand(0.2, 0.4) + perp.y * arc,
  };
  const c2 = {
    x: from.x + dx * rand(0.6, 0.8) + perp.x * arc * rand(0.5, 1),
    y: from.y + dy * rand(0.6, 0.8) + perp.y * arc * rand(0.5, 1),
  };

  const points: Point[] = [];
  // 过冲回正：约 80% 处冲到目标外一点，再回来
  const overshoot = rand(1.01, 1.06);
  const overshootAt = 0.8;

  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const eased = easeInOut(t);
    // 三次贝塞尔
    const u = 1 - eased;
    let x =
      u * u * u * from.x +
      3 * u * u * eased * c1.x +
      3 * u * eased * eased * c2.x +
      eased * eased * eased * to.x;
    let y =
      u * u * u * from.y +
      3 * u * u * eased * c1.y +
      3 * u * eased * eased * c2.y +
      eased * eased * eased * to.y;
    // 过冲：在 main 段对 x 施加超调
    if (t > overshootAt * 0.5 && t < 0.95) {
      const over = Math.sin(((t - overshootAt * 0.5) / (0.95 - overshootAt * 0.5)) * Math.PI);
      x += (overshoot - 1) * dx * over;
    }
    // 抖动：越接近终点越小
    const jitter = (1 - t) * rand(-1.5, 1.5);
    x += perp.x * jitter;
    y += perp.y * jitter;
    points.push({
      x: Math.round(x),
      y: Math.round(y),
      t: Math.round(t * duration),
    });
  }
  // 首点精确落在起点，终点精确落位
  points[0] = { x: from.x, y: from.y, t: 0 };
  points.push({ x: to.x, y: to.y, t: Math.round(duration) });
  return points;
}
