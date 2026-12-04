import { formatDate, normalizeSendAt } from "#/lib/dates";
import { type BodyMedia, pruneBodyMedia } from "#/lib/email-body";
import { DEFAULT_LOCATION_EMAIL } from "#/lib/notify";
import { officeForAdpCode, officeNameForAdpCode } from "#/lib/offices";
import {
	type CeoYearMarkValues,
	ceoYearMarks,
	type LocationPreviewValues,
	locationMonthMarks,
	monthLabel,
	nextCeoMonth,
} from "#/lib/schedule";
import type {
	AnniversarySource,
	EmailTemplate,
	EmployeeRow,
	MilestoneType,
	TemplateKind,
} from "#/lib/types";
import {
	DEFAULT_ANNIVERSARY_YEARS,
	DEFAULT_SEND_AT,
	FIXED_TEMPLATES,
	milestoneTypesForTemplate,
} from "#/lib/types";
import { sql, sqlPool } from "#/server/azureSql";
import { currentUserEmail } from "#/server/currentUser";
import type { SaveTemplateInput } from "#/server/schemas";

const REQUIRED_COLUMNS = [
	"associateOID",
	"workAssignments_0_assignmentStatus_statusCode_codeValue",
	"workerStatus_statusCode_codeValue",
	"workerDates_originalHireDate",
	"workerDates_terminationDate",
	"workAssignments_0_seniorityDate",
	"workAssignments_0_terminationDate",
	"person_birthDate",
];
const FORMATTED_NAME_COLUMNS = [
	"person_legalName_formattedName",
	"person_preferredName_formattedName",
];
const GIVEN_NAME_COLUMNS = [
	"person_legalName_givenName",
	"person_preferredName_givenName",
];
const FAMILY_NAME_COLUMNS = [
	"person_legalName_familyName1",
	"person_legalName_familyName",
];
const WORK_EMAIL_COLUMNS = ["businessCommunication_emails_0_emailUri"];
const PERSONAL_EMAIL_COLUMNS = ["person_communication_emails_0_emailUri"];
const MANAGER_OID_COLUMNS = ["workAssignments_0_reportsTo_0_associateOID"];
const MANAGER_NAME_COLUMNS = [
	"workAssignments_0_reportsTo_0_reportsToWorkerName_formattedName",
];
const WORK_LOCATION_COLUMNS = [
	"workAssignments_0_homeWorkLocation_nameCode_codeValue",
];

const ACTIVE = [
	`LTRIM(RTRIM(CONVERT(nvarchar(40), e.[workAssignments_0_assignmentStatus_statusCode_codeValue]))) = N'A'`,
	`LTRIM(RTRIM(CONVERT(nvarchar(40), e.[workerStatus_statusCode_codeValue]))) = N'Active'`,
	`NULLIF(LTRIM(RTRIM(CONVERT(nvarchar(40), e.[workerDates_terminationDate]))), N'') IS NULL`,
	`NULLIF(LTRIM(RTRIM(CONVERT(nvarchar(40), e.[workAssignments_0_terminationDate]))), N'') IS NULL`,
].join(" AND ");
const OID = `CONVERT(nvarchar(128), e.[associateOID])`;

let ready: Promise<void> | null = null;
let columnNames: Map<string, string> | null = null;

async function ensurePrimepulse(pool: {
	request: () => { query: (statement: string) => Promise<unknown> };
}) {
	if (!ready) {
		ready = createTables(pool).catch((error) => {
			ready = null;
			throw error;
		});
	}
	await ready;
}

