import mongoose from 'mongoose';

const callSchema = new mongoose.Schema({
  callerName: { type: String, required: true, trim: true },
  contact: { type: String, required: true, trim: true, maxlength: 120 },
  recordedDate: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
  recordedTime: { type: String, required: true, match: /^(?:[01]\d|2[0-3]):[0-5]\d$/ },
  hasItem: { type: Boolean, default: false },
  itemType: { type: String, default: '', trim: true, maxlength: 120 },
  model: { type: String, default: '', trim: true, maxlength: 120 },
  issue: { type: String, required: true, trim: true },
  status: { type: String, enum: ['Pending', 'Sorted'], default: 'Pending' },
  createdBy: { type: String, default: '', trim: true },
  updatedBy: { type: String, default: '', trim: true },
}, { timestamps: true, versionKey: false });

export const CallRecord = mongoose.model('CallRecord', callSchema);
