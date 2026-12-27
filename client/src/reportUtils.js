import { applianceStatus } from './applianceUtils.js';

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

export function summarizeGroups(values, labels = []) {
 const counts = new Map(labels.map(label => [label, 0]));
 for (const value of values) counts.set(value, (counts.get(value) || 0) + 1);
 return Array.from(counts, ([label, count]) => ({
  label,
  count,
  share: values.length ? (count / values.length * 100).toFixed(1) : '0.0',
 }));
}

export function reportBreakdown(category, rows, applianceStatuses) {
 switch (category) {
  case 'homeAppliances':
   return summarizeGroups(rows.map(applianceStatus), applianceStatuses);
  case 'finance':
   return summarizeGroups(rows.map(invoice => invoice.paymentStatus === 'Already Paid' ? 'Already Paid' : 'Pending Payment'), ['Already Paid', 'Pending Payment']);
  case 'deliveryNotes':
   return summarizeGroups(rows.map(entry => entry.item?.trim() || 'Uncategorized').sort((a, b) => a.localeCompare(b)));
  case 'calls':
   return summarizeGroups(rows.map(call => call.status === 'Sorted' ? 'Sorted' : 'Pending'), ['Pending', 'Sorted']);
  default:
   throw new Error(`Unsupported report category: ${category}`);
 }
}

export function reportCsvRows(headers, data, groups, title, unit) {
 return [
  [...headers, `${title} summary`, `Count (${unit})`, 'Share (%)'],
  ...data.map(row => [...row, '', '', '']),
  ...groups.map(group => [...headers.map(() => ''), group.label, group.count, group.share]),
 ];
}

export function reportSheetRows({ title, period, itemType, headers, data, groups, breakdownTitle, breakdownUnit, totals, note }) {
 return [
  [title],
  ['Period', period],
  ...(itemType ? [['Item type', itemType]] : []),
  ...(totals.length ? [[], ...totals] : []),
  ...(groups.length ? [[], [breakdownTitle], ['Group', `Count (${breakdownUnit})`, 'Share (%)'],
   ...groups.map(group => [group.label, group.count, group.share])] : []),
  [], [title], headers, ...data.map(row => row.map(value => value ?? '')),
  [], ['Note', note],
 ];
}
