import { AzureCliCredential, ManagedIdentityCredential } from "@azure/identity";
import sql from "mssql";

const TOKEN_SCOPE = "https://database.windows.net/.default";
const PULSE_DATABASE =
	process.env.AZURE_SQL_DATABASE?.trim() || "atg-requirements";
const EMPLOYEE_DATABASE =
	process.env.AZURE_SQL_EMPLOYEE_DATABASE?.trim() || "analytics-prod";
const SERVERS = [
	process.env.AZURE_SQL_SERVER?.trim(),
	"sql-primeae-eastus2.database.windows.net",
].filter((value): value is string => Boolean(value));
const TOKEN_REFRESH_MARGIN_MS = 5 * 60 * 1000;
const RETIRED_POOL_CLOSE_MS = 30 * 1000;

type SqlQuery = {
	input: (name: string, type: unknown, value: unknown) => void;
	query: (statement: string) => Promise<{
		recordset?: Array<Record<string, unknown>>;
	}>;
};

type SqlPool = {
	connected?: boolean;
	request: () => SqlQuery;
	close: () => Promise<void>;
};

type CachedPool = {
	pool: SqlPool | null;
	expiresAt: number;
	connecting: Promise<SqlPool> | null;
};

const pools = new Map<string, CachedPool>();

function inAzure() {
	return Boolean(
		process.env.WEBSITE_INSTANCE_ID ||
			process.env.IDENTITY_ENDPOINT ||
			process.env.MSI_ENDPOINT,
	);
}

function tokenIdentity(token: string) {
	try {
		const payload = JSON.parse(
			Buffer.from(token.split(".")[1], "base64url").toString(),
		) as { upn?: string; unique_name?: string; appid?: string; oid?: string };
		return (
			payload.upn ||
			payload.unique_name ||
			payload.appid ||
			payload.oid ||
			"unknown"
		);
	} catch {
		return "unknown";
	}
}

async function accessToken() {
	const cred = inAzure()
		? new ManagedIdentityCredential({ clientId: process.env.AZURE_CLIENT_ID })
		: new AzureCliCredential();
	const token = await cred.getToken(TOKEN_SCOPE);
	if (!token?.token) throw new Error("No Azure SQL access token");
	return token;
}

function retire(stale: SqlPool) {
	setTimeout(() => {
		stale.close().catch(() => {
			/* already closed */
		});
	}, RETIRED_POOL_CLOSE_MS);
}

function cacheFor(database: string) {
	const existing = pools.get(database);
	if (existing) return existing;
	const created: CachedPool = {
		pool: null,
		expiresAt: 0,
		connecting: null,
	};
	pools.set(database, created);
	return created;
}

async function connect(database: string): Promise<SqlPool> {
	const cache = cacheFor(database);
	const token = await accessToken();
	let last: unknown;
	for (const server of SERVERS) {
		const next = new sql.ConnectionPool({
			server,
			database,
			port: 1433,
			connectionTimeout: 20_000,
			requestTimeout: 120_000,
			options: {
				encrypt: true,
				trustServerCertificate: false,
				enableArithAbort: true,
			},
			authentication: {
				type: "azure-active-directory-access-token",
				options: { token: token.token },
			},
		});
		try {
			const connected = await next.connect();
			const previous = cache.pool;
			cache.pool = connected;
			cache.expiresAt = token.expiresOnTimestamp;
			if (previous && previous !== connected) retire(previous);
			return connected;
		} catch (err) {
			last = err;
			try {
				await next.close();
			} catch {
				/* ignore */
			}
		}
	}
	const reason = last instanceof Error ? last.message : "unknown error";
	const identity = tokenIdentity(token.token);
	throw new Error(
		`Could not connect to Azure SQL ${database} as ${identity}. ${reason}`,
	);
}

async function sqlPoolFor(database: string): Promise<SqlPool> {
	const cache = cacheFor(database);
	const fresh = cache.expiresAt - Date.now() > TOKEN_REFRESH_MARGIN_MS;
	if (cache.pool?.connected && fresh) return cache.pool;
	if (!cache.connecting) {
		cache.connecting = connect(database).finally(() => {
			cache.connecting = null;
		});
	}
	return cache.connecting;
}

export async function localCliEmail() {
	if (inAzure()) return null;
	try {
		const token = await accessToken();
		const identity = tokenIdentity(token.token);
		return identity.includes("@") ? identity : null;
	} catch {
		return null;
	}
}

export async function sqlPool(): Promise<SqlPool> {
	return sqlPoolFor(PULSE_DATABASE);
}

export async function employeeSqlPool(): Promise<SqlPool> {
	return sqlPoolFor(EMPLOYEE_DATABASE);
}

export { sql };
