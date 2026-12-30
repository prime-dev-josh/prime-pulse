import {
	formatDate,
	normalizeSendAt,
	normalizeSendUntil,
	windowSendAt,
} from "#/lib/dates";
import { renderEmailPreviewHtml } from "#/lib/email-preview";
import {
	descendantsOf,
	directReportsOf,
	findCeo,
	listBlLeaders,
	listManagerDigestRecipients,
	roleEmails,
} from "#/lib/hierarchy";
import { type LocationCsvRow, locationCsvAttachment } from "#/lib/location-csv";
import {
	DEFAULT_CEO_EMAIL,
	isEmailAddress,
	resolveCeoEmails,
} from "#/lib/notify";
import {
	addDays,
	bllMonthMarks,
	ceoBlLeaderBirthdayMarks,
	ceoYearMarks,
	fillPlaceholders,
	firstName,
	hireEventDate,
	hireWindow,
	locationMonthMarks,
	managerMonthMarks,
	newHireMarks,
	nextCeoMonth,
	parseIso,
	todayIso,
	toIso,
	weekdayIso,
	weekendNoteValue,
	yearsOn,
} from "#/lib/schedule";
import type { EmailTemplate, EmployeeRow, MilestoneType } from "#/lib/types";
import {
	isLocationKind,
	milestoneTypeForTemplate,
	templateAttachesCsv,
} from "#/lib/types";
import type { ServiceBusAttachment } from "#/server/serviceBus";

const COMPANY_ZONE = "America/New_York";

export type SendSkipKey = {
	templateId: number;
	associateOID: string;
	milestoneType: MilestoneType;
	milestoneDate: string;
};

export type OutboundEmail = {
	Subject: string;
	Body: string;
	Recipients: string[];
	CcRecipients: string[];
	Attachments?: ServiceBusAttachment[];
};

export type DueMessage = {
	kind: EmailTemplate["kind"];
	templateName: string;
	toCount: number;
	ccCount: number;
	email: OutboundEmail;
	skip: SendSkipKey;
};

export type DuePlan = {
	today: string;
	time: string;
	messages: DueMessage[];
	alreadySent: number;
	skippedEmpty: number;
	skippedNoRecipient: number;
};

export function sendSkipKey(skip: SendSkipKey) {
	return `${skip.templateId}|${skip.associateOID}|${skip.milestoneType}|${skip.milestoneDate}`;
}

export function companyClock(now = new Date()) {
	const parts = new Intl.DateTimeFormat("en-US", {
		timeZone: COMPANY_ZONE,
		hour: "2-digit",
		minute: "2-digit",
		hourCycle: "h23",
	}).formatToParts(now);
	let hour = parts.find((part) => part.type === "hour")?.value ?? "00";
	const minute = parts.find((part) => part.type === "minute")?.value ?? "00";
	if (hour === "24") hour = "00";
	return { today: todayIso(now), time: `${hour}:${minute}` };
}

export function buildDueMessages({
	templates,
	employees,
	sent,
	now = new Date(),
	origin = "",
	ceoEmail = process.env.PRIME_CEO_EMAIL?.trim() || DEFAULT_CEO_EMAIL,
	ignoreSchedule = false,
}: {
	templates: EmailTemplate[];
	employees: EmployeeRow[];
	sent: Set<string>;
	now?: Date;
	origin?: string;
	ceoEmail?: string;
	ignoreSchedule?: boolean;
}): DuePlan {
	const clock = companyClock(now);
	const ceoEmails = resolveCeoEmails(employees, ceoEmail);
	const plan: DuePlan = {
		today: clock.today,
		time: clock.time,
		messages: [],
		alreadySent: 0,
		skippedEmpty: 0,
		skippedNoRecipient: 0,
	};
	for (const template of templates) {
		if (!template.enabled) continue;
		if (!ignoreSchedule) {
			const sendAt = normalizeSendAt(template.sendAt);
			if (clock.time < sendAt) continue;
			if (
				template.kind === "employee_day_of" &&
				clock.time > normalizeSendUntil(template.sendAt, template.sendUntil)
			) {
				continue;
			}
		}
		collectTemplate(
			template,
			employees,
			sent,
			clock,
			origin,
			ceoEmails,
			plan,
			ignoreSchedule,
		);
	}
	return plan;
}

