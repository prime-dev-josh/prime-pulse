# Prime Pulse

Prime Pulse previews and sends Prime AE milestone email from ADP employees in Azure SQL (`analytics-prod`, `adp.Employee`). Templates, skips, and engagement stay in `atg-requirements`, schema `primepulse`. Templates, Calendar, and Engagement are the three screens.

Mail is published to Azure Service Bus. `email-worker-fa` reads the queue and sends it. Opens stay on Pulse pixels (`/t/o`). The website is not the scheduler. `npm run send-due` is.

## Screens

**Templates.** The body can be bold, italic, or underline, a size (12, 14, 15, 18, 22, or 28), or a color. Swatches are Prime navy, indigo, orange, orange dark, jade, and red. A custom color is allowed. That formatting is saved with the template and is included in the preview and in the HTML queued to Service Bus. Body text wraps. Images and GIFs are centered, and the orange corner resizes them. An uploaded file is compressed in the editor before save so the preview is the file that will be queued. GIF frames stay intact. The editor, the preview, and the queued HTML share Arial 15px on a 24px line, in a 584px column, so Outlook keeps the same wraps and spacing.

**Calendar.** Month view of who would receive a note. Nothing is mailed from Calendar.

**Engagement.** Opens are image loads for messages queued in the selected range, America/New_York. Three tabs: Overview (recipients, open rate, total opens, and the daily chart), By template, and Recipients. By template lists every template, including ones with no sends. Selecting a row scopes Overview, Recipients, and the PDF and CSV exports. Show all clears that scope.

## Run locally

```bash
npm install
az login
npm run dev
```

The app is at http://localhost:3000. `az login` is how local SQL calls get a token. On App Service, the managed identity is used for SQL. Mail does not use that login. It uses the Service Bus connection string.

`.env` is gitignored. Create it in the repo root. The process reads it for the dev server and for `npm run send-due`.

## Environment

| Variable | Required | Purpose |
| --- | --- | --- |
| `SERVICE_BUS_CONNECTION_STRING` | To send | `primeit-servicebus` connection string, including the `Endpoint=` prefix. Send Test and `npm run send-due -- --publish` refuse to run when this is empty. |
| `SERVICE_BUS_EMAIL_QUEUE` | To send | `email-noreply-queue-staging` stores the JSON and does not mail. `email-noreply-queue` is the queue the worker sends. |
| `PUBLIC_APP_ORIGIN` | To track | Origin baked into open pixels and tracked links. Local: `http://localhost:3000`. Production: the public site URL, no trailing slash. `send-due` has no browser request, so an empty value publishes with no tracking row. |
| `PRIME_CEO_EMAIL` | No | CEO mailbox for CEO notes and `{{ceoEmail}}` CC. Defaults to `kbergman@primeeng.com`. |
| `AZURE_SQL_SERVER` | No | Defaults to `sql-primeae-eastus2.database.windows.net`. |
| `AZURE_SQL_DATABASE` | No | Pulse tables. Defaults to `atg-requirements`. |
| `AZURE_SQL_EMPLOYEE_DATABASE` | No | Read-only employee roster. Defaults to `analytics-prod`. |
| `AZURE_CLIENT_ID` | On App Service | Client id of the user-assigned managed identity. Leave unset locally. |

```bash
# primeit-servicebus. Keep the Endpoint= prefix.
SERVICE_BUS_CONNECTION_STRING=
# Staging stores JSON and does not mail. Prod queue: email-noreply-queue
SERVICE_BUS_EMAIL_QUEUE=email-noreply-queue-staging

# Public origin for open pixels and tracked links.
PUBLIC_APP_ORIGIN=http://localhost:3000

# Optional. CEO notes and {{ceoEmail}} CC.
# PRIME_CEO_EMAIL=kbergman@primeeng.com

# Optional. Defaults match the Azure SQL setup above.
# AZURE_SQL_SERVER=sql-primeae-eastus2.database.windows.net
# AZURE_SQL_DATABASE=atg-requirements
# AZURE_SQL_EMPLOYEE_DATABASE=analytics-prod

# App Service only, when the identity is user-assigned.
# AZURE_CLIENT_ID=
```

SQL still uses `az login` locally and the managed identity on App Service. `scripts/grant-app-identity.sql` is the SQL grant for the current Pulse identity. The identity needs reader access on `analytics-prod` and the existing Pulse roles on `atg-requirements`. `analytics-prod.adp.Employee` has no birth date, so birthday notes still read `person_birthDate` from `atg-requirements.adp.Employee`, matched on `workerID_idValue` = `AssociateId`.

Send Test and `--publish` put `{ Subject, Body, Recipients, CcRecipients }` on the queue as one JSON object. `email-worker-fa` binds that to `EmailMessage` and sends it. Pulse does not call Microsoft Graph.

Send Test is available only when `NODE_ENV` is not `production`.

## Due mail

Every template sends at its `sendAt` in `America/New_York`, on the day it is due. Employee day-of notes use that same clock. They are not spread across a later window.

```bash
npm run send-due
npm run send-due -- --publish
```

The first command prints what is due and queues nothing. `--publish` queues each note, then records `SendSkip` so the same note is not queued again. Run it about every 15 minutes on a host that can reach Azure SQL and Service Bus. A run before `sendAt` exits with nothing to queue.

## Production build

```bash
npm run build
node .output/server/index.mjs
```

Set `PUBLIC_APP_ORIGIN`, `SERVICE_BUS_CONNECTION_STRING`, `SERVICE_BUS_EMAIL_QUEUE`, and `AZURE_CLIENT_ID` on the host. Do not rely on a `.env` file there.
