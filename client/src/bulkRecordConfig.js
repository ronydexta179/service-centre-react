import { APPLIANCE_STATUSES } from './applianceUtils';

const jobStatuses = ['Pending', 'Ready', 'Waiting-Spare', 'Collected', 'Replaced with new'];
const textField = (key, label, required = false, type = 'text') => ({ key, label, required, type });
const selectField = (key, label, options, required = false) => ({ key, label, required, type: 'select', options });

export const BULK_RECORD_CONFIGS = {
 jobCard: {
  label: 'Job cards',
  defaults: { recordType: 'jobCard', dateReceivedNA: false, replacementModel: '', status: 'Pending', readyCategory: '', technician: '', customerName: '' },
  duplicateKey: 'jobCard',
  fields: [
   textField('jobCard', 'Job card *', true),
   textField('date', 'Date received', false, 'date'),
   { key: 'dateReceivedNA', label: 'Date N/A', type: 'checkbox' },
   textField('itemType', 'Item type'),
   textField('model', 'Model *', true),
   textField('replacementModel', 'Replacement model'),
   textField('serial', 'Serial'),
   textField('issue', 'Issue *', true),
   selectField('status', 'Status *', jobStatuses, true),
   selectField('readyCategory', 'Ready category', ['', 'Pending Collection', 'Collected']),
   textField('contact', 'Contact *', true),
   textField('technician', 'Technician'),
   textField('customerName', 'Customer name'),
  ],
 },
 gatePass: {
  label: 'Gate passes',
  defaults: { recordType: 'gatePass', itemType: '' },
  duplicateKey: 'gatePassNumber',
  fields: [
   textField('gatePassNumber', 'Gate pass number *', true),
   textField('itemType', 'Item type'),
   textField('model', 'Model *', true),
   textField('serial', 'Serial *', true),
   textField('collectionDate', 'Collection date *', true, 'date'),
   textField('destination', 'Destination *', true),
   textField('clientName', 'Client name *', true),
  ],
 },
 appliance: {
  label: 'Home appliances',
  defaults: { status: 'Pending booking', technician: '', workDate: '', purchaseDate: '' },
  fields: [
   textField('date', 'Date *', true, 'date'),
   textField('item', 'Item *', true),
   textField('model', 'Model *', true),
   textField('name', 'Customer name *', true),
   textField('contact', 'Contact *', true),
   textField('location', 'Location *', true),
   textField('issue', 'Issue *', true),
   selectField('status', 'Status *', APPLIANCE_STATUSES, true),
   textField('technician', 'Technician'),
   textField('workDate', 'Scheduled work date', false, 'date'),
   textField('purchaseDate', 'Date of purchase', false, 'date'),
  ],
 },
 deliveryNote: {
  label: 'Delivery notes',
  defaults: {},
  fields: [
   textField('fromWhere', 'From where *', true),
   textField('toWhere', 'To where *', true),
   textField('deliveryDate', 'Date delivered *', true, 'date'),
   textField('item', 'Type *', true),
   textField('model', 'Model *', true),
   textField('serial', 'Serial *', true),
  ],
 },
 storeRepair: {
  label: 'Store repair items',
  defaults: { category: '', status: '', packaging: '', boxType: '' },
  fields: [
   textField('jobCardOrCustomer', 'Job card or customer *', true),
   textField('contact', 'Contact *', true),
   textField('category', 'Category *', true),
   textField('model', 'Model *', true),
   textField('serial', 'Serial *', true),
   textField('status', 'Status *', true),
   textField('issue', 'Issue *', true),
   selectField('packaging', 'Packaging *', ['Original box', 'Different box'], true),
   textField('boxType', 'Box type'),
  ],
 },
};