async function createTables(pool: {
	request: () => { query: (statement: string) => Promise<unknown> };
}) {
	const batches = [
		`IF NOT EXISTS (SELECT 1 FROM sys.schemas WHERE name = N'primepulse') EXEC(N'CREATE SCHEMA primepulse');`,
		`IF OBJECT_ID(N'primepulse.EmailTemplate', N'U') IS NULL
CREATE TABLE [primepulse].[EmailTemplate] (
	id int IDENTITY(1,1) NOT NULL CONSTRAINT PK_primepulse_EmailTemplate PRIMARY KEY,
	[name] nvarchar(200) NOT NULL,
	[type] nvarchar(32) NOT NULL CONSTRAINT DF_primepulse_EmailTemplate_type DEFAULT N'employee_day_of',
	kind nvarchar(32) NOT NULL,
	milestoneTypes nvarchar(max) NOT NULL,
	daysBeforeMonthStart int NOT NULL CONSTRAINT DF_primepulse_EmailTemplate_lead DEFAULT (14),
	anniversaryYears nvarchar(max) NOT NULL CONSTRAINT DF_primepulse_EmailTemplate_years DEFAULT N'[]',
	recipientEmails nvarchar(max) NOT NULL CONSTRAINT DF_primepulse_EmailTemplate_to DEFAULT N'[]',
	sendAt nvarchar(5) NOT NULL CONSTRAINT DF_primepulse_EmailTemplate_sendAt DEFAULT N'09:00',
	emailSubject nvarchar(400) NOT NULL,
	emailBody nvarchar(max) NOT NULL,
	enabled bit NOT NULL CONSTRAINT DF_primepulse_EmailTemplate_on DEFAULT (1),
	createdAt datetime2 NOT NULL CONSTRAINT DF_primepulse_EmailTemplate_created DEFAULT SYSUTCDATETIME(),
	updatedAt datetime2 NOT NULL CONSTRAINT DF_primepulse_EmailTemplate_updated DEFAULT SYSUTCDATETIME(),
	CONSTRAINT CK_primepulse_EmailTemplate_kind CHECK (kind IN (N'employee_day_of', N'manager_monthly', N'bll_monthly', N'location_monthly', N'ceo_anniversary')),
	CONSTRAINT UQ_primepulse_EmailTemplate_name UNIQUE ([name])
);`,
		`IF COL_LENGTH(N'primepulse.EmailTemplate', N'kind') IS NULL ALTER TABLE [primepulse].[EmailTemplate] ADD kind nvarchar(32) NULL;`,
		`IF COL_LENGTH(N'primepulse.EmailTemplate', N'milestoneTypes') IS NULL ALTER TABLE [primepulse].[EmailTemplate] ADD milestoneTypes nvarchar(max) NULL;`,
		`IF COL_LENGTH(N'primepulse.EmailTemplate', N'daysBeforeMonthStart') IS NULL ALTER TABLE [primepulse].[EmailTemplate] ADD daysBeforeMonthStart int NULL;`,
		`IF COL_LENGTH(N'primepulse.EmailTemplate', N'anniversaryYears') IS NULL ALTER TABLE [primepulse].[EmailTemplate] ADD anniversaryYears nvarchar(max) NULL;`,
		`IF COL_LENGTH(N'primepulse.EmailTemplate', N'recipientEmails') IS NULL ALTER TABLE [primepulse].[EmailTemplate] ADD recipientEmails nvarchar(max) NULL;`,
		`IF COL_LENGTH(N'primepulse.EmailTemplate', N'enabled') IS NULL ALTER TABLE [primepulse].[EmailTemplate] ADD enabled bit NULL;`,
		`IF COL_LENGTH(N'primepulse.EmailTemplate', N'sendAt') IS NULL ALTER TABLE [primepulse].[EmailTemplate] ADD sendAt nvarchar(5) NULL;`,
		`IF COL_LENGTH(N'primepulse.EmailTemplate', N'emailMedia') IS NULL ALTER TABLE [primepulse].[EmailTemplate] ADD emailMedia nvarchar(max) NOT NULL CONSTRAINT DF_primepulse_EmailTemplate_media DEFAULT N'[]';`,
		`UPDATE [primepulse].[EmailTemplate] SET sendAt = N'09:00' WHERE sendAt IS NULL;`,
		`UPDATE [primepulse].[EmailTemplate]
SET kind = CASE [type]
		WHEN N'birthday' THEN N'employee_day_of'
		WHEN N'anniversary' THEN N'employee_day_of'
		WHEN N'manager_monthly' THEN N'manager_monthly'
		WHEN N'bll_monthly' THEN N'bll_monthly'
		WHEN N'location_monthly' THEN N'location_monthly'
		WHEN N'ceo_anniversary' THEN N'ceo_anniversary'
		WHEN N'employee_day_of' THEN N'employee_day_of'
		ELSE N'manager_monthly'
	END
WHERE kind IS NULL;`,
		`UPDATE [primepulse].[EmailTemplate]
SET milestoneTypes = CASE
		WHEN [type] = N'ceo_anniversary' OR kind = N'ceo_anniversary' THEN N'["anniversary"]'
		ELSE N'["birthday","anniversary"]'
	END
WHERE milestoneTypes IS NULL;`,
		`UPDATE [primepulse].[EmailTemplate] SET daysBeforeMonthStart = 14 WHERE daysBeforeMonthStart IS NULL;`,
		`UPDATE [primepulse].[EmailTemplate] SET anniversaryYears = N'[1,5,10,15,20,25,30]' WHERE anniversaryYears IS NULL AND kind = N'ceo_anniversary';`,
		`UPDATE [primepulse].[EmailTemplate] SET anniversaryYears = N'[]' WHERE anniversaryYears IS NULL;`,
		`UPDATE [primepulse].[EmailTemplate] SET recipientEmails = N'[]' WHERE recipientEmails IS NULL;`,
		`UPDATE [primepulse].[EmailTemplate] SET enabled = 1 WHERE enabled IS NULL;`,
		`IF EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = N'CK_primepulse_EmailTemplate_type')
ALTER TABLE [primepulse].[EmailTemplate] DROP CONSTRAINT CK_primepulse_EmailTemplate_type;`,
		`IF OBJECT_ID(N'primepulse.SendSkip', N'U') IS NOT NULL
DELETE FROM [primepulse].[SendSkip] WHERE templateId IN (
	SELECT id FROM [primepulse].[EmailTemplate]
	WHERE kind = N'ceo_monthly' OR [type] = N'ceo_monthly'
);`,
		`DELETE FROM [primepulse].[EmailTemplate] WHERE kind = N'ceo_monthly' OR [type] = N'ceo_monthly';`,
		`UPDATE [primepulse].[EmailTemplate]
SET milestoneTypes = N'["birthday"]', [type] = N'birthday'
WHERE kind = N'employee_day_of' AND [name] LIKE N'%birthday%';`,
		`UPDATE [primepulse].[EmailTemplate]
SET milestoneTypes = N'["anniversary"]', [type] = N'anniversary'
WHERE kind = N'employee_day_of' AND [name] LIKE N'%anniversary%';`,
		`UPDATE [primepulse].[EmailTemplate]
SET milestoneTypes = N'["birthday"]'
WHERE kind = N'manager_monthly' AND [name] LIKE N'%birthday%';`,
		`UPDATE [primepulse].[EmailTemplate]
SET milestoneTypes = N'["anniversary"]'
WHERE kind = N'manager_monthly' AND [name] LIKE N'%anniversary%';`,
		`UPDATE [primepulse].[EmailTemplate]
SET milestoneTypes = N'["birthday"]'
WHERE kind = N'bll_monthly' AND [name] LIKE N'%birthday%';`,
		`UPDATE [primepulse].[EmailTemplate]
SET milestoneTypes = N'["anniversary"]'
WHERE kind = N'bll_monthly' AND [name] LIKE N'%anniversary%';`,
		`UPDATE [primepulse].[EmailTemplate]
SET milestoneTypes = N'["birthday"]'
WHERE kind = N'location_monthly' AND [name] LIKE N'%birthday%';`,
		`UPDATE [primepulse].[EmailTemplate]
SET milestoneTypes = N'["anniversary"]'
WHERE kind = N'location_monthly' AND [name] LIKE N'%anniversary%';`,
		`UPDATE [primepulse].[EmailTemplate]
SET milestoneTypes = N'["anniversary"]'
WHERE kind = N'ceo_anniversary';`,
		`IF EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = N'CK_primepulse_EmailTemplate_kind')
ALTER TABLE [primepulse].[EmailTemplate] DROP CONSTRAINT CK_primepulse_EmailTemplate_kind;`,
		`ALTER TABLE [primepulse].[EmailTemplate] ALTER COLUMN kind nvarchar(32) NOT NULL;`,
		`ALTER TABLE [primepulse].[EmailTemplate] WITH NOCHECK ADD CONSTRAINT CK_primepulse_EmailTemplate_kind CHECK (kind IN (N'employee_day_of', N'manager_monthly', N'bll_monthly', N'location_monthly', N'ceo_anniversary'));`,
		`IF OBJECT_ID(N'primepulse.SendSkip', N'U') IS NULL
CREATE TABLE [primepulse].[SendSkip] (
	templateId int NOT NULL,
	associateOID nvarchar(128) NOT NULL,
	milestoneType nvarchar(32) NOT NULL,
	milestoneDate nvarchar(10) NOT NULL,
	createdAt datetime2 NOT NULL CONSTRAINT DF_primepulse_SendSkip_created DEFAULT SYSUTCDATETIME(),
	CONSTRAINT PK_primepulse_SendSkip PRIMARY KEY (templateId, associateOID, milestoneType, milestoneDate),
	CONSTRAINT CK_primepulse_SendSkip_type CHECK (milestoneType IN (N'birthday', N'anniversary'))
);`,
	];
	try {
		for (const batch of batches) {
			await pool.request().query(batch);
		}
	} catch (error) {
		const message =
			error instanceof Error ? error.message : "Unknown SQL error";
		throw new Error(
			`Could not prepare the primepulse schema. The signed-in Azure identity needs permission to change primepulse in atg-requirements. ${message}`,
		);
	}
}

