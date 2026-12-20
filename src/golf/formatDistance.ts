/**
 * Formats golf distances using standard golf units of measure:
 * - Yards off the green (e.g. "36 yds", "8.4 yds")
 * - Feet on the green (e.g. "< 1 ft", "7.5 ft", "13 ft"), where 1 yd = 3 ft.
 */
export function formatGolfDistance(distanceYds: number, onGreen: boolean): string {
  if (!Number.isFinite(distanceYds) || distanceYds <= 0) {
    return onGreen ? '0 ft' : '0 yds';
  }

  if (onGreen) {
    const feet = distanceYds * 3;
    if (feet < 1) {
      return '< 1 ft';
    }
    if (feet < 10) {
      return `${feet.toFixed(1).replace(/\.0$/, '')} ft`;
    }
    return `${Math.round(feet)} ft`;
  }

  if (distanceYds < 10) {
    return `${distanceYds.toFixed(1).replace(/\.0$/, '')} yds`;
  }
  return `${Math.round(distanceYds)} yds`;
}
