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

const historySchema = new mongoose.Schema({
  event: { type: String, required: true },
  status: { type: String, default: '' },
  technician: { type: String, default: '' },
  workDate: { type: String, default: '' },
  by: { type: String, default: '' },
  at: { type: Date, required: true },
}, { _id: false });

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
  technicianArchived: { type: Boolean, default: false },
  workDate: dateField,
  purchaseDate: {
    type: String,
    default: '',
    validate: { validator: value => !value || /^\d{4}-\d{2}-\d{2}$/.test(value), message: 'Date of purchase must use YYYY-MM-DD format.' },
  },
  createdBy: { type: String, default: '', trim: true },
  updatedBy: { type: String, default: '', trim: true },
  history: [historySchema],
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

function bookingState(record) {
  const name = String(record.technician || '').trim();
  const completed = ['Ready', 'Job completed'].includes(record.status);
  let status = record.status;
  if (completed) status = 'Job completed';
  else if (status === 'Waiting-Spare') status = 'In progress';
  else if (!status || status === 'Pending') status = name ? 'Booked' : 'Pending booking';
  return { status, completed, technician: record.technicianArchived && !completed ? '' : name, workDate: record.workDate || '' };
}

function historyEvents(before, record) {
  const after = bookingState(record);
  const at = new Date();
  const entry = event => ({ event, status: after.status, technician: after.technician, workDate: after.workDate, by: record.updatedBy || '', at });
  if (!before) return ['registered', after.technician && 'assigned', after.completed && 'completed'].filter(Boolean).map(entry);
  const events = [];
  if (before.completed && !after.completed) events.push('reopened');
  if (before.technician.toLowerCase() !== after.technician.toLowerCase()) {
    events.push(!after.technician ? 'unassigned' : before.technician ? 'reassigned' : 'assigned');
  }
  if (!before.completed && after.completed) events.push('completed');
  if (!events.length && before.status !== after.status) events.push('status');
  if (!events.length && before.workDate !== after.workDate) events.push('rescheduled');
  return events.map(entry);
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
  return { technician: { $regex: `^\\s*${escapedName}\\s*$`, $options: 'i' }, technicianArchived: { $ne: true } };
}

export async function saveApplianceBooking(mongooseInstance, Technician, Appliance, data, id, { requireUnassigned = false, requireOngoing = false } = {}) {
  return inTransaction(mongooseInstance, async session => {
    const record = id ? await Appliance.findById(id).session(session) : new Appliance(data);
    if (!record) return null;
    if (requireUnassigned && ((!record.technicianArchived && String(record.technician || '').trim()) || ['Ready', 'Job completed'].includes(record.status))) {
      throw Object.assign(new Error('This job is no longer awaiting assignment. Refresh dispatch and try again.'), { statusCode: 409 });
    }
    if (requireOngoing && (record.technicianArchived || !String(record.technician || '').trim() || ['Ready', 'Job completed'].includes(record.status))) {
      throw Object.assign(new Error('This job is no longer ongoing. Refresh the job list and try again.'), { statusCode: 409 });
    }
    const archivedName = record.technicianArchived ? record.technician : '';
    const before = id ? bookingState(record) : null;
    if (id) record.set(data);
    if (archivedName && String(record.technician || '').trim().toLowerCase() === archivedName.trim().toLowerCase() && ['Ready', 'Job completed'].includes(record.status)) {
      record.technician = archivedName;
      return record.save({ session });
    }
    record.technicianArchived = false;
    await validateApplianceBooking(record, normalizedName => Technician.findOneAndUpdate(
      { normalizedName }, { $inc: { assignmentRevision: 1 } }, { session, returnDocument: 'after' },
    ));
    const events = historyEvents(before, record);
    if (events.length) record.history = [...(record.history || []), ...events];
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

export async function deleteApplianceTechnician(mongooseInstance, Technician, Appliance, id, expectedName, reassignments, actor = '') {
  if (!Array.isArray(reassignments)) throw Object.assign(new Error('Job reassignments are required.'), { statusCode: 400 });
  const selections = new Map();
  for (const selection of reassignments) {
    if (!selection || typeof selection.jobId !== 'string' || typeof selection.technicianId !== 'string' ||
        !mongooseInstance.isValidObjectId(selection.jobId) || !mongooseInstance.isValidObjectId(selection.technicianId) ||
        typeof selection.workDate !== 'string' || !selection.workDate || !dateField.validate.validator(selection.workDate) ||
        String(selection.technicianId) === String(id) || selections.has(String(selection.jobId))) {
      throw Object.assign(new Error('Each ongoing job needs a valid replacement technician and work date.'), { statusCode: 400 });
    }
    selections.set(String(selection.jobId), selection);
  }
  return inTransaction(mongooseInstance, async session => {
    const technician = await Technician.findById(id).session(session);
    if (!technician) return null;
    if (technician.name !== expectedName) throw Object.assign(new Error('Technician changed. Refresh the list and try again.'), { statusCode: 409 });
    const filter = technicianAssignmentFilter(technician.name);
    const jobs = await Appliance.find(filter).select('_id status technician workDate').session(session).lean();
    const ongoing = jobs.filter(job => !['Ready', 'Job completed'].includes(job.status));
    if (ongoing.length !== selections.size || ongoing.some(job => !selections.has(String(job._id)))) {
      throw Object.assign(new Error('Ongoing jobs changed. Close this dialog and try again.'), { statusCode: 409 });
    }
    await technician.deleteOne({ session });
    const replacements = new Map();
    for (const technicianId of [...new Set([...selections.values()].map(item => String(item.technicianId)))].sort()) {
      const replacement = await Technician.findOneAndUpdate(
        { _id: technicianId }, { $inc: { assignmentRevision: 1 } }, { session, returnDocument: 'after' },
      );
      if (!replacement) throw Object.assign(new Error('A replacement technician is no longer available. Close this dialog and try again.'), { statusCode: 409 });
      replacements.set(technicianId, replacement.name);
    }
    await Appliance.updateMany(
      { ...filter, status: { $in: ['Ready', 'Job completed'] } },
      { $set: { technicianArchived: true } },
      { session, timestamps: false },
    );
    for (const job of ongoing) {
      const selection = selections.get(String(job._id));
      const replacement = replacements.get(String(selection.technicianId));
      await Appliance.updateOne(
        { ...filter, _id: job._id },
        {
          $set: { technician: replacement, workDate: selection.workDate, status: 'In progress' },
          $push: { history: { event: 'reassigned', status: 'In progress', technician: replacement, workDate: selection.workDate, by: actor, at: new Date() } },
        },
        { session, timestamps: false },
      );
    }
    return {
      name: technician.name,
      jobs: jobs.map(job => {
        const selection = selections.get(String(job._id));
        if (selection) return { id: String(job._id), technician: replacements.get(String(selection.technicianId)), workDate: selection.workDate, status: 'In progress', technicianArchived: false };
        if (['Ready', 'Job completed'].includes(job.status)) return { id: String(job._id), technicianArchived: true };
        throw new Error('An ongoing job is missing its reassignment.');
      }),
    };
  });
}