function quote(name: string) {
	if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) {
		throw new Error(`Unexpected column ${name}`);
	}
	return `[${name}]`;
}

function column(columns: Map<string, string>, name: string) {
	const actual = columns.get(name.toLowerCase());
	if (!actual) throw new Error(`adp.Employee is missing ${name}`);
	return quote(actual);
}

function firstPresent(columns: Map<string, string>, names: string[]) {
	return names.find((name) => columns.has(name.toLowerCase()));
}

function optionalSql(
	columns: Map<string, string>,
	names: string[],
	asAlias: string,
) {
	const found = firstPresent(columns, names);
	if (!found) return `CAST(NULL AS nvarchar(400)) AS ${asAlias}`;
	return `MAX(NULLIF(LTRIM(RTRIM(CONVERT(nvarchar(400), e.${column(columns, found)}))), N'')) AS ${asAlias}`;
}

function displayNameSql(columns: Map<string, string>) {
	const formatted = firstPresent(columns, FORMATTED_NAME_COLUMNS);
	if (formatted) {
		return `NULLIF(LTRIM(RTRIM(e.${column(columns, formatted)})), N'')`;
	}
	const given = firstPresent(columns, GIVEN_NAME_COLUMNS);
	const family = firstPresent(columns, FAMILY_NAME_COLUMNS);
	if (given && family) {
		return `NULLIF(LTRIM(RTRIM(CONCAT(e.${column(columns, given)}, N' ', e.${column(columns, family)}))), N'')`;
	}
	if (given) return `NULLIF(LTRIM(RTRIM(e.${column(columns, given)})), N'')`;
	return `CAST(NULL AS nvarchar(400))`;
}

