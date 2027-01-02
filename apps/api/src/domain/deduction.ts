/** Mỗi bậc trừ công dài 120 phút, bậc đầu bắt đầu ở 60 phút (design mục 7). */
const TIER_MINUTES = 120;
const DEDUCTION_PER_TIER = 0.25;

/** `round_half_up(tổng / 120) × 0.25`, tính bằng số nguyên để không sai số số thực. */
export function monthlyDeduction(totalShortfallMinutes: number): number {
  return Math.floor((totalShortfallMinutes + TIER_MINUTES / 2) / TIER_MINUTES) * DEDUCTION_PER_TIER;
}

/** Số phút thiếu hụt còn được thêm trước khi `monthlyDeduction` lên bậc sau; thêm đúng chừng đó là lên bậc. */
export function minutesToNextDeduction(totalShortfallMinutes: number): number {
  return TIER_MINUTES - ((totalShortfallMinutes + TIER_MINUTES / 2) % TIER_MINUTES);
}
