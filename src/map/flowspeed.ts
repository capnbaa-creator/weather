// Streak travel per frame for a wind speed. Less than proportional, so a light breeze is still
// seen to move while a gale does not streak off the screen: 3 mph moves about 12 px a second,
// 10 mph about 24, 25 mph about 41.
export const flowPx = (mph: number): number => 0.2 * Math.pow(mph, 0.6);
