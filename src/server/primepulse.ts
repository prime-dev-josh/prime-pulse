import { formatDate, normalizeSendAt, normalizeSendUntil } from "#/lib/dates";
import { type BodyMedia, pruneBodyMedia } from "#/lib/email-body";
import {
	descendantsOf,
	directReportsOf,
	listBlLeaders,
	listManagerDigestRecipients,
} from "#/lib/hierarchy";
import { isEmailAddress } from "#/lib/notify";
import {
	type BllPreviewValues,
	bllMonthMarks,
	type CeoYearMarkValues,
	ceoBlLeaderBirthdayMarks,
	ceoYearMarks,
	formatHomeAddress,
	type LocationPreviewValues,
	locationMonthMarks,
	type ManagerPreviewValues,
	managerMonthMarks,
	monthLabel,
	type NewHirePreviewValues,
	newHireMarks,
	nextCeoMonth,
	nextWeekday,
	todayIso,
} from "#/lib/schedule";
import type {
	AnniversarySource,
	EmailTemplate,
	EmployeeRow,
	MilestoneType,
	TemplateKind,
	UpcomingBoard,
} from "#/lib/types";
import {
	DEFAULT_ANNIVERSARY_YEARS,
	DEFAULT_SEND_AT,
	FIXED_TEMPLATES,
	milestoneTypeForTemplate,
	NEW_HIRE_DEFAULT_CC,
	NEW_HIRE_DEFAULT_TO,
} from "#/lib/types";
import {
	applySendSkips,
	type SendSkipRef,
	upcomingSends,
} from "#/lib/upcoming";
import { employeeSqlPool, sql, sqlPool } from "#/server/azureSql";
import type { SaveTemplateInput } from "#/server/schemas";

let ready: Promise<void> | null = null;

export async function ensurePrimepulseSchema() {
	await ensurePrimepulse(await sqlPool());
}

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
	toEmails nvarchar(max) NOT NULL CONSTRAINT DF_primepulse_EmailTemplate_toEmails DEFAULT N'[]',
	ccEmails nvarchar(max) NOT NULL CONSTRAINT DF_primepulse_EmailTemplate_ccEmails DEFAULT N'[]',
	sendAt nvarchar(5) NOT NULL CONSTRAINT DF_primepulse_EmailTemplate_sendAt DEFAULT N'09:00',
	emailSubject nvarchar(400) NOT NULL,
	emailBody nvarchar(max) NOT NULL,
	enabled bit NOT NULL CONSTRAINT DF_primepulse_EmailTemplate_on DEFAULT (1),
	createdAt datetime2 NOT NULL CONSTRAINT DF_primepulse_EmailTemplate_created DEFAULT SYSUTCDATETIME(),
	updatedAt datetime2 NOT NULL CONSTRAINT DF_primepulse_EmailTemplate_updated DEFAULT SYSUTCDATETIME(),
	CONSTRAINT CK_primepulse_EmailTemplate_kind CHECK (kind IN (N'employee_day_of', N'manager_monthly', N'bll_monthly', N'location_monthly', N'ceo_anniversary', N'ceo_bll_birthday', N'new_hire_weekly')),
	CONSTRAINT UQ_primepulse_EmailTemplate_name UNIQUE ([name])
);`,
		`IF COL_LENGTH(N'primepulse.EmailTemplate', N'kind') IS NULL ALTER TABLE [primepulse].[EmailTemplate] ADD kind nvarchar(32) NULL;`,
		`IF COL_LENGTH(N'primepulse.EmailTemplate', N'milestoneTypes') IS NULL ALTER TABLE [primepulse].[EmailTemplate] ADD milestoneTypes nvarchar(max) NULL;`,
		`IF COL_LENGTH(N'primepulse.EmailTemplate', N'daysBeforeMonthStart') IS NULL ALTER TABLE [primepulse].[EmailTemplate] ADD daysBeforeMonthStart int NULL;`,
		`IF COL_LENGTH(N'primepulse.EmailTemplate', N'anniversaryYears') IS NULL ALTER TABLE [primepulse].[EmailTemplate] ADD anniversaryYears nvarchar(max) NULL;`,
		`IF COL_LENGTH(N'primepulse.EmailTemplate', N'toEmails') IS NULL ALTER TABLE [primepulse].[EmailTemplate] ADD toEmails nvarchar(max) NULL;`,
		`IF COL_LENGTH(N'primepulse.EmailTemplate', N'ccEmails') IS NULL AND COL_LENGTH(N'primepulse.EmailTemplate', N'recipientEmails') IS NOT NULL
