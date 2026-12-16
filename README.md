# Service Centre Records

A React/Vite service-record system with Firebase Authentication, MongoDB persistence, and Socket.IO live updates.

## Architecture
- `client/` contains the React/Vite application.
- `server/` contains the Express, Mongoose, Firebase Admin, and Socket.IO API.
- The root workspace runs scripts for both folders.
- Firebase Authentication handles email/password sign-in and password setup; General admins create accounts and assign roles.
- Firebase verifies login credentials, while the API exchanges the Firebase token for a signed JWT session stored in an HttpOnly cookie. API and Socket.IO requests verify this JWT, and sign-out clears the server session.
- Each account has an administrator-assigned display name, recorded on created and updated records.
- The Express API verifies Firebase ID tokens with Firebase Admin before allowing record access.
- MongoDB stores service records, petty cash entries, home appliance records, store repair items, and client invoices through Mongoose.
- Google Sheets receives an automatic backup of created and updated MongoDB records. A MongoDB outbox retries failed sheet writes.
- Socket.IO notifies signed-in clients to refresh after a record is created, changed, or deleted.
- General admins and supervisors can access the existing service-record pages; only General admins can manage accounts. AC admins have a separate placeholder workspace and cannot access existing records or realtime notifications.

## Setup
Requirements: Node.js 20 or later, a MongoDB instance (local or Atlas), and a Firebase project.

1. In Firebase Console, enable Email/Password and, if desired, Google under Authentication → Sign-in method, add the app's domain to authorized domains, and add a Web App. Configure Firebase's password reset email template and delivery so invited users can set their password. Google sign-in works only for an account assigned a role by an administrator.
2. Copy `client/.env.example` to `client/.env` and add the Firebase Web App config values to the `VITE_FIREBASE_*` variables.
3. Set `FIREBASE_PROJECT_ID` to the same Firebase project ID.
4. Configure Firebase Admin credentials. For local development, create a service-account key in Firebase Console → Project settings → Service accounts, place it at `.credentials/firebase-admin.json`, and keep it private. Alternatively, configure Application Default Credentials and update `GOOGLE_APPLICATION_CREDENTIALS` as needed. In production, use the hosting provider's workload identity/managed credentials instead of a downloaded key.
5. Create a Google spreadsheet, enable the Google Sheets API, and share the spreadsheet with the service-account email as an Editor. The server creates the required tabs and column headers automatically. Set `GOOGLE_SHEETS_SPREADSHEET_ID` to the ID in the spreadsheet URL. The service account can be the Firebase Admin account; set `GOOGLE_SHEETS_SERVICE_ACCOUNT_PATH` to use a separate key file, or use Application Default Credentials.
6. Copy `server/.env.example` to `server/.env`, set `FIREBASE_PROJECT_ID`, and set `MONGODB_URI` to a MongoDB connection string with a database name, such as `mongodb://127.0.0.1:27017/service-centre` or an Atlas `mongodb+srv://.../service-centre`. Set the Google Sheets variables described above.
   - For MongoDB Atlas, add the machine's public IP under **Security > Network Access** and allow its database user to access the target database.
7. Install dependencies with `npm install`.
8. Set `JWT_SECRET` to a long random secret in `server/.env`. Optionally set `JWT_EXPIRES_IN` (default `12h`). Never use the development fallback secret in production.

The spreadsheet has separate tabs for Job Cards, Gate Passes, Petty Cash Entries, Petty Cash Fund Loads, Home Appliances, Calls, Delivery Notes, Store Repairs, and Invoices. MongoDB IDs are stored in a hidden first column for upserts; edit histories, created/updated timestamps, and usernames remain in MongoDB and are not exported to Sheets. Existing records are queued for a one-time backfill the first time the server starts with Sheets configured. New records and edits are upserted by MongoDB ID, and failed copies are retried from the MongoDB backup queue. Records deleted from MongoDB are intentionally retained in Sheets as backups. Keep service-account keys private and never commit them.

Firestore is not used; no Firestore database or rules are needed.

## Run locally
Start the API in one terminal:

```bash
npm run server
```

Start the frontend in another terminal:

```bash
npm run dev
```

