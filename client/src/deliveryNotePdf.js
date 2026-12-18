import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { formatDate } from './dateUtils.js';

const ink = rgb(0.16, 0.23, 0.31);
const muted = rgb(0.48, 0.55, 0.62);
const line = rgb(0.78, 0.84, 0.87);
const teal = rgb(0.09, 0.49, 0.47);
const paleTeal = rgb(0.91, 0.96, 0.95);

const safeText = value => String(value ?? '').replace(/\u00a0/g, ' ').replace(/[^\x20-\xff]/g, '?');

function wrapText(value, font, size, width) {
  const lines = [];
  const words = safeText(value).split(/\s+/).filter(Boolean);
  let line = '';
  for (const word of words) {
    const candidate = line ? `${line} ${word}` : word;
    if (font.widthOfTextAtSize(candidate, size) <= width) {
      line = candidate;
    } else {
      if (line) lines.push(line);
      line = word;
    }
  }
  if (line) lines.push(line);
  return lines.length ? lines : ['-'];
}

export async function createDeliveryNotePdf(entries, deliveryDate) {
  const document = await PDFDocument.create();
  const regular = await document.embedFont(StandardFonts.Helvetica);
  const bold = await document.embedFont(StandardFonts.HelveticaBold);
  const pageSize = [841.89, 595.28];
  const margin = 42;
  const contentWidth = pageSize[0] - margin * 2;
  const columns = [
    { label: 'NO.', x: margin, width: 36 },
    { label: 'FROM', x: margin + 36, width: 145 },
    { label: 'TO', x: margin + 181, width: 145 },
    { label: 'TYPE', x: margin + 326, width: 120 },
    { label: 'MODEL', x: margin + 446, width: 145 },
    { label: 'SERIAL', x: margin + 591, width: 166 },
  ];

  let page = document.addPage(pageSize);
  let y = 42;

  page.drawRectangle({ x: margin, y: pageSize[1] - y - 48, width: contentWidth, height: 48, color: paleTeal });
  page.drawText('DELIVERY NOTE', { x: margin + 12, y: pageSize[1] - y - 31, font: bold, size: 16, color: teal });
  page.drawText(`DATE DELIVERED: ${formatDate(deliveryDate, '-')}`, { x: pageSize[0] - margin - 220, y: pageSize[1] - y - 30, font: bold, size: 12, color: ink });
  y += 62;

  const rows = entries.flatMap(entry => {
    const items = Array.isArray(entry.items) && entry.items.length
      ? entry.items
      : (entry.item || entry.model || entry.serial
        ? [{ type: entry.item || '', model: entry.model || '', serial: entry.serial || '' }]
        : []);
    return items.map(item => ({
      fromWhere: entry.fromWhere || entry.location || '',
      toWhere: entry.toWhere || entry.location || '',
      type: item.type || '',
      model: item.model || '',
      serial: item.serial || '',
    }));
  });

  const drawHeader = () => {
    page.drawRectangle({ x: margin, y: pageSize[1] - y - 28, width: contentWidth, height: 28, color: paleTeal });
    columns.forEach((column, index) => {
      if (index > 0) page.drawLine({ start: { x: column.x, y: pageSize[1] - y }, end: { x: column.x, y: pageSize[1] - y - 28 }, color: line, thickness: 0.5 });
      page.drawText(column.label, { x: column.x + 7, y: pageSize[1] - y - 18, font: bold, size: 8, color: muted });
    });
    page.drawRectangle({ x: margin, y: pageSize[1] - y - 28, width: contentWidth, height: 28, borderColor: teal, borderWidth: 0.8 });
    y += 28;
  };

  const addContinuationPage = () => {
    page = document.addPage(pageSize);
    y = 42;
    page.drawText(`DELIVERY NOTE - CONTINUED`, { x: margin, y: pageSize[1] - y - 12, font: bold, size: 10, color: teal });
    y += 28;
  };

  drawHeader();

  if (!rows.length) {
    page.drawRectangle({ x: margin, y: pageSize[1] - y - 50, width: contentWidth, height: 50, borderColor: line, borderWidth: 0.8 });
    page.drawText('No items delivered on this date.', { x: margin + 12, y: pageSize[1] - y - 31, font: regular, size: 10, color: muted });
  } else {
    rows.forEach((row, index) => {
      const values = [
        String(index + 1),
        row.fromWhere,
        row.toWhere,
        row.type,
        row.model,
        row.serial,
      ];
      const wrapped = values.map((value, columnIndex) => columnIndex === 0
        ? [safeText(value)]
        : wrapText(value, regular, 8, columns[columnIndex].width - 14));
      const rowHeight = Math.max(34, ...wrapped.map(lines => lines.length * 10 + 12));

      if (y + rowHeight > pageSize[1] - 42) {
        addContinuationPage();
        drawHeader();
      }

      wrapped.forEach((lines, columnIndex) => {
        const column = columns[columnIndex];
        lines.forEach((text, lineIndex) => page.drawText(safeText(text), {
          x: column.x + 7,
          y: pageSize[1] - y - 18 - lineIndex * 10,
          font: columnIndex === 0 ? bold : regular,
          size: 8,
          color: ink,
        }));
        if (columnIndex > 0) page.drawLine({ start: { x: column.x, y: pageSize[1] - y }, end: { x: column.x, y: pageSize[1] - y - rowHeight }, color: line, thickness: 0.5 });
      });
      page.drawRectangle({ x: margin, y: pageSize[1] - y - rowHeight, width: contentWidth, height: rowHeight, borderColor: line, borderWidth: 0.5 });
      y += rowHeight;
    });
  }

  document.getPages().forEach((pdfPage, index, pages) => {
    const label = `Page ${index + 1} of ${pages.length}`;
    pdfPage.drawText(label, { x: pageSize[0] - margin - regular.widthOfTextAtSize(label, 8), y: 18, font: regular, size: 8, color: muted });
  });

  return document.save();
}

export async function downloadDeliveryNotePdf(entries, deliveryDate) {
  const bytes = await createDeliveryNotePdf(entries, deliveryDate);
  const blob = new Blob([bytes], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `delivery-note-${deliveryDate || 'all-dates'}.pdf`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
