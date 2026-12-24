import type { BodyMedia } from "#/lib/email-body";

export type { BodyMedia };

export type MilestoneType = "anniversary" | "birthday" | "hire";

export type TemplateKind =
	| "employee_day_of"
	| "manager_monthly"
	| "bll_monthly"
	| "location_monthly"
	| "ceo_anniversary"
	| "ceo_bll_birthday"
	| "new_hire_weekly";

export type AnniversarySource = "originalHireDate" | "seniorityDate";

export type EmployeeRow = {
	associateOID: string;
	displayName: string;
	email: string | null;
	anniversaryDate: string | null;
	anniversarySource: AnniversarySource | null;
	hireDate: string | null;
	seniorityDate: string | null;
	birthDate: string | null;
	managerOID: string | null;
	managerName: string | null;
	managerEmail: string | null;
	officeCode: string | null;
	officeName: string | null;
	officeState: string | null;
	homeAddress: string | null;
	jobTitle: string | null;
};

export type UpcomingPerson = {
	associateOID: string;
	displayName: string;
	email: string | null;
	milestoneType: MilestoneType;
	date: string;
	years: number | null;
	officeName?: string | null;
	homeAddress?: string | null;
	jobTitle?: string | null;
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
	sendWeekday: number;
	anniversaryYears: number[];
	toEmails: string[];
	ccEmails: string[];
	sendAt: string;
	sendUntil: string;
	emailSubject: string;
	emailBody: string;
	weekendNote: string;
	emailMedia: BodyMedia[];
	enabled: boolean;
	createdAt: string;
	updatedAt: string;
};

export const DEFAULT_ANNIVERSARY_YEARS = [1, 5, 10, 15, 20, 25, 30];
export const DEFAULT_SEND_AT = "09:00";
export const DEFAULT_SEND_WEEKDAY = 5;
export const WEEKDAYS = [
	{ value: 0, label: "Sunday", short: "Sun" },
	{ value: 1, label: "Monday", short: "Mon" },
	{ value: 2, label: "Tuesday", short: "Tue" },
	{ value: 3, label: "Wednesday", short: "Wed" },
	{ value: 4, label: "Thursday", short: "Thu" },
	{ value: 5, label: "Friday", short: "Fri" },
	{ value: 6, label: "Saturday", short: "Sat" },
] as const;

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
			"Two fixed reports for managers who are not business line leaders: upcoming birthdays, and upcoming work anniversaries.",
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
			"One fixed report of upcoming birthdays, grouped by state, sent to the addresses you add.",
	},
	ceo_anniversary: {
		tab: "CEO",
		label: "CEO Milestones",
		blurb:
			"Two fixed notes for the CEO: milestone anniversaries, and business line leader birthdays.",
	},
	ceo_bll_birthday: {
		tab: "CEO",
		label: "CEO BL Leader Birthdays",
		blurb:
			"Sent to the CEO ahead of the month, listing business line leader birthdays.",
	},
	new_hire_weekly: {
		tab: "New Hires",
		label: "New Hires Weekly",
		blurb: "One Friday note of everyone hired from Saturday through Friday.",
	},
};

export function isCeoKind(kind: TemplateKind) {
	return kind === "ceo_anniversary" || kind === "ceo_bll_birthday";
}

export function isLocationKind(kind: TemplateKind) {
	return kind === "location_monthly";
}

export function isNewHireKind(kind: TemplateKind) {
	return kind === "new_hire_weekly";
}

export function isAddressListKind(kind: TemplateKind) {
	return kind === "location_monthly" || kind === "new_hire_weekly";
}

export function isFixedRecipientKind(kind: TemplateKind) {
	return isCeoKind(kind);
}

export function isMonthlyKind(kind: TemplateKind) {
	return (
		kind === "manager_monthly" ||
		kind === "bll_monthly" ||
		kind === "location_monthly" ||
		kind === "ceo_bll_birthday"
	);
}

export function milestoneTypeForTemplate(template: {
	kind: TemplateKind;
	milestoneTypes: MilestoneType | string | null | undefined;
}): MilestoneType {
	if (template.kind === "ceo_anniversary") return "anniversary";
	if (template.kind === "ceo_bll_birthday") return "birthday";
	if (template.kind === "new_hire_weekly") return "hire";
	return template.milestoneTypes === "birthday" ? "birthday" : "anniversary";
}

export const NEW_HIRE_DEFAULT_TO = [
	"kbergman@primeeng.com",
	"jcopp@primeeng.com",
];
export const NEW_HIRE_DEFAULT_CC = [
	"mqualls@primeeng.com",
	"saul.bilancieri@primeeng.com",
];

export const FIXED_TEMPLATES: Array<{
	kind: TemplateKind;
	milestoneTypes: MilestoneType;
	defaultName: string;
	defaultSubject: string;
	defaultBody: string;
	defaultToEmails?: string[];
	defaultCcEmails?: string[];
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
		kind: "ceo_anniversary",
		milestoneTypes: "anniversary",
		defaultName: "Employee Milestone Digest",
		defaultSubject: "Milestones in {{month}}",
		defaultBody:
			"These teammates are marking milestones in {{month}}:\n\n{{employeeList}}",
	},
	{
		kind: "ceo_bll_birthday",
		milestoneTypes: "birthday",
		defaultName: "CEO BL Leader Birthday Digest",
		defaultSubject: "BL Leader Birthdays in {{month}}",
		defaultBody:
			"Hi,\n\nThese business line leaders have birthdays in {{month}}:\n\n{{employeeList}}\n\nPlease plan notes and check-ins.",
	},
	{
		kind: "new_hire_weekly",
		milestoneTypes: "hire",
		defaultName: "Weekly New Hire Digest",
		defaultSubject: "New hires for the week of {{weekOf}}",
		defaultBody:
			"Hi,\n\nThese teammates joined Prime AE from {{startDate}} through {{endDate}}:\n\n{{employeeList}}",
		defaultToEmails: NEW_HIRE_DEFAULT_TO,
		defaultCcEmails: NEW_HIRE_DEFAULT_CC,
	},
];

export const MILESTONE_ORDER: MilestoneType[] = [
	"birthday",
	"anniversary",
	"hire",
];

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
	hire: {
		label: "New hire",
		className: "bg-[var(--brand-jade,#00ad72)] text-white",
	},
};
