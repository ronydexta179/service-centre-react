export const isTvItem = value => /^(tv|tvs|television|televisions|smart tv|led tv|qled tv|uled tv)$/i.test(String(value || '').trim());

const clean = value => String(value || '').replace(/^[\s:.#-]+|[\s.,;]+$/g, '').replace(/\s+/g, '');
const SERIAL_LABEL = /(?:serial\s*(?:no\.?|number|num)?|s\s*\/\s*n|\bsn\b)\s*[:.#-]?\s*([A-Z0-9][A-Z0-9-]{5,})/i;
const MODEL_LABEL = /(?:model\s*(?:no\.?|number|name|num)?|\btype\b)\s*[:.#-]?\s*([A-Z0-9][A-Z0-9/-]{3,})/i;
const hasDigit = value => /\d/.test(value || '');

export function parseLabelText(text) {
  const lines = String(text || '').split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  let model = '';
  let serial = '';
  lines.forEach((line, index) => {
    const next = lines[index + 1] || '';
    if (!serial) {
      const inline = line.match(SERIAL_LABEL);
      const match = inline && hasDigit(inline[1]) ? inline : (/^(serial|s\s*\/\s*n|sn)\b[\s:.#a-z]*$/i.test(line) ? next.match(/^([A-Z0-9][A-Z0-9-]{5,})$/i) : null);
      if (match && hasDigit(match[1])) serial = clean(match[1]).toUpperCase();
    }
    if (!model) {
      const inline = line.match(MODEL_LABEL);
      const match = inline && hasDigit(inline[1]) ? inline : (/^model\b[\s:.#a-z]*$/i.test(line) ? next.match(/^([A-Z0-9][A-Z0-9/-]{3,})$/i) : null);
      if (match && hasDigit(match[1])) model = clean(match[1]).toUpperCase();
    }
  });
  return { model, serial };
}

export async function scanLabel(file, onProgress) {
  const { createWorker } = await import('tesseract.js');
  const worker = await createWorker('eng', 1, {
    logger: message => { if (message.status === 'recognizing text') onProgress?.(Math.round(message.progress * 100)); },
  });
  try {
    const { data } = await worker.recognize(file);
    return { ...parseLabelText(data.text), text: data.text };
  } finally {
    await worker.terminate();
  }
}