Open the Vite URL (usually http://localhost:5173). The API listens on port 3001 by default. `VITE_API_URL`, `API_PORT`, and `CLIENT_ORIGIN` can be changed in `.env` for a different setup.

## Roles and first administrator

The first General admin must already exist in Firebase Authentication. With the server's Firebase project and administrator credentials configured, run this once from the repository root, replacing the email with the intended existing account:

```powershell
node server\bootstrapAdmin.js admin@example.com
```

Verify that `FIREBASE_PROJECT_ID` and the credentials refer to the intended project before running the command. The command modifies the account's custom claims. The administrator can then sign in and open **Accounts** to create users by name, email and role. Firebase sends a password-reset link for the new user to set a password. The page shows separate account-created and email-requested confirmations; if sending fails, use **Resend setup email**. Email delivery and expiry are controlled by Firebase, so users should also check their spam folder.

Existing accounts without a role cannot access the API. A General admin can assign them a role from **Accounts** after verifying their identity. A role change takes effect on subsequent API requests; users should sign in again to update their workspace. Accounts can be disabled in Firebase Authentication. General admins cannot change their own role through the app.

The sign-in screen no longer offers registration. Firebase's public authentication API may still allow users to create Firebase identities when email/password sign-in is enabled; those identities have no application access unless a General admin explicitly assigns a role. Do not assign access to an existing identity without verifying its owner. Deploy the frontend and API together: older server versions do not enforce roles.

## Netlify frontend deployment

Netlify hosts the frontend; deploy the Express API separately. From the repository root, use `npm run build` as the build command and `client/dist` as the publish directory. Set the `VITE_FIREBASE_*` variables. The production API origin is set by `VITE_API_URL` in `netlify.toml`, which overrides the same variable in the Netlify UI; update it there if the API moves. Add the Netlify domain to Firebase Authentication's authorized domains and set `CLIENT_ORIGIN` on the API host to the Netlify site's HTTPS origin.

`API_PORT` and `CLIENT_ORIGIN` are server settings and do not need to be set on Netlify. `netlify.toml` excludes these settings and `VITE_API_URL` from secret scanning to avoid false positives; it overrides the same setting in the Netlify UI. Never put credentials in these values. Keep secret scanning enabled for real secrets, and note that Vite embeds `VITE_*` values in the public frontend.

## Render server deployment

Use the repository root for the service. Configure Render with build command `npm install` and start command `npm run start`. Set `NODE_ENV=production`, `MONGODB_URI`, `FIREBASE_PROJECT_ID`, `JWT_SECRET`, and `FIREBASE_SERVICE_ACCOUNT_JSON` in the Render environment. Set `CLIENT_ORIGIN` to the frontend HTTPS origin or leave it unset for same-origin deployments.

The `FIREBASE_SERVICE_ACCOUNT_JSON` value must be the complete service-account JSON, and its `project_id` must match `FIREBASE_PROJECT_ID`. Startup will report a specific configuration error if the JSON is malformed or the projects differ.

## Railway deployment

Deploy this repository as a single Railway service. Railway provides `PORT` automatically.

Build and start commands are configured in `railway.json`:

- Build: `npm run build`
- Start: `npm run start`
- Health check: `/health`

Set these Railway variables:

- `NODE_ENV=production`
- `MONGODB_URI=<MongoDB connection string>`
- `FIREBASE_PROJECT_ID=<Firebase project ID>`
- `JWT_SECRET=<long random secret>`
- `FIREBASE_SERVICE_ACCOUNT_JSON=<complete Firebase service-account JSON>`
- `CLIENT_ORIGIN=<comma-separated allowed frontend origins>` (optional for same-origin Railway deployment)
- `GOOGLE_SHEETS_SPREADSHEET_ID=<spreadsheet ID>` (optional)
- `GOOGLE_SHEETS_SERVICE_ACCOUNT_JSON=<complete Sheets service-account JSON>` (optional)
- `JWT_EXPIRES_IN=12h` (optional)

For Firebase client variables, set the `VITE_FIREBASE_*` variables in Railway and leave `VITE_API_URL` empty so the built app calls the same Railway origin. Firebase Console must also authorize the Railway domain under Authentication > Settings > Authorized domains.

## Service record fields
The MongoDB `servicerecords` collection stores two record types. Job cards retain `jobCard`, `date` (YYYY-MM-DD, or marked N/A with `dateReceivedNA`), `itemType`, `model`, `replacementModel`, `serial`, `issue`, `status`, `readyCategory`, `contact`, `technician`, and `remarks`. Gate passes store `gatePassNumber`, `itemType`, `model`, `serial`, `collectionDate` (YYYY-MM-DD), `destination`, and `clientName`. Job-card numbers must be unique across service records; MongoDB enforces this and duplicate submissions return a conflict. If existing duplicate numbers prevent the unique index from being created, resolve them in MongoDB before restarting the API. Type in the item-type field to see matching options; when there is no exact match, choose **Create** at the top of the dropdown to add the typed option. Hover over an option and use its delete icon to remove an unused type; types used by existing records cannot be deleted. Enable **Add another record after saving** to keep the form open and clear it after each successful save. Existing record types are included in the list, and reports can be filtered by item type. Older records without a type appear as `Uncategorized`. Existing records without a `recordType` are treated as job cards. Job-card statuses are `Pending`, `Ready`, `Waiting-Spare`, `Collected`, and `Replaced with new`; the replacement model is required for the last status. Ready categories are `Pending Collection`, `Collected`, or empty. When a gate pass is registered or edited, matching job cards with the same model and serial are automatically marked `Collected`. Service records also store `createdBy` and `updatedBy`; register tables and reports display both usernames.

## Finance, petty cash, and home appliance registers
The Finance sidebar screen opens on Overview, with quick-access buttons below the summary cards for the Petty cash and Invoices views. Each overview card has a week/month selector; choosing a week also allows a specific weekday. The petty-cash card can switch between funds, expenses, and cumulative balance. Invoice totals represent amounts invoiced; payment collection is not tracked.

Petty-cash entries store `date`, `time` (HH:mm), `whereUsed`, and a positive `amount` in the `pettycashentries` collection. Fund loads store a date, time, and positive amount in `pettycashfundloads`. The overview calculates period funds and expenses, and the cumulative balance as loaded funds minus expenses. The Home appliances page stores `date`, `item` (selected from the shared item-type list), `model`, `name`, `contact`, `location`, `issue`, `status` (`Pending`, `Ready`, or `Waiting-Spare`), optional `technician`, and optional `purchaseDate` in the `homeappliances` collection. Registers support adding, editing, and deleting entries through authenticated API endpoints.

The Calls register stores `callerName`, `recordedDate` (YYYY-MM-DD), `recordedTime` (HH:mm), `issue`, and `status` (`Pending` or `Sorted`) in the `callrecords` collection. The Pending calls sidebar page has Pending and Archive tabs. Calls marked Sorted appear in the Archive tab; pending calls can also be marked sorted directly from their list.

Invoice records are stored in MongoDB and backed up to the Invoices spreadsheet tab. Invoice numbers are generated automatically. Each invoice requires an invoice date, client name and contact, billing address, payment terms, and at least one item with a description, quantity, and unit price. Currency is KES; the entered VAT rate is applied to the calculated subtotal. Client email, due date, bank, PayBill number, and account number are optional. Payment details appear on the invoice preview, printout, and downloaded PDF. Every invoice has a payment confirmation status of `Pending Payment` or `Already Paid`, which can be changed directly in the invoice list and is included in previews, PDFs, and spreadsheet backups. The Finance overview sums invoice totals by invoice date.

The Delivery notes register stores `location`, `deliveryDate` (YYYY-MM-DD), `item`, `model`, and `serial` in the `receivenotes` collection. Use the Delivery notes sidebar page to add, edit, search, sort, or delete delivery records.

The Store repairs sidebar page first asks users to select MainStore or Spare store. Each store has a separate searchable register for items waiting for repair. Users can add, edit, or delete items with a job-card number or customer name, contact, model, serial, free-text status, issue, and packaging. Choosing a different box requires a box type name. Items are stored in MongoDB and backed up to the Store Repairs spreadsheet tab.

The All records page groups service records, petty cash entries, home appliance records, delivery notes, and pending/archive calls under read-only category tabs with search and sorting. Use the Finance sidebar overview and its quick-access buttons for petty-cash and invoice workflows, and the Home appliances, Delivery notes, and Pending calls sidebar pages to manage those entries. Editing an existing service record, petty cash entry, appliance, delivery note, or call opens an overlay form.

## Build and reporting
Run `npm run build` for a production frontend build, then `npm run preview` to serve it locally. Weekly reports use Monday–Sunday weeks; monthly reports use calendar months. All-time reports include all records, with optional inclusive from/to date filters; records without dates appear only when neither filter is set. The report categories are IN / OUT WARD, Home appliances, Finance, Delivery notes, and Calls. Ward reports use job-card registration and gate-pass collection dates; each recorded item is counted as quantity 1. IN and OUT percentages are each calculated as a share of all IN plus OUT movements, not as a completion rate. Home appliances are reported by registration date and current status; delivery notes by delivery date and item type; calls by recorded date and current status. Finance reports include invoice totals and petty-cash activity for the period plus the cumulative petty-cash balance through the selected end date. Finance percentages show the share of invoices by payment status, based on invoice counts rather than values or cash transactions. Each breakdown uses the filtered records in its category. Reports can be filtered by item type where applicable and exported with their summaries as CSV, PDF via the browser print dialog, or Excel-compatible `.xls`.
