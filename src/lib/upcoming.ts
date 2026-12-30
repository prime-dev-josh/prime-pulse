import { formatDate, normalizeSendAt, windowSendAt } from "#/lib/dates";
import {
	descendantsOf,
	directReportsOf,
	findCeo,
	listBlLeaders,
	listManagerDigestRecipients,
} from "#/lib/hierarchy";
import {
	DEFAULT_CEO_EMAIL,
	isEmailAddress,
	resolveCeoEmails,
} from "#/lib/notify";
import {
	addDays,
	ceoBlLeaderBirthdayMarks,
	clampDay,
	compareIso,
	comparePeopleByName,
	employeeListText,
	fillPlaceholders,
	firstName,
	hireEventDate,
	hireWindow,
	locationMonthMarks,
	monthLabel,
	newHireMarks,
	nextCeoMonth,
	nextMonthDay,
	nextWeekday,
	parseIso,
	toIso,
	weekendNoteValue,
	yearsOn,
} from "#/lib/schedule";
import type {
	EmailTemplate,
	EmployeeRow,
	MilestoneType,
	SkippedNote,
	UpcomingPerson,
	UpcomingSend,
} from "#/lib/types";
import { isLocationKind, milestoneTypeForTemplate } from "#/lib/types";

const FORECAST_MONTHS = 3;

export type SendSkipRef = {
	templateId: number;
	associateOID: string;
	milestoneType: MilestoneType;
	milestoneDate: string;
};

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

function rendered(
	template: EmailTemplate,
	values: Record<string, string | number | null | undefined>,
) {
	return {
		subjectPreview: fillPlaceholders(template.emailSubject, values),
		bodyPreview: fillPlaceholders(template.emailBody, values),
	};
}

function personEvent(
	employee: EmployeeRow,
	milestoneType: MilestoneType,
	onIso: string,
	source: string | null,
): UpcomingPerson | null {
	const years = milestoneType === "anniversary" ? yearsOn(source, onIso) : null;
	if (milestoneType === "anniversary" && years == null) return null;
	return {
		associateOID: employee.associateOID,
		displayName: employee.displayName,
		email: employee.email,
		milestoneType,
		date: onIso,
		years,
	};
}

function peopleInMonth(
	employees: EmployeeRow[],
	milestoneType: MilestoneType,
	year: number,
	month: number,
	sourceOf: (employee: EmployeeRow) => string | null,
) {
	const people: UpcomingPerson[] = [];
	for (const employee of employees) {
		const source = sourceOf(employee);
		const parsed = parseIso(source);
		if (!parsed || parsed.month !== month) continue;
		const onIso = toIso(
			year,
			parsed.month,
			clampDay(year, parsed.month, parsed.day),
		);
		const person = personEvent(employee, milestoneType, onIso, source);
		if (person) people.push(person);
	}
	people.sort(comparePeopleByName);
	return people;
}

function milestoneSource(employee: EmployeeRow, milestoneType: MilestoneType) {
	return milestoneType === "birthday"
		? employee.birthDate
		: employee.anniversaryDate;
}

function forecastEnd(fromIso: string) {
	const parsed = parseIso(fromIso);
	if (!parsed) return addDays(fromIso, 92);
	const monthIndex = parsed.month - 1 + FORECAST_MONTHS;
	const year = parsed.year + Math.floor(monthIndex / 12);
	const month = (monthIndex % 12) + 1;
	return toIso(year, month, clampDay(year, month, 31));
}

function monthlyWindow(leadDays: number, fromIso: string) {
	const lead = Math.min(28, Math.max(0, Math.trunc(leadDays)));
	const target = nextCeoMonth(lead, fromIso);
	return {
		...target,
		lead,
		sendDate: addDays(target.monthStart, -lead),
		monthName: monthLabel(target.year, target.month),
	};
}

function monthlyWindows(leadDays: number, fromIso: string, horizonIso: string) {
	const windows: Array<ReturnType<typeof monthlyWindow>> = [];
	let cursor = fromIso;
	for (let step = 0; step < FORECAST_MONTHS + 2; step += 1) {
		const window = monthlyWindow(leadDays, cursor);
		if (compareIso(window.sendDate, fromIso) < 0) break;
		if (compareIso(window.sendDate, horizonIso) > 0) break;
		windows.push(window);
		cursor = addDays(window.sendDate, 1);
	}
	return windows;
}

