const numberCollator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

export function compareRecordNumbers(first, second, isGatePass) {
 const field = isGatePass ? 'gatePassNumber' : 'jobCard';
 const firstNumber = String(first[field] || '').trim().toLowerCase();
 const secondNumber = String(second[field] || '').trim().toLowerCase();
 return numberCollator.compare(firstNumber, secondNumber)
  || firstNumber.localeCompare(secondNumber)
  || String(second.createdAt || '').localeCompare(String(first.createdAt || ''));
}
