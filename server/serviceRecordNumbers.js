export function recordNumberKey(recordType, number) {
  const value = typeof number === 'string' ? number.trim().toLowerCase() : '';
  return value ? `${recordType === 'gatePass' ? 'gatePass' : 'jobCard'}:${value}` : '';
}

export function recordNumberFilter(recordType, number, excludeId) {
  const value = typeof number === 'string' ? number.trim() : '';
  const escaped = value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const filter = recordType === 'gatePass'
    ? { recordType: 'gatePass', gatePassNumber: { $regex: `^${escaped}$`, $options: 'i' } }
    : { recordType: { $ne: 'gatePass' }, jobCard: { $regex: `^${escaped}$`, $options: 'i' } };
  if (excludeId) filter._id = { $ne: excludeId };
  return filter;
}

export async function withRecordNumberLock(mongoose, NumberLock, key, work) {
  if (!key) throw Object.assign(new Error('Record number is required.'), { statusCode: 400 });
  try {
    await NumberLock.updateOne({ _id: key }, { $setOnInsert: { revision: 0 } }, { upsert: true });
  } catch (error) {
    if (error.code !== 11000) throw error;
  }
  const session = await mongoose.startSession();
  try {
    return await session.withTransaction(async () => {
      await NumberLock.updateOne({ _id: key }, { $inc: { revision: 1 } }, { session });
      return work(session);
    });
  } finally {
    await session.endSession();
  }
}

function numberFor(type, record) {
  return type === 'gatePass' ? record.gatePassNumber : record.jobCard;
}

function typeFor(type) {
  return type === 'gatePass' ? 'gatePass' : 'jobCard';
}

async function assertNumberAvailable(Model, type, number, excludeId, session) {
  if (await Model.exists(recordNumberFilter(type, number, excludeId)).session(session)) {
    const label = type === 'gatePass' ? 'Gate pass' : 'Job card';
    throw Object.assign(new Error(`${label} number already exists. Enable duplicate numbers to save it anyway.`), { statusCode: 409 });
  }
}

export async function createNumberedRecord(mongoose, Model, NumberLock, fields, actor, allowDuplicate) {
  const type = typeFor(fields.recordType);
  const number = numberFor(type, fields);
  return withRecordNumberLock(mongoose, NumberLock, recordNumberKey(type, number), async session => {
    if (!allowDuplicate) await assertNumberAvailable(Model, type, number, null, session);
    const record = new Model({ ...fields, createdBy: actor, updatedBy: actor });
    await record.save({ session });
    return record;
  });
}

export async function updateNumberedRecord(mongoose, Model, NumberLock, id, changes, actor, allowDuplicate) {
  const record = await Model.findById(id);
  if (!record) throw Object.assign(new Error('Record not found.'), { statusCode: 404 });
  const type = typeFor(changes.recordType ?? record.recordType);
  const number = numberFor(type, { ...record.toObject(), ...changes });
  const key = recordNumberKey(type, number);
  return withRecordNumberLock(mongoose, NumberLock, key, async session => {
    const current = await Model.findById(id).session(session);
    if (!current) throw Object.assign(new Error('Record not found.'), { statusCode: 404 });
    const currentType = typeFor(current.recordType);
    const targetType = typeFor(changes.recordType ?? currentType);
    const targetNumber = numberFor(targetType, { ...current.toObject(), ...changes });
    if (recordNumberKey(targetType, targetNumber) !== key) {
      throw Object.assign(new Error('Record changed while saving. Please try again.'), { statusCode: 409 });
    }
    const unchanged = recordNumberKey(currentType, numberFor(currentType, current)) === key;
    if (!unchanged && !allowDuplicate) await assertNumberAvailable(Model, targetType, targetNumber, current._id, session);
    current.set(changes);
    current.updatedBy = actor;
    await current.save({ session });
    return current;
  });
}