async function employeeColumns(pool: {
	request: () => {
		query: (
			statement: string,
		) => Promise<{ recordset?: Array<Record<string, unknown>> }>;
	};
}) {
	if (columnNames) return columnNames;
	const result = await pool.request().query(`
		SELECT COLUMN_NAME
		FROM INFORMATION_SCHEMA.COLUMNS
		WHERE TABLE_SCHEMA = N'adp' AND TABLE_NAME = N'Employee'
	`);
	const names = new Map<string, string>();
	for (const row of result.recordset ?? []) {
		const name = String(row.COLUMN_NAME ?? "");
		if (name) names.set(name.toLowerCase(), name);
	}
	if (!names.size) {
		throw new Error("adp.Employee was not found in atg-requirements");
	}
	const missing = REQUIRED_COLUMNS.filter(
		(name) => !names.has(name.toLowerCase()),
	);
	if (missing.length) {
		throw new Error(`adp.Employee is missing ${missing.join(", ")}`);
	}
	columnNames = names;
	return names;
}

function storedDateSql(columnSql: string) {
	const text = `LTRIM(RTRIM(CONVERT(nvarchar(40), ${columnSql})))`;
	return `CASE
		WHEN NULLIF(${text}, N'') LIKE N'0000-%' THEN LEFT(${text}, 10)
		ELSE CONVERT(varchar(10), TRY_CONVERT(date, ${columnSql}), 23)
	END`;
}

function dateOrNull(value: unknown) {
	if (value == null) return null;
	const text = String(value).trim();
	return /^\d{4}-\d{2}-\d{2}/.test(text) ? text.slice(0, 10) : null;
}

export async function listEmployees(): Promise<EmployeeRow[]> {
	const pool = await sqlPool();
	await ensurePrimepulse(pool);
	const columns = await employeeColumns(pool);
	const nameSql = displayNameSql(columns);
	const workEmail = optionalSql(columns, WORK_EMAIL_COLUMNS, "workEmail");
	const personalEmail = optionalSql(
		columns,
		PERSONAL_EMAIL_COLUMNS,
		"personalEmail",
	);
	const managerOid = optionalSql(columns, MANAGER_OID_COLUMNS, "managerOID");
	const managerName = optionalSql(columns, MANAGER_NAME_COLUMNS, "managerName");
	const workLocation = optionalSql(
		columns,
		WORK_LOCATION_COLUMNS,
		"workLocation",
	);
	const result = await pool.request().query(`
		SELECT
			${OID} AS associateOID,
			COALESCE(MAX(${nameSql}), MAX(${OID})) AS displayName,
			${workEmail},
			${personalEmail},
			MAX(${storedDateSql("e.[workerDates_originalHireDate]")}) AS originalHireDate,
			MAX(${storedDateSql("e.[workAssignments_0_seniorityDate]")}) AS seniorityDate,
			MAX(${storedDateSql("e.[person_birthDate]")}) AS birthDate,
			${managerOid},
			${managerName},
			${workLocation}
		FROM [adp].[Employee] e
		WHERE ${ACTIVE}
		GROUP BY ${OID}
		ORDER BY displayName, associateOID
	`);
	const rows = (result.recordset ?? []).map((row: Record<string, unknown>) => {
		const originalHireDate = dateOrNull(row.originalHireDate);
		const seniorityDate = dateOrNull(row.seniorityDate);
		const anniversarySource: AnniversarySource | null = originalHireDate
			? "originalHireDate"
			: seniorityDate
				? "seniorityDate"
				: null;
		const officeCode = String(row.workLocation ?? "").trim() || null;
		return {
			associateOID: String(row.associateOID ?? ""),
			displayName: String(row.displayName ?? row.associateOID ?? ""),
			email:
				String(row.workEmail ?? "").trim() ||
				String(row.personalEmail ?? "").trim() ||
				null,
			anniversaryDate: originalHireDate ?? seniorityDate,
			anniversarySource,
			seniorityDate,
			birthDate: dateOrNull(row.birthDate),
			managerOID: String(row.managerOID ?? "").trim() || null,
			managerName: String(row.managerName ?? "").trim() || null,
			managerEmail: null as string | null,
			officeCode,
			officeName: officeNameForAdpCode(officeCode),
			officeState: officeForAdpCode(officeCode)?.state ?? null,
		};
	});
	const emailByOid = new Map(
		rows.map((row) => [row.associateOID, row.email] as const),
	);
	return rows.map((row) => ({
		...row,
		managerEmail: row.managerOID
			? (emailByOid.get(row.managerOID) ?? null)
			: null,
	}));
}

