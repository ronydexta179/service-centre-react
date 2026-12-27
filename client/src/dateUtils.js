const pad = (value) => String(value).padStart(2, '0');

export function localDateInputValue(date) {
 return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function subscribeToMinuteClock(onTick) {
 let timer;
 const tick = () => {
  const now = new Date();
  onTick(now);
  timer = setTimeout(tick, 60000 - now.getTime() % 60000);
 };
 tick();
 return () => clearTimeout(timer);
}

export function parseBulkImportDate(value) {
 const match = /^(\d{2})-(\d{2})-(\d{4})$/.exec(String(value ?? '').trim());
 if (!match) throw new Error('Dates must use DD-MM-YYYY.');

 const [, dayText, monthText, yearText] = match;
 const day = Number(dayText);
 const month = Number(monthText);
 const year = Number(yearText);
 const date = new Date(Date.UTC(year, month - 1, day));
 if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) {
  throw new Error('Date must be a valid calendar date in DD-MM-YYYY format.');
 }
 return `${yearText}-${monthText}-${dayText}`;
}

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