EXEC sp_rename N'primepulse.EmailTemplate.recipientEmails', N'ccEmails', N'COLUMN';`,
		`IF COL_LENGTH(N'primepulse.EmailTemplate', N'ccEmails') IS NULL ALTER TABLE [primepulse].[EmailTemplate] ADD ccEmails nvarchar(max) NULL;`,
		`IF COL_LENGTH(N'primepulse.EmailTemplate', N'enabled') IS NULL ALTER TABLE [primepulse].[EmailTemplate] ADD enabled bit NULL;`,
		`IF COL_LENGTH(N'primepulse.EmailTemplate', N'sendAt') IS NULL ALTER TABLE [primepulse].[EmailTemplate] ADD sendAt nvarchar(5) NULL;`,
		`IF COL_LENGTH(N'primepulse.EmailTemplate', N'emailMedia') IS NULL ALTER TABLE [primepulse].[EmailTemplate] ADD emailMedia nvarchar(max) NOT NULL CONSTRAINT DF_primepulse_EmailTemplate_media DEFAULT N'[]';`,
		`IF COL_LENGTH(N'primepulse.EmailTemplate', N'weekendNote') IS NULL ALTER TABLE [primepulse].[EmailTemplate] ADD weekendNote nvarchar(max) NOT NULL CONSTRAINT DF_primepulse_EmailTemplate_weekend DEFAULT N'';`,
		`IF COL_LENGTH(N'primepulse.EmailTemplate', N'sendWeekday') IS NULL ALTER TABLE [primepulse].[EmailTemplate] ADD sendWeekday int NOT NULL CONSTRAINT DF_primepulse_EmailTemplate_weekday DEFAULT (5);`,
		`IF COL_LENGTH(N'primepulse.EmailTemplate', N'sendUntil') IS NULL ALTER TABLE [primepulse].[EmailTemplate] ADD sendUntil nvarchar(5) NULL;`,
		`UPDATE [primepulse].[EmailTemplate]
SET sendUntil = CASE
		WHEN DATEADD(hour, 2, CONVERT(datetime, sendAt)) >= CONVERT(datetime, N'23:59')
			THEN N'23:59'
		ELSE LEFT(CONVERT(varchar(8), DATEADD(hour, 2, CONVERT(datetime, sendAt)), 108), 5)
	END
WHERE kind = N'employee_day_of' AND (sendUntil IS NULL OR LTRIM(RTRIM(sendUntil)) = N'');`,
		`UPDATE [primepulse].[EmailTemplate]
SET sendUntil = sendAt
WHERE sendUntil IS NULL OR LTRIM(RTRIM(sendUntil)) = N'';`,
		`UPDATE [primepulse].[EmailTemplate] SET sendAt = N'09:00' WHERE sendAt IS NULL;`,
		`UPDATE [primepulse].[EmailTemplate]
SET kind = CASE [type]
		WHEN N'birthday' THEN N'employee_day_of'
		WHEN N'anniversary' THEN N'employee_day_of'
		WHEN N'manager_monthly' THEN N'manager_monthly'
		WHEN N'bll_monthly' THEN N'bll_monthly'
		WHEN N'location_monthly' THEN N'location_monthly'
		WHEN N'ceo_anniversary' THEN N'ceo_anniversary'
		WHEN N'ceo_bll_birthday' THEN N'ceo_bll_birthday'
		WHEN N'new_hire_weekly' THEN N'new_hire_weekly'
		WHEN N'employee_day_of' THEN N'employee_day_of'
		ELSE N'manager_monthly'
	END
WHERE kind IS NULL;`,
		`UPDATE [primepulse].[EmailTemplate]
SET milestoneTypes = CASE
		WHEN [type] = N'ceo_anniversary' OR kind = N'ceo_anniversary' THEN N'anniversary'
		ELSE N'birthday'
	END