function collectTemplate(
	template: EmailTemplate,
	employees: EmployeeRow[],
	sent: Set<string>,
	clock: { today: string; time: string },
	origin: string,
	ceoEmails: string[],
	plan: DuePlan,
	ignoreSchedule: boolean,
) {
	const today = clock.today;
	const milestoneType = milestoneTypeForTemplate(template);
	if (template.kind === "employee_day_of") {
		for (const employee of employees) {
			const milestoneDate = milestoneOn(employee, milestoneType, today);
			if (!milestoneDate) continue;
			if (!ignoreSchedule) {
				const slot = windowSendAt(
					`${template.id}|${employee.associateOID}|${milestoneDate}`,
					template.sendAt,
					template.sendUntil,
				);
				if (clock.time < slot) continue;
			}
			pushMessage(
				plan,
				sent,
				messageForEmployee(
					template,
					employee,
					employees,
					milestoneType,
					milestoneDate,
					origin,
					ceoEmails,
				),
			);
		}
		return;
	}
	if (template.kind === "new_hire_weekly") {
		if (!ignoreSchedule && weekdayIso(today) !== 5) return;
		const window = hireWindow(today);
		const people = employees.flatMap((employee) => {
			const hired = hireEventDate(employee);
			if (!hired || hired < window.start || hired > window.end) return [];
			if (sent.has(`${template.id}|${employee.associateOID}|hire|${hired}`)) {
				return [];
			}
			return [employee];
		});
		if (!people.length) {
			plan.skippedEmpty += 1;
			return;
		}
		const marks = newHireMarks(people, today, formatDate);
		const recipients = template.toEmails.filter(isEmailAddress);
		pushMessage(
			plan,
			sent,
			messageForCohort(
				template,
				null,
				employees,
				marks,
				"hire",
				today,
				origin,
				ceoEmails,
				recipients,
				"newhire",
			),
		);
		return;
	}
	const monthly = monthlyWindow(
		template.daysBeforeMonthStart,
		today,
		ignoreSchedule,
	);
	if (!monthly.due) return;
	const marksFrom = ignoreSchedule ? monthly.monthStart : today;
	if (template.kind === "manager_monthly") {
		for (const option of listManagerDigestRecipients(employees)) {
			const manager = employees.find(
				(employee) => employee.associateOID === option.associateOID,
			);
			if (!manager) continue;
			const marks = managerMonthMarks(
				directReportsOf(manager.associateOID, employees),
				manager,
				milestoneType,
				formatDate,
				monthly.lead,
				marksFrom,
			);
			pushMessage(
				plan,
				sent,
				messageForCohort(
					template,
					manager,
					employees,
					marks,
					milestoneType,
					monthly.monthStart,
					origin,
					ceoEmails,
					[manager.email],
				),
			);
		}
		return;
	}
	if (template.kind === "bll_monthly") {
		for (const option of listBlLeaders(employees)) {
			const leader = employees.find(
				(employee) => employee.associateOID === option.associateOID,
			);
			if (!leader) continue;
			const marks = bllMonthMarks(
				descendantsOf(leader.associateOID, employees),
				leader,
				milestoneType,
				formatDate,
				monthly.lead,
				marksFrom,
			);
			pushMessage(
				plan,
				sent,
				messageForCohort(
					template,
					leader,
					employees,
					{ ...marks, managerName: marks.leaderName },
					milestoneType,
					monthly.monthStart,
					origin,
					ceoEmails,
					[leader.email],
				),
			);
		}
		return;
	}
	if (template.kind === "ceo_bll_birthday") {
		const leaders = listBlLeaders(employees)
			.map((option) =>
				employees.find(
					(employee) => employee.associateOID === option.associateOID,
				),
			)
			.filter((employee): employee is EmployeeRow => employee != null);
		const marks = ceoBlLeaderBirthdayMarks(
			leaders,
			formatDate,
			monthly.lead,
			marksFrom,
		);
		const ceo = findCeo(employees, ceoEmails[0] ?? DEFAULT_CEO_EMAIL);
		pushMessage(
			plan,
			sent,
			messageForCohort(
				template,
				ceo,
				employees,
				marks,
				"birthday",
				monthly.monthStart,
				origin,
				ceoEmails,
				ceoEmails,
				"ceo-bll",
			),
		);
		return;
	}
	if (isLocationKind(template.kind)) {
		const marks = locationMonthMarks(
			employees,
			milestoneType,
			formatDate,
			monthly.lead,
			marksFrom,
		);
		const recipients = template.toEmails.filter(isEmailAddress);
		const { rows, ...values } = marks;
		pushMessage(
			plan,
			sent,
			messageForCohort(
				template,
				null,
				employees,
				values,
				milestoneType,
				monthly.monthStart,
				origin,
				ceoEmails,
				recipients,
				"location",
				false,
				rows,
			),
		);
		return;
	}
	const years = template.anniversaryYears;
	if (!years.length) {
		plan.skippedEmpty += 1;
		return;
	}
	const marks = ceoYearMarks(
		employees,
		years,
		formatDate,
		monthly.lead,
		marksFrom,
	);
	const ceo = findCeo(employees, ceoEmails[0] ?? DEFAULT_CEO_EMAIL);
	pushMessage(
		plan,
		sent,
		messageForCohort(
			template,
			ceo,
			employees,
			marks,
			"anniversary",
			monthly.monthStart,
			origin,
			ceoEmails,
			ceoEmails,
			"ceo",
		),
	);
}

