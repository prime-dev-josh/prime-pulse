import { createServerFn } from "@tanstack/react-start";
import { formatDate } from "#/lib/dates";
import { renderEmailPreviewHtml } from "#/lib/email-preview";
import { buildEmployeeHierarchy } from "#/lib/hierarchy";
import { locationCsvAttachment } from "#/lib/location-csv";
import { DEFAULT_CEO_EMAIL, resolveCeoEmails } from "#/lib/notify";
import { locationMonthMarks } from "#/lib/schedule";
import { resolveTemplateCc } from "#/lib/sendDue";
import type { MilestoneType, TemplateKind } from "#/lib/types";
import { templateAttachesCsv } from "#/lib/types";
import { currentUserEmail } from "#/server/currentUser";
import {
	listEmailAnalytics,
	publishTrackedEmails,
} from "#/server/emailTracking";
import {
	listBllPreview,
	listCeoBlLeaderBirthdays,
	listCeoYearMarks,
	listEmployees,
	listLocationPreview,
	listManagerPreview,
	listNewHirePreview,
	listTemplates,
	listUpcoming,
	recordSendSkip,
	removeSendSkip,
	saveTemplate,
	setTemplateEnabled,
} from "#/server/primepulse";
import {
	bllPreviewSchema,
	ceoBlLeaderBirthdaySchema,
	ceoYearMarksSchema,
	emailAnalyticsSchema,
	locationPreviewSchema,
	managerPreviewSchema,
	newHirePreviewSchema,
	saveTemplateSchema,
	sendSkipSchema,
	sendTestSchema,
	setTemplateEnabledSchema,
} from "#/server/schemas";

function parseInput<T>(
	schema: {
		safeParse: (input: unknown) =>
			| { success: true; data: T }
			| {
					success: false;
					error: { issues: { path: PropertyKey[]; message: string }[] };
			  };
	},
	input: unknown,
): T {
	const result = schema.safeParse(input);
	if (!result.success) {
		const issue = result.error.issues[0];
		const path = issue?.path?.length ? `${issue.path.join(".")}: ` : "";
		throw new Error(`${path}${issue?.message ?? "Invalid request"}`);
	}
	return result.data;
}

function dedupeEmails(emails: string[]) {
	const seen = new Set<string>();
	const next: string[] = [];
	for (const email of emails) {
		const key = email.toLowerCase();
		if (seen.has(key)) continue;
		seen.add(key);
		next.push(email);
	}
	return next;
}

export const getCurrentUser = createServerFn({ method: "GET" }).handler(
	async () => ({ email: await currentUserEmail() }),
);

async function buildTemplateTestMessage(data: {
	to: string;
	kind: TemplateKind;
	ccEmails: string[];
	personOid?: string;
	subject: string;
	body: string;
	emailMedia: Parameters<typeof renderEmailPreviewHtml>[0]["media"];
	milestoneTypes?: MilestoneType;
	daysBeforeMonthStart?: number;
}) {
	if (process.env.NODE_ENV === "production") {
		throw new Error("Test send is only available in local dev");
	}
	const to = data.to.trim();
	const subject = data.subject.startsWith("[TEST]")
		? data.subject
		: `[TEST] ${data.subject}`;
	const employees = await listEmployees();
	const ceoEmails = resolveCeoEmails(
		employees,
		process.env.PRIME_CEO_EMAIL?.trim() || DEFAULT_CEO_EMAIL,
	);
	const wanted = data.personOid?.trim() ?? "";
	let person =
		employees.find((employee) => employee.associateOID === wanted) ?? null;
	if (!person && data.kind === "employee_day_of") {
		const tester = to.toLowerCase();
		person =
			employees.find(
				(employee) => employee.email?.trim().toLowerCase() === tester,
			) ?? null;
	}
	const cc = resolveTemplateCc(
		{ kind: data.kind, ccEmails: data.ccEmails },
		person,
		employees,
		ceoEmails,
	);
	const locationMarks = templateAttachesCsv(data.kind)
		? locationMonthMarks(
				employees,
				data.milestoneTypes === "anniversary" ? "anniversary" : "birthday",
				formatDate,
				data.daysBeforeMonthStart ?? 14,
			)
		: null;
	const attachment = locationMarks
		? locationCsvAttachment(locationMarks.rows, data.kind, locationMarks.month)
		: null;
	return {
		Subject: subject,
		Body: renderEmailPreviewHtml({
			subject,
			body: data.body,
			media: data.emailMedia,
			origin: process.env.PUBLIC_APP_ORIGIN?.trim() || "",
			disclaimer: false,
			kind: data.kind,
			listPlaceLabel: data.kind === "ceo_anniversary" ? "Address" : "Office",
		}),
		Recipients: [to],
		CcRecipients: cc,
		...(attachment ? { Attachments: [attachment] } : {}),
		resolvedFor: person
			? {
					displayName: person.displayName,
					email: person.email,
					associateOID: person.associateOID,
				}
			: null,
	};
}