export async function listCeoYearMarks(
	years: number[],
	leadDays = 14,
): Promise<CeoYearMarkValues> {
	const employees = await listEmployees();
	return ceoYearMarks(employees, years, formatDate, leadDays);
}

export async function listLocationPreview(
	milestoneType: MilestoneType,
	leadDays = 14,
): Promise<LocationPreviewValues> {
	const employees = await listEmployees();
	const email = await currentUserEmail();
	const me = email
		? employees.find(
				(employee) =>
					employee.email &&
					employee.email.trim().toLowerCase() === email.trim().toLowerCase(),
			)
		: null;
	const state = me?.officeState?.trim();
	if (!state) {
		const target = nextCeoMonth(leadDays);
		return {
			state: "your state",
			month: monthLabel(target.year, target.month),
			count: 0,
			employeeList:
				"(Could not match your signed-in account to an ADP office.)",
		};
	}
	return locationMonthMarks(
		employees,
		state,
		milestoneType,
		formatDate,
		leadDays,
	);
}

function timestamp(value: unknown) {
	if (value instanceof Date) return value.toISOString();
	return String(value ?? "");
}

function readJsonArray(value: unknown) {
	if (Array.isArray(value)) return value;
	const text = String(value ?? "").trim();
	if (!text) return [];
	try {
		const parsed = JSON.parse(text) as unknown;
		return Array.isArray(parsed) ? parsed : [];
	} catch {
		return [];
	}
}

function asEmails(value: unknown) {
	return readJsonArray(value)
		.map((item) => String(item).trim())
		.filter(Boolean);
}

function asEnabled(value: unknown) {
	if (value == null) return true;
	if (typeof value === "boolean") return value;
	if (typeof value === "number") return value !== 0;
	const text = String(value).trim().toLowerCase();
	return text !== "0" && text !== "false";
}

const MEDIA_MIME = new Set([
	"image/gif",
	"image/png",
	"image/jpeg",
	"image/webp",
]);

function asMedia(value: unknown): BodyMedia[] {
	return readJsonArray(value).flatMap((item) => {
		if (!item || typeof item !== "object") return [];
		const record = item as Record<string, unknown>;
		const id = String(record.id ?? "").trim();
		const name = String(record.name ?? "").trim();
		const mime = String(record.mime ?? "").trim();
		const src = String(record.src ?? "").trim();
		if (!id || !name || !src || !MEDIA_MIME.has(mime)) return [];
		return [{ id, name, mime, src }];
	});
}

function asYears(value: unknown) {
	const years = readJsonArray(value)
		.map((item) => Number(item))
		.filter((item) => Number.isInteger(item) && item >= 1 && item <= 80);
	return [...new Set(years)].sort((a, b) => a - b);
}

function asMilestoneTypes(value: unknown): MilestoneType[] {
	const allowed: MilestoneType[] = ["anniversary", "birthday"];
	const types = readJsonArray(value)
		.map((item) => String(item))
		.filter((item): item is MilestoneType =>
			allowed.includes(item as MilestoneType),
		);
	return [...new Set(types)];
}

function asKind(value: unknown): TemplateKind {
	const kind = String(value ?? "");
	if (
		kind === "employee_day_of" ||
		kind === "manager_monthly" ||
		kind === "bll_monthly" ||
		kind === "location_monthly" ||
		kind === "ceo_anniversary"
	) {
		return kind;
	}
	if (kind === "birthday" || kind === "anniversary") return "employee_day_of";
	return "manager_monthly";
}

function storedType(kind: TemplateKind, milestoneTypes: MilestoneType[]) {
	if (kind === "manager_monthly") return "manager_monthly";
	if (kind === "bll_monthly") return "bll_monthly";
	if (kind === "location_monthly") return "location_monthly";
	if (kind === "ceo_anniversary") return "ceo_anniversary";
	return milestoneTypes[0] === "birthday" ? "birthday" : "anniversary";
}

function templateRow(row: Record<string, unknown>): EmailTemplate {
	const kind = asKind(row.kind ?? row.type);
	return {
		id: Number(row.id),
		name: String(row.name ?? ""),
		kind,
		milestoneTypes: milestoneTypesForTemplate({
			kind,
			milestoneTypes: asMilestoneTypes(row.milestoneTypes),
		}),
		daysBeforeMonthStart: Number(row.daysBeforeMonthStart ?? 14),
		anniversaryYears:
			kind === "ceo_anniversary"
				? asYears(row.anniversaryYears).length
					? asYears(row.anniversaryYears)
					: DEFAULT_ANNIVERSARY_YEARS
				: asYears(row.anniversaryYears),
		recipientEmails: asEmails(row.recipientEmails),
		sendAt: normalizeSendAt(String(row.sendAt ?? "")),
		emailSubject: String(row.emailSubject ?? ""),
		emailBody: String(row.emailBody ?? ""),
		emailMedia: asMedia(row.emailMedia),
		enabled: asEnabled(row.enabled),
		createdAt: timestamp(row.createdAt),
		updatedAt: timestamp(row.updatedAt),
	};
}