function employeeDaySends(
	template: EmailTemplate,
	employees: EmployeeRow[],
	fromIso: string,
) {
	const milestoneType = milestoneTypeForTemplate(template);
	const sends: UpcomingSend[] = [];
	const horizon = forecastEnd(fromIso);
	for (const employee of employees) {
		const source = milestoneSource(employee, milestoneType);
		const parsed = parseIso(source);
		if (!parsed) continue;
		const sendDate = nextMonthDay(parsed.month, parsed.day, fromIso);
		if (!sendDate || compareIso(sendDate, horizon) > 0) continue;
		const person = personEvent(employee, milestoneType, sendDate, source);
		if (!person) continue;
		sends.push({
			id: `${template.id}:${milestoneType}:${employee.associateOID}:${sendDate}`,
			templateId: template.id,
			templateName: template.name,
			kind: template.kind,
			sendDate,
			sendAt: windowSendAt(
				`${template.id}|${employee.associateOID}|${sendDate}`,
				template.sendAt,
				template.sendUntil,
			),
			recipientName: employee.displayName,
			recipientEmails: uniqueEmails([employee.email]),
			summary: `${milestoneType === "birthday" ? "Birthday" : "Anniversary"} on ${formatDate(sendDate)}`,
			emailMedia: template.emailMedia,
			...rendered(template, {
				employeeName: employee.displayName,
				firstName: firstName(employee.displayName),
				date: formatDate(sendDate),
				years: person.years,
				office: employee.officeName ?? "",
				weekendNote: weekendNoteValue(template.weekendNote, sendDate, {
					employeeName: employee.displayName,
					firstName: firstName(employee.displayName),
					date: formatDate(sendDate),
					years: person.years,
					office: employee.officeName ?? "",
				}),
			}),
			employees: [person],
		});
	}
	return sends;
}

function monthlySend(
	template: EmailTemplate,
	recipientName: string,
	recipientEmails: string[],
	people: UpcomingPerson[],
	window: ReturnType<typeof monthlyWindow>,
	values: Record<string, string | number | null | undefined>,
	id: string,
): UpcomingSend | null {
	if (!people.length) return null;
	return {
		id,
		templateId: template.id,
		templateName: template.name,
		kind: template.kind,
		sendDate: window.sendDate,
		sendAt: normalizeSendAt(template.sendAt),
		recipientName,
		recipientEmails,
		summary: `${people.length} milestone${people.length === 1 ? "" : "s"} in ${window.monthName}`,
		emailMedia: template.emailMedia,
		...rendered(template, values),
		employees: people,
		cohortMonth: window.monthName,
	};
}

function managerMonthSends(
	template: EmailTemplate,
	employees: EmployeeRow[],
	fromIso: string,
) {
	const milestoneType = milestoneTypeForTemplate(template);
	const sends: UpcomingSend[] = [];
	for (const window of monthlyWindows(
		template.daysBeforeMonthStart,
		fromIso,
		forecastEnd(fromIso),
	)) {
		for (const option of listManagerDigestRecipients(employees)) {
			const manager = employees.find(
				(employee) => employee.associateOID === option.associateOID,
			);
			if (!manager) continue;
			const people = peopleInMonth(
				directReportsOf(manager.associateOID, employees),
				milestoneType,
				window.year,
				window.month,
				(employee) => milestoneSource(employee, milestoneType),
			);
			const send = monthlySend(
				template,
				manager.displayName,
				uniqueEmails([manager.email]),
				people,
				window,
				{
					managerName: manager.displayName,
					month: window.monthName,
					count: people.length,
					employeeList: employeeListText(people, formatDate),
				},
				`${template.id}:manager:${manager.associateOID}:${window.sendDate}`,
			);
			if (send) sends.push(send);
		}
	}
	return sends;
}