function messageForEmployee(
	template: EmailTemplate,
	employee: EmployeeRow,
	employees: EmployeeRow[],
	milestoneType: MilestoneType,
	milestoneDate: string,
	origin: string,
	ceoEmails: string[],
): DueMessage | "empty" | "no-recipient" {
	if (!employee.email || !isEmailAddress(employee.email)) return "no-recipient";
	const years = yearsOn(
		milestoneType === "birthday"
			? employee.birthDate
			: employee.anniversaryDate,
		milestoneDate,
	);
	if (milestoneType === "anniversary" && years == null) return "empty";
	const values = {
		employeeName: employee.displayName,
		firstName: firstName(employee.displayName),
		date: formatDate(milestoneDate),
		years: years ?? "",
		office: employee.officeName ?? "",
		month: "",
		count: 1,
		employeeList: "",
		weekendNote: "",
	};
	values.weekendNote = weekendNoteValue(
		template.weekendNote,
		milestoneDate,
		values,
	);
	return compose(
		template,
		values,
		[employee.email],
		ccFor(template, employee, employees, ceoEmails),
		origin,
		{
			templateId: template.id,
			associateOID: employee.associateOID,
			milestoneType,
			milestoneDate,
		},
	);
}

function messageForCohort(
	template: EmailTemplate,
	person: EmployeeRow | null,
	employees: EmployeeRow[],
	values: Record<string, string | number | null | undefined>,
	milestoneType: MilestoneType,
	monthStart: string,
	origin: string,
	ceoEmails: string[],
	recipients: Array<string | null>,
	associateOID = person?.associateOID ?? "",
	omitCc = false,
	csvRows: LocationCsvRow[] = [],
): DueMessage | "empty" | "no-recipient" {
	if (Number(values.count ?? 0) < 1) return "empty";
	const to = uniqueEmails(recipients);
	if (!to.length || !associateOID) return "no-recipient";
	return compose(
		template,
		values,
		to,
		omitCc ? [] : ccFor(template, person, employees, ceoEmails),
		origin,
		{
			templateId: template.id,
			associateOID,
			milestoneType,
			milestoneDate: monthStart,
		},
		csvRows,
	);
}

