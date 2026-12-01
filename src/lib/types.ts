import type { BodyMedia } from "#/lib/email-body";

export type { BodyMedia };

export type MilestoneType = "anniversary" | "birthday";

export type TemplateKind =
	| "employee_day_of"
	| "manager_monthly"
	| "ceo_anniversary";

export type AnniversarySource = "originalHireDate" | "seniorityDate";

export type EmployeeRow = {
	associateOID: string;
	displayName: string;
	email: string | null;
	anniversaryDate: string | null;
	anniversarySource: AnniversarySource | null;
	seniorityDate: string | null;
	birthDate: string | null;
	managerOID: string | null;
	managerName: string | null;
	managerEmail: string | null;
	officeCode: string | null;
	officeName: string | null;
};

export type EmailTemplate = {
	id: number;
	name: string;
	kind: TemplateKind;
	milestoneTypes: MilestoneType[];
	daysBeforeMonthStart: number;
	anniversaryYears: number[];
	recipientEmails: string[];
	sendAt: string;
	emailSubject: string;
	emailBody: string;
	emailMedia: BodyMedia[];
	enabled: boolean;
	createdAt: string;
	updatedAt: string;
};

export const DEFAULT_ANNIVERSARY_YEARS = [1, 5, 10, 15, 20, 25, 30];
export const DEFAULT_SEND_AT = "09:00";

export const TEMPLATE_KIND_COPY: Record<
	TemplateKind,
	{ label: string; blurb: string }
> = {
	employee_day_of: {
		label: "Employee",
		blurb:
			"Two fixed notes: one on their birthday, one on their work anniversary.",
	},
	manager_monthly: {
		label: "Manager Monthly",
		blurb:
			"Two fixed reports: upcoming birthdays, and upcoming work anniversaries.",
	},
	ceo_anniversary: {
		label: "CEO Milestones",
		blurb:
			"Sent to the CEO on year marks you choose.",
	},
};

export function isCeoKind(kind: TemplateKind) {
	return kind === "ceo_anniversary";
}

export function milestoneTypesForTemplate(template: {
	kind: TemplateKind;
	milestoneTypes: MilestoneType[];
}): MilestoneType[] {
	if (template.kind === "ceo_anniversary") return ["anniversary"];
	const allowed: MilestoneType[] = ["birthday", "anniversary"];
	const types = template.milestoneTypes.filter((type): type is MilestoneType =>
		allowed.includes(type),
	);
	if (types.length === 1) return types;
	return types.length ? [...new Set(types)] : allowed;
}

export const FIXED_TEMPLATES: Array<{
	kind: TemplateKind;
	milestoneTypes: MilestoneType[];
	defaultName: string;
	defaultSubject: string;
	defaultBody: string;
}> = [
	{
		kind: "employee_day_of",
		milestoneTypes: ["birthday"],
		defaultName: "Wish Employee Happy Birthday",
		defaultSubject: "Happy Birthday!",
		defaultBody:
			"Hi {{firstName}},\n\nEveryone at Prime AE is wishing you a great birthday on {{date}}.\n\nThank you for being part of the team.",
	},
	{
		kind: "employee_day_of",
		milestoneTypes: ["anniversary"],
		defaultName: "Congratulate Employee Anniversary",
		defaultSubject: "Congratulations on {{years}} year(s) at Prime AE!",
		defaultBody:
			"Hi {{firstName}},\n\nEveryone at Prime AE congratulates you on {{years}} year(s) with us.\n\nThank you for being part of the team.",
	},
	{
		kind: "manager_monthly",
		milestoneTypes: ["birthday"],
		defaultName: "Monthly Birthday Digest",
		defaultSubject: "Upcoming Birthdays in {{month}}",
		defaultBody:
			"Hi {{managerName}},\n\nThese teammates have birthdays in {{month}}:\n\n{{employeeList}}\n\nPlease plan notes and check-ins.",
	},
	{
		kind: "manager_monthly",
		milestoneTypes: ["anniversary"],
		defaultName: "Monthly Anniversary Digest",
		defaultSubject: "Upcoming Anniversaries in {{month}}",
		defaultBody:
			"Hi {{managerName}},\n\nThese teammates have anniversaries in {{month}}:\n\n{{employeeList}}\n\nPlease plan notes and check-ins.",
	},
	{
		kind: "ceo_anniversary",
		milestoneTypes: ["anniversary"],
		defaultName: "Employee Year-Mark Reminder",
		defaultSubject: "Year marks in {{month}}",
		defaultBody:
			"These teammates are marking year anniversaries in {{month}}:\n\n{{employeeList}}",
	},
];

export const MILESTONE_ORDER: MilestoneType[] = ["birthday", "anniversary"];

export const MILESTONE_BADGE: Record<
	MilestoneType,
	{ label: string; className: string }
> = {
	birthday: {
		label: "Birthday",
		className: "bg-[var(--brand-orange)] text-white",
	},
	anniversary: {
		label: "Anniversary",
		className: "bg-[var(--brand-indigo)] text-white",
	},
};