function bllMonthSends(
	template: EmailTemplate,
	employees: EmployeeRow[],
	fromIso: string,
) {
	const milestoneType = milestoneTypeForTemplate(template);
	const sends: UpcomingSend[] = [];
	for (const window of monthlyWindows(
		template.daysBeforeMonthStart,
		fromIso,
		forecastEnd(fromIso),
	)) {
		for (const option of listBlLeaders(employees)) {
			const leader = employees.find(
				(employee) => employee.associateOID === option.associateOID,
			);
			if (!leader) continue;
			const people = peopleInMonth(
				descendantsOf(leader.associateOID, employees),
				milestoneType,
				window.year,
				window.month,
				(employee) => milestoneSource(employee, milestoneType),
			);
			const send = monthlySend(
				template,
				leader.displayName,
				uniqueEmails([leader.email]),
				people,
				window,
				{
					leaderName: leader.displayName,
					month: window.monthName,
					count: people.length,
					employeeList: employeeListText(people, formatDate),
				},
				`${template.id}:bll:${leader.associateOID}:${window.sendDate}`,
			);
			if (send) sends.push(send);
		}
	}
	return sends;
}

function locationMonthSends(
	template: EmailTemplate,
	employees: EmployeeRow[],
	fromIso: string,
) {
	const milestoneType = milestoneTypeForTemplate(template);
	const sends: UpcomingSend[] = [];
	for (const window of monthlyWindows(
		template.daysBeforeMonthStart,
		fromIso,
		forecastEnd(fromIso),
	)) {
		const people = peopleInMonth(
			employees,
			milestoneType,
			window.year,
			window.month,
			(employee) => milestoneSource(employee, milestoneType),
		);
		const marks = locationMonthMarks(
			employees,
			milestoneType,
			formatDate,
			window.lead,
			window.sendDate,
		);
		const send = monthlySend(
			template,
			"Location",
			uniqueEmails(template.toEmails),
			people,
			window,
			{
				month: marks.month,
				count: marks.count,
				employeeList: marks.employeeList,
			},
			`${template.id}:location:${window.sendDate}`,
		);
		if (send) sends.push(send);
	}
	return sends;
}

function newHireWeekSends(
	template: EmailTemplate,
	employees: EmployeeRow[],
	fromIso: string,
) {
	const sends: UpcomingSend[] = [];
	const horizon = forecastEnd(fromIso);
	let sendDate = nextWeekday(fromIso, 5);
	while (compareIso(sendDate, horizon) <= 0) {
		const window = hireWindow(sendDate);
		const people: UpcomingPerson[] = [];
		for (const employee of employees) {
			const hired = hireEventDate(employee);
			if (!hired || hired < window.start || hired > window.end) continue;
			people.push({
				associateOID: employee.associateOID,
				displayName: employee.displayName,
				email: employee.email,
				milestoneType: "hire",
				date: hired,
				years: null,
				officeName: employee.officeName,
				homeAddress: employee.homeAddress,
				jobTitle: employee.jobTitle,
			});
		}
		people.sort(comparePeopleByName);
		if (people.length) {
			const marks = newHireMarks(employees, sendDate, formatDate);
			sends.push({
				id: `${template.id}:newhire:${sendDate}`,
				templateId: template.id,
				templateName: template.name,
				kind: template.kind,
				sendDate,
				sendAt: normalizeSendAt(template.sendAt),
				recipientName: "New hires",
				recipientEmails: uniqueEmails(template.toEmails),
				summary: `${people.length} new hire${people.length === 1 ? "" : "s"} through ${formatDate(sendDate)}`,
				emailMedia: template.emailMedia,
				...rendered(template, marks),
				employees: people,
				cohortMonth: marks.endDate,
			});
		}
		sendDate = addDays(sendDate, 7);
	}
	return sends;
}

