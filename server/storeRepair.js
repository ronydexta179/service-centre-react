import mongoose from 'mongoose';

const storeRepairSchema = new mongoose.Schema({
  store: { type: String, enum: ['MainStore', 'Spare store'], required: true },
  jobCardOrCustomer: { type: String, required: true, trim: true, maxlength: 120 },
  contact: { type: String, required: true, trim: true, maxlength: 120 },
  category: { type: String, enum: ['Mobile phone', 'Tablet', 'Laptop', 'Desktop', 'TV', 'Appliance', 'Printer', 'Audio', 'Accessory', 'Other'], default: 'Other', required: true, trim: true },
  model: { type: String, required: true, trim: true, maxlength: 120 },
  serial: { type: String, required: true, trim: true, maxlength: 120 },
  status: { type: String, required: true, trim: true, maxlength: 120 },
  issue: { type: String, required: true, trim: true, maxlength: 2000 },
  packaging: { type: String, enum: ['Original box', 'Different box'], required: true },
  boxType: { type: String, trim: true, maxlength: 120, default: '', required() { return this.packaging === 'Different box'; } },
  createdBy: { type: String, default: '', trim: true },
  updatedBy: { type: String, default: '', trim: true },
}, { timestamps: true, versionKey: false });

storeRepairSchema.pre('validate', function () {
  if (this.packaging === 'Original box') this.boxType = '';
});

export const StoreRepair = mongoose.model('StoreRepair', storeRepairSchema);