const TEMPLATE_COLUMNS = `
	id, [name] AS name, [type] AS type, kind, milestoneTypes, daysBeforeMonthStart,
	anniversaryYears, recipientEmails, sendAt, emailSubject, emailBody, emailMedia, enabled,
	CONVERT(varchar(33), createdAt, 126) AS createdAt,
	CONVERT(varchar(33), updatedAt, 126) AS updatedAt
`;

function isLiveTemplateRow(row: Record<string, unknown>) {
	const kind = String(row.kind ?? "");
	const type = String(row.type ?? "");
	return kind !== "ceo_monthly" && type !== "ceo_monthly";
}

function scoreFixedSlot(
	row: Record<string, unknown>,
	slot: (typeof FIXED_TEMPLATES)[number],
) {
	const kind = asKind(row.kind ?? row.type);
	if (kind !== slot.kind) return 0;
	if (slot.kind === "ceo_anniversary") return 10;
	const wanted = slot.milestoneTypes[0];
	const types = asMilestoneTypes(row.milestoneTypes);
	const name = String(row.name ?? "").toLowerCase();
	let score = 10;
	if (wanted && types.length === 1 && types[0] === wanted) score += 100;
	if (wanted && name.includes(wanted)) score += 50;
	return score;
}

let templatesSeeded: Promise<void> | null = null;

async function ensureFixedTemplates(pool: { request: () => any }) {
	if (!templatesSeeded) {
		templatesSeeded = seedFixedTemplates(pool).catch((error) => {
			templatesSeeded = null;
			throw error;
		});
	}
	await templatesSeeded;
}

