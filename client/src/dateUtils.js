const pad = (value) => String(value).padStart(2, '0');

export function formatDate(value, fallback = '—') {
 if (!value) return fallback;

 if (typeof value === 'string') {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (match) {
   const [, yearText, monthText, dayText] = match;
   const year = Number(yearText);
   const month = Number(monthText);
   const day = Number(dayText);
   const date = new Date(year, month - 1, day);
   if (date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day) {
    return `${pad(day)}/${pad(month)}/${yearText}`;
   }
   return fallback;
  }
 }

 const date = value instanceof Date ? value : new Date(value);
 if (Number.isNaN(date.getTime())) return fallback;
 return `${pad(date.getDate())}/${pad(date.getMonth() + 1)}/${date.getFullYear()}`;
}