function compose(
	template: EmailTemplate,
	values: Record<string, string | number | null | undefined>,
	recipients: string[],
	ccRecipients: string[],
	origin: string,
	skip: SendSkipKey,
	csvRows: LocationCsvRow[] = [],
): DueMessage {
	const subject = fillPlaceholders(template.emailSubject, values);
	const body = fillPlaceholders(template.emailBody, values);
	const attachment = templateAttachesCsv(template.kind)
		? locationCsvAttachment(csvRows, template.kind, String(values.month ?? ""))
		: null;
	const email: OutboundEmail = {
		Subject: subject,
		Body: renderEmailPreviewHtml({
			subject,
			body,
			media: template.emailMedia,
			origin,
			disclaimer: false,
			kind: template.kind,
			listPlaceLabel:
				template.kind === "ceo_anniversary" ? "Address" : "Office",
		}),
		Recipients: recipients,
		CcRecipients: ccRecipients,
		...(attachment ? { Attachments: [attachment] } : {}),
	};
	return {
		kind: template.kind,
		templateName: template.name,
		toCount: recipients.length,
		ccCount: ccRecipients.length,
		email,
		skip,
	};
}

export function resolveTemplateCc(
	template: Pick<EmailTemplate, "kind" | "ccEmails">,
	person: EmployeeRow | null,
	employees: EmployeeRow[],
	ceoEmails: string[],
) {
	const roles = person
		? roleEmails(person, employees, ceoEmails[0] ?? DEFAULT_CEO_EMAIL)
		: null;
	const resolved: string[] = [];
	for (const item of template.ccEmails) {
		if (item === "{{managerEmail}}") resolved.push(roles?.managerEmail ?? "");
		else if (item === "{{supervisorEmail}}") {
			resolved.push(roles?.supervisorEmail ?? "");
		} else if (item === "{{businessLineLeaderEmail}}") {
			resolved.push(roles?.businessLineLeaderEmail ?? "");
		} else if (item === "{{ceoEmail}}") resolved.push(...ceoEmails);
		else resolved.push(item);
	}
	return uniqueEmails(resolved);
}

function ccFor(
	template: EmailTemplate,
	person: EmployeeRow | null,
	employees: EmployeeRow[],
	ceoEmails: string[],
) {
	return resolveTemplateCc(template, person, employees, ceoEmails);
}

function pushMessage(
	plan: DuePlan,
	sent: Set<string>,
	result: DueMessage | "empty" | "no-recipient",
) {
	if (result === "empty") {
		plan.skippedEmpty += 1;
		return;
	}
	if (result === "no-recipient") {
		plan.skippedNoRecipient += 1;
		return;
	}
	if (sent.has(sendSkipKey(result.skip))) {
		plan.alreadySent += 1;
		return;
	}
	plan.messages.push(result);
}

function monthlyWindow(
	leadDays: number,
	today: string,
	ignoreSchedule = false,
) {
	if (ignoreSchedule) {
		const parsed = parseIso(today);
		if (!parsed) {
			return {
				year: 2027,
				month: 1,
				monthStart: "2027-01-01",
				lead: 0,
				sendDate: today,
				due: true,
			};
		}
		const monthStart = toIso(parsed.year, parsed.month, 1);
		return {
			year: parsed.year,
			month: parsed.month,
			monthStart,
			lead: 0,
			sendDate: monthStart,
			due: true,
		};
	}
	const lead = Math.min(28, Math.max(0, Math.trunc(leadDays)));
	const target = nextCeoMonth(lead, today);
	const sendDate = addDays(target.monthStart, -lead);
	return { ...target, lead, sendDate, due: sendDate === today };
}

function milestoneOn(
	employee: EmployeeRow,
	milestoneType: MilestoneType,
	today: string,
) {
	const source =
		milestoneType === "birthday"
			? employee.birthDate
			: employee.anniversaryDate;
	const parsed = parseIso(source);
	const now = parseIso(today);
	if (!parsed || !now || parsed.month !== now.month) return null;
	const day = Math.min(
		parsed.day,
		new Date(Date.UTC(now.year, parsed.month, 0)).getUTCDate(),
	);
	if (day !== now.day) return null;
	return toIso(now.year, parsed.month, day);
}

function uniqueEmails(values: Array<string | null | undefined>) {
	const emails: string[] = [];
	const seen = new Set<string>();
	for (const value of values) {
		if (!value || !isEmailAddress(value)) continue;
		const key = value.toLowerCase();
		if (seen.has(key)) continue;
		seen.add(key);
		emails.push(value);
	}
	return emails;
}
