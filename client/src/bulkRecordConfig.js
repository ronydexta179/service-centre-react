const jobStatuses = ['Pending', 'Ready', 'Waiting-Spare', 'Collected', 'Replaced with new'];
const applianceStatuses = ['Pending', 'Ready', 'Waiting-Spare'];
export const STORE_REPAIR_CATEGORIES = ['Mobile phone', 'Tablet', 'Laptop', 'Desktop', 'TV', 'Appliance', 'Printer', 'Audio', 'Accessory', 'Other'];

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
  defaults: { status: 'Pending', technician: '', purchaseDate: '' },
  fields: [
   textField('date', 'Date *', true, 'date'),
   textField('item', 'Item *', true),
   textField('model', 'Model *', true),
   textField('name', 'Customer name *', true),
   textField('contact', 'Contact *', true),
   textField('location', 'Location *', true),
   textField('issue', 'Issue *', true),
   selectField('status', 'Status *', applianceStatuses, true),
   textField('technician', 'Technician'),
   textField('purchaseDate', 'Date of purchase', false, 'date'),
  ],
 },
 deliveryNote: {
  label: 'Delivery notes',
  defaults: {},
  fields: [
   textField('location', 'Location *', true),
   textField('deliveryDate', 'Delivery date *', true, 'date'),
   textField('item', 'Item *', true),
   textField('model', 'Model *', true),
   textField('serial', 'Serial *', true),
  ],
 },
 storeRepair: {
  label: 'Store repair items',
  defaults: { category: 'Other', status: '', packaging: '', boxType: '' },
  fields: [
   textField('jobCardOrCustomer', 'Job card or customer *', true),
   textField('contact', 'Contact *', true),
   selectField('category', 'Category *', STORE_REPAIR_CATEGORIES, true),
   textField('model', 'Model *', true),
   textField('serial', 'Serial *', true),
   textField('status', 'Status *', true),
   textField('issue', 'Issue *', true),
   selectField('packaging', 'Packaging *', ['Original box', 'Different box'], true),
   textField('boxType', 'Box type'),
  ],
 },
};
