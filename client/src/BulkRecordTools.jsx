import React, { useEffect, useRef, useState } from 'react';
import { Download, FileSpreadsheet, Pencil, Plus, Trash2, Upload, X } from 'lucide-react';
import { BULK_RECORD_CONFIGS } from './bulkRecordConfig';
import { parseBulkImportDate } from './dateUtils';

const normalizeHeader = value => String(value ?? '').replace(/[^a-z0-9]/gi, '').toLowerCase();
const isEmptyRow = row => !row.some(value => String(value ?? '').trim() !== '');
const loadXlsx = async () => {
 const spreadsheet = await import('@e965/xlsx/dist/xlsx.mini.min.js');
 return spreadsheet.default || spreadsheet;
};

function cellText(value, field) {
 if (value == null) return '';
 if (value instanceof Date && field.type === 'date' && !Number.isNaN(value.getTime())) {
  return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, '0')}-${String(value.getDate()).padStart(2, '0')}`;
 }
 if (typeof value === 'number' && field.type === 'date' && Number.isFinite(value)) {
  const date = new Date(Date.UTC(1899, 11, 30) + value * 86400000);
  if (!Number.isNaN(date.getTime())) return date.toISOString().slice(0, 10);
 }
 if (typeof value === 'object') {
  if (value.text != null) return String(value.text).trim();
  if (Array.isArray(value.richText)) return value.richText.map(part => part.text || '').join('').trim();
  if (value.result != null) return cellText(value.result, field);
 }
 return String(value).trim();
}

function parseBoolean(value, rowNumber) {
 if (typeof value === 'boolean') return value;
 const normalized = String(value ?? '').trim().toLowerCase();
 if (!normalized || ['false', 'no', '0'].includes(normalized)) return false;
 if (['true', 'yes', '1', 'na', 'n/a'].includes(normalized)) return true;
 throw new Error(`Row ${rowNumber}: Date N/A must be true or false.`);
}

function validDate(value) {
 if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
 const date = new Date(`${value}T00:00:00Z`);
 return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function validateRecord(data, config, rowNumber) {
 const errors = [];
 for (const field of config.fields) {
  const dateCanBeNA = config === BULK_RECORD_CONFIGS.jobCard && field.key === 'date' && data.dateReceivedNA;
  if (field.required && !dateCanBeNA && !String(data[field.key] ?? '').trim()) errors.push(`${field.label.replace(' *', '')} is required`);
  if (field.type === 'date' && data[field.key] && !validDate(String(data[field.key]))) errors.push(`${field.label.replace(' *', '')} must use DD-MM-YYYY`);
  if (field.type === 'select' && data[field.key] && !field.options.includes(data[field.key])) errors.push(`${field.label.replace(' *', '')} is not valid`);
 }
 if (config === BULK_RECORD_CONFIGS.jobCard) {
  if (data.dateReceivedNA) {
   if (data.date) errors.push('Date must be blank when Date N/A is true');
  } else if (!data.date) errors.push('Date received is required unless Date N/A is true');
  if (data.status === 'Replaced with new' && !String(data.replacementModel || '').trim()) errors.push('Replacement model is required for Replaced with new');
 }
 if (config === BULK_RECORD_CONFIGS.storeRepair && data.packaging === 'Different box' && !String(data.boxType || '').trim()) {
  errors.push('Box type is required for Different box');
 }
 if (errors.length) throw new Error(`Row ${rowNumber}: ${errors.join('; ')}.`);
}

function duplicateKey(data, config) {
 if (config.duplicateKey) return String(data[config.duplicateKey] || '').trim().toLowerCase();
 return config.fields.map(field => String(data[field.key] ?? '').trim().toLowerCase()).join('\u001f');
}

function emptyRecord(config) {
 return {
  ...config.defaults,
  ...Object.fromEntries(config.fields.map(field => [
   field.key,
   config.defaults[field.key] ?? (field.type === 'checkbox' ? false : ''),
  ])),
 };
}

function parseRows(sheet, config, XLSX) {
 const rows = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '', raw: false, blankrows: true, dateNF: 'dd-mm-yyyy' });
 const headers = rows[0] || [];
 if (!headers.length || headers.every(value => !String(value ?? '').trim())) throw new Error('The first row must contain column headers.');
 const headerIndexes = new Map(headers.map((header, index) => [normalizeHeader(header), index]));
 const fieldIndexes = config.fields.map(field => ({
  field,
  index: headerIndexes.get(normalizeHeader(field.key)) ?? headerIndexes.get(normalizeHeader(field.label.replace(' *', ''))),
 }));
 const missingHeaders = fieldIndexes.filter(({ field, index }) => field.required && index == null).map(({ field }) => field.key);
 if (missingHeaders.length) throw new Error(`Required columns are missing: ${missingHeaders.join(', ')}.`);
 return rows.slice(1).map((row, index) => {
  const rowNumber = index + 2;
  if (isEmptyRow(row)) return null;
  const data = { ...config.defaults };
  const errors = [];
  for (const { field, index: column } of fieldIndexes) {
   if (column == null) continue;
   const value = row[column];
   if (field.type === 'checkbox') {
    data[field.key] = parseBoolean(value, rowNumber);
   } else if (field.type === 'date' && value != null && String(value).trim()) {
    const text = cellText(value, field);
    const cell = sheet[XLSX.utils.encode_cell({ r: index + 1, c: column })];
    try {
     data[field.key] = cell?.t === 'd' || value instanceof Date || typeof value === 'number'
      ? cellText(cell?.v ?? value, field)
      : parseBulkImportDate(text);
    } catch (error) {
     errors.push(error.message);
    }
   } else {
    data[field.key] = cellText(value, field);
   }
  }
  if (config === BULK_RECORD_CONFIGS.jobCard && data.dateReceivedNA) data.date = '';
  return { rowNumber, data, errors };
 }).filter(Boolean);
}

function downloadCsvTemplate(config) {
 const headers = config.fields.map(field => `"${field.key.replace(/"/g, '""')}"`).join(',');
 const blob = new Blob([`\uFEFF${headers}\r\n`], { type: 'text/csv;charset=utf-8' });
 const url = URL.createObjectURL(blob);
 const link = document.createElement('a');
 link.href = url;
 link.download = `${config.label.toLowerCase().replace(/\s+/g, '-')}-template.csv`;
 link.click();
 window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function downloadExcelTemplate(config, XLSX) {
 const worksheet = XLSX.utils.aoa_to_sheet([config.fields.map(field => field.key)]);
 worksheet['!cols'] = config.fields.map(field => ({ wch: Math.max(16, field.key.length + 3) }));
 const workbook = XLSX.utils.book_new();
 XLSX.utils.book_append_sheet(workbook, worksheet, 'Records');
 XLSX.writeFile(workbook, `${config.label.toLowerCase().replace(/\s+/g, '-')}-template.xlsx`);
}