function ceoBlLeaderBirthdaySends(
	template: EmailTemplate,
	employees: EmployeeRow[],
	fromIso: string,
	ceoEmails: string[],
) {
	const leaders = listBlLeaders(employees)
		.map((option) =>
			employees.find(
				(employee) => employee.associateOID === option.associateOID,
			),
		)
		.filter((employee): employee is EmployeeRow => employee != null);
	const ceo = findCeo(employees, ceoEmails[0] ?? DEFAULT_CEO_EMAIL);
	const sends: UpcomingSend[] = [];
	for (const window of monthlyWindows(
		template.daysBeforeMonthStart,
		fromIso,
		forecastEnd(fromIso),
	)) {
		const people = peopleInMonth(
			leaders,
			"birthday",
			window.year,
			window.month,
			(employee) => employee.birthDate,
		);
		const marks = ceoBlLeaderBirthdayMarks(
			leaders,
			formatDate,
			window.lead,
			window.sendDate,
		);
		const send = monthlySend(
			template,
			ceo?.displayName ?? "CEO",
			uniqueEmails(ceoEmails),
			people,
			window,
			{
				month: window.monthName,
				count: people.length,
				employeeList: marks.employeeList,
			},
			`${template.id}:ceo-bll:${window.sendDate}`,
		);
		if (send) sends.push(send);
	}
	return sends;
}

function ceoMonthSends(
	template: EmailTemplate,
	employees: EmployeeRow[],
	fromIso: string,
	ceoEmails: string[],
) {
	const marks = new Set(template.anniversaryYears);
	if (!marks.size) return [];
	const ceo = findCeo(employees, ceoEmails[0] ?? DEFAULT_CEO_EMAIL);
	const sends: UpcomingSend[] = [];
	for (const window of monthlyWindows(
		template.daysBeforeMonthStart,
		fromIso,
		forecastEnd(fromIso),
	)) {
		const people: UpcomingPerson[] = [];
		for (const employee of employees) {
			const source = employee.seniorityDate;
			const parsed = parseIso(source);
			if (!parsed || parsed.year === 0 || parsed.month !== window.month)
				continue;
			const onIso = toIso(
				window.year,
				parsed.month,
				clampDay(window.year, parsed.month, parsed.day),
			);
			const years = yearsOn(source, onIso);
			if (years == null || !marks.has(years)) continue;
			people.push({
				associateOID: employee.associateOID,
				displayName: employee.displayName,
				email: employee.email,
				milestoneType: "anniversary",
				date: onIso,
				years,
				officeName: employee.homeAddress,
			});
		}
		people.sort(comparePeopleByName);
		const send = monthlySend(
			template,
			ceo?.displayName ?? "CEO",
			uniqueEmails(ceoEmails),
			people,
			window,
			{
				month: window.monthName,
				count: people.length,
				employeeList: employeeListText(people, formatDate),
				employeeName: people[0]?.displayName ?? "",
				firstName: people[0] ? firstName(people[0].displayName) : "",
				date: people[0] ? formatDate(people[0].date) : "",
				years: people[0]?.years ?? "",
				office: "",
			},
			`${template.id}:ceo:${window.sendDate}`,
		);
		if (send) sends.push(send);
	}
	return sends;
}

export function upcomingSends(
	templates: EmailTemplate[],
	employees: EmployeeRow[],
	fromIso: string,
	ceoEmail = process.env.PRIME_CEO_EMAIL?.trim() || DEFAULT_CEO_EMAIL,
): UpcomingSend[] {
	const ceoEmails = resolveCeoEmails(employees, ceoEmail);
	const sends: UpcomingSend[] = [];
	for (const template of templates) {
		if (!template.enabled) continue;
		if (template.kind === "employee_day_of") {
			sends.push(...employeeDaySends(template, employees, fromIso));
		} else if (template.kind === "manager_monthly") {
			sends.push(...managerMonthSends(template, employees, fromIso));
		} else if (template.kind === "bll_monthly") {
			sends.push(...bllMonthSends(template, employees, fromIso));
		} else if (isLocationKind(template.kind)) {
			sends.push(...locationMonthSends(template, employees, fromIso));
		} else if (template.kind === "new_hire_weekly") {
			sends.push(...newHireWeekSends(template, employees, fromIso));
		} else if (template.kind === "ceo_bll_birthday") {
			sends.push(
				...ceoBlLeaderBirthdaySends(template, employees, fromIso, ceoEmails),
			);
		} else {
			sends.push(...ceoMonthSends(template, employees, fromIso, ceoEmails));
		}
	}
	return sends.sort((a, b) => {
		const byDate = compareIso(a.sendDate, b.sendDate);
		if (byDate !== 0) return byDate;
		return a.recipientName.localeCompare(b.recipientName);
	});
}

