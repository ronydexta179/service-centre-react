# Service Centre Records

A React/Vite service-record system with Firebase Authentication, MongoDB persistence, and Socket.IO live updates.

## Architecture
- `client/` contains the React/Vite application.
- `server/` contains the Express, Mongoose, Firebase Admin, and Socket.IO API.
- The root workspace runs scripts for both folders.
- Firebase Authentication handles email/password sign-in and account creation.
- Firebase verifies login credentials, while the API exchanges the Firebase token for a signed JWT session stored in an HttpOnly cookie. API and Socket.IO requests verify this JWT, and sign-out clears the server session.
- Each account has a display name entered during registration and login; this username is recorded on created and updated records.
- The Express API verifies Firebase ID tokens with Firebase Admin before allowing record access.
- MongoDB stores service records, petty cash entries, home appliance records, store repair items, and client invoices through Mongoose.
- Reports can be exported on demand to a configured Google spreadsheet.
- Socket.IO notifies signed-in clients to refresh after a record is created, changed, or deleted.
- An animated splash screen keeps the workspace hidden until the initial data requests finish. If any request fails, the user can retry or sign out.
- Every authenticated account currently has access to all service records. Restrict account creation and add authorization roles before storing real customer data.

## Setup
Requirements: Node.js 20 or later, a MongoDB replica set or Atlas cluster with transaction support, and a Firebase project. Standalone MongoDB servers are not supported.

1. In Firebase Console, enable Email/Password and Google under Authentication → Sign-in method, add the app's domain to authorized domains, and add a Web App. Users can register or sign in with Google to save and display their Google profile photo.
2. Copy `client/.env.example` to `client/.env` and add the Firebase Web App config values to the `VITE_FIREBASE_*` variables.
3. Set `FIREBASE_PROJECT_ID` to the same Firebase project ID.
4. Configure Firebase Admin credentials. For local development, create a service-account key in Firebase Console → Project settings → Service accounts, place it at `.credentials/firebase-admin.json`, and keep it private. Alternatively, configure Application Default Credentials and update `GOOGLE_APPLICATION_CREDENTIALS` as needed. In production, use the hosting provider's workload identity/managed credentials instead of a downloaded key.
5. To enable report exports, create a Google spreadsheet, enable the Google Sheets API, and share the spreadsheet with the service-account email as an Editor. Set `GOOGLE_SHEETS_SPREADSHEET_ID` to the ID in the spreadsheet URL. The service account can be the Firebase Admin account; set `GOOGLE_SHEETS_SERVICE_ACCOUNT_PATH` or `GOOGLE_SHEETS_SERVICE_ACCOUNT_JSON` to use separate credentials, or use Application Default Credentials.
6. Copy `server/.env.example` to `server/.env`, set `FIREBASE_PROJECT_ID`, and set `MONGODB_URI` to a replica-set or Atlas MongoDB connection string with a database name, such as `mongodb+srv://.../service-centre`. Set the Google Sheets variables described above if using exports.
   - For MongoDB Atlas, add the machine's public IP under **Security > Network Access** and allow its database user to access the target database.
7. Install dependencies with `npm install`.
8. Set `JWT_SECRET` to a long random secret in `server/.env`. Optionally set `JWT_EXPIRES_IN` (default `12h`). Never use the development fallback secret in production.

Automatic Google Sheets backups are disabled. Existing backup tabs and MongoDB backup-queue collections are left untouched; stop older server instances to prevent them from continuing backup writes. On-demand exports create or replace the contents of a separate `Report - ...` tab for each report category, without changing other tabs. Keep service-account keys private and never commit them.

For a Sheets key file, relative paths are checked from the server process's working directory first, then from `server/`. Explicit Google Sheets credentials take precedence over Firebase credentials. On hosted servers, configure credentials and spreadsheet access on the API host, not just on the local machine. Export errors distinguish missing credentials, permission problems, and other Google API failures; check the API server logs for further details.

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

Create the first account from the sign-in screen. For production, deploy the frontend and API separately or behind the same origin, configure CORS and environment variables, and disable public account registration if users should be invite-only.

## Netlify frontend deployment

Netlify hosts the frontend; deploy the Express API separately. From the repository root, use `npm run build` as the build command and `client/dist` as the publish directory. Set the `VITE_FIREBASE_*` variables. The production API origin is set by `VITE_API_URL` in `netlify.toml`, which overrides the same variable in the Netlify UI; update it there if the API moves. Add the Netlify domain to Firebase Authentication's authorized domains and set `CLIENT_ORIGIN` on the API host to the Netlify site's HTTPS origin.