function BulkFieldInput({ field, value, onChange, allowNoChange = false, ariaLabel = field.label }) {
 if (field.type === 'checkbox') {
  return <input type="checkbox" aria-label={ariaLabel} checked={Boolean(value)} onChange={event => onChange(event.target.checked)} />;
 }
 if (field.type === 'select') {
  return <select aria-label={ariaLabel} value={value ?? (allowNoChange ? '__no_change__' : '')} onChange={event => onChange(event.target.value)}>
   {allowNoChange&&<option value="__no_change__">Choose a value…</option>}
   {field.options.map(option => <option key={option || 'empty'} value={option}>{option || '—'}</option>)}
  </select>;
 }
 return <input aria-label={ariaLabel} type={field.type || 'text'} value={value ?? ''} onChange={event => onChange(event.target.value)} />;
}

export function BulkRecordTools({ config, records, onSave }) {
 const [open, setOpen] = useState(false);
 const [mode, setMode] = useState('import');
 const [busy, setBusy] = useState(false);
 const createRowId = useRef(0);
 const [createRows, setCreateRows] = useState(() => [{ id: 0, data: emptyRecord(config) }]);
 const [selected, setSelected] = useState(() => new Set());
 const [drafts, setDrafts] = useState({});
 const [sharedFieldKey, setSharedFieldKey] = useState(config.fields[0]?.key || '');
 const [sharedValue, setSharedValue] = useState('');
 const [report, setReport] = useState(null);
 const [allowDuplicateNumber, setAllowDuplicateNumber] = useState(false);
 const busyRef = useRef(false);
 busyRef.current = busy;
 const selectedField = config.fields.find(field => field.key === sharedFieldKey);

 const newCreateRow = () => ({ id: ++createRowId.current, data: emptyRecord(config) });

 useEffect(() => {
  if (!open) return undefined;
  const previousOverflow = document.body.style.overflow;
  const closeOnEscape = event => {
   if (event.key === 'Escape' && !busyRef.current) setOpen(false);
  };
  document.body.style.overflow = 'hidden';
  document.addEventListener('keydown', closeOnEscape);
  return () => {
   document.body.style.overflow = previousOverflow;
   document.removeEventListener('keydown', closeOnEscape);
  };
 }, [open]);

 const openDialog = nextMode => {
  setMode(nextMode);
  setAllowDuplicateNumber(false);
  setReport(null);
  setSelected(new Set());
  setSharedFieldKey(config.fields[0]?.key || '');
  setSharedValue('');
  if (nextMode === 'import') setCreateRows([newCreateRow()]);
  if (nextMode === 'edit') {
   setDrafts(Object.fromEntries(records.map(record => [record.id, Object.fromEntries(config.fields.map(field => [
    field.key,
    record[field.key] ?? config.defaults[field.key] ?? (field.type === 'checkbox' ? false : ''),
   ]))])));
  }
  setOpen(true);
 };

 const updateCreateRow = (id, fieldKey, value) => {
  setCreateRows(current => current.map(row => row.id === id ? {
   ...row,
   data: {
    ...row.data,
    [fieldKey]: value,
    ...(config === BULK_RECORD_CONFIGS.jobCard && fieldKey === 'dateReceivedNA' && value ? { date: '' } : {}),
   },
  } : row));
  setReport(null);
 };

 const saveCreateRows = async () => {
  if (!createRows.length) return;
  setBusy(true);
  setReport(null);
  const knownKeys = new Set(records.map(record => duplicateKey(record, config)).filter(Boolean));
  const validRows = [];
  const skipped = [];
  const failedIds = new Set();
  for (const [index, row] of createRows.entries()) {
   const data = { ...config.defaults, ...row.data };
   if (config === BULK_RECORD_CONFIGS.jobCard && data.dateReceivedNA) data.date = '';
   try {
    validateRecord(data, config, index + 1);
    const key = duplicateKey(data, config);
    if (key && knownKeys.has(key) && !(config.duplicateKey && allowDuplicateNumber)) throw new Error(`Row ${index + 1}: Duplicate ${config.duplicateKey || 'record'}; no record was created.`);
    if (key) knownKeys.add(key);
    validRows.push({ ...row, data });
   } catch (error) {
    failedIds.add(row.id);
    skipped.push({ row: index + 1, message: error.message.replace(/^Row \d+:\s*/, '') });
   }
  }

  let created = 0;
  for (const row of validRows) {
   try {
    await onSave({ ...config.defaults, ...row.data, ...(config.duplicateKey ? { allowDuplicateNumber } : {}) }, null);
    created += 1;
   } catch (error) {
    failedIds.add(row.id);
    skipped.push({ row: createRows.findIndex(item => item.id === row.id) + 1, message: error.message });
   }
  }
  const remainingRows = createRows.filter(row => failedIds.has(row.id));
  setCreateRows(remainingRows.length ? remainingRows : [newCreateRow()]);
  setReport({ created, skipped });
  setAllowDuplicateNumber(false);
  setBusy(false);
 };

 const addCreateRow = () => {
  const row = newCreateRow();
  setCreateRows(current => [...current, row]);
  setReport(null);
 };

 const closeDialog = () => {
  if (!busy) setOpen(false);
 };

 const importFile = async event => {
  const file = event.target.files?.[0];
  event.target.value = '';
  if (!file) return;
  setBusy(true);
  setReport(null);
  try {
   if (file.size > 10 * 1024 * 1024) throw new Error('Import files must be 10 MB or smaller.');
   const XLSX = await loadXlsx();
   const workbook = XLSX.read(await file.arrayBuffer(), { type: 'array', cellDates: true });
   const worksheet = workbook.Sheets[workbook.SheetNames[0]];
   if (!worksheet) throw new Error('The file does not contain a worksheet.');
   const rows = parseRows(worksheet, config, XLSX);
   if (!rows.length) throw new Error('The file does not contain any data rows.');
   const knownKeys = new Set(records.map(record => duplicateKey(record, config)).filter(Boolean));
   const validRows = [];
   const skipped = [];
   for (const row of rows) {
    try {
     if (row.errors.length) throw new Error(`Row ${row.rowNumber}: ${row.errors.join('; ')}`);
     validateRecord(row.data, config, row.rowNumber);
     const key = duplicateKey(row.data, config);
     if (key && knownKeys.has(key) && !(config.duplicateKey && allowDuplicateNumber)) throw new Error(`Row ${row.rowNumber}: Duplicate ${config.duplicateKey || 'record'}; no record was created.`);
     if (key) knownKeys.add(key);
     validRows.push(row);
    } catch (error) {
     skipped.push({ row: row.rowNumber, message: error.message.replace(/^Row \d+:\s*/, '') });
    }
   }
   let created = 0;
   for (const row of validRows) {
    try {
     await onSave({ ...config.defaults, ...row.data, ...(config.duplicateKey ? { allowDuplicateNumber } : {}) }, null);
     created += 1;
    } catch (error) {
     skipped.push({ row: row.rowNumber, message: error.message });
    }
   }
   setReport({ created, skipped });
  } catch (error) {
   setReport({ created: 0, skipped: [{ row: 'File', message: error.message }] });
  } finally {
   setAllowDuplicateNumber(false);
   setBusy(false);
  }
 };

 const toggleSelected = id => setSelected(current => {
  const next = new Set(current);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  return next;
 });

 const applySharedValue = () => {
  if (!selectedField || selected.size === 0 || sharedValue === '__no_change__') return;
  setDrafts(current => {
   const next = { ...current };
   for (const id of selected) next[id] = {
    ...next[id],
    [selectedField.key]: sharedValue,
    ...(config === BULK_RECORD_CONFIGS.jobCard && selectedField.key === 'dateReceivedNA' && sharedValue ? { date: '' } : {}),
   };
   return next;
  });
  setReport(null);
 };

 const saveEdits = async () => {
  const changedRecords = records.filter(record => config.fields.some(field => {
   const original = record[field.key] ?? config.defaults[field.key] ?? (field.type === 'checkbox' ? false : '');
   return drafts[record.id]?.[field.key] !== original;
  }));
  if (!changedRecords.length) {
   setReport({ message: 'No changes to save.', skipped: [] });
   return;
  }
  setBusy(true);
  setReport(null);
  let saved = 0;
  const skipped = [];
  for (const record of changedRecords) {
   const data = { ...config.defaults, ...drafts[record.id] };
   try {
    for (const field of config.fields) {
     const dateCanBeNA = config === BULK_RECORD_CONFIGS.jobCard && field.key === 'date' && data.dateReceivedNA;
     if (field.required && !dateCanBeNA && !String(data[field.key] ?? '').trim()) throw new Error(`${field.label.replace(' *', '')} is required.`);
     if (field.type === 'date' && data[field.key] && !validDate(String(data[field.key]))) throw new Error(`${field.label.replace(' *', '')} must use YYYY-MM-DD.`);
     if (field.type === 'select' && data[field.key] && !field.options.includes(data[field.key])) throw new Error(`${field.label.replace(' *', '')} is not valid.`);
    }
    if (config === BULK_RECORD_CONFIGS.jobCard && data.dateReceivedNA && data.date) throw new Error('Date must be blank when Date N/A is true.');
    if (config === BULK_RECORD_CONFIGS.jobCard && !data.dateReceivedNA && !data.date) throw new Error('Date received is required unless Date N/A is true.');
    if (config === BULK_RECORD_CONFIGS.jobCard && data.status === 'Replaced with new' && !data.replacementModel) throw new Error('Replacement model is required for Replaced with new.');
    if (config === BULK_RECORD_CONFIGS.storeRepair && data.packaging === 'Different box' && !String(data.boxType || '').trim()) throw new Error('Box type is required for Different box.');
    await onSave({ ...data, ...(config.duplicateKey ? { allowDuplicateNumber } : {}) }, record.id);
    saved += 1;
   } catch (error) {
    skipped.push({ row: record[config.duplicateKey] || record.id, message: error.message });
   }
  }
  setReport({ message: `${saved} record${saved === 1 ? '' : 's'} updated.`, skipped });
  setAllowDuplicateNumber(false);
  setBusy(false);
 };

 const downloadExcel = async () => {
  try {
   const XLSX = await loadXlsx();
   downloadExcelTemplate(config, XLSX);
  } catch (error) {
   setReport({ message: `Could not create Excel template: ${error.message}`, skipped: [] });
  }
 };

 const editableValue = selectedField?.type === 'checkbox' ? Boolean(sharedValue) : sharedValue;
 const canApplyShared = selected.size > 0 && selectedField
  && (selectedField.type === 'checkbox' || (selectedField.type === 'select' && sharedValue !== '__no_change__') || String(sharedValue).trim() !== '');

 return <>
  <div className="bulk-tools-launch">
   <button type="button" className="secondary" onClick={() => openDialog('import')}><FileSpreadsheet size={16}/> Bulk create / edit</button>
  </div>
  {open&&<div className="overlay-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) closeDialog(); }}>
   <section className="overlay-card bulk-record-dialog" role="dialog" aria-modal="true" aria-label={`Bulk tools for ${config.label}`}>
    <div className="overlay-header"><h2>Bulk tools · {config.label}</h2><button type="button" className="icon-btn" aria-label="Close dialog" disabled={busy} onClick={closeDialog}><X size={19}/></button></div>
    <div className="segmented bulk-record-tabs" role="tablist" aria-label="Bulk operation">
     <button type="button" role="tab" aria-selected={mode === 'import'} disabled={busy} className={mode === 'import' ? 'selected' : ''} onClick={() => { setMode('import'); setReport(null); setAllowDuplicateNumber(false); }}><Upload size={15}/> Import / create</button>
     <button type="button" role="tab" aria-selected={mode === 'edit'} disabled={busy} className={mode === 'edit' ? 'selected' : ''} onClick={() => openDialog('edit')}><Pencil size={15}/> Edit records</button>
    </div>
    {config.duplicateKey&&<div className="record-continue-option"><button type="button" role="switch" aria-checked={allowDuplicateNumber} aria-label="Allow duplicate record numbers for this bulk operation" disabled={busy} className={`record-continue-toggle ${allowDuplicateNumber?'enabled':''}`} onClick={()=>setAllowDuplicateNumber(value=>!value)}><span/></button><span>Allow existing numbers for this bulk operation</span></div>}
    {mode === 'import' ? <div className="bulk-import-content">
     <p className="muted">Import CSV or Excel (.xlsx). Use the template headers and DD-MM-YYYY dates. Valid rows are saved; invalid rows and {config.duplicateKey&&allowDuplicateNumber?'disallowed duplicates':'duplicates'} are skipped.</p>
     <div className="bulk-template-actions"><button type="button" className="secondary" onClick={() => downloadCsvTemplate(config)}><Download size={15}/> CSV template</button><button type="button" className="secondary" onClick={downloadExcel}><Download size={15}/> Excel template</button></div>
     <label className="bulk-upload-button primary"><Upload size={16}/>{busy ? 'Importing…' : 'Choose CSV or Excel file'}<input type="file" accept=".csv,.xlsx" disabled={busy} onChange={importFile}/></label>
     <div className="bulk-create-entry">
      <div><h3>Create records in a table</h3><p className="muted">Enter each record on its own row. Rows with errors stay here so you can correct them.</p></div>
      {createRows.length===0 ? <div className="empty">No rows. Add a row to start creating records.</div> : <div className="bulk-grid-scroll">
       <table className="bulk-edit-table bulk-create-table">
        <thead><tr>{config.fields.map(field => <th key={field.key}>{field.label}</th>)}<th>Actions</th></tr></thead>
        <tbody>{createRows.map((row,index)=><tr key={row.id}>
         {config.fields.map(field=><td key={field.key}><BulkFieldInput field={field} value={row.data[field.key]} ariaLabel={`${field.label}, row ${index + 1}`} onChange={value=>updateCreateRow(row.id,field.key,value)}/></td>)}
         <td><button type="button" className="icon-btn danger" aria-label={`Remove row ${index + 1}`} disabled={busy} onClick={()=>{setCreateRows(current=>current.filter(item=>item.id!==row.id));setReport(null);}}><Trash2 size={16}/></button></td>
        </tr>)}</tbody>
       </table>
      </div>}
      <div className="bulk-edit-actions">
       <button type="button" className="secondary" disabled={busy} onClick={addCreateRow}><Plus size={15}/> Add row</button>
       <span className="muted tiny">{createRows.length} row{createRows.length===1?'':'s'} ready</span>
       <button type="button" className="primary" disabled={busy||createRows.length===0} onClick={saveCreateRows}>{busy?'Creating…':`Create ${createRows.length} record${createRows.length===1?'':'s'}`}</button>
      </div>
     </div>
    </div> : <div className="bulk-edit-content">
     <p className="muted">Edit cells individually, or select records and apply one shared field value. Leave shared text blank to skip it; clear values directly in the grid.</p>
     <div className="bulk-shared-edit">
      <label>Shared field<select value={sharedFieldKey} onChange={event => {
       const field = config.fields.find(item => item.key === event.target.value);
       setSharedFieldKey(event.target.value);
       setSharedValue(field?.type === 'select' ? '__no_change__' : '');
      }}>
       {config.fields.map(field => <option key={field.key} value={field.key}>{field.label}</option>)}
      </select></label>
      {selectedField&&<label className="bulk-shared-value">{selectedField.label}<BulkFieldInput field={selectedField} value={editableValue} onChange={setSharedValue} allowNoChange={selectedField.type==='select'}/></label>}
      <button type="button" className="secondary" disabled={!canApplyShared} onClick={applySharedValue}>Apply to {selected.size} selected</button>
      <span className="muted tiny">{selected.size} selected · {records.length} records</span>
     </div>
     {records.length===0 ? <div className="empty">No records to edit.</div> : <div className="bulk-grid-scroll"><table className="bulk-edit-table">
      <thead><tr><th><input type="checkbox" aria-label="Select all records" checked={records.length > 0 && selected.size === records.length} onChange={event => setSelected(event.target.checked ? new Set(records.map(record => record.id)) : new Set())}/></th>{config.fields.map(field => <th key={field.key}>{field.label}</th>)}</tr></thead>
      <tbody>{records.map(record=><tr key={record.id}>
       <td><input type="checkbox" aria-label={`Select ${record[config.duplicateKey] || record.id}`} checked={selected.has(record.id)} onChange={() => toggleSelected(record.id)}/></td>
       {config.fields.map(field=><td key={field.key}><BulkFieldInput field={field} value={drafts[record.id]?.[field.key]} onChange={value=>setDrafts(current=>({...current,[record.id]:{...current[record.id],[field.key]:value,...(config===BULK_RECORD_CONFIGS.jobCard&&field.key==='dateReceivedNA'&&value?{date:''}:{})}}))}/></td>)}
      </tr>)}</tbody>
     </table></div>}
     <div className="bulk-edit-actions"><span className="muted tiny">Saving sends only changed records.</span><button type="button" className="primary" disabled={busy||records.length===0} onClick={saveEdits}>{busy?'Saving…':'Save changes'}</button></div>
    </div>}
    {report&&<div className="bulk-import-report" role="status">
     {report.message&&<strong>{report.message}</strong>}
     {report.created!=null&&<strong>{report.created} record{report.created===1?'':'s'} created · {report.skipped.length} skipped</strong>}
     {report.skipped.length>0&&<ul>{report.skipped.map((item,index)=><li key={`${item.row}-${index}`}>Row {item.row}: {item.message}</li>)}</ul>}
    </div>}
   </section>
  </div>}
 </>;
}
