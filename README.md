# Prime Pulse

Prime Pulse previews and sends Prime AE milestone email from ADP employees in Azure SQL (`atg-requirements`, schema `primepulse`). Templates, Calendar, and Engagement are the three screens. Calendar shows who would get a note. Nothing is mailed from that screen.

Mail goes out through Microsoft Graph `sendMail`. Opens stay on Pulse pixels (`/t/o`). The website is not the scheduler. `npm run send-due` is.

## Run locally

```bash
npm install
az login
npm run dev
```

The app is at http://localhost:3000. `az login` is how local SQL and Graph calls get a token. On App Service, the managed identity is used instead.

`.env` is gitignored. Create it in the repo root. The process reads it for the dev server and for `npm run send-due`.

## Environment

| Variable | Required | Purpose |
| --- | --- | --- |
| `GRAPH_SENDER_UPN` | To send | Mailbox Graph sends as (for example `noreply@primeeng.com`). You never sign in as this mailbox. |
| `AZURE_TENANT_ID` | To send locally | Entra tenant id for the app registration used by local Graph. |
| `GRAPH_APP_CLIENT_ID` | To send locally | Application (client) ID of that app registration. Not the mailbox. |
| `GRAPH_APP_CLIENT_SECRET` | To send locally | Client secret for that app registration. |
| `PUBLIC_APP_ORIGIN` | To track | Origin baked into open pixels and tracked links. Local: `http://localhost:3000`. Production: the public site URL, no trailing slash. `send-due` has no browser request, so an empty value sends with no tracking row. |
| `PRIME_CEO_EMAIL` | No | CEO mailbox for CEO notes and `{{ceoEmail}}` CC. Defaults to `kbergman@primeeng.com`. |
| `AZURE_SQL_SERVER` | No | Defaults to `sql-primeae-eastus2.database.windows.net`. |
| `AZURE_SQL_DATABASE` | No | Defaults to `atg-requirements`. |
| `AZURE_CLIENT_ID` | On App Service | Client id of the user-assigned managed identity. Leave unset locally. |

```bash
# Mailbox Microsoft Graph sends as. Not a login.
GRAPH_SENDER_UPN=noreply@primeeng.com

# Local Graph send: Entra app registration with application Mail.Send.
AZURE_TENANT_ID=
GRAPH_APP_CLIENT_ID=
GRAPH_APP_CLIENT_SECRET=

# Public origin for open pixels and tracked links.
PUBLIC_APP_ORIGIN=http://localhost:3000

# Optional. CEO notes and {{ceoEmail}} CC.
# PRIME_CEO_EMAIL=kbergman@primeeng.com

# Optional. Defaults match the Azure SQL setup above.
# AZURE_SQL_SERVER=sql-primeae-eastus2.database.windows.net
# AZURE_SQL_DATABASE=atg-requirements

# App Service only, when the identity is user-assigned.
# AZURE_CLIENT_ID=
```

SQL still uses `az login` locally and the managed identity on App Service. Graph send does not. Local Send Test and `npm run send-due -- --publish` use the app registration (`AZURE_TENANT_ID`, `GRAPH_APP_CLIENT_ID`, `GRAPH_APP_CLIENT_SECRET`). App Service uses `ManagedIdentityCredential`. Both identities need Microsoft Graph **application** permission `Mail.Send` with admin consent. A user-assigned managed identity cannot have a client secret, so local Graph needs a regular app registration. `scripts/grant-app-identity.sql` is the SQL grant for the current Pulse identity.

Send Test is available only when `NODE_ENV` is not `production`.

## Due mail

Every template sends at its `sendAt` in `America/New_York`, on the day it is due. Employee day-of notes use that same clock. They are not spread across a later window.

```bash
npm run send-due
npm run send-due -- --publish
```

The first command prints what is due and sends nothing. `--publish` sends through Graph, then records `SendSkip` so the same note is not sent again. Run it about every 15 minutes on a host that can reach Azure SQL and Microsoft Graph. A run before `sendAt` exits with nothing to send.

## Production build

```bash
npm run build
node .output/server/index.mjs
```

Set `PUBLIC_APP_ORIGIN`, `GRAPH_SENDER_UPN`, and `AZURE_CLIENT_ID` on the host. Do not rely on a `.env` file there.
