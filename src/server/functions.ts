import { createServerFn } from "@tanstack/react-start";
import { renderEmailPreviewHtml } from "#/lib/email-preview";
import { buildEmployeeHierarchy } from "#/lib/hierarchy";
import { currentUserEmail } from "#/server/currentUser";
import {
	listBllPreview,
	listCeoYearMarks,
	listEmployees,
	listLocationPreview,
	listManagerPreview,
	listTemplates,
	saveTemplate,
	setTemplateEnabled,
} from "#/server/primepulse";
import {
	bllPreviewSchema,
	ceoYearMarksSchema,
	locationPreviewSchema,
	managerPreviewSchema,
	saveTemplateSchema,
	sendTestSchema,
	setTemplateEnabledSchema,
} from "#/server/schemas";
import { publishEmail } from "#/server/serviceBus";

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

export const sendTemplateTest = createServerFn({ method: "POST" })
	.validator((input: unknown) => parseInput(sendTestSchema, input))
	.handler(async ({ data }) => {
		if (process.env.NODE_ENV === "production") {
			throw new Error("Test send is only available in local dev");
		}
		const subject = data.subject.startsWith("[TEST]")
			? data.subject
			: `[TEST] ${data.subject}`;
		await publishEmail({
			Subject: subject,
			Body: renderEmailPreviewHtml({
				subject,
				body: data.body,
				media: data.emailMedia,
				origin: process.env.PUBLIC_APP_ORIGIN?.trim() || "",
				disclaimer: false,
			}),
			Recipients: [data.to],
			CcRecipients: [],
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
