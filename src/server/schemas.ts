import { z } from "zod";

const email = z
	.string()
	.trim()
	.min(3)
	.max(320)
	.regex(/^[^\s@]+@[^\s@]+\.[^\s@]+$/, "Enter a valid email");

const roleCcToken = z.enum([
	"{{managerEmail}}",
	"{{supervisorEmail}}",
	"{{businessLineLeaderEmail}}",
	"{{ceoEmail}}",
]);

export const templateKind = z.enum([
	"employee_day_of",
	"manager_monthly",
	"bll_monthly",
	"location_monthly",
	"ceo_anniversary",
	"ceo_bll_birthday",
	"new_hire_weekly",
]);

export const saveTemplateSchema = z
	.object({
		id: z.number().int().positive(),
		name: z.string().trim().min(1, "Enter a template name").max(200),
		kind: templateKind,
		daysBeforeMonthStart: z.number().int().min(0).max(28).default(14),
		sendWeekday: z.number().int().min(0).max(6).default(5),
		anniversaryYears: z.array(z.number().int().min(1).max(80)).default([]),
		toEmails: z.array(email).max(50).default([]),
		ccEmails: z
			.array(z.union([email, roleCcToken]))
			.max(50)
			.default([]),
		sendAt: z
			.string()
			.trim()
			.regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Enter a send time")
			.default("09:00"),
		sendUntil: z
			.string()
			.trim()
			.regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Enter a send window end")
			.default("09:00"),
		emailSubject: z.string().trim().min(1, "Enter an email subject").max(400),
		emailBody: z.string().trim().min(1, "Enter an email body").max(20000),
		weekendNote: z.string().trim().max(2000).default(""),
		emailMedia: z
			.array(
				z.object({
					id: z
						.string()
						.regex(
							/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
							"Invalid image id",
						),
					name: z.string().trim().min(1).max(200),
					mime: z.enum(["image/gif", "image/png", "image/jpeg", "image/webp"]),
					src: z.string().min(1).max(2_500_000),
				}),
			)
			.max(8)
			.default([]),
	})
	.superRefine((value, ctx) => {
		if (value.kind === "ceo_anniversary" && !value.anniversaryYears.length) {
			ctx.addIssue({
				code: "custom",
				path: ["anniversaryYears"],
				message: "Add at least one milestone, such as 1, 5, or 10",
			});
		}
		if (value.kind === "employee_day_of" && value.sendUntil <= value.sendAt) {
			ctx.addIssue({
				code: "custom",
				path: ["sendUntil"],
				message: "Until must be at least one minute after From",
			});
		}
	});

export const sendTestSchema = z.object({
	to: email,
	kind: templateKind,
	ccEmails: z
		.array(z.union([email, roleCcToken]))
		.max(50)
		.default([]),
	personOid: z.string().trim().max(128).optional(),
	templateId: z.number().int().positive().optional(),
	subject: z.string().trim().min(1).max(420),
	body: z.string().trim().min(1).max(20000),
	milestoneTypes: z.enum(["birthday", "anniversary"]).optional(),
	daysBeforeMonthStart: z.number().int().min(0).max(28).optional(),
	emailMedia: z
		.array(
			z.object({
				id: z
					.string()
					.regex(
						/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
						"Invalid image id",
					),
				name: z.string().trim().min(1).max(200),
				mime: z.enum(["image/gif", "image/png", "image/jpeg", "image/webp"]),
				src: z.string().min(1).max(2_500_000),
			}),
		)
		.max(8)
		.default([]),
});

export const sendSkipSchema = z.object({
	templateId: z.number().int().positive(),
	associateOID: z.string().trim().min(1).max(128),
	milestoneType: z.enum(["birthday", "anniversary", "hire"]),
	milestoneDate: z
		.string()
		.trim()
		.regex(/^\d{4}-\d{2}-\d{2}$/, "Enter a milestone date"),
});

export const setTemplateEnabledSchema = z.object({
	id: z.number().int().positive(),
	enabled: z.boolean(),
});

export const ceoYearMarksSchema = z.object({
	years: z.array(z.number().int().min(1).max(80)).min(1).max(40),
	daysBeforeMonthStart: z.number().int().min(0).max(28).default(14),
});

export const ceoBlLeaderBirthdaySchema = z.object({
	daysBeforeMonthStart: z.number().int().min(0).max(28).default(14),
});

export const locationPreviewSchema = z.object({
	milestoneType: z.enum(["birthday", "anniversary"]),
	daysBeforeMonthStart: z.number().int().min(0).max(28).default(14),
});

export const bllPreviewSchema = z.object({
	leaderOid: z.string().trim().max(128).optional(),
	milestoneType: z.enum(["birthday", "anniversary"]),
	daysBeforeMonthStart: z.number().int().min(0).max(28).default(14),
});

export const emailAnalyticsSchema = z.object({
	from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Enter a start date"),
	to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Enter an end date"),
});

export const managerPreviewSchema = z.object({
	managerOid: z.string().trim().max(128).optional(),
	milestoneType: z.enum(["birthday", "anniversary"]),
	daysBeforeMonthStart: z.number().int().min(0).max(28).default(14),
});

export const newHirePreviewSchema = z.object({
	sendWeekday: z.number().int().min(0).max(6).default(5),
});

export type SaveTemplateInput = z.infer<typeof saveTemplateSchema>;