`API_PORT` and `CLIENT_ORIGIN` are server settings and do not need to be set on Netlify. `netlify.toml` excludes these settings and `VITE_API_URL` from secret scanning to avoid false positives; it overrides the same setting in the Netlify UI. Never put credentials in these values. Keep secret scanning enabled for real secrets, and note that Vite embeds `VITE_*` values in the public frontend.

The public sign-in page includes search and sharing metadata. To request Google indexing, verify the deployed frontend domain in Google Search Console and request indexing for its homepage. Search visibility is not guaranteed, and records remain accessible only after authentication.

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
The MongoDB `servicerecords` collection stores two record types. Job cards retain `jobCard`, `date` (YYYY-MM-DD, or marked N/A with `dateReceivedNA`), `itemType`, `model`, `replacementModel`, `serial`, `issue`, `status`, `readyCategory`, `contact`, `technician`, and `remarks`. Gate passes store `gatePassNumber`, `itemType`, `model`, `serial`, `collectionDate` (YYYY-MM-DD), `destination`, and `clientName`. The register sorts each type by number by default, with date sorting available. Numbers are compared case-insensitively within their own type. Duplicate numbers are rejected unless **Allow an existing number** is enabled for that save or bulk operation; editing an existing record without changing its number remains allowed. The setting is not stored on the record. Transaction-backed number locks protect concurrent API saves; direct database writes bypass this protection. On first startup, the API removes the former unique job-card index after verifying transaction support. Stop all older API instances before deploying this version, since older versions do not use the locks. Type in the item-type field to see matching options; when there is no exact match, choose **Create** at the top of the dropdown to add the typed option. Hover over an option and use its delete icon to remove an unused type; types used by existing records cannot be deleted. Enable **Add another record after saving** to keep the form open and clear it after each successful save. Existing record types are included in the list, and reports can be filtered by item type. Older records without a type appear as `Uncategorized`. Existing records without a `recordType` are treated as job cards. Job-card statuses are `Pending`, `Ready`, `Waiting-Spare`, `Collected`, and `Replaced with new`; the replacement model is required for the last status. Ready categories are `Pending Collection`, `Collected`, or empty. When a gate pass is registered or edited, matching job cards with the same model and serial are automatically marked `Collected`. Service records also store `createdBy` and `updatedBy`; register tables and reports display both usernames.

To run the optional replica-set concurrency test, configure `server/.env` and set `RUN_MONGODB_INTEGRATION=1` when running `node --test server/serviceRecordNumbers.integration.test.js`. The test creates and removes two uniquely named collections containing synthetic data in the configured database.

The technician rename, deletion, and booking concurrency test can be run the same way with `node --test server/homeAppliance.integration.test.js`; it also creates and removes uniquely named collections containing synthetic data.

Stop older API instances before deploying technician editing or deletion; older versions do not coordinate appliance bookings with technician renames or deletions.

## Finance, petty cash, and home appliance registers
The Finance sidebar screen opens on Overview, with quick-access buttons below the summary cards for the Petty cash and Invoices views. Each overview card has a week/month selector; choosing a week also allows a specific weekday. The petty-cash card can switch between funds, expenses, and cumulative balance. Invoice totals represent amounts invoiced; payment collection is not tracked.

Petty-cash entries store `date`, `time` (HH:mm), `whereUsed`, and a positive `amount` in the `pettycashentries` collection. Fund loads store a date, time, and positive amount in `pettycashfundloads`. The overview calculates period funds and expenses, and the cumulative balance as loaded funds minus expenses.

The Home appliances overview previews up to two technicians with contact, specialization when provided, pending and total assigned jobs, plus ongoing-job previews and a Monday–Saturday day selector with week navigation. Select a technician card or **View all technicians** to open the searchable technician list. Its total assigned jobs filter uses the scheduled work day or the Monday–Sunday week containing a selected date; all time includes assignments without a work date. Pending counts and technician details remain all-time. Select a row for details, then select **Pending jobs** or **Total assigned jobs** for an all-time summary table. Use Edit to update the technician; assigned jobs follow name changes. Use Add technician in the overview to register a technician.