export const getEmployeeOptions = createServerFn({ method: "GET" }).handler(
	async () => {
		const employees = await listEmployees();
		return employees
			.filter((employee) => employee.associateOID)
			.sort((a, b) =>
				a.displayName.localeCompare(b.displayName, undefined, {
					sensitivity: "base",
				}),
			)
			.map((employee) => ({
				associateOID: employee.associateOID,
				displayName: employee.displayName,
				email: employee.email,
			}));
	},
);

export const prepareTemplateTest = createServerFn({ method: "POST" })
	.validator((input: unknown) => parseInput(sendTestSchema, input))
	.handler(async ({ data }) => buildTemplateTestMessage(data));

export const sendTemplateTest = createServerFn({ method: "POST" })
	.validator((input: unknown) => parseInput(sendTestSchema, input))
	.handler(async ({ data }) => {
		const message = await buildTemplateTestMessage(data);
		await publishTrackedEmails({
			subject: message.Subject,
			html: message.Body,
			recipients: message.Recipients,
			cc: message.CcRecipients,
			attachments: message.Attachments,
			templateId: data.templateId ?? null,
			associateOID: message.resolvedFor?.associateOID ?? null,
			people: message.resolvedFor
				? [
						{
							associateOID: message.resolvedFor.associateOID,
							displayName: message.resolvedFor.displayName,
							email: message.resolvedFor.email,
						},
					]
				: [],
		});
		return { ok: true };
	});

export const getTemplates = createServerFn({ method: "GET" }).handler(
	async () => listTemplates(),
);

export const saveEmailTemplate = createServerFn({ method: "POST" })
	.validator((input: unknown) => {
		const data = parseInput(saveTemplateSchema, input);
		return {
			...data,
			toEmails: dedupeEmails(data.toEmails),
			ccEmails: dedupeEmails(data.ccEmails),
		};
	})
	.handler(async ({ data }) => {
		await saveTemplate(data);
		return { ok: true };
	});

export const setEmailTemplateEnabled = createServerFn({ method: "POST" })
	.validator((input: unknown) => parseInput(setTemplateEnabledSchema, input))
	.handler(async ({ data }) => {
		await setTemplateEnabled(data);
		return { ok: true };
	});

export const getCeoBlLeaderBirthdays = createServerFn({ method: "POST" })
	.validator((input: unknown) => parseInput(ceoBlLeaderBirthdaySchema, input))
	.handler(async ({ data }) =>
		listCeoBlLeaderBirthdays(data.daysBeforeMonthStart),
	);

export const getCeoYearMarks = createServerFn({ method: "POST" })
	.validator((input: unknown) => parseInput(ceoYearMarksSchema, input))
	.handler(async ({ data }) =>
		listCeoYearMarks(data.years, data.daysBeforeMonthStart),
	);

export const getEmployeeHierarchy = createServerFn({ method: "GET" }).handler(
	async () => buildEmployeeHierarchy(await listEmployees()),
);

export const getManagerPreview = createServerFn({ method: "POST" })
	.validator((input: unknown) => parseInput(managerPreviewSchema, input))
	.handler(async ({ data }) =>
		listManagerPreview(
			data.milestoneType,
			data.daysBeforeMonthStart,
			data.managerOid,
		),
	);

export const getBllPreview = createServerFn({ method: "POST" })
	.validator((input: unknown) => parseInput(bllPreviewSchema, input))
	.handler(async ({ data }) =>
		listBllPreview(
			data.milestoneType,
			data.daysBeforeMonthStart,
			data.leaderOid,
		),
	);

export const getLocationPreview = createServerFn({ method: "POST" })
	.validator((input: unknown) => parseInput(locationPreviewSchema, input))
	.handler(async ({ data }) =>
		listLocationPreview(data.milestoneType, data.daysBeforeMonthStart),
	);

export const getNewHirePreview = createServerFn({ method: "POST" })
	.validator((input: unknown) => parseInput(newHirePreviewSchema, input))
	.handler(async () => listNewHirePreview());

export const getEmailAnalytics = createServerFn({ method: "POST" })
	.validator((input: unknown) => parseInput(emailAnalyticsSchema, input))
	.handler(async ({ data }) => listEmailAnalytics(data.from, data.to));

export const getUpcoming = createServerFn({ method: "GET" }).handler(async () =>
	listUpcoming(),
);

export const skipPerson = createServerFn({ method: "POST" })
	.validator((input: unknown) => parseInput(sendSkipSchema, input))
	.handler(async ({ data }) => {
		await recordSendSkip(data);
		return { ok: true };
	});

export const undoSkip = createServerFn({ method: "POST" })
	.validator((input: unknown) => parseInput(sendSkipSchema, input))
	.handler(async ({ data }) => {
		await removeSendSkip(data);
		return { ok: true };
	});
