# Prime Pulse

Prime Pulse previews and sends Prime AE milestone email from ADP employees in Azure SQL (`analytics-prod`, `adp.Employee`). Templates, skips, and engagement stay in `atg-requirements`, schema `primepulse`. Templates, Calendar, and Engagement are the three screens.

Mail is published to Azure Service Bus. `email-worker-fa` reads the queue and sends it. Opens stay on Pulse pixels (`/t/o`). The website is not the scheduler. `npm run publish-send-due` is.

## Screens

Pages that fetch data show Tailwind skeleton placeholders for cards, inputs, and tables until the result arrives.

**Templates.** Fixed notes: employee birthday, employee anniversary, manager birthday, manager anniversary, business line leader birthday, business line leader anniversary, location birthday, CEO milestones, CEO business line leader birthdays, and a weekly new-hire digest. Manager monthly notes go to managers who have direct reports and are not business line leaders. Business line leaders already receive the full line in their own monthly notes. The body can be bold, italic, or underline, a size (12, 14, 15, 18, 22, or 28), or a color. Swatches are Prime navy, indigo, orange, orange dark, jade, and red. A custom color is allowed. That formatting is saved with the template and is included in the preview and in the HTML queued to Service Bus. Body text wraps. Images and GIFs are centered, and the orange corner resizes them. An uploaded file is compressed in the editor before save so the preview is the file that will be queued. GIF frames stay intact. The editor, the preview, and the queued HTML share Arial 15px on a 24px line, in a 584px column, so Outlook keeps the same wraps and spacing.

Employee birthday and anniversary notes use a From/Until send window in `America/New_York`. Until must be at least one minute after From. Each note sends at a stable random time in that window. Weekend wording is its own field. Insert `{{weekendNote}}` in the body; Pulse fills it only when the milestone falls on Saturday or Sunday.

The weekly new-hire digest sends every Friday. It lists everyone whose `HireDate` falls from Saturday through Friday, including the send day. To and CC are editable. Defaults are `kbergman@primeeng.com` and `jcopp@primeeng.com` on To, and `mqualls@primeeng.com` and `saul.bilancieri@primeeng.com` on CC. The list includes job title, office, and home address. `{{weekOf}}` is the Monday of that hire week. The default subject is `New hires for the week of {{weekOf}}`.

The location birthday note also attaches a CSV of the same table in the email. The file is built from the typed employee rows, not from the rendered body. Headers are State, Office, Teammate, and Date. The file name uses the template kind and month, such as `location-monthly-january-2027.csv`.

**Calendar.** Live forecast of who would receive a note over the next 3 months, with tabs for All, Employee, Manager, BL Leader, Location, CEO, and New Hires. Every monthly digest in that window is included on its send day. Day badges count the notes going out that day, split by birthday, anniversary, and new hire. Employee lists are alphabetical by name. Nothing is mailed from Calendar.

**Engagement.** Opens are image loads and clicks are tracked link follows for messages queued in the selected range, America/New_York. Two tabs: Overview (recipients, open rate, total opens, and the daily chart) and Recipients. The Opens chart labels dates and open counts, and hovering a day shows that day's date and open count. Recipients includes a By template row of cards that lists every template, including ones with no sends. Selecting a card scopes Overview, the recipient list, and the PDF and CSV exports. Show all clears that scope.

## Tracking

Each published To address gets its own 64-character token, a `/t/o/{token}` pixel, and `/t/c/{token}` links. App Service Easy Auth must exclude `/t/*`, because mailbox clients load those URLs with no Pulse login.

A hit is recorded only when that token already exists on an `EmailSend` row. `/t/c` redirects only to an address stored for that send. Mail queued before link storage still accepts a normal `http` or `https` target when the send has no stored links. Each client address can make 300 tracking requests a minute. Over that limit, the pixel still returns and the write is skipped; a click returns 429.

Opens and clicks stop writing 90 days after the send is queued. An expired open still returns the pixel. An expired click still reaches the stored address.

## Run locally

```bash
npm install
az login
npm run dev
npm test
```

The app is at http://localhost:3000. `az login` is how local SQL calls get a token. On App Service, the managed identity is used for SQL. Mail does not use that login. It uses the Service Bus connection string.

`.env` is gitignored. Create it in the repo root. The process reads it for the dev server and for the due-mail and send-now jobs.

## Environment

| Variable | Required | Purpose |
| --- | --- | --- |
| `SERVICE_BUS_CONNECTION_STRING` | To send | `primeit-servicebus` connection string, including the `Endpoint=` prefix. Send Test, `npm run publish-send-due`, and `npm run publish-send-now` refuse to run when this is empty. |
| `SERVICE_BUS_EMAIL_QUEUE` | To send | `email-noreply-queue-staging` stores the JSON and does not mail. `email-noreply-queue` is the queue the worker sends. |
| `PUBLIC_APP_ORIGIN` | To track | Origin baked into `/t/o` pixels and `/t/c` links. Local: `http://localhost:3000`. Production: the public site URL, no trailing slash. `publish-send-due` has no browser request, so an empty value publishes with no tracking row. |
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

SQL still uses `az login` locally and the managed identity on App Service. `scripts/grant-app-identity.sql` is the SQL grant for the current Pulse identity. The identity needs reader access on `analytics-prod` and the existing Pulse roles on `atg-requirements`. Employee roster fields, including `BirthMonth`, `BirthDay`, and `SeniorityDate`, come only from `analytics-prod.adp.Employee`.

Send Test and `--publish` put `{ Subject, Body, Recipients, CcRecipients }` on the queue as one JSON object. Location notes also include `Attachments`: `{ Name, ContentType, ContentBytes }`, with `ContentBytes` as a base64 string. `email-worker-fa` binds that to `EmailMessage` and sends it. Pulse does not call Microsoft Graph.

Send Test is available only when `NODE_ENV` is not `production`.

## Due mail

Monthly, location, and CEO templates send at `sendAt` in `America/New_York`, on the day they are due. Manager monthly notes skip business line leaders. Employee birthday and anniversary notes send at a stable random time inside that template's From/Until window, and only while the clock is still inside it. The weekly new-hire digest sends on Friday at its `sendAt`, listing hires from the Saturday six days earlier through that Friday. Digest lists are alphabetical by name.

```bash
npm run send-summary
npm run publish-send-due
```

`send-summary` prints what is due and queues nothing. `publish-send-due` queues each note, then records `SendSkip` so the same note is not queued again. Run `publish-send-due` about every 15 minutes on a host that can reach Azure SQL and Service Bus. A run before `sendAt` queues nothing for that template. Employee notes also stay unqueued after Until.

## Send now

`src/jobs/send-now.ts` queues Manager, BL Leader, Location, CEO milestone, and CEO BL Leader birthday digests immediately. It ignores `sendAt` and `daysBeforeMonthStart`. Employee day-of notes and the weekly new-hire digest are skipped. Paused templates stay off. `SendSkip` still blocks a recipient/day that was already queued. Digests use the current month. Empty lists are not queued.

```bash
npm run send-now-summary
npm run publish-send-now
```

`send-now-summary` prints what would queue and queues nothing. `publish-send-now` queues each note, then records `SendSkip`.

## Production build

```bash
npm run build
node .output/server/index.mjs
```

Set `PUBLIC_APP_ORIGIN`, `SERVICE_BUS_CONNECTION_STRING`, `SERVICE_BUS_EMAIL_QUEUE`, and `AZURE_CLIENT_ID` on the host. Do not rely on a `.env` file there.