The register button creates an unassigned job in Dispatch. Select its row or **Assign technician** to open a pop-up with a registered-technician dropdown and scheduled work date; after assignment, the job moves to Ongoing jobs with In progress status. If the job was already assigned or completed elsewhere, refresh Dispatch instead of overwriting it. Ongoing jobs includes all assigned, unfinished jobs, including legacy Booked and Waiting-Spare records. Select an ongoing job's status to open a pop-up and change it to Job completed. Completed jobs leave that list but remain in Records, which defaults to all time and can filter by registration day, month, or year. In Records, **Track** replaces the registered-by and updated-by columns: it drops down a progress bar and a newest-first list of status updates (registration, assignment, reassignment, work date changes, completion) with time, work date and user. Appliance entries store these in `history`; steps recorded before history tracking are inferred and show "Time not recorded". A technician can have multiple jobs on a date. Appliance records retain registration date, item, model, customer, contact, location, issue and optional purchase date; assignments store technician name and work date. Legacy unregistered names and missing work dates are flagged for correction. Ready, Waiting-Spare and Pending display as Job completed, In progress and Booked/Pending booking respectively without changing stored records until edited. Bulk imports can still include existing technician assignments and require a registered technician and work date.

Deleting a technician preserves completed jobs under their former technician's name and work date. These historical assignments do not require a registered technician and are excluded from active technician counts. Every assigned, unfinished job must be reassigned to another registered technician with a work date before deletion. If no replacement technician exists, add one before deleting a technician with ongoing work.

The Calls register stores the caller's name and required contact, `recordedDate` (YYYY-MM-DD), `recordedTime` (HH:mm), issue, and status (`Pending` or `Sorted`) in the `callrecords` collection. Enable **Record an item** to add an item name and optional model number. For new calls, the date and time follow the local clock until individually changed; saved and edited calls retain their recorded values. The Pending calls sidebar page separates registration from Call records, where Pending and Archive tabs group the lists. Calls marked Sorted appear in Archive; pending calls can also be marked sorted directly from their list. Older calls without contact details remain visible and can be marked sorted; add a contact when editing one.

Invoice records are stored in MongoDB. Invoice numbers are generated automatically. Each invoice requires an invoice date, client name and contact, billing address, payment terms, and at least one item with a description, quantity, and unit price. Currency is KES; the entered VAT rate is applied to the calculated subtotal. Client email, due date, bank, PayBill number, and account number are optional. Payment details appear on the invoice preview, printout, and downloaded PDF. AC invoices are compacted to fit on one A4 page when practical; longer invoices continue onto additional pages to keep them readable. Every invoice has a payment confirmation status of `Pending Payment` or `Already Paid`, which can be changed directly in the invoice list and is included in previews and PDFs. The Finance overview sums invoice totals by invoice date.

The Delivery notes register stores `location`, `deliveryDate` (YYYY-MM-DD), `item`, `model`, and `serial` in the `receivenotes` collection. Use the Delivery notes sidebar page to add, edit, search, sort, or delete delivery records.

The Store repairs sidebar page first asks users to select MainStore or Spare store. Each store has a separate searchable register for items waiting for repair. Users can add, edit, or delete items with a job-card number or customer name, contact, model, serial, free-text status, issue, and packaging. Choosing a different box requires a box type name. Items are stored in MongoDB.

The All records page groups service records, petty cash entries, home appliance records, delivery notes, and pending/archive calls under read-only category tabs with search and sorting. Use the Finance sidebar overview and its quick-access buttons for petty-cash and invoice workflows, and the Home appliances, Delivery notes, and Pending calls sidebar pages to manage those entries. Editing an existing service record, petty cash entry, appliance, delivery note, or call opens an overlay form.

## Build and reporting
Run `npm run build` for a production frontend build, then `npm run preview` to serve it locally. Weekly reports use Monday–Sunday weeks; monthly reports use calendar months. All-time reports include all records, with optional inclusive from/to date filters; records without dates appear only when neither filter is set. The report categories are IN / OUT WARD, Home appliances, Finance, Delivery notes, and Calls. Ward reports use job-card registration and gate-pass collection dates; each recorded item is counted as quantity 1. IN and OUT percentages are each calculated as a share of all IN plus OUT movements, not as a completion rate. Home appliances are reported by registration date and current status; delivery notes by delivery date and item type; calls by recorded date and current status. Finance reports include invoice totals and petty-cash activity for the period plus the cumulative petty-cash balance through the selected end date. Finance percentages show the share of invoices by payment status, based on invoice counts rather than values or cash transactions. Each breakdown uses the filtered records in its category. Reports can be filtered by item type where applicable and exported with their summaries as CSV, PDF via the browser print dialog, Excel-compatible `.xls`, or directly to Google Sheets. Select **Google Sheets** under Export type and choose **Export**; each export replaces that category's previous report regardless of period or item filter. Open the resulting link with a Google account that has spreadsheet access. Exports are limited to 5 MB per request.