async function seedFixedTemplates(pool: { request: () => any }) {
	const loaded = await pool.request().query(`
		SELECT ${TEMPLATE_COLUMNS}
		FROM [primepulse].[EmailTemplate]
	`);
	const rows: Record<string, unknown>[] = (loaded.recordset ?? []).filter(
		isLiveTemplateRow,
	);
	const claimed = new Set<number>();
	const assignments: Array<{
		slot: (typeof FIXED_TEMPLATES)[number];
		id: number;
	}> = [];
	const missing: Array<(typeof FIXED_TEMPLATES)[number]> = [];

	for (const slot of FIXED_TEMPLATES) {
		let best: { id: number; score: number } | null = null;
		for (const row of rows) {
			const id = Number(row.id);
			if (!id || claimed.has(id)) continue;
			const score = scoreFixedSlot(row, slot);
			if (score <= 0) continue;
			if (
				!best ||
				score > best.score ||
				(score === best.score && id < best.id)
			) {
				best = { id, score };
			}
		}
		if (best) {
			claimed.add(best.id);
			assignments.push({ slot, id: best.id });
		} else {
			missing.push(slot);
		}
	}

	const extraIds = rows
		.map((row: Record<string, unknown>) => Number(row.id))
		.filter((id: number) => Boolean(id) && !claimed.has(id));
	if (extraIds.length) {
		const request = pool.request();
		extraIds.forEach((id: number, index: number) => {
			request.input(`id${index}`, sql.Int, id);
		});
		const list = extraIds
			.map((_: number, index: number) => `@id${index}`)
			.join(", ");
		await request.query(`
			IF OBJECT_ID(N'primepulse.SendSkip', N'U') IS NOT NULL
			DELETE FROM [primepulse].[SendSkip] WHERE templateId IN (${list});
			DELETE FROM [primepulse].[EmailTemplate] WHERE id IN (${list});
		`);
	}

	for (const { slot, id } of assignments) {
		const request = pool.request();
		request.input("id", sql.Int, id);
		request.input("kind", sql.NVarChar(32), slot.kind);
		request.input(
			"type",
			sql.NVarChar(32),
			storedType(slot.kind, slot.milestoneTypes),
		);
		request.input(
			"types",
			sql.NVarChar(sql.MAX),
			JSON.stringify(slot.milestoneTypes),
		);
		await request.query(`
			UPDATE [primepulse].[EmailTemplate]
			SET kind = @kind, [type] = @type, milestoneTypes = @types
			WHERE id = @id
		`);
	}

	const ceoSlot = FIXED_TEMPLATES.find(
		(slot) => slot.kind === "ceo_anniversary",
	);
	if (ceoSlot) {
		const request = pool.request();
		request.input(
			"oldBody",
			sql.NVarChar(sql.MAX),
			"{{employeeName}} reaches {{years}} years with Prime AE on {{date}}.",
		);
		request.input(
			"oldBodyList",
			sql.NVarChar(sql.MAX),
			"{{employeeName}} reaches {{years}} years with Prime AE on {{date}}.\n\n{{employeeList}}",
		);
		request.input(
			"oldSubject",
			sql.NVarChar(400),
			"{{employeeName}} is marking {{years}} years at Prime AE",
		);
		request.input(
			"oldYearMarkName",
			sql.NVarChar(200),
			"Employee Year-Mark Reminder",
		);
		request.input(
			"oldMilestoneReminderName",
			sql.NVarChar(200),
			"Employee Milestone Reminder",
		);
		request.input(
			"oldYearMarkSubject",
			sql.NVarChar(400),
			"Year marks in {{month}}",
		);
		request.input(
			"oldYearMarkBody",
			sql.NVarChar(sql.MAX),
			"These teammates are marking year anniversaries in {{month}}:\n\n{{employeeList}}",
		);
		request.input("newName", sql.NVarChar(200), ceoSlot.defaultName);
		request.input("newBody", sql.NVarChar(sql.MAX), ceoSlot.defaultBody);
		request.input("newSubject", sql.NVarChar(400), ceoSlot.defaultSubject);
		await request.query(`
			UPDATE [primepulse].[EmailTemplate]
			SET emailBody = @newBody, emailSubject = @newSubject
			WHERE kind = N'ceo_anniversary'
				AND emailSubject = @oldSubject
				AND (emailBody = @oldBody OR emailBody = @oldBodyList);
			UPDATE [primepulse].[EmailTemplate]
			SET name = CASE
					WHEN name IN (@oldYearMarkName, @oldMilestoneReminderName) THEN @newName
					ELSE name
				END,
				emailSubject = CASE WHEN emailSubject = @oldYearMarkSubject THEN @newSubject ELSE emailSubject END,
				emailBody = CASE WHEN emailBody = @oldYearMarkBody THEN @newBody ELSE emailBody END
			WHERE kind = N'ceo_anniversary'
				AND (
					name IN (@oldYearMarkName, @oldMilestoneReminderName)
					OR emailSubject = @oldYearMarkSubject
					OR emailBody = @oldYearMarkBody
				);
			UPDATE [primepulse].[EmailTemplate]
			SET emailBody = REPLACE(emailBody, N'year anniversaries', N'milestones')
			WHERE kind = N'ceo_anniversary' AND emailBody LIKE N'%year anniversaries%';
		`);
	}

	for (const slot of missing) {
		const siblingId = assignments.find(
			(item) => item.slot.kind === slot.kind,
		)?.id;
		const sibling = rows.find((row) => Number(row.id) === siblingId);
		const lead = Number(sibling?.daysBeforeMonthStart ?? 14) || 14;
		const sendAt = normalizeSendAt(String(sibling?.sendAt ?? DEFAULT_SEND_AT));
		const request = pool.request();
		request.input("name", sql.NVarChar(200), slot.defaultName);
		request.input(
			"type",
			sql.NVarChar(32),
			storedType(slot.kind, slot.milestoneTypes),
		);
		request.input("kind", sql.NVarChar(32), slot.kind);
		request.input(
			"types",
			sql.NVarChar(sql.MAX),
			JSON.stringify(slot.milestoneTypes),
		);
		request.input("lead", sql.Int, lead);
		request.input(
			"years",
			sql.NVarChar(sql.MAX),
			JSON.stringify(
				slot.kind === "ceo_anniversary" ? DEFAULT_ANNIVERSARY_YEARS : [],
			),
		);
		request.input(
			"recipients",
			sql.NVarChar(sql.MAX),
			JSON.stringify(
				slot.kind === "location_monthly" ? [DEFAULT_LOCATION_EMAIL] : [],
			),
		);
		request.input("sendAt", sql.NVarChar(5), sendAt);
		request.input("subject", sql.NVarChar(400), slot.defaultSubject);
		request.input("body", sql.NVarChar(sql.MAX), slot.defaultBody);
		await request.query(`
			INSERT INTO [primepulse].[EmailTemplate]
				([name], [type], kind, milestoneTypes, daysBeforeMonthStart, anniversaryYears, recipientEmails, sendAt, emailSubject, emailBody, enabled)
			VALUES (@name, @type, @kind, @types, @lead, @years, @recipients, @sendAt, @subject, @body, 1)
		`);
	}
}

function templateSort(a: EmailTemplate, b: EmailTemplate) {
	const rank = (template: EmailTemplate) => {
		if (template.kind === "employee_day_of") {
			return template.milestoneTypes[0] === "birthday" ? 0 : 1;
		}
		if (template.kind === "manager_monthly") {
			return template.milestoneTypes[0] === "birthday" ? 2 : 3;
		}
		if (template.kind === "bll_monthly") {
			return template.milestoneTypes[0] === "birthday" ? 4 : 5;
		}
		if (template.kind === "location_monthly") {
			return template.milestoneTypes[0] === "birthday" ? 6 : 7;
		}
		return 8;
	};
	const bySlot = rank(a) - rank(b);
	if (bySlot !== 0) return bySlot;
	return a.name.localeCompare(b.name);
}

