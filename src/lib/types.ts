import type { BodyMedia } from "#/lib/email-body";

export type { BodyMedia };

export type MilestoneType = "anniversary" | "birthday";

export type TemplateKind =
	| "employee_day_of"
	| "manager_monthly"
	| "bll_monthly"
	| "location_monthly"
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
	officeState: string | null;
	homeAddress: string | null;
};

export type UpcomingPerson = {
	associateOID: string;
	displayName: string;
	email: string | null;
	milestoneType: MilestoneType;
	date: string;
	years: number | null;
	officeName?: string | null;
};

export type UpcomingSend = {
	id: string;
	templateId: number;
	templateName: string;
	kind: TemplateKind;
	sendDate: string;
	sendAt: string;
	recipientName: string;
	recipientEmails: string[];
	summary: string;
	subjectPreview: string;
	bodyPreview: string;
	emailMedia: BodyMedia[];
	employees: UpcomingPerson[];
	cohortMonth?: string;
};

export type SkippedNote = {
	templateId: number;
	templateName: string;
	kind: TemplateKind;
	associateOID: string;
	displayName: string;
	milestoneType: MilestoneType;
	milestoneDate: string;
	sendDate: string;
	sendAt: string;
};

export type UpcomingBoard = {
	sends: UpcomingSend[];
	skipped: SkippedNote[];
	templatesOn: number;
	today: string;
};

export type EmailTemplate = {
	id: number;
	name: string;
	kind: TemplateKind;
	milestoneTypes: MilestoneType;
	daysBeforeMonthStart: number;
	anniversaryYears: number[];
	toEmails: string[];
	ccEmails: string[];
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
	{ tab: string; label: string; blurb: string }
> = {
	employee_day_of: {
		tab: "Employee",
		label: "Employee",
		blurb:
			"Two fixed notes: one on their birthday, one on their work anniversary.",
	},
	manager_monthly: {
		tab: "Manager",
		label: "Manager Monthly",
		blurb:
			"Two fixed reports: upcoming birthdays, and upcoming work anniversaries.",
	},
	bll_monthly: {
		tab: "BL Leader",
		label: "Business Line Leader Monthly",
		blurb:
			"Two fixed reports for business line leaders: upcoming birthdays, and upcoming work anniversaries.",
	},
	location_monthly: {
		tab: "Location",
		label: "Location-Based Monthly",
		blurb:
			"Two fixed reports of everyone, grouped by state, sent to the addresses you add.",
	},
	ceo_anniversary: {
		tab: "CEO",
		label: "CEO Milestones",
		blurb: "Sent to the CEO on milestones you choose.",
	},
};

export function isCeoKind(kind: TemplateKind) {
	return kind === "ceo_anniversary";
}

export function isLocationKind(kind: TemplateKind) {
	return kind === "location_monthly";
}

export function isFixedRecipientKind(kind: TemplateKind) {
	return kind === "ceo_anniversary";
}

export function isMonthlyKind(kind: TemplateKind) {
	return (
		kind === "manager_monthly" ||
		kind === "bll_monthly" ||
		kind === "location_monthly"
	);
}

export function milestoneTypeForTemplate(template: {
	kind: TemplateKind;
	milestoneTypes: MilestoneType | string | null | undefined;
}): MilestoneType {
	if (template.kind === "ceo_anniversary") return "anniversary";
	return template.milestoneTypes === "birthday" ? "birthday" : "anniversary";
}

export const FIXED_TEMPLATES: Array<{
	kind: TemplateKind;
	milestoneTypes: MilestoneType;
	defaultName: string;
	defaultSubject: string;
	defaultBody: string;
}> = [
	{
		kind: "employee_day_of",
		milestoneTypes: "birthday",
		defaultName: "Wish Employee Happy Birthday",
		defaultSubject: "Happy Birthday!",
		defaultBody:
			"Hi {{firstName}},\n\nEveryone at Prime AE is wishing you a great birthday on {{date}}.\n\nThank you for being part of the team.",
	},
	{
		kind: "employee_day_of",
		milestoneTypes: "anniversary",
		defaultName: "Congratulate Employee Anniversary",
		defaultSubject: "Congratulations on {{years}} year(s) at Prime AE!",
		defaultBody:
			"Hi {{firstName}},\n\nEveryone at Prime AE congratulates you on {{years}} year(s) with us.\n\nThank you for being part of the team.",
	},
	{
		kind: "manager_monthly",
		milestoneTypes: "birthday",
		defaultName: "Monthly Birthday Digest",
		defaultSubject: "Upcoming Birthdays in {{month}}",
		defaultBody:
			"Hi {{managerName}},\n\nThese teammates have birthdays in {{month}}:\n\n{{employeeList}}\n\nPlease plan notes and check-ins.",
	},
	{
		kind: "manager_monthly",
		milestoneTypes: "anniversary",
		defaultName: "Monthly Anniversary Digest",
		defaultSubject: "Upcoming Anniversaries in {{month}}",
		defaultBody:
			"Hi {{managerName}},\n\nThese teammates have anniversaries in {{month}}:\n\n{{employeeList}}\n\nPlease plan notes and check-ins.",
	},
	{
		kind: "bll_monthly",
		milestoneTypes: "birthday",
		defaultName: "BL Leader Monthly Birthday Digest",
		defaultSubject: "Upcoming Birthdays in {{month}}",
		defaultBody:
			"Hi {{leaderName}},\n\nThese teammates have birthdays in {{month}}:\n\n{{employeeList}}\n\nPlease plan notes and check-ins.",
	},
	{
		kind: "bll_monthly",
		milestoneTypes: "anniversary",
		defaultName: "BL Leader Monthly Anniversary Digest",
		defaultSubject: "Upcoming Anniversaries in {{month}}",
		defaultBody:
			"Hi {{leaderName}},\n\nThese teammates have anniversaries in {{month}}:\n\n{{employeeList}}\n\nPlease plan notes and check-ins.",
	},
	{
		kind: "location_monthly",
		milestoneTypes: "birthday",
		defaultName: "Location Monthly Birthday Digest",
		defaultSubject: "Upcoming Birthdays in {{month}}",
		defaultBody:
			"Hi,\n\nThese teammates have birthdays in {{month}}:\n\n{{employeeList}}\n\nPlease plan notes and check-ins.",
	},
	{
		kind: "location_monthly",
		milestoneTypes: "anniversary",
		defaultName: "Location Monthly Anniversary Digest",
		defaultSubject: "Upcoming Anniversaries in {{month}}",
		defaultBody:
			"Hi,\n\nThese teammates have anniversaries in {{month}}:\n\n{{employeeList}}\n\nPlease plan notes and check-ins.",
	},
	{
		kind: "ceo_anniversary",
		milestoneTypes: "anniversary",
		defaultName: "Employee Milestone Digest",
		defaultSubject: "Milestones in {{month}}",
		defaultBody:
			"These teammates are marking milestones in {{month}}:\n\n{{employeeList}}",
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
