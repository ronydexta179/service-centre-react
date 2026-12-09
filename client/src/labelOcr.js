export const isTvItem = value => /^(tv|tvs|television|televisions|smart tv|led tv|qled tv|uled tv)$/i.test(String(value || '').trim());

const clean = value => String(value || '').replace(/^[\s:.#-]+|[\s.,;]+$/g, '').replace(/\s+/g, '');
const SERIAL_LABEL = /(?:serial\s*(?:no\.?|number|num)?|s\s*\/\s*n|\bsn\b)\s*[:.#-]?\s*([A-Z0-9][A-Z0-9-]{5,})/i;
const MODEL_LABEL = /(?:model\s*(?:no\.?|number|name|num)?|\btype\b)\s*[:.#-]?\s*([A-Z0-9][A-Z0-9/-]{3,})/i;
const hasDigit = value => /\d/.test(value || '');
const hasLetter = value => /[A-Z]/i.test(value || '');
const MODEL_SHAPE = /^\d{2,3}[A-Z]{1,2}\d[A-Z0-9]{1,6}$/;

// Stickers without labels print the serial as human-readable text under the barcode, often split by a space.
function findUnlabelledSerial(lines) {
  let best = '';
  for (const line of lines) {
    const tokens = line.toUpperCase().replace(/[^A-Z0-9 ]/g, ' ').split(/\s+/).filter(Boolean);
    for (let start = 0; start < tokens.length; start += 1) {
      const parts = tokens.slice(start);
      const candidate = parts.join('');
      if (parts.length <= 3 && parts.every(part => part.length >= 4 && hasDigit(part)) && /^[A-Z0-9]{16,28}$/.test(candidate) && hasLetter(candidate)) {
        if (candidate.length > best.length) best = candidate;
        break;
      }
    }
  }
  return best.replace(/^[I1L](TE\d)/, '3$1');
}

function findUnlabelledModel(lines) {
  const shaped = lines.map(line => line.toUpperCase().replace(/[^A-Z0-9]/g, '')).filter(value => MODEL_SHAPE.test(value));
  return shaped[0] || '';
}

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
  return { model: model || findUnlabelledModel(lines), serial: serial || findUnlabelledSerial(lines) };
}

// Grayscale and contrast stretching make photographed stickers far easier to read.
async function prepareImage(file, maxSide = 2400) {
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close?.();
  return enhanceCanvas(canvas);
}

function enhanceCanvas(canvas) {
  const context = canvas.getContext('2d');
  const image = context.getImageData(0, 0, canvas.width, canvas.height);
  const { data } = image;
  const histogram = new Uint32Array(256);
  for (let index = 0; index < data.length; index += 4) {
    const gray = Math.round(data[index] * 0.299 + data[index + 1] * 0.587 + data[index + 2] * 0.114);
    data[index] = gray;
    histogram[gray] += 1;
  }
  const total = canvas.width * canvas.height;
  let low = 0;
  let high = 255;
  for (let sum = 0; low < 255 && sum + histogram[low] < total * 0.02; low += 1) sum += histogram[low];
  for (let sum = 0; high > 0 && sum + histogram[high] < total * 0.02; high -= 1) sum += histogram[high];
  const range = Math.max(1, high - low);
  for (let index = 0; index < data.length; index += 4) {
    const value = Math.max(0, Math.min(255, Math.round(((data[index] - low) * 255) / range)));
    data[index] = data[index + 1] = data[index + 2] = value;
  }
  context.putImageData(image, 0, 0);
  return canvas;
}

const isBarcodeSerial = value => /^[A-Z0-9]{12,28}$/.test(value) && hasDigit(value) && hasLetter(value);

let barcodeReaderPromise;
function loadBarcodeReader() {
  barcodeReaderPromise ||= (async () => {
    const [{ prepareZXingModule, readBarcodes }, { default: wasmUrl }] = await Promise.all([
      import('zxing-wasm/reader'),
      import('zxing-wasm/reader/zxing_reader.wasm?url'),
    ]);
    prepareZXingModule({ overrides: { locateFile: (path, prefix) => (path.endsWith('.wasm') ? wasmUrl : prefix + path) }, fireImmediately: true });
    return readBarcodes;
  })().catch(error => { barcodeReaderPromise = undefined; throw error; });
  return barcodeReaderPromise;
}

export async function decodeSerial(imageData) {
  const readBarcodes = await loadBarcodeReader();
  const results = await readBarcodes(imageData, { tryHarder: true, tryRotate: true, maxNumberOfSymbols: 6 });
  return results.map(result => result.text.trim().toUpperCase()).find(isBarcodeSerial) || '';
}

async function readBarcodeSerial(canvas) {
  try {
    return await decodeSerial(canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height));
  } catch {
    return '';
  }
}

async function recognizeLabel(source, initial, onProgress) {
  const { createWorker } = await import('tesseract.js');
  const worker = await createWorker('eng', 1, {
    logger: message => { if (message.status === 'recognizing text') onProgress?.(Math.round(message.progress * 100)); },
  });
  try {
    let text = '';
    let result = initial;
    for (const mode of ['3', '11']) {
      await worker.setParameters({ tessedit_pageseg_mode: mode });
      const { data } = await worker.recognize(source);
      text += `\n${data.text}`;
      const parsed = parseLabelText(data.text);
      result = { model: result.model || parsed.model, serial: result.serial || parsed.serial };
      if (result.model && result.serial) break;
    }
    return { ...result, text };
  } finally {
    await worker.terminate();
  }
}

// Reads the model from a frame captured while live-scanning the barcode.
export async function readModelFromFrame(canvas, serial, onProgress) {
  const { model } = await recognizeLabel(enhanceCanvas(canvas), { model: '', serial }, onProgress);
  return model;
}

export async function scanLabel(file, onProgress) {
  let source = file;
  let barcodeSerial = '';
  try {
    source = await prepareImage(file);
    barcodeSerial = await readBarcodeSerial(source);
  } catch { /* fall back to the original image */ }
  return recognizeLabel(source, { model: '', serial: barcodeSerial }, onProgress);
}