WHERE milestoneTypes IS NULL;`,
		`UPDATE [primepulse].[EmailTemplate] SET daysBeforeMonthStart = 14 WHERE daysBeforeMonthStart IS NULL;`,
		`UPDATE [primepulse].[EmailTemplate] SET anniversaryYears = N'[1,5,10,15,20,25,30]' WHERE anniversaryYears IS NULL AND kind = N'ceo_anniversary';`,
		`UPDATE [primepulse].[EmailTemplate] SET anniversaryYears = N'[]' WHERE anniversaryYears IS NULL;`,
		`UPDATE [primepulse].[EmailTemplate] SET toEmails = N'[]' WHERE toEmails IS NULL AND ISNULL(kind, N'') <> N'location_monthly';`,
		`UPDATE [primepulse].[EmailTemplate] SET ccEmails = N'[]' WHERE ccEmails IS NULL;`,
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
SET milestoneTypes = N'birthday', [type] = N'birthday'
WHERE kind = N'employee_day_of' AND [name] LIKE N'%birthday%';`,
		`UPDATE [primepulse].[EmailTemplate]
SET milestoneTypes = N'anniversary', [type] = N'anniversary'
WHERE kind = N'employee_day_of' AND [name] LIKE N'%anniversary%';`,
		`UPDATE [primepulse].[EmailTemplate]
SET milestoneTypes = N'birthday'
WHERE kind = N'manager_monthly' AND [name] LIKE N'%birthday%';`,
		`UPDATE [primepulse].[EmailTemplate]
SET milestoneTypes = N'anniversary'
WHERE kind = N'manager_monthly' AND [name] LIKE N'%anniversary%';`,
		`UPDATE [primepulse].[EmailTemplate]
SET milestoneTypes = N'birthday'
WHERE kind = N'bll_monthly' AND [name] LIKE N'%birthday%';`,
		`UPDATE [primepulse].[EmailTemplate]
SET milestoneTypes = N'anniversary'
WHERE kind = N'bll_monthly' AND [name] LIKE N'%anniversary%';`,
		`UPDATE [primepulse].[EmailTemplate]
SET milestoneTypes = N'birthday'
WHERE kind = N'location_monthly' AND [name] LIKE N'%birthday%';`,
		`UPDATE [primepulse].[EmailTemplate]
SET milestoneTypes = N'anniversary'
WHERE kind = N'location_monthly' AND [name] LIKE N'%anniversary%';`,
		`UPDATE [primepulse].[EmailTemplate]
SET milestoneTypes = N'anniversary'
WHERE kind = N'ceo_anniversary';`,
		`UPDATE [primepulse].[EmailTemplate]
SET milestoneTypes = CASE
		WHEN milestoneTypes LIKE N'%birthday%' AND milestoneTypes NOT LIKE N'%anniversary%' THEN N'birthday'
		WHEN [name] LIKE N'%birthday%' THEN N'birthday'
		ELSE N'anniversary'
	END
WHERE milestoneTypes LIKE N'[%' OR milestoneTypes LIKE N'{%' OR milestoneTypes LIKE N'"%';`,
		`IF EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = N'CK_primepulse_EmailTemplate_kind')
ALTER TABLE [primepulse].[EmailTemplate] DROP CONSTRAINT CK_primepulse_EmailTemplate_kind;`,
		`ALTER TABLE [primepulse].[EmailTemplate] ALTER COLUMN kind nvarchar(32) NOT NULL;`,
		`ALTER TABLE [primepulse].[EmailTemplate] WITH NOCHECK ADD CONSTRAINT CK_primepulse_EmailTemplate_kind CHECK (kind IN (N'employee_day_of', N'manager_monthly', N'bll_monthly', N'location_monthly', N'ceo_anniversary', N'ceo_bll_birthday', N'new_hire_weekly'));`,
		`IF EXISTS (SELECT 1 FROM sys.check_constraints WHERE name = N'CK_primepulse_SendSkip_type')
ALTER TABLE [primepulse].[SendSkip] DROP CONSTRAINT CK_primepulse_SendSkip_type;`,
		`IF OBJECT_ID(N'primepulse.SendSkip', N'U') IS NOT NULL
ALTER TABLE [primepulse].[SendSkip] WITH NOCHECK ADD CONSTRAINT CK_primepulse_SendSkip_type CHECK (milestoneType IN (N'birthday', N'anniversary', N'hire'));`,
		`IF OBJECT_ID(N'primepulse.SendSkip', N'U') IS NULL
CREATE TABLE [primepulse].[SendSkip] (
	templateId int NOT NULL,
	associateOID nvarchar(128) NOT NULL,
	milestoneType nvarchar(32) NOT NULL,
	milestoneDate nvarchar(10) NOT NULL,
	createdAt datetime2 NOT NULL CONSTRAINT DF_primepulse_SendSkip_created DEFAULT SYSUTCDATETIME(),
	CONSTRAINT PK_primepulse_SendSkip PRIMARY KEY (templateId, associateOID, milestoneType, milestoneDate),
	CONSTRAINT CK_primepulse_SendSkip_type CHECK (milestoneType IN (N'birthday', N'anniversary', N'hire'))
);`,
		`IF OBJECT_ID(N'primepulse.EmailSend', N'U') IS NULL
CREATE TABLE [primepulse].[EmailSend] (
	id int IDENTITY(1,1) NOT NULL CONSTRAINT PK_primepulse_EmailSend PRIMARY KEY,
	token nvarchar(64) NOT NULL,
	templateId int NULL,
	associateOID nvarchar(128) NULL,
	recipientEmail nvarchar(320) NOT NULL,
	recipientName nvarchar(200) NULL,
	subject nvarchar(420) NOT NULL,
	queuedAt datetime2 NOT NULL CONSTRAINT DF_primepulse_EmailSend_queued DEFAULT SYSUTCDATETIME(),
	CONSTRAINT UQ_primepulse_EmailSend_token UNIQUE (token)
);`,
		`IF OBJECT_ID(N'primepulse.EmailEvent', N'U') IS NULL
CREATE TABLE [primepulse].[EmailEvent] (
	id int IDENTITY(1,1) NOT NULL CONSTRAINT PK_primepulse_EmailEvent PRIMARY KEY,
	sendId int NOT NULL,
	kind nvarchar(8) NOT NULL,
	url nvarchar(2000) NULL,
	at datetime2 NOT NULL CONSTRAINT DF_primepulse_EmailEvent_at DEFAULT SYSUTCDATETIME(),
	CONSTRAINT FK_primepulse_EmailEvent_send FOREIGN KEY (sendId) REFERENCES [primepulse].[EmailSend](id),
	CONSTRAINT CK_primepulse_EmailEvent_kind CHECK (kind IN (N'open', N'click'))
);`,
		`IF NOT EXISTS (
	SELECT 1 FROM sys.indexes
	WHERE name = N'IX_primepulse_EmailEvent_send'
		AND object_id = OBJECT_ID(N'primepulse.EmailEvent')
)
CREATE INDEX IX_primepulse_EmailEvent_send
	ON [primepulse].[EmailEvent](sendId, kind, at);`,
		`IF OBJECT_ID(N'primepulse.EmailSendLink', N'U') IS NULL
CREATE TABLE [primepulse].[EmailSendLink] (
	sendId int NOT NULL,
	url nvarchar(2000) NOT NULL,
	CONSTRAINT PK_primepulse_EmailSendLink PRIMARY KEY (sendId, url),
	CONSTRAINT FK_primepulse_EmailSendLink_send FOREIGN KEY (sendId) REFERENCES [primepulse].[EmailSend](id) ON DELETE CASCADE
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

function dateOrNull(value: unknown) {
	if (value == null) return null;
	const text = String(value).trim();
	return /^\d{4}-\d{2}-\d{2}/.test(text) ? text.slice(0, 10) : null;
}

function textOrNull(value: unknown) {
	const text = String(value ?? "").trim();
	return text || null;
}

function displayName(row: Record<string, unknown>, associateOID: string) {
	const preferred = [
		textOrNull(row.preferredFirstName),
		textOrNull(row.preferredLastName),
	]
		.filter(Boolean)
		.join(" ");
	if (preferred) return preferred;
	const legal = [textOrNull(row.legalFirstName), textOrNull(row.legalLastName)]
		.filter(Boolean)
		.join(" ");
	return legal || associateOID;
}

function birthDateFromParts(monthValue: unknown, dayValue: unknown) {
	const month = Number(monthValue);
	const day = Number(dayValue);
	if (
		!Number.isInteger(month) ||
		!Number.isInteger(day) ||
		month < 1 ||
		month > 12 ||
		day < 1 ||
		day > 31
	) {
		return null;
	}
	return `0000-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export async function listEmployees(): Promise<EmployeeRow[]> {
	const pulsePool = await sqlPool();
	await ensurePrimepulse(pulsePool);
	const employeePool = await employeeSqlPool();
	const result = await employeePool.request().query(`
			SELECT
				LTRIM(RTRIM(CONVERT(nvarchar(128), e.[AssociateId]))) AS associateOID,
				LTRIM(RTRIM(e.[PreferredFirstName])) AS preferredFirstName,
				LTRIM(RTRIM(e.[PreferredLastName])) AS preferredLastName,
				LTRIM(RTRIM(e.[LegalFirstName])) AS legalFirstName,
				LTRIM(RTRIM(e.[LegalLastName])) AS legalLastName,
				LTRIM(RTRIM(e.[WorkContactWorkEmail])) AS workEmail,
				LTRIM(RTRIM(e.[EmailAddress])) AS personalEmail,
				CONVERT(varchar(10), e.[HireDate], 23) AS hireDate,
				CONVERT(varchar(10), e.[SeniorityDate], 23) AS seniorityDate,
				e.[BirthMonth] AS birthMonth,
				e.[BirthDay] AS birthDay,
				LTRIM(RTRIM(CONVERT(nvarchar(128), mgr.[AssociateId]))) AS managerOID,
				LTRIM(RTRIM(e.[ReportsToName])) AS managerName,
				LTRIM(RTRIM(e.[HomeWorkLocationCode])) AS officeCode,
				LTRIM(RTRIM(e.[LocationDescription])) AS officeName,
				LTRIM(RTRIM(e.[HomeWorkLocationState])) AS officeState,
				LTRIM(RTRIM(e.[JobTitleDescription])) AS jobTitle,
				LTRIM(RTRIM(e.[HomeAddressLineOne])) AS homeLineOne,
				LTRIM(RTRIM(e.[HomeAddressLineTwo])) AS homeLineTwo,
				LTRIM(RTRIM(e.[HomeAddressLineThree])) AS homeLineThree,
				LTRIM(RTRIM(e.[HomeAddressCity])) AS homeCity,
				LTRIM(RTRIM(e.[HomeAddressState])) AS homeState,
				LTRIM(RTRIM(e.[HomeAddressPostalCode])) AS homePostal
			FROM [adp].[Employee] e
			LEFT JOIN [adp].[Employee] mgr
				ON mgr.[PositionId] = e.[ReportsToPositionID]
			WHERE LTRIM(RTRIM(e.[PositionStatus])) = N'Active'
				AND e.[TerminationDate] IS NULL
				AND NULLIF(LTRIM(RTRIM(CONVERT(nvarchar(128), e.[AssociateId]))), N'') IS NOT NULL
			ORDER BY e.[LegalLastName], e.[LegalFirstName], e.[AssociateId]
		`);
	const rows = (result.recordset ?? []).map((row: Record<string, unknown>) => {
		const associateOID = String(row.associateOID ?? "");
		const hireDate = dateOrNull(row.hireDate);
		const seniorityDate = dateOrNull(row.seniorityDate) ?? hireDate;
		const anniversarySource: AnniversarySource | null = dateOrNull(
			row.seniorityDate,
		)
			? "seniorityDate"
			: hireDate
				? "originalHireDate"
				: null;
		return {
			associateOID,
			displayName: displayName(row, associateOID),
			email: textOrNull(row.workEmail) || textOrNull(row.personalEmail),
			anniversaryDate: seniorityDate,
			anniversarySource,
			hireDate,
			seniorityDate,
			birthDate: birthDateFromParts(row.birthMonth, row.birthDay),
			managerOID: textOrNull(row.managerOID),
			managerName: textOrNull(row.managerName),
			managerEmail: null as string | null,
			officeCode: textOrNull(row.officeCode),
			officeName: textOrNull(row.officeName),
			officeState: textOrNull(row.officeState)?.toUpperCase() ?? null,
			jobTitle: textOrNull(row.jobTitle),
			homeAddress: formatHomeAddress({
				lineOne: textOrNull(row.homeLineOne),
				lineTwo: textOrNull(row.homeLineTwo),
				lineThree: textOrNull(row.homeLineThree),
				cityName: textOrNull(row.homeCity),
				subdivision: textOrNull(row.homeState),
				postalCode: textOrNull(row.homePostal),
			}),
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

export async function listCeoBlLeaderBirthdays(leadDays = 14) {
	const employees = await listEmployees();
	const leaders = listBlLeaders(employees)
		.map((option) =>
			employees.find(
				(employee) => employee.associateOID === option.associateOID,
			),
		)
		.filter((employee): employee is EmployeeRow => employee != null);
	return ceoBlLeaderBirthdayMarks(leaders, formatDate, leadDays);
}

export async function listLocationPreview(
	milestoneType: MilestoneType,
	leadDays = 14,
): Promise<LocationPreviewValues> {
	const employees = await listEmployees();
	return locationMonthMarks(employees, milestoneType, formatDate, leadDays);
}

export async function listNewHirePreview(): Promise<NewHirePreviewValues> {
	const employees = await listEmployees();
	const sendIso = nextWeekday(todayIso(), 5);
	return newHireMarks(employees, sendIso, formatDate);
}

export async function listBllPreview(
	milestoneType: MilestoneType,
	leadDays = 14,
	leaderOid?: string,
): Promise<
	BllPreviewValues & {
		leaders: ReturnType<typeof listBlLeaders>;
		selectedOid: string | null;
	}
> {
	const employees = await listEmployees();
	const leaders = listBlLeaders(employees);
	const selected =
		leaders.find((leader) => leader.associateOID === leaderOid) ??
		leaders[0] ??
		null;
	if (!selected) {
		const target = nextCeoMonth(leadDays);
		return {
			leaders,
			selectedOid: null,
			leaderName: "",
			month: monthLabel(target.year, target.month),
			count: 0,
			employeeList: "(No BL Leaders found.)",
		};
	}
	const leader = employees.find(
		(employee) => employee.associateOID === selected.associateOID,
	);
	if (!leader) {
		const target = nextCeoMonth(leadDays);
		return {
			leaders,
			selectedOid: selected.associateOID,
			leaderName: selected.displayName,
			month: monthLabel(target.year, target.month),
			count: 0,
			employeeList: "(No BL Leaders found.)",
		};
	}
	return {
		leaders,
		selectedOid: selected.associateOID,
		...bllMonthMarks(
			descendantsOf(leader.associateOID, employees),
			leader,
			milestoneType,
			formatDate,
			leadDays,
		),
	};
}

export async function listManagerPreview(
	milestoneType: MilestoneType,
	leadDays = 14,
	managerOid?: string,
): Promise<
	ManagerPreviewValues & {
		managers: ReturnType<typeof listManagerDigestRecipients>;
		selectedOid: string | null;
	}
> {
	const employees = await listEmployees();
	const managers = listManagerDigestRecipients(employees);
	const selected =
		managers.find((manager) => manager.associateOID === managerOid) ??
		managers[0] ??
		null;
	if (!selected) {
		const target = nextCeoMonth(leadDays);
		return {
			managers,
			selectedOid: null,
			managerName: "",
			month: monthLabel(target.year, target.month),
			count: 0,
			employeeList: "(No managers found.)",
		};
	}
	const manager = employees.find(
		(employee) => employee.associateOID === selected.associateOID,
	);
	if (!manager) {
		const target = nextCeoMonth(leadDays);
		return {
			managers,
			selectedOid: selected.associateOID,
			managerName: selected.displayName,
			month: monthLabel(target.year, target.month),
			count: 0,
			employeeList: "(No managers found.)",
		};
	}
	return {
		managers,
		selectedOid: selected.associateOID,
		...managerMonthMarks(
			directReportsOf(manager.associateOID, employees),
			manager,
			milestoneType,
			formatDate,
			leadDays,
		),
	};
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

function asMilestoneType(value: unknown): MilestoneType {
	if (typeof value === "string") {
		const trimmed = value.trim();
		if (
			trimmed === "birthday" ||
			trimmed === "anniversary" ||
			trimmed === "hire"
		)
			return trimmed;
		if (trimmed.startsWith("[") || trimmed.startsWith('"')) {
			try {
				return asMilestoneType(JSON.parse(trimmed) as unknown);
			} catch {
				return "anniversary";
			}
		}
	}
	if (Array.isArray(value)) return asMilestoneType(value[0]);
	return "anniversary";
}

function asKind(value: unknown): TemplateKind {
	const kind = String(value ?? "");
	if (
		kind === "employee_day_of" ||
		kind === "manager_monthly" ||
		kind === "bll_monthly" ||
		kind === "location_monthly" ||
		kind === "ceo_anniversary" ||
		kind === "ceo_bll_birthday" ||
		kind === "new_hire_weekly"
	) {
		return kind;
	}
	if (kind === "birthday" || kind === "anniversary") return "employee_day_of";
	return "manager_monthly";
}

function storedType(kind: TemplateKind, milestoneTypes: MilestoneType) {
	if (kind === "manager_monthly") return "manager_monthly";
	if (kind === "bll_monthly") return "bll_monthly";
	if (kind === "location_monthly") return "location_monthly";
	if (kind === "ceo_anniversary") return "ceo_anniversary";
	if (kind === "ceo_bll_birthday") return "ceo_bll_birthday";
	if (kind === "new_hire_weekly") return "new_hire_weekly";
	return milestoneTypes === "birthday" ? "birthday" : "anniversary";
}

function templateRow(row: Record<string, unknown>): EmailTemplate {
	const kind = asKind(row.kind ?? row.type);
	const storedTo = asEmails(row.toEmails);
	const storedCc = asEmails(row.ccEmails ?? row.recipientEmails);
	const unmigratedTo =
		kind === "location_monthly" &&
		(row.toEmails == null || String(row.toEmails).trim() === "");
	return {
		id: Number(row.id),
		name: String(row.name ?? ""),
		kind,
		milestoneTypes: milestoneTypeForTemplate({
			kind,
			milestoneTypes: asMilestoneType(row.milestoneTypes),
		}),
		daysBeforeMonthStart: Number(row.daysBeforeMonthStart ?? 14),
		sendWeekday: 5,
		anniversaryYears:
			kind === "ceo_anniversary"
				? asYears(row.anniversaryYears).length
					? asYears(row.anniversaryYears)
					: DEFAULT_ANNIVERSARY_YEARS
				: asYears(row.anniversaryYears),
		toEmails: unmigratedTo ? storedCc.filter(isEmailAddress) : storedTo,
		ccEmails: unmigratedTo
			? storedCc.filter((item) => !isEmailAddress(item))
			: storedCc,
		sendAt: normalizeSendAt(String(row.sendAt ?? "")),
		sendUntil: normalizeSendUntil(
			String(row.sendAt ?? ""),
			row.sendUntil == null ? null : String(row.sendUntil),
		),
		emailSubject: String(row.emailSubject ?? ""),
		emailBody: String(row.emailBody ?? ""),
		weekendNote: String(row.weekendNote ?? ""),
		emailMedia: asMedia(row.emailMedia),
		enabled: asEnabled(row.enabled),
		createdAt: timestamp(row.createdAt),
		updatedAt: timestamp(row.updatedAt),
	};
}

const TEMPLATE_COLUMNS = `
	id, [name] AS name, [type] AS type, kind, milestoneTypes, daysBeforeMonthStart,
	anniversaryYears, toEmails, ccEmails, sendAt, sendUntil, sendWeekday, emailSubject, emailBody, weekendNote, emailMedia, enabled,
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
	if (
		slot.kind === "ceo_anniversary" ||
		slot.kind === "ceo_bll_birthday" ||
		slot.kind === "new_hire_weekly"
	)
		return 10;
	const wanted = slot.milestoneTypes;
	const type = asMilestoneType(row.milestoneTypes);
	const name = String(row.name ?? "").toLowerCase();
	let score = 10;
	if (wanted && type === wanted) score += 100;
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
		request.input("types", sql.NVarChar(32), slot.milestoneTypes);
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

	{
		const request = pool.request();
		await request.query(`
			UPDATE [primepulse].[EmailTemplate]
			SET name = REPLACE(name, N'BLL ', N'BL Leader ')
			WHERE kind = N'bll_monthly' AND name LIKE N'BLL %';
			UPDATE [primepulse].[EmailTemplate]
			SET emailBody = REPLACE(emailBody, N'Hi Jennifer,', N'Hi,')
			WHERE kind = N'location_monthly' AND emailBody LIKE N'Hi Jennifer,%';
			UPDATE [primepulse].[EmailTemplate]
			SET emailSubject = REPLACE(REPLACE(emailSubject, N' in {{state}} · ', N' in '), N' {{state}}', N'')
			WHERE kind = N'location_monthly' AND emailSubject LIKE N'%{{state}}%';
			UPDATE [primepulse].[EmailTemplate]
			SET emailBody = REPLACE(emailBody, N' in {{state}}', N'')
			WHERE kind = N'location_monthly' AND emailBody LIKE N'%{{state}}%';
			UPDATE [primepulse].[EmailTemplate]
			SET toEmails = NULL
			WHERE kind = N'location_monthly'
				AND toEmails IN (N'[]', N'')
				AND ccEmails LIKE N'%@%'
				AND ccEmails NOT LIKE N'%{{%';
			UPDATE [primepulse].[EmailTemplate]
			SET emailSubject = N'New hires for the week of {{weekOf}}'
			WHERE kind = N'new_hire_weekly'
				AND emailSubject IN (
					N'New hires {{startDate}} – {{endDate}}',
					N'New hires for the week of {{startDate}}'
				);
		`);
	}

	for (const row of rows) {
		if (asKind(row.kind ?? row.type) !== "location_monthly") continue;
		if (row.toEmails != null && String(row.toEmails).trim() !== "") continue;
		const mixed = asEmails(row.ccEmails ?? row.recipientEmails);
		const to = mixed.filter(isEmailAddress);
		const cc = mixed.filter((item) => !isEmailAddress(item));
		const request = pool.request();
		request.input("id", sql.Int, Number(row.id));
		request.input("toEmails", sql.NVarChar(sql.MAX), JSON.stringify(to));
		request.input("cc", sql.NVarChar(sql.MAX), JSON.stringify(cc));
		await request.query(`
			UPDATE [primepulse].[EmailTemplate]
			SET toEmails = @toEmails, ccEmails = @cc
			WHERE id = @id
		`);
		row.toEmails = JSON.stringify(to);
		row.ccEmails = JSON.stringify(cc);
	}

	for (const row of rows) {
		if (asKind(row.kind ?? row.type) !== "new_hire_weekly") continue;
		const to = asEmails(row.toEmails);
		const cc = asEmails(row.ccEmails);
		if (to.length || cc.length) continue;
		const request = pool.request();
		request.input("id", sql.Int, Number(row.id));
		request.input(
			"toEmails",
			sql.NVarChar(sql.MAX),
			JSON.stringify(NEW_HIRE_DEFAULT_TO),
		);
		request.input(
			"ccEmails",
			sql.NVarChar(sql.MAX),
			JSON.stringify(NEW_HIRE_DEFAULT_CC),
		);
		await request.query(`
			UPDATE [primepulse].[EmailTemplate]
			SET toEmails = @toEmails, ccEmails = @ccEmails
			WHERE id = @id
		`);
		row.toEmails = JSON.stringify(NEW_HIRE_DEFAULT_TO);
		row.ccEmails = JSON.stringify(NEW_HIRE_DEFAULT_CC);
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
		request.input("types", sql.NVarChar(32), slot.milestoneTypes);
		request.input("lead", sql.Int, lead);
		request.input(
			"years",
			sql.NVarChar(sql.MAX),
			JSON.stringify(
				slot.kind === "ceo_anniversary" ? DEFAULT_ANNIVERSARY_YEARS : [],
			),
		);
		request.input(
			"toEmails",
			sql.NVarChar(sql.MAX),
			JSON.stringify(slot.defaultToEmails ?? []),
		);
		request.input(
			"ccEmails",
			sql.NVarChar(sql.MAX),
			JSON.stringify(slot.defaultCcEmails ?? []),
		);
		request.input("sendAt", sql.NVarChar(5), sendAt);
		request.input("subject", sql.NVarChar(400), slot.defaultSubject);
		request.input("body", sql.NVarChar(sql.MAX), slot.defaultBody);
		await request.query(`
			INSERT INTO [primepulse].[EmailTemplate]
				([name], [type], kind, milestoneTypes, daysBeforeMonthStart, anniversaryYears, toEmails, ccEmails, sendAt, emailSubject, emailBody, enabled)
			VALUES (@name, @type, @kind, @types, @lead, @years, @toEmails, @ccEmails, @sendAt, @subject, @body, 1)
		`);
	}
}

function templateSort(a: EmailTemplate, b: EmailTemplate) {
	const rank = (template: EmailTemplate) => {
		if (template.kind === "employee_day_of") {
			return template.milestoneTypes === "birthday" ? 0 : 1;
		}
		if (template.kind === "manager_monthly") {
			return template.milestoneTypes === "birthday" ? 2 : 3;
		}
		if (template.kind === "bll_monthly") {
			return template.milestoneTypes === "birthday" ? 4 : 5;
		}
		if (template.kind === "location_monthly") {
			return template.milestoneTypes === "birthday" ? 6 : 7;
		}
		if (template.kind === "ceo_anniversary") return 8;
		if (template.kind === "ceo_bll_birthday") return 9;
		return 10;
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
	const milestoneTypes = milestoneTypeForTemplate(existing);
	const request = pool.request();
	request.input("name", sql.NVarChar(200), input.name);
	request.input("type", sql.NVarChar(32), storedType(kind, milestoneTypes));
	request.input("kind", sql.NVarChar(32), kind);
	request.input("milestoneTypes", sql.NVarChar(32), milestoneTypes);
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
		"toEmails",
		sql.NVarChar(sql.MAX),
		JSON.stringify(
			kind === "location_monthly" || kind === "new_hire_weekly"
				? input.toEmails
				: [],
		),
	);
	request.input(
		"ccEmails",
		sql.NVarChar(sql.MAX),
		JSON.stringify(input.ccEmails),
	);
	request.input("sendAt", sql.NVarChar(5), normalizeSendAt(input.sendAt));
	request.input(
		"sendUntil",
		sql.NVarChar(5),
		kind === "employee_day_of"
			? normalizeSendUntil(input.sendAt, input.sendUntil)
			: normalizeSendAt(input.sendAt),
	);
	request.input("weekday", sql.Int, 5);
	request.input("subject", sql.NVarChar(400), input.emailSubject);
	request.input("body", sql.NVarChar(sql.MAX), input.emailBody);
	request.input(
		"weekendNote",
		sql.NVarChar(sql.MAX),
		kind === "employee_day_of" ? input.weekendNote : "",
	);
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
				toEmails = @toEmails,
				ccEmails = @ccEmails,
				sendAt = @sendAt,
				sendUntil = @sendUntil,
				sendWeekday = @weekday,
				emailSubject = @subject,
				emailBody = @body,
				weekendNote = @weekendNote,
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

export async function listUpcoming(): Promise<UpcomingBoard> {
	const [templates, employees, skips] = await Promise.all([
		listTemplates(),
		listEmployees(),
		listSkipRefs(),
	]);
	const today = todayIso();
	const sends = upcomingSends(templates, employees, today);
	const applied = applySendSkips(sends, skips, templates);
	return {
		...applied,
		templatesOn: templates.filter((template) => template.enabled).length,
		today,
	};
}

export async function listSkipRefs(): Promise<SendSkipRef[]> {
	const pool = await sqlPool();
	await ensurePrimepulse(pool);
	const result = await pool.request().query(`
		SELECT templateId, associateOID, milestoneType, milestoneDate
		FROM [primepulse].[SendSkip]
	`);
	const skips: SendSkipRef[] = [];
	for (const row of result.recordset ?? []) {
		const milestoneType =
			row.milestoneType === "birthday"
				? "birthday"
				: row.milestoneType === "hire"
					? "hire"
					: "anniversary";
		skips.push({
			templateId: Number(row.templateId),
			associateOID: String(row.associateOID ?? ""),
			milestoneType,
			milestoneDate: String(row.milestoneDate ?? "").slice(0, 10),
		});
	}
	return skips;
}

export async function listSentKeys() {
	const pool = await sqlPool();
	await ensurePrimepulse(pool);
	const result = await pool.request().query(`
		SELECT templateId, associateOID, milestoneType, milestoneDate
		FROM [primepulse].[SendSkip]
	`);
	const sent = new Set<string>();
	for (const row of result.recordset ?? []) {
		const date = String(row.milestoneDate ?? "").slice(0, 10);
		sent.add(
			`${row.templateId}|${row.associateOID}|${row.milestoneType}|${date}`,
		);
	}
	return sent;
}

export async function recordSendSkip(skip: {
	templateId: number;
	associateOID: string;
	milestoneType: string;
	milestoneDate: string;
}) {
	const pool = await sqlPool();
	await ensurePrimepulse(pool);
	const request = pool.request();
	request.input("templateId", sql.Int, skip.templateId);
	request.input("oid", sql.NVarChar(128), skip.associateOID);
	request.input("type", sql.NVarChar(32), skip.milestoneType);
	request.input("date", sql.NVarChar(10), skip.milestoneDate.slice(0, 10));
	try {
		await request.query(`
			INSERT INTO [primepulse].[SendSkip]
				(templateId, associateOID, milestoneType, milestoneDate)
			VALUES (@templateId, @oid, @type, @date)
		`);
	} catch (error) {
		if (sqlNumber(error) === 2627 || sqlNumber(error) === 2601) return;
		throw error;
	}
}

export async function removeSendSkip(skip: {
	templateId: number;
	associateOID: string;
	milestoneType: string;
	milestoneDate: string;
}) {
	const pool = await sqlPool();
	await ensurePrimepulse(pool);
	const request = pool.request();
	request.input("templateId", sql.Int, skip.templateId);
	request.input("oid", sql.NVarChar(128), skip.associateOID);
	request.input("type", sql.NVarChar(32), skip.milestoneType);
	request.input("date", sql.NVarChar(10), skip.milestoneDate.slice(0, 10));
	await request.query(`
		DELETE FROM [primepulse].[SendSkip]
		WHERE templateId = @templateId
			AND associateOID = @oid
			AND milestoneType = @type
			AND milestoneDate = @date
	`);
}

function sqlNumber(error: unknown) {
	if (!error || typeof error !== "object") return undefined;
	const record = error as {
		number?: number;
		originalError?: { info?: { number?: number } };
	};
	return record.number ?? record.originalError?.info?.number;
}
