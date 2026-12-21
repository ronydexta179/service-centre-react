import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { formatDate } from './dateUtils.js';

const colors = {
  ink: rgb(0.16, 0.23, 0.31),
  muted: rgb(0.48, 0.55, 0.62),
  line: rgb(0.86, 0.89, 0.91),
  grid: rgb(0.61, 0.75, 0.74),
  pale: rgb(0.96, 0.97, 0.98),
  paleTeal: rgb(0.91, 0.96, 0.95),
  teal: rgb(0.09, 0.49, 0.47),
  white: rgb(1, 1, 1),
};

const pdfText = (value) => String(value ?? '').replace(/\u00a0/g, ' ').replace(/[^\x20-\xff]/g, '?');
const dateText = (value) => formatDate(value, '-');
const moneyText = (value) => `KES ${Number(value || 0).toLocaleString('en-KE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const acDateText = (value) => {
  if (!value) return '';
  const date = new Date(`${value}T00:00:00`);
  if (Number.isNaN(date.getTime())) return String(value);
  const months = ['JAN','FEB','MAR','APR','MAY','JUN','JUL','AUG','SEP','OCT','NOV','DEC'];
  return `${String(date.getDate()).padStart(2, '0')}/${months[date.getMonth()]}/${date.getFullYear()}`;
};

function wrapText(value, font, size, maxWidth) {
  const lines = [];
  const paragraphs = pdfText(value).split(/\r?\n/);
  paragraphs.forEach((paragraph) => {
    const words = paragraph.split(/\s+/).filter(Boolean);
    let line = '';
    for (const word of words) {
      const candidate = line ? `${line} ${word}` : word;
      if (font.widthOfTextAtSize(candidate, size) <= maxWidth) {
        line = candidate;
        continue;
      }
      if (line) lines.push(line);
      if (font.widthOfTextAtSize(word, size) <= maxWidth) {
        line = word;
        continue;
      }
      let part = '';
      for (const character of word) {
        if (part && font.widthOfTextAtSize(part + character, size) > maxWidth) {
          lines.push(part);
          part = character;
        } else {
          part += character;
        }
      }
      line = part;
    }
    if (line) lines.push(line);
    if (!words.length) lines.push('');
  });
  return lines.length ? lines : ['-'];
}

export async function createInvoicePdf(invoice) {
  const document = await PDFDocument.create();
  const regular = await document.embedFont(StandardFonts.Helvetica);
  const bold = await document.embedFont(StandardFonts.HelveticaBold);
  const pageSize = [595.28, 841.89];
  const margin = 48;
  const contentWidth = pageSize[0] - margin * 2;
  let page;
  let top;

  const text = (value, x, yTop, font = regular, size = 10, color = colors.ink) => {
    const clean = pdfText(value);
    page.drawText(clean, { x, y: pageSize[1] - yTop - size, font, size, color });
  };
  const rightText = (value, right, yTop, font = regular, size = 10, color = colors.ink) => {
    const clean = pdfText(value);
    text(clean, right - font.widthOfTextAtSize(clean, size), yTop, font, size, color);
  };
  const line = (x1, x2, yTop, color = colors.line, thickness = 1) => {
    page.drawLine({ start: { x: x1, y: pageSize[1] - yTop }, end: { x: x2, y: pageSize[1] - yTop }, color, thickness });
  };
  const verticalLine = (x, yTop, yBottom, color = colors.line, thickness = 0.8) => {
    page.drawLine({ start: { x, y: pageSize[1] - yTop }, end: { x, y: pageSize[1] - yBottom }, color, thickness });
  };
  const rectangle = (x, yTop, width, height, color) => {
    page.drawRectangle({ x, y: pageSize[1] - yTop - height, width, height, color });
  };
  const wrapped = (value, x, yTop, width, font = regular, size = 9, lineHeight = 12, color = colors.ink) => {
    const lines = wrapText(value, font, size, width);
    lines.forEach((item, index) => text(item, x, yTop + index * lineHeight, font, size, color));
    return yTop + lines.length * lineHeight;
  };
  const addPage = (continued = false) => {
    page = document.addPage(pageSize);
    top = margin;
    if (continued) {
      text(`INVOICE ${invoice.invoiceNumber} - CONTINUED`, margin, top, bold, 10);
      top += 20;
      line(margin, pageSize[0] - margin, top);
      top += 16;
    }
  };
  if (invoice.department === 'AC') {
    const headerHeight = 106;
    const titleHeight = 18;
    const tableHeaderHeight = 28;
    const subtotalRowHeight = 42;
    const subtotalGap = 10;
    const paymentGap = 10;
    const paymentHeight = 96;
    const minimumScale = 0.8;
    const footerLines = [
      'We offer one free service and maintenance after 3 months',
      'Hisense provides 2 years warranty for the product (NB: The warranty becomes null and void if installation is done by other than Hisense technicians)',
      'Incase of any changes in materials after the quotation is provided, then the client provides extra charges',
      'The quotation is only valid for 15 days',
    ];
    const acItems = invoice.lineItems || [];
    const groups = [];
    for (let index = 0; index < acItems.length;) {
      const start = index;
      const model = acItems[index].model || '';
      while (index < acItems.length && (acItems[index].model || '') === model) index++;
      const rows = acItems.slice(start, index).map((item, offset) => {
        const descriptionLines = wrapText(item.description, regular, 8, 210);
        return { item, number: start + offset + 1, descriptionLines, rowHeight: Math.max(30, descriptionLines.length * 11 + 12) };
      });
      const modelLines = wrapText(model, regular, 8, 58);
      groups.push({ rows, modelLines, modelHeight: modelLines.length * 11 + 12 });
    }
    const clientLines = wrapText(invoice.clientName, bold, 10, 220);
    const metaHeight = Math.max(28, 16 + clientLines.length * 12);
    const groupsHeight = groups.reduce((sum, group) => sum + Math.max(group.modelHeight, group.rows.reduce((height, row) => height + row.rowHeight, 0)), 0);
    const conditionsHeight = 16 + footerLines.reduce((sum, value) => sum + Math.max(13, wrapText(value, regular, 8, contentWidth - 28).length * 11), 0);
    const requiredHeight = margin + headerHeight + metaHeight + titleHeight + tableHeaderHeight
      + groupsHeight + subtotalRowHeight + subtotalGap + conditionsHeight + paymentGap + paymentHeight + margin;
    const a4Height = pageSize[1];
    const fitOnOnePage = requiredHeight <= a4Height / minimumScale;
    if (fitOnOnePage) pageSize[1] = Math.max(a4Height, requiredHeight);
    addPage();
    let logo = null;
    try {
      const logoResponse = await fetch('/logo.jpeg');
      if (logoResponse.ok) logo = await document.embedJpg(await logoResponse.arrayBuffer());
    } catch (error) {
      console.warn('Could not load the AC invoice logo:', error);
    }

    rectangle(margin, top, contentWidth, headerHeight, colors.white);
    if (logo) {
      const logoWidth = 250;
      const logoHeight = logoWidth * (logo.height / logo.width);
      const renderedHeight = Math.min(logoHeight, 82);
      page.drawImage(logo, { x: margin + 14, y: pageSize[1] - top - 12 - renderedHeight, width: logoWidth, height: renderedHeight });
    }
    text('GOOGA ELECTRONICS', margin + 286, top + 18, bold, 11);
    text('FUNZI RD, NAIROBI', margin + 286, top + 34, regular, 8);
    text('P.O. BOX 16174-00610', margin + 286, top + 49, regular, 8);
    text('Servicemanager@googa.co.ke', margin + 286, top + 64, regular, 8);
    line(margin, pageSize[0] - margin, top + headerHeight, colors.teal, 1.4);
    text('CLIENT', margin, top + headerHeight + 12, bold, 8, colors.muted);
    wrapped(invoice.clientName, margin + 48, top + headerHeight + 11, 220, bold, 10, 12);
    rightText(`DATE: ${acDateText(invoice.invoiceDate)}`, pageSize[0] - margin, top + headerHeight + 12, bold, 9);
    top += headerHeight;
    top += metaHeight;
    text('PERFORM INVOICE', margin, top - 2, bold, 16, colors.teal);
    top += titleHeight;

    const acColumns = [margin, margin + 40, margin + 116, margin + 340, margin + 384, margin + 448, pageSize[0] - margin];
    const acDescriptionX = margin + 123;
    const drawAcTableHeader = () => {
      const headerTop = top;
      rectangle(margin, top, contentWidth, tableHeaderHeight, colors.paleTeal);
      text('SN', margin + 10, top + 9, bold, 8);
      text('ITEM', margin + 48, top + 9, bold, 8);
      text('DESCRIPTION', acDescriptionX, top + 9, bold, 8);
      text('QTY', margin + 348, top + 9, bold, 8);
      text('RATE', margin + 392, top + 9, bold, 8);
      text('AMOUNT', margin + 456, top + 9, bold, 8);
      acColumns.slice(1, -1).forEach(x => verticalLine(x, top, top + tableHeaderHeight, colors.grid, 0.6));
      line(margin, pageSize[0] - margin, top + tableHeaderHeight, colors.teal, 1.2);
      line(margin, pageSize[0] - margin, top, colors.grid, 0.8);
      verticalLine(margin, headerTop, headerTop + tableHeaderHeight, colors.ink, 0.8);
      verticalLine(pageSize[0] - margin, headerTop, headerTop + tableHeaderHeight, colors.ink, 0.8);
      top += tableHeaderHeight;
    };
    const acLeftText = (value, x, yTop, maxWidth, size = 8) => {
      let fitSize = size;
      const clean = pdfText(value);
      while (fitSize > 5 && regular.widthOfTextAtSize(clean, fitSize) > maxWidth) fitSize -= 0.5;
      text(clean, x, yTop, regular, fitSize);
    };
    const acRightText = (value, right, yTop, maxWidth, size = 8) => {
      let fitSize = size;
      const clean = pdfText(value);
      while (fitSize > 5 && regular.widthOfTextAtSize(clean, fitSize) > maxWidth) fitSize -= 0.5;
      rightText(clean, right, yTop, regular, fitSize);
    };
    drawAcTableHeader();

    for (const group of groups) {
      let rowIndex = 0;
      while (rowIndex < group.rows.length) {
        const groupTop = top;
        const available = pageSize[1] - margin - top;
        let end = rowIndex;
        let rowsHeight = 0;
        while (end < group.rows.length && Math.max(group.modelHeight, rowsHeight + group.rows[end].rowHeight) <= available) {
          rowsHeight += group.rows[end].rowHeight;
          end++;
        }
        if (end === rowIndex) {
          if (fitOnOnePage) throw new Error('AC invoice could not fit within the calculated page.');
          addPage(true);
          top += 10;
          drawAcTableHeader();
          if (Math.max(group.modelHeight, group.rows[rowIndex].rowHeight) > pageSize[1] - margin - top) {
            throw new Error('An AC invoice item is too large to print on a page.');
          }
          continue;
        }
        const groupHeight = Math.max(group.modelHeight, rowsHeight);
        const modelTop = top + Math.max(8, (groupHeight - group.modelLines.length * 11) / 2);
        group.modelLines.forEach((modelLine, lineIndex) => text(modelLine, margin + 48, modelTop + lineIndex * 11, regular, 8));

        group.rows.slice(rowIndex, end).forEach(({ item, number, descriptionLines, rowHeight }, index, rows) => {
          if (index === rows.length - 1) rowHeight += groupHeight - rowsHeight;
          const rowTop = top;
          descriptionLines.forEach((description, lineIndex) => text(description, acDescriptionX, rowTop + 8 + lineIndex * 11, regular, 8));
          text(String(number), margin + 10, rowTop + 8, regular, 8);
          acLeftText(String(item.quantity), margin + 348, rowTop + 8, 36);
          acLeftText(moneyText(item.unitPrice).replace('KES ', ''), margin + 392, rowTop + 8, 48);
          const amount = Math.round(Number(item.quantity) * Number(item.unitPrice) * 100) / 100;
          acRightText(moneyText(amount).replace('KES ', ''), pageSize[0] - margin - 8, rowTop + 8, 83);
          acColumns.slice(2, -1).forEach(x => verticalLine(x, rowTop, rowTop + rowHeight, colors.ink, 0.8));
          verticalLine(margin, rowTop, rowTop + rowHeight, colors.ink, 0.8);
          verticalLine(pageSize[0] - margin, rowTop, rowTop + rowHeight, colors.ink, 0.8);
          verticalLine(margin + 40, rowTop, rowTop + rowHeight, colors.ink, 0.8);
          line(margin, margin + 40, rowTop + rowHeight, colors.ink, 0.8);
          line(margin + 116, pageSize[0] - margin, rowTop + rowHeight, colors.grid, 0.6);
          top += rowHeight;
        });
        verticalLine(margin + 40, groupTop, top, colors.grid, 0.6);
        verticalLine(margin + 116, groupTop, top, colors.ink, 0.8);
        line(margin + 40, margin + 116, groupTop, colors.ink, 0.8);
        line(margin + 40, margin + 116, top, colors.ink, 0.8);
        rowIndex = end;
      }
    }
    line(margin, pageSize[0] - margin, top, colors.ink, 0.8);

    if (!fitOnOnePage && top + subtotalRowHeight > pageSize[1] - margin) {
      addPage(true);
      top += 10;
    }
    const subtotalRight = pageSize[0] - margin;
    const subtotalDivider = subtotalRight - 130;
    const subtotalLeft = subtotalRight - 205;
    rectangle(subtotalLeft, top, 205, subtotalRowHeight, colors.paleTeal);
    rightText('SUB TOTAL', subtotalDivider - 8, top + 13, bold, 9);
    rightText(moneyText(invoice.subtotal).replace('KES ', ''), pageSize[0] - margin - 8, top + 13, bold, 9);
    top += subtotalRowHeight + subtotalGap;

    if (!fitOnOnePage && top + conditionsHeight > pageSize[1] - margin) {
      addPage(true);
      top += 10;
    }
    text('Conditions', margin, top, bold, 9);
    top += 16;
    footerLines.forEach((footerLine) => {
      text('[ ]', margin, top, bold, 8);
      const lines = wrapText(footerLine, regular, 8, contentWidth - 28);
      lines.forEach((lineText, index) => text(lineText, margin + 28, top + index * 11, regular, 8));
      top += Math.max(13, lines.length * 11);
    });

    top += paymentGap;
    if (!fitOnOnePage && top + paymentHeight > pageSize[1] - margin) {
      addPage(true);
      top += 10;
    }
    const paymentTop = top;
    line(margin, pageSize[0] - margin, paymentTop + 16, colors.teal, 1.2);
    text('PAYMENT DETAILS', margin, paymentTop + 2, bold, 9, colors.teal);
    const cardTop = paymentTop + 28;
    const cardHeight = 68;
    const cardGap = 12;
    const cardWidth = (contentWidth - cardGap) / 2;
    rectangle(margin, cardTop, cardWidth, cardHeight, colors.paleTeal);
    rectangle(margin + cardWidth + cardGap, cardTop, cardWidth, cardHeight, colors.paleTeal);
    text('PAYBILL', margin + 10, cardTop + 12, bold, 9, colors.teal);
    text('PayBill number', margin + 10, cardTop + 32, regular, 7, colors.muted);
    text('247247', margin + 92, cardTop + 32, bold, 9);
    text('Account number', margin + 10, cardTop + 46, regular, 7, colors.muted);
    text('113221', margin + 92, cardTop + 46, bold, 9);
    rightText('GOOGA SERVICE', margin + cardWidth - 10, cardTop + 56, bold, 8);

    const equityX = margin + cardWidth + cardGap;
    text('EQUITY BANK', equityX + 10, cardTop + 12, bold, 9, colors.teal);
    text('Account number', equityX + 10, cardTop + 32, regular, 7, colors.muted);
    text('1290287994125', equityX + 92, cardTop + 32, bold, 9);
    rightText('GOOGA SERVICE', equityX + cardWidth - 10, cardTop + 56, bold, 8);

    document.getPages().forEach((currentPage, index, pages) => {
      const label = `Page ${index + 1} of ${pages.length}`;
      currentPage.drawText(label, { x: pageSize[0] - margin - regular.widthOfTextAtSize(label, 7), y: 22, font: regular, size: 7, color: colors.muted });
    });
    if (fitOnOnePage && pageSize[1] > a4Height) {
      const output = await PDFDocument.create();
      const [invoicePage] = await output.embedPdf(await document.save());
      const outputPage = output.addPage([pageSize[0], a4Height]);
      const scale = a4Height / pageSize[1];
      outputPage.drawPage(invoicePage, { x: (pageSize[0] - pageSize[0] * scale) / 2, y: 0, xScale: scale, yScale: scale });
      return output.save();
    }
    return document.save();
  }

  const drawTableHeader = () => {
    const rowHeight = 25;
    const columnLines = [margin, margin + 230, 340, 438, pageSize[0] - margin];
    rectangle(margin, top, contentWidth, rowHeight, colors.paleTeal);
    text('Description', margin + 8, top + 8, bold, 8, colors.muted);
    rightText('Quantity', 330, top + 8, bold, 8, colors.muted);
    rightText('Unit price', 433, top + 8, bold, 8, colors.muted);
    rightText('Amount', pageSize[0] - margin - 8, top + 8, bold, 8, colors.muted);
    line(margin, pageSize[0] - margin, top, colors.grid, 0.8);
    line(margin, pageSize[0] - margin, top + rowHeight, colors.teal, 1.6);
    columnLines.forEach(x => verticalLine(x, top, top + rowHeight, colors.grid, 1));
    top += rowHeight;
  };

  addPage();
  rectangle(margin, top, contentWidth, 3, colors.teal);
  top += 18;
  text('Hisense', margin, top, bold, 18, colors.teal);
  rightText('INVOICE', pageSize[0] - margin, top - 1, bold, 22, colors.teal);
  top += 24;
  text('Under Googa Electronics Limited', margin, top, bold, 9);
  rightText(invoice.invoiceNumber, pageSize[0] - margin, top, bold, 10);
  top += 14;
  text('Funzi Road Industrial Area, Nairobi', margin, top, regular, 9, colors.muted);
  top += 13;
  text('+25470011311', margin, top, regular, 9, colors.muted);
  top += 14;
  line(margin, pageSize[0] - margin, top, colors.teal, 1.5);
  top += 18;

  const detailsTop = top;
  text('BILL TO', margin, top, bold, 8, colors.muted);
  text('INVOICE DETAILS', margin + 280, top, bold, 8, colors.muted);
  top += 14;
  let clientBottom = wrapped(invoice.clientName, margin, top, 250, bold, 10, 13);
  clientBottom = Math.max(clientBottom, wrapped(invoice.clientContact, margin, clientBottom, 250, regular, 9, 12));
  if (invoice.clientEmail) clientBottom = Math.max(clientBottom, wrapped(invoice.clientEmail, margin, clientBottom, 250, regular, 9, 12, colors.muted));
  clientBottom = Math.max(clientBottom, wrapped(invoice.billingAddress, margin, clientBottom, 250, regular, 9, 12, colors.muted));
  let invoiceBottom = top;
  const invoiceDetails = [
    `Invoice date: ${dateText(invoice.invoiceDate)}`,
    ...(invoice.dueDate ? [`Due date: ${dateText(invoice.dueDate)}`] : []),
    `Currency: ${invoice.currency || 'KES'}`,
    `Payment: ${invoice.paymentStatus || 'Pending Payment'}`,
  ];
  invoiceDetails.forEach((detail) => {
    text(detail, margin + 280, invoiceBottom, regular, 9);
    invoiceBottom += 14;
  });
  top = Math.max(clientBottom, invoiceBottom);
  top = Math.max(top, detailsTop) + 18;

  const tableBottom = pageSize[1] - margin;
  if (top + 25 > tableBottom) {
    addPage(true);
  }
  drawTableHeader();
  for (const item of invoice.lineItems || []) {
    const descriptionLines = wrapText(item.description, regular, 9, 205);
    const rowHeight = Math.max(28, descriptionLines.length * 12 + 12);
    if (top + rowHeight > tableBottom) {
      addPage(true);
      drawTableHeader();
    }
    const rowTop = top;
    descriptionLines.forEach((description, index) => text(description, margin + 8, top + 7 + index * 12, regular, 9));
    rightText(String(item.quantity), 330, top + 8, regular, 9);
    rightText(moneyText(item.unitPrice), 433, top + 8, regular, 9);
    const amount = Math.round(Number(item.quantity) * Number(item.unitPrice) * 100) / 100;
    rightText(moneyText(amount), pageSize[0] - margin - 8, top + 8, regular, 9);
    top += rowHeight;
    line(margin, pageSize[0] - margin, top, colors.grid, 0.9);
    verticalLine(margin, rowTop, top, colors.grid, 0.9);
    verticalLine(pageSize[0] - margin, rowTop, top, colors.grid, 0.9);
  }

  if (top + 185 > tableBottom) addPage(true);
  const totalsX = pageSize[0] - margin - 220;
  top += 12;
  const subtotal = Number(invoice.subtotal || 0);
  const tax = Number(invoice.taxAmount || 0);
  const totalRows = [
    ['Subtotal', moneyText(subtotal)],
    [`VAT (${Number(invoice.taxRate || 0)}%)`, moneyText(tax)],
  ];
  totalRows.forEach(([label, amount]) => {
    text(label, totalsX, top, regular, 9, colors.muted);
    rightText(amount, pageSize[0] - margin - 8, top, bold, 9);
    top += 17;
  });
  rectangle(totalsX - 8, top - 2, 220, 25, colors.pale);
  text('Total', totalsX, top + 5, bold, 10);
  rightText(moneyText(invoice.total), pageSize[0] - margin - 8, top + 5, bold, 10, colors.teal);
  top += 37;

  const paymentDetails = [
    ...(invoice.bankName ? [{ label: 'Bank', value: invoice.bankName }] : []),
    ...(invoice.payBillNumber ? [{ label: 'PayBill', value: invoice.payBillNumber }] : []),
    ...(invoice.accountNumber ? [{ label: 'Account', value: invoice.accountNumber }] : []),
  ];
  const paymentCardGap = 16;
  const paymentTermsWidth = paymentDetails.length ? 220 : contentWidth;
  const paymentDetailsWidth = paymentDetails.length ? contentWidth - paymentTermsWidth - paymentCardGap : 0;
  const termsLines = wrapText(invoice.paymentTerms, regular, 9, paymentTermsWidth - 28);
  const detailRows = paymentDetails.map(detail => {
    const lineCount = wrapText(detail.value, regular, 9, paymentDetailsWidth - 76).length;
    return { detail, height: Math.max(21, lineCount * 11 + 9) };
  });
  const detailsContentHeight = detailRows.reduce((height, row) => height + row.height, 0);
  const paymentCardHeight = Math.max(78, 32 + Math.max(termsLines.length * 12, detailsContentHeight));
  const confirmationHeight = 108;
  if (top + paymentCardHeight + 22 + confirmationHeight > tableBottom) addPage(true);
  const paymentCardTop = top;
  rectangle(margin, paymentCardTop, paymentTermsWidth, paymentCardHeight, colors.pale);
  page.drawRectangle({ x: margin, y: pageSize[1] - paymentCardTop - paymentCardHeight, width: paymentTermsWidth, height: paymentCardHeight, borderColor: colors.line, borderWidth: 1 });
  text('PAYMENT TERMS', margin + 14, paymentCardTop + 12, bold, 8, colors.muted);
  wrapped(invoice.paymentTerms, margin + 14, paymentCardTop + 29, paymentTermsWidth - 28, regular, 9, 12);
  if (paymentDetails.length) {
    const detailsX = margin + paymentTermsWidth + paymentCardGap;
    rectangle(detailsX, paymentCardTop, paymentDetailsWidth, paymentCardHeight, colors.paleTeal);
    page.drawRectangle({ x: detailsX, y: pageSize[1] - paymentCardTop - paymentCardHeight, width: paymentDetailsWidth, height: paymentCardHeight, borderColor: colors.grid, borderWidth: 1 });
    text('PAYMENT DETAILS', detailsX + 14, paymentCardTop + 12, bold, 8, colors.muted);
    let detailTop = paymentCardTop + 29;
    detailRows.forEach(({ detail, height }) => {
      text(detail.label.toUpperCase(), detailsX + 14, detailTop, bold, 7, colors.muted);
      wrapped(detail.value, detailsX + 76, detailTop - 1, paymentDetailsWidth - 90, regular, 9, 11);
      detailTop += height;
    });
  }
  top += paymentCardHeight + 20;
  text('CONFIRMATION', margin, top, bold, 8, colors.muted);
  top += 13;
  const boxGap = 18;
  const boxWidth = (contentWidth - boxGap) / 2;
  const boxTop = top;
  const boxHeight = 76;
  rectangle(margin, boxTop, boxWidth, boxHeight, colors.white);
  page.drawRectangle({ x: margin, y: pageSize[1] - boxTop - boxHeight, width: boxWidth, height: boxHeight, borderColor: colors.line, borderWidth: 1 });
  rectangle(margin + boxWidth + boxGap, boxTop, boxWidth, boxHeight, colors.white);
  page.drawRectangle({ x: margin + boxWidth + boxGap, y: pageSize[1] - boxTop - boxHeight, width: boxWidth, height: boxHeight, borderColor: colors.line, borderWidth: 1 });
  text('Authorized signature', margin + 9, boxTop + 9, regular, 8, colors.muted);
  line(margin + 9, margin + boxWidth - 9, boxTop + 55, colors.muted, 0.7);
  text('Name / Date', margin + 9, boxTop + 60, regular, 7, colors.muted);
  text('Company rubber stamp', margin + boxWidth + boxGap + 9, boxTop + 9, regular, 8, colors.muted);
  top += boxHeight + 20;
  if (top < tableBottom) {
    const footer = 'Thank you for your business.';
    text(footer, (pageSize[0] - regular.widthOfTextAtSize(footer, 8)) / 2, top, regular, 8, colors.muted);
  }

  document.getPages().forEach((currentPage, index, pages) => {
    const label = `Page ${index + 1} of ${pages.length}`;
    currentPage.drawText(label, { x: pageSize[0] - margin - regular.widthOfTextAtSize(label, 7), y: 22, font: regular, size: 7, color: colors.muted });
  });

  return document.save();
}

export async function downloadInvoicePdf(invoice) {
  const bytes = await createInvoicePdf(invoice);
  const blob = new Blob([bytes], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  const filename = pdfText(invoice.invoiceNumber).replace(/[^a-z0-9._-]/gi, '-');
  link.href = url;
  link.download = `${filename || 'invoice'}.pdf`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
