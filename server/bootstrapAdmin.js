import { firebaseAuth } from './firebaseAdmin.js';

const email = process.argv[2]?.trim();
if (!email || !process.env.FIREBASE_PROJECT_ID) {
  console.error('Usage: node server\\bootstrapAdmin.js <existing-admin-email> (FIREBASE_PROJECT_ID must be configured)');
  process.exitCode = 1;
} else {
  try {
    const account = await firebaseAuth.getUserByEmail(email);
    if (account.disabled) throw new Error('The account is disabled. Enable it before assigning the administrator role.');
    await firebaseAuth.setCustomUserClaims(account.uid, { ...account.customClaims, role: 'general-admin' });
    console.log(`General admin role assigned to ${account.email} in project ${process.env.FIREBASE_PROJECT_ID}.`);
  } catch (error) {
    console.error('Could not assign the General admin role:', error.message);
    process.exitCode = 1;
  }
}
