/** "75%", or "—" when no try has closed yet (the server sends null then). */
export function passRateLabel(percent: number | null) {
  return percent === null ? "—" : `${percent}%`;
}
