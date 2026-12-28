import mongoose from 'mongoose';

const technicianSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true, maxlength: 120 },
  normalizedName: { type: String, required: true, trim: true, lowercase: true, unique: true },
  contact: { type: String, default: '', trim: true, maxlength: 120 },
  specialization: { type: String, default: '', trim: true, maxlength: 120 },
  assignmentRevision: { type: Number, default: 0, select: false },
}, { timestamps: true, versionKey: false });

export const ApplianceTechnician = mongoose.model('ApplianceTechnician', technicianSchema);

const dateField = {
  type: String,
  default: '',
  validate: {
    validator(value) {
      if (!value) return true;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
      const date = new Date(`${value}T00:00:00Z`);
      return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
    },
    message: 'Date must be a valid calendar date in YYYY-MM-DD format.',
  },
};

const homeApplianceSchema = new mongoose.Schema({
  date: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
  item: { type: String, required: true, trim: true },
  model: { type: String, required: true, trim: true },
  name: { type: String, required: true, trim: true },
  contact: { type: String, required: true, trim: true },
  location: { type: String, required: true, trim: true },
  issue: { type: String, required: true, trim: true },
  status: { type: String, enum: ['Pending', 'Ready', 'Waiting-Spare', 'Pending booking', 'Booked', 'In progress', 'Job completed'], default: 'Pending booking' },
  technician: { type: String, default: '', trim: true },
  workDate: dateField,
  purchaseDate: {
    type: String,
    default: '',
    validate: { validator: value => !value || /^\d{4}-\d{2}-\d{2}$/.test(value), message: 'Date of purchase must use YYYY-MM-DD format.' },
  },
  createdBy: { type: String, default: '', trim: true },
  updatedBy: { type: String, default: '', trim: true },
}, { timestamps: true, versionKey: false });

export const HomeAppliance = mongoose.model('HomeAppliance', homeApplianceSchema);

export async function validateApplianceBooking(record, findTechnician) {
  const technician = String(record.technician || '').trim();
  if (record.status === 'Ready') record.status = 'Job completed';
  else if (record.status === 'Waiting-Spare') record.status = 'In progress';
  else if (!record.status || record.status === 'Pending') record.status = technician ? 'Booked' : 'Pending booking';
  if (!technician) {
    if (record.workDate) throw Object.assign(new Error('Choose a technician before setting a work date.'), { statusCode: 400 });
    if (record.status === 'Booked') throw Object.assign(new Error('Choose a technician for a booked job.'), { statusCode: 400 });
    return;
  }
  const match = await findTechnician(technician.toLowerCase());
  if (!match) throw Object.assign(new Error(`Technician "${technician}" is not in the technician register.`), { statusCode: 400 });
  if (!record.workDate) throw Object.assign(new Error('A work date is required when a technician is assigned.'), { statusCode: 400 });
  if (record.status === 'Pending booking') record.status = 'Booked';
  record.technician = match.name;
}

async function inTransaction(mongooseInstance, work) {
  const session = await mongooseInstance.startSession();
  try {
    return await session.withTransaction(() => work(session));
  } finally {
    await session.endSession();
  }
}

function technicianAssignmentFilter(name) {
  const escapedName = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return { technician: { $regex: `^\\s*${escapedName}\\s*$`, $options: 'i' } };
}

export async function saveApplianceBooking(mongooseInstance, Technician, Appliance, data, id) {
  return inTransaction(mongooseInstance, async session => {
    const record = id ? await Appliance.findById(id).session(session) : new Appliance(data);
    if (!record) return null;
    if (id) record.set(data);
    await validateApplianceBooking(record, normalizedName => Technician.findOneAndUpdate(
      { normalizedName }, { $inc: { assignmentRevision: 1 } }, { session, returnDocument: 'after' },
    ));
    return record.save({ session });
  });
}

export async function updateApplianceTechnician(mongooseInstance, Technician, Appliance, id, fields) {
  return inTransaction(mongooseInstance, async session => {
    const technician = await Technician.findById(id).session(session);
    if (!technician) return null;
    const oldName = technician.name;
    technician.set({ ...fields, normalizedName: fields.name.toLowerCase() });
    await technician.save({ session });
    if (oldName !== technician.name) {
      await Appliance.updateMany(
        technicianAssignmentFilter(oldName),
        { $set: { technician: technician.name } },
        { session, timestamps: false },
      );
    }
    return { technician, previousName: oldName };
  });
}

export async function deleteApplianceTechnician(mongooseInstance, Technician, Appliance, id, expectedName) {
  return inTransaction(mongooseInstance, async session => {
    const technician = await Technician.findById(id).session(session);
    if (!technician) return null;
    if (technician.name !== expectedName) throw Object.assign(new Error('Technician changed. Refresh the list and try again.'), { statusCode: 409 });
    await technician.deleteOne({ session });
    const filter = technicianAssignmentFilter(technician.name);
    const jobs = await Appliance.find(filter).select('_id status').session(session).lean();
    await Appliance.updateMany(
      { ...filter, status: { $in: ['Ready', 'Job completed'] } },
      { $set: { technician: '', workDate: '', status: 'Job completed' } },
      { session, timestamps: false },
    );
    await Appliance.updateMany(
      { ...filter, status: { $nin: ['Ready', 'Job completed'] } },
      { $set: { technician: '', workDate: '', status: 'Pending booking' } },
      { session, timestamps: false },
    );
    return {
      name: technician.name,
      jobs: jobs.map(job => ({ id: job._id.toString(), status: ['Ready', 'Job completed'].includes(job.status) ? 'Job completed' : 'Pending booking' })),
    };
  });
}