function skipIdentity(templateId: number, person: UpcomingPerson) {
	return `${templateId}|${person.associateOID}|${person.milestoneType}|${person.date.slice(0, 10)}`;
}

function refreshNewHireSend(
	send: UpcomingSend,
	people: UpcomingPerson[],
	template: EmailTemplate | undefined,
): UpcomingSend {
	const summary = `${people.length} new hire${people.length === 1 ? "" : "s"} through ${formatDate(send.sendDate)}`;
	if (!template) return { ...send, employees: people, summary };
	const marks = newHireMarks(
		people.map((person) => ({
			associateOID: person.associateOID,
			displayName: person.displayName,
			email: person.email,
			anniversaryDate: person.date,
			anniversarySource: null,
			hireDate: person.date,
			seniorityDate: person.date,
			birthDate: null,
			managerOID: null,
			managerName: null,
			managerEmail: null,
			officeCode: null,
			officeName: person.officeName ?? null,
			officeState: null,
			homeAddress: person.homeAddress ?? null,
			jobTitle: person.jobTitle ?? null,
		})),
		send.sendDate,
		formatDate,
	);
	return {
		...send,
		employees: people,
		summary,
		...rendered(template, marks),
	};
}

function refreshMonthlySend(
	send: UpcomingSend,
	people: UpcomingPerson[],
	template: EmailTemplate | undefined,
): UpcomingSend {
	const month = send.cohortMonth;
	const summary = month
		? `${people.length} milestone${people.length === 1 ? "" : "s"} in ${month}`
		: send.summary;
	if (!template || !month) {
		return { ...send, employees: people, summary };
	}
	const values: Record<string, string | number | null | undefined> =
		template.kind === "manager_monthly"
			? {
					managerName: send.recipientName,
					month,
					count: people.length,
					employeeList: employeeListText(people, formatDate),
				}
			: template.kind === "bll_monthly"
				? {
						leaderName: send.recipientName,
						month,
						count: people.length,
						employeeList: employeeListText(people, formatDate),
					}
				: {
						month,
						count: people.length,
						employeeList: employeeListText(people, formatDate),
					};
	return {
		...send,
		employees: people,
		summary,
		...rendered(template, values),
	};
}

export function applySendSkips(
	sends: UpcomingSend[],
	skips: SendSkipRef[],
	templates: EmailTemplate[],
): { sends: UpcomingSend[]; skipped: SkippedNote[] } {
	const skippedKeys = new Set(
		skips.map(
			(skip) =>
				`${skip.templateId}|${skip.associateOID}|${skip.milestoneType}|${skip.milestoneDate.slice(0, 10)}`,
		),
	);
	const templatesById = new Map(
		templates.map((template) => [template.id, template] as const),
	);
	const skipped: SkippedNote[] = [];
	const next: UpcomingSend[] = [];
	for (const send of sends) {
		const kept: UpcomingPerson[] = [];
		for (const person of send.employees) {
			if (!skippedKeys.has(skipIdentity(send.templateId, person))) {
				kept.push(person);
				continue;
			}
			skipped.push({
				templateId: send.templateId,
				templateName: send.templateName,
				kind: send.kind,
				associateOID: person.associateOID,
				displayName: person.displayName,
				milestoneType: person.milestoneType,
				milestoneDate: person.date.slice(0, 10),
				sendDate: send.sendDate,
				sendAt: send.sendAt,
			});
		}
		if (!kept.length) continue;
		if (kept.length === send.employees.length) {
			next.push(send);
			continue;
		}
		next.push(
			send.kind === "employee_day_of"
				? { ...send, employees: kept }
				: send.kind === "new_hire_weekly"
					? refreshNewHireSend(send, kept, templatesById.get(send.templateId))
					: refreshMonthlySend(send, kept, templatesById.get(send.templateId)),
		);
	}
	skipped.sort(
		(a, b) =>
			compareIso(a.sendDate, b.sendDate) ||
			a.displayName.localeCompare(b.displayName),
	);
	return { sends: next, skipped };
}