export async function listTemplates(): Promise<EmailTemplate[]> {
	const pool = await sqlPool();
	await ensurePrimepulse(pool);
	await ensureFixedTemplates(pool);
	const result = await pool.request().query(`
		SELECT ${TEMPLATE_COLUMNS}
		FROM [primepulse].[EmailTemplate]
		ORDER BY kind, [name]
	`);
	return (result.recordset ?? [])
		.filter(isLiveTemplateRow)
		.map(templateRow)
		.sort(templateSort);
}

export async function saveTemplate(input: SaveTemplateInput) {
	const pool = await sqlPool();
	await ensurePrimepulse(pool);
	await ensureFixedTemplates(pool);
	const lookup = pool.request();
	lookup.input("id", sql.Int, input.id);
	const existingResult = await lookup.query(`
		SELECT ${TEMPLATE_COLUMNS}
		FROM [primepulse].[EmailTemplate]
		WHERE id = @id
	`);
	const existingRow = existingResult.recordset?.[0] as
		| Record<string, unknown>
		| undefined;
	if (!existingRow) {
		throw new Error("That template is no longer on file");
	}
	const existing = templateRow(existingRow);
	const kind = existing.kind;
	const milestoneTypes = milestoneTypesForTemplate(existing);
	const request = pool.request();
	request.input("name", sql.NVarChar(200), input.name);
	request.input("type", sql.NVarChar(32), storedType(kind, milestoneTypes));
	request.input("kind", sql.NVarChar(32), kind);
	request.input(
		"milestoneTypes",
		sql.NVarChar(sql.MAX),
		JSON.stringify(milestoneTypes),
	);
	request.input("lead", sql.Int, input.daysBeforeMonthStart);
	request.input(
		"years",
		sql.NVarChar(sql.MAX),
		JSON.stringify(
			kind === "ceo_anniversary"
				? [...new Set(input.anniversaryYears)].sort((a, b) => a - b)
				: [],
		),
	);
	request.input(
		"recipients",
		sql.NVarChar(sql.MAX),
		JSON.stringify(
			kind === "ceo_anniversary"
				? []
				: kind === "location_monthly"
					? [DEFAULT_LOCATION_EMAIL]
					: input.recipientEmails,
		),
	);
	request.input("sendAt", sql.NVarChar(5), normalizeSendAt(input.sendAt));
	request.input("subject", sql.NVarChar(400), input.emailSubject);
	request.input("body", sql.NVarChar(sql.MAX), input.emailBody);
	request.input(
		"media",
		sql.NVarChar(sql.MAX),
		JSON.stringify(pruneBodyMedia(input.emailBody, input.emailMedia)),
	);
	request.input("enabled", sql.Bit, existing.enabled);
	request.input("id", sql.Int, input.id);
	try {
		const result = await request.query(`
			UPDATE [primepulse].[EmailTemplate]
			SET [name] = @name,
				[type] = @type,
				kind = @kind,
				milestoneTypes = @milestoneTypes,
				daysBeforeMonthStart = @lead,
				anniversaryYears = @years,
				recipientEmails = @recipients,
				sendAt = @sendAt,
				emailSubject = @subject,
				emailBody = @body,
				emailMedia = @media,
				enabled = @enabled,
				updatedAt = SYSUTCDATETIME()
			WHERE id = @id;
			SELECT @@ROWCOUNT AS updated;
		`);
		if (Number(result.recordset?.[0]?.updated ?? 0) !== 1) {
			throw new Error("That template is no longer on file");
		}
	} catch (error) {
		if (sqlNumber(error) === 2627 || sqlNumber(error) === 2601) {
			throw new Error("A template with that name already exists");
		}
		throw error;
	}
}

export async function setTemplateEnabled(input: {
	id: number;
	enabled: boolean;
}) {
	const pool = await sqlPool();
	await ensurePrimepulse(pool);
	const request = pool.request();
	request.input("id", sql.Int, input.id);
	request.input("enabled", sql.Bit, input.enabled);
	const result = await request.query(`
		UPDATE [primepulse].[EmailTemplate]
		SET enabled = @enabled,
			updatedAt = SYSUTCDATETIME()
		WHERE id = @id;
		SELECT @@ROWCOUNT AS updated;
	`);
	if (Number(result.recordset?.[0]?.updated ?? 0) !== 1) {
		throw new Error("That template is no longer on file");
	}
}

function sqlNumber(error: unknown) {
	if (!error || typeof error !== "object") return undefined;
	const record = error as {
		number?: number;
		originalError?: { info?: { number?: number } };
	};
	return record.number ?? record.originalError?.info?.number;
}
