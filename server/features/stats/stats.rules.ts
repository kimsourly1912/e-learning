// Pure rules of the author stats (plan M13). Tested without a database.

interface PassRatePercentOptions {
  passedTries: number;
  closedTries: number;
}

/** Passed tries out of closed tries as a whole percent, or null when nothing has closed (no rate to show). */
export function passRatePercent(options: PassRatePercentOptions) {
  const { passedTries, closedTries } = options;
  if (closedTries <= 0) return null;
  return Math.round((passedTries / closedTries) * 100);
}
