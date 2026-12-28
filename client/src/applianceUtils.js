import { localDateInputValue } from './dateUtils.js';

export const APPLIANCE_STATUSES = ['Pending booking', 'Booked', 'In progress', 'Job completed'];

export function applianceStatus(entry) {
 if (entry.status === 'Ready') return 'Job completed';
 if (entry.status === 'Waiting-Spare') return 'In progress';
 if (!entry.status || entry.status === 'Pending') return String(entry.technician || '').trim() ? 'Booked' : 'Pending booking';
 return entry.status;
}

export function technicianKey(name) {
 return String(name || '').trim().toLowerCase();
}

export function applianceWorkflow(entry) {
 if (applianceStatus(entry) === 'Job completed') return 'completed';
 return !entry.technicianArchived && technicianKey(entry.technician) ? 'ongoing' : 'dispatch';
}

export function filterApplianceRecords(entries, period, value) {
 if (period === 'all') return entries;
 const pattern = period === 'day' ? /^\d{4}-\d{2}-\d{2}$/ : period === 'month' ? /^\d{4}-\d{2}$/ : period === 'year' ? /^\d{4}$/ : null;
 if (!pattern || !pattern.test(value)) return [];
 return entries.filter(entry => typeof entry.date === 'string' && (period === 'day' ? entry.date === value : entry.date.startsWith(`${value}-`)));
}

export function technicianAssignedJobs(entries, name) {
 const key = technicianKey(name);
 return key ? entries.filter(entry => !entry.technicianArchived && technicianKey(entry.technician) === key) : [];
}

export function technicianJobCounts(entries, name) {
 const assigned = technicianAssignedJobs(entries, name);
 return {
  pending: assigned.filter(entry => applianceWorkflow(entry) === 'ongoing').length,
  total: assigned.length,
 };
}

export function applianceAssignmentWarning(entry, technicians) {
 const name = technicianKey(entry.technician);
 if (!name) return '';
 if (entry.technicianArchived && applianceStatus(entry) === 'Job completed') return '';
 if (!technicians.some(technician => technicianKey(technician.name) === name)) return `Technician "${entry.technician}" is not in the technician register.`;
 if (!entry.workDate) return 'A work date is needed for this assignment.';
 return '';
}

export function workingWeek(date) {
 const monday = new Date(date.getFullYear(), date.getMonth(), date.getDate());
 monday.setDate(monday.getDate() - (monday.getDay() + 6) % 7);
 return Array.from({length:6}, (_, index) => {
  const day = new Date(monday);
  day.setDate(day.getDate() + index);
  return day;
 });
}

export function filterJobsByWorkDate(entries, period, date) {
 if (period === 'all') return entries;
 if (!date) return [];
 if (period === 'day') return entries.filter(entry => entry.workDate === date);

 const selectedDate = new Date(`${date}T12:00:00`);
 if (period !== 'week' || Number.isNaN(selectedDate.getTime())) return [];
 const week = workingWeek(selectedDate);
 const sunday = new Date(week[5]);
 sunday.setDate(sunday.getDate() + 1);
 const start = localDateInputValue(week[0]);
 const end = localDateInputValue(sunday);
 return entries.filter(entry => entry.workDate && entry.workDate >= start && entry.workDate <= end);
}
