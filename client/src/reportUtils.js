export function reportDateInRange(date, range) {
 if (!date) return !range.start && !range.end;
 return (!range.start || date >= range.start) &&
  (!range.end || (range.endInclusive ? date <= range.end : date < range.end));
}

export function wardMovementShares(inCount, outCount) {
 const total = inCount + outCount;
 return {
  inShare: total ? (inCount / total * 100).toFixed(1) : '0.0',
  outShare: total ? (outCount / total * 100).toFixed(1) : '0.0',
 };
}
