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

export function technicianJobCounts(entries, name) {
 const key = technicianKey(name);
 const assigned = key ? entries.filter(entry => technicianKey(entry.technician) === key) : [];
 return {
  pending: assigned.filter(entry => ['Booked', 'In progress'].includes(applianceStatus(entry))).length,
  total: assigned.length,
 };
}

export function applianceAssignmentWarning(entry, technicians) {
 const name = technicianKey(entry.technician);
 if (!name) return '';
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
