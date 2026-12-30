import { formatMonthDay } from "#/lib/dates";
import type { LocationCsvRow } from "#/lib/location-csv";
import { stateName } from "#/lib/offices";
import type { EmployeeRow, MilestoneType, TemplateKind } from "#/lib/types";
import { isLocationKind } from "#/lib/types";

const COMPANY_ZONE = "America/New_York";

export const PLACEHOLDERS: Record<
	TemplateKind,
	Array<{
		token: string;
		meaning: string;
		subject?: boolean;
		when?: MilestoneType;
	}>
> = {
	employee_day_of: [
		{ token: "{{employeeName}}", meaning: "Full name" },
		{ token: "{{firstName}}", meaning: "First name" },
		{ token: "{{date}}", meaning: "The milestone date" },
		{
			token: "{{years}}",
			meaning: "Years at Prime AE, for anniversaries",
			when: "anniversary",
		},
		{
			token: "{{weekendNote}}",
			meaning:
				"Weekend wording, filled only when the milestone falls on Saturday or Sunday",
			subject: false,
		},
	],
	manager_monthly: [
		{ token: "{{managerName}}", meaning: "The manager's name" },
		{ token: "{{month}}", meaning: "The month being reported" },
		{
			token: "{{employeeList}}",
			meaning: "Each person's name, date, type, and work office",
			subject: false,
		},
		{ token: "{{count}}", meaning: "How many people are listed" },
	],
	bll_monthly: [
		{
			token: "{{leaderName}}",
			meaning: "The business line leader's name",
		},
		{ token: "{{month}}", meaning: "The month being reported" },
		{
			token: "{{employeeList}}",
			meaning: "Each person's name, date, type, and work office",
			subject: false,
		},
		{ token: "{{count}}", meaning: "How many people are listed" },
	],
	location_monthly: [
		{ token: "{{month}}", meaning: "The month being reported" },
		{
			token: "{{employeeList}}",
			meaning:
				"Everyone that month, grouped by state, then by office. REMOT is Remote; unmatched codes go under Unknown",
			subject: false,
		},
		{ token: "{{count}}", meaning: "How many people are listed" },
	],
	ceo_anniversary: [
		{ token: "{{month}}", meaning: "The month of the milestones" },
		{
			token: "{{employeeList}}",
			meaning:
				"Every milestone that month: name, years, date, and home address",
			subject: false,
		},
		{ token: "{{count}}", meaning: "How many people are listed" },
	],
	ceo_bll_birthday: [
		{ token: "{{month}}", meaning: "The month being reported" },
		{
			token: "{{employeeList}}",
			meaning: "Each business line leader's name, birthday, and work office",
			subject: false,
		},
		{ token: "{{count}}", meaning: "How many people are listed" },
	],
	new_hire_weekly: [
		{
			token: "{{startDate}}",
			meaning: "First day of the seven-day hire window",
		},
		{
			token: "{{weekOf}}",
			meaning: "Monday of the hire week",
		},
		{
			token: "{{endDate}}",
			meaning: "Send day, the last day of the hire window",
		},
		{ token: "{{sendDate}}", meaning: "The day this note is sent" },
		{
			token: "{{employeeList}}",
			meaning:
				"Each new hire's name, job title, hire date, work office, and home address",
			subject: false,
		},
		{ token: "{{count}}", meaning: "How many people are listed" },
	],
};

export type CeoYearMark = {
	displayName: string;
	date: string;
	years: number;
	officeName: string | null;
	homeAddress: string | null;
};

export function formatHomeAddress(parts: {
	lineOne?: string | null;
	lineTwo?: string | null;
	lineThree?: string | null;
	cityName?: string | null;
	subdivision?: string | null;
	postalCode?: string | null;
}) {
	const street = [parts.lineOne, parts.lineTwo, parts.lineThree]
		.map((part) => part?.trim() ?? "")
		.filter(Boolean);
	const city = parts.cityName?.trim() ?? "";
	const region = [parts.subdivision?.trim(), parts.postalCode?.trim()]
		.filter(Boolean)
		.join(" ");
	const locality = [city, region].filter(Boolean).join(", ");
	const text = [...street, locality].filter(Boolean).join(", ");
	return text || null;
}

export type CeoYearMarkValues = {
	month: string;
	count: number;
	employeeList: string;
	employeeName: string;
	firstName: string;
	date: string;
	years: number | "";
	office: string;
};

function pad(value: number) {
	return String(value).padStart(2, "0");
}

export function firstName(displayName: string) {
	return displayName.trim().split(/\s+/)[0] || displayName;
}

export function todayIso(now = new Date(), timeZone = COMPANY_ZONE) {
	const parts = new Intl.DateTimeFormat("en-CA", {
		timeZone,
		year: "numeric",
		month: "2-digit",
		day: "2-digit",
	}).formatToParts(now);
	const year = parts.find((part) => part.type === "year")?.value;
	const month = parts.find((part) => part.type === "month")?.value;
	const day = parts.find((part) => part.type === "day")?.value;
	return `${year}-${month}-${day}`;
}

export function parseIso(iso: string | null) {
	if (!iso) return null;
	const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
	if (!match) return null;
	const year = Number(match[1]);
	const month = Number(match[2]);
	const day = Number(match[3]);
	if (
		!Number.isInteger(year) ||
		month < 1 ||
		month > 12 ||
		day < 1 ||
		day > 31
	) {
		return null;
	}
	return { year, month, day };
}

export function toIso(year: number, month: number, day: number) {
	return `${year}-${pad(month)}-${pad(day)}`;
}

function daysInMonth(year: number, month: number) {
	return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export function clampDay(year: number, month: number, day: number) {
	return Math.min(day, daysInMonth(year, month));
}

export function compareIso(a: string, b: string) {
	return a.localeCompare(b);
}

export function nextMonthDay(
	month: number,
	day: number,
	fromIso: string,
): string | null {
	const from = parseIso(fromIso);
	if (!from) return null;
	for (let year = from.year; year <= from.year + 1; year += 1) {
		if (month === 2 && day === 29 && daysInMonth(year, 2) < 29) {
			const candidate = toIso(year, 2, 28);
			if (compareIso(candidate, fromIso) >= 0) return candidate;
			continue;
		}
		if (day > daysInMonth(year, month)) continue;
		const candidate = toIso(year, month, day);
		if (compareIso(candidate, fromIso) >= 0) return candidate;
	}
	return null;
}

export function weekdayIso(iso: string) {
	const parsed = parseIso(iso);
	if (!parsed) return 0;
	return new Date(
		Date.UTC(parsed.year, parsed.month - 1, parsed.day),
	).getUTCDay();
}

export function clampWeekday(value: number) {
	if (!Number.isInteger(value) || value < 0 || value > 6) return 5;
	return value;
}

export function nextWeekday(fromIso: string, weekday: number) {
	const wanted = clampWeekday(weekday);
	const delta = (wanted - weekdayIso(fromIso) + 7) % 7;
	return addDays(fromIso, delta);
}

export function hireWindow(sendIso: string) {
	return { start: addDays(sendIso, -6), end: sendIso };
}

export function hireEventDate(employee: { hireDate?: string | null }) {
	return employee.hireDate ?? null;
}

export type NewHirePreviewValues = {
	startDate: string;
	weekOf: string;
	endDate: string;
	sendDate: string;
	count: number;
	employeeList: string;
};

export function newHireMarks(
	employees: EmployeeRow[],
	sendIso: string,
	formatDate: (iso: string) => string,
): NewHirePreviewValues {
	const window = hireWindow(sendIso);
	const people = employees
		.flatMap((employee) => {
			const hired = hireEventDate(employee);
			if (!hired || hired < window.start || hired > window.end) return [];
			return [
				{
					displayName: employee.displayName,
					date: hired,
					years: null,
					officeName: employee.officeName,
					homeAddress: employee.homeAddress,
					jobTitle: employee.jobTitle,
					milestoneType: "hire" as const,
				},
			];
		})
		.sort(comparePeopleByName);
	return {
		startDate: formatDate(window.start),
		weekOf: formatDate(addDays(window.start, 2)),
		endDate: formatDate(window.end),
		sendDate: formatDate(sendIso),
		count: people.length,
		employeeList: people.length
			? employeeListText(people, formatDate)
			: "(No new hires in this window.)",
	};
}

export function addDays(iso: string, days: number) {
	const parsed = parseIso(iso);
	if (!parsed) return iso;
	const date = new Date(
		Date.UTC(parsed.year, parsed.month - 1, parsed.day + days),
	);
	return toIso(
		date.getUTCFullYear(),
		date.getUTCMonth() + 1,
		date.getUTCDate(),
	);
}

export function yearsOn(sourceIso: string | null, onIso: string) {
	const source = parseIso(sourceIso);
	const on = parseIso(onIso);
	if (!source || !on || source.year === 0) return null;
	let years = on.year - source.year;
	if (
		on.month < source.month ||
		(on.month === source.month && on.day < source.day)
	) {
		years -= 1;
	}
	return years < 1 ? null : years;
}

export function monthLabel(year: number, month: number) {
	return new Intl.DateTimeFormat("en-US", {
		month: "long",
		year: "numeric",
		timeZone: "UTC",
	}).format(new Date(Date.UTC(year, month - 1, 1)));
}

export function nextCeoMonth(leadDays: number, fromIso = todayIso()) {
	const from = parseIso(fromIso);
	if (!from) return { year: 2027, month: 1, monthStart: "2027-01-01" };
	const lead = Math.min(28, Math.max(0, Math.trunc(leadDays)));
	let year = from.year;
	let month = from.month;
	for (let step = 0; step < 14; step += 1) {
		const monthStart = toIso(year, month, 1);
		const sendDate = addDays(monthStart, -lead);
		if (compareIso(sendDate, fromIso) >= 0) {
			return { year, month, monthStart };
		}
		month += 1;
		if (month > 12) {
			month = 1;
			year += 1;
		}
	}
	return {
		year: from.year,
		month: from.month,
		monthStart: toIso(from.year, from.month, 1),
	};
}

export function comparePeopleByName(
	a: { displayName: string; date: string },
	b: { displayName: string; date: string },
) {
	return (
		a.displayName.localeCompare(b.displayName) || a.date.localeCompare(b.date)
	);
}

export function employeeListText(
	people: Array<{
		displayName: string;
		date: string;
		years: number | null;
		officeName?: string | null;
		homeAddress?: string | null;
		jobTitle?: string | null;
		milestoneType?: MilestoneType;
	}>,
	formatDate: (iso: string) => string,
) {
	return [...people]
		.sort(comparePeopleByName)
		.map((person) => {
			const kind =
				person.milestoneType === "hire"
					? "hired"
					: (person.milestoneType ?? "anniversary");
			const years =
				kind === "anniversary" && person.years != null
					? ` (${person.years} year${person.years === 1 ? "" : "s"})`
					: "";
			if (kind === "hired") {
				const title = person.jobTitle?.trim() ?? "";
				const office = person.officeName?.trim() ?? "";
				const address = person.homeAddress?.trim() ?? "";
				return `• ${person.displayName} — hired ${formatDate(person.date)} · ${title} · ${office} · ${address}`;
			}
			const office = person.officeName ? ` · ${person.officeName}` : "";
			const date =
				kind === "birthday"
					? formatMonthDay(person.date)
					: formatDate(person.date);
			return `• ${person.displayName} — ${kind} ${date}${years}${office}`;
		})
		.join("\n");
}

export function ceoYearMarks(
	employees: EmployeeRow[],
	yearMarks: number[],
	formatDate: (iso: string) => string,
	leadDays = 14,
	fromIso = todayIso(),
): CeoYearMarkValues {
	const marks = new Set(yearMarks);
	const target = nextCeoMonth(leadDays, fromIso);
	const people: CeoYearMark[] = [];
	for (const employee of employees) {
		const parsed = parseIso(employee.seniorityDate);
		if (!parsed || parsed.year === 0 || parsed.month !== target.month) continue;
		const anniversaryOn = toIso(
			target.year,
			parsed.month,
			clampDay(target.year, parsed.month, parsed.day),
		);
		const years = yearsOn(employee.seniorityDate, anniversaryOn);
		if (years == null || !marks.has(years)) continue;
		people.push({
			displayName: employee.displayName,
			date: anniversaryOn,
			years,
			officeName: employee.officeName,
			homeAddress: employee.homeAddress,
		});
	}
	people.sort(comparePeopleByName);
	const first = people[0];
	return {
		month: monthLabel(target.year, target.month),
		count: people.length,
		employeeList: people.length
			? employeeListText(
					people.map((person) => ({
						...person,
						officeName: person.homeAddress,
					})),
					formatDate,
				)
			: "(No milestones in this month.)",
		employeeName: first?.displayName ?? "",
		firstName: first ? firstName(first.displayName) : "",
		date: first ? formatDate(first.date) : "",
		years: first?.years ?? "",
		office: first?.officeName ?? "",
	};
}

export type LocationPreviewValues = {
	state: string;
	month: string;
	count: number;
	employeeList: string;
	rows: LocationCsvRow[];
};

export type BllPreviewValues = {
	leaderName: string;
	month: string;
	count: number;
	employeeList: string;
};

export type ManagerPreviewValues = {
	managerName: string;
	month: string;
	count: number;
	employeeList: string;
};

function monthMarksForPeople(
	peopleSource: EmployeeRow[],
	milestoneType: MilestoneType,
	formatDate: (iso: string) => string,
	leadDays = 14,
	fromIso = todayIso(),
	emptyMessage: string,
) {
	const target = nextCeoMonth(leadDays, fromIso);
	const people: Array<{
		displayName: string;
		date: string;
		years: number | null;
		officeName: string | null;
		milestoneType: MilestoneType;
	}> = [];
	for (const employee of peopleSource) {
		const source =
			milestoneType === "birthday"
				? employee.birthDate
				: employee.anniversaryDate;
		const parsed = parseIso(source);
		if (!parsed || parsed.month !== target.month) continue;
		const date = toIso(
			target.year,
			parsed.month,
			clampDay(target.year, parsed.month, parsed.day),
		);
		const years =
			milestoneType === "anniversary" ? yearsOn(source, date) : null;
		if (milestoneType === "anniversary" && years == null) continue;
		people.push({
			displayName: employee.displayName,
			date,
			years,
			officeName: employee.officeName,
			milestoneType,
		});
	}
	people.sort(comparePeopleByName);
	return {
		month: monthLabel(target.year, target.month),
		count: people.length,
		employeeList: people.length
			? employeeListText(people, formatDate)
			: emptyMessage,
	};
}

const REMOTE_LOCATION = "Remote";
const UNKNOWN_LOCATION = "Unknown";
const REMOTE_OFFICE_CODE = "REMOT";

function isRemoteOffice(employee: EmployeeRow) {
	return employee.officeCode?.trim().toUpperCase() === REMOTE_OFFICE_CODE;
}

function locationGroupLabel(employee: EmployeeRow) {
	if (isRemoteOffice(employee)) return REMOTE_LOCATION;
	if (employee.officeName || employee.officeState) {
		const state = employee.officeState?.trim().toUpperCase();
		return state
			? (stateName(state) ?? state)
			: (employee.officeName ?? UNKNOWN_LOCATION);
	}
	return UNKNOWN_LOCATION;
}

function locationOfficeLabel(employee: EmployeeRow) {
	if (isRemoteOffice(employee)) return employee.officeName ?? REMOTE_LOCATION;
	if (employee.officeName) return employee.officeName;
	return employee.officeCode;
}

function compareLocationGroups(a: string, b: string) {
	const rank = (label: string) => {
		if (label === UNKNOWN_LOCATION) return 2;
		if (label === REMOTE_LOCATION) return 1;
		return 0;
	};
	const left = rank(a);
	const right = rank(b);
	if (left !== right) return left - right;
	return a.localeCompare(b);
}

export function locationMonthMarks(
	employees: EmployeeRow[],
	milestoneType: MilestoneType,
	formatDate: (iso: string) => string,
	leadDays = 14,
	fromIso = todayIso(),
): LocationPreviewValues {
	const target = nextCeoMonth(leadDays, fromIso);
	const groups = new Map<
		string,
		Array<{
			displayName: string;
			date: string;
			years: number | null;
			officeName: string | null;
			milestoneType: MilestoneType;
		}>
	>();
	for (const employee of employees) {
		const source =
			milestoneType === "birthday"
				? employee.birthDate
				: employee.anniversaryDate;
		const parsed = parseIso(source);
		if (!parsed || parsed.month !== target.month) continue;
		const date = toIso(
			target.year,
			parsed.month,
			clampDay(target.year, parsed.month, parsed.day),
		);
		const years =
			milestoneType === "anniversary" ? yearsOn(source, date) : null;
		if (milestoneType === "anniversary" && years == null) continue;
		const group = locationGroupLabel(employee);
		const people = groups.get(group) ?? [];
		people.push({
			displayName: employee.displayName,
			date,
			years,
			officeName: locationOfficeLabel(employee),
			milestoneType,
		});
		groups.set(group, people);
	}
	const labels = [...groups.keys()].sort(compareLocationGroups);
	const csvRows: LocationCsvRow[] = [];
	const sections = labels.map((label) => {
		const people = groups.get(label) ?? [];
		const offices = new Map<string, typeof people>();
		for (const person of people) {
			const office = person.officeName?.trim() || UNKNOWN_LOCATION;
			const bucket = offices.get(office) ?? [];
			bucket.push(person);
			offices.set(office, bucket);
		}
		const officeLabels = [...offices.keys()].sort(compareLocationGroups);
		const blocks = officeLabels.map((office) => {
			const officePeople = offices.get(office) ?? [];
			officePeople.sort(comparePeopleByName);
			for (const person of officePeople) {
				csvRows.push({
					state: label,
					office,
					name: person.displayName,
					kind:
						person.milestoneType === "hire" ? "hired" : person.milestoneType,
					date:
						person.milestoneType === "birthday"
							? formatMonthDay(person.date)
							: formatDate(person.date),
					years:
						person.milestoneType === "anniversary" && person.years != null
							? String(person.years)
							: "",
				});
			}
			return `${office}\n${employeeListText(
				officePeople.map((person) => ({ ...person, officeName: null })),
				formatDate,
			)}`;
		});
		return `${label}\n${blocks.join("\n")}`;
	});
	const noun = milestoneType === "birthday" ? "birthdays" : "anniversaries";
	const count = labels.reduce(
		(total, label) => total + (groups.get(label)?.length ?? 0),
		0,
	);
	return {
		state: "all states",
		month: monthLabel(target.year, target.month),
		count,
		employeeList: sections.length
			? sections.join("\n\n")
			: `(No ${noun} this month.)`,
		rows: csvRows,
	};
}

export function ceoBlLeaderBirthdayMarks(
	leaders: EmployeeRow[],
	formatDate: (iso: string) => string,
	leadDays = 14,
	fromIso = todayIso(),
) {
	return {
		...monthMarksForPeople(
			leaders,
			"birthday",
			formatDate,
			leadDays,
			fromIso,
			"(No business line leader birthdays this month.)",
		),
	};
}

export function managerMonthMarks(
	reports: EmployeeRow[],
	manager: EmployeeRow,
	milestoneType: MilestoneType,
	formatDate: (iso: string) => string,
	leadDays = 14,
	fromIso = todayIso(),
): ManagerPreviewValues {
	const noun = milestoneType === "birthday" ? "birthdays" : "anniversaries";
	return {
		managerName: manager.displayName,
		...monthMarksForPeople(
			reports,
			milestoneType,
			formatDate,
			leadDays,
			fromIso,
			`(No ${noun} on this team this month.)`,
		),
	};
}

export function bllMonthMarks(
	org: EmployeeRow[],
	leader: EmployeeRow,
	milestoneType: MilestoneType,
	formatDate: (iso: string) => string,
	leadDays = 14,
	fromIso = todayIso(),
): BllPreviewValues {
	const noun = milestoneType === "birthday" ? "birthdays" : "anniversaries";
	return {
		leaderName: leader.displayName,
		...monthMarksForPeople(
			org,
			milestoneType,
			formatDate,
			leadDays,
			fromIso,
			`(No ${noun} in this month.)`,
		),
	};
}

function fill(
	text: string,
	values: Record<string, string | number | null | undefined>,
) {
	return text.replace(/\{\{\s*(\w+)\s*\}\}/g, (_, key: string) => {
		const value = values[key];
		if (value == null || value === "") return "";
		return String(value);
	});
}

export function fillPlaceholders(
	text: string,
	values: Record<string, string | number | null | undefined>,
) {
	return fill(text, values);
}

export function isWeekendIso(iso: string) {
	const parsed = parseIso(iso);
	if (!parsed) return false;
	const weekday = new Date(
		Date.UTC(parsed.year, parsed.month - 1, parsed.day),
	).getUTCDay();
	return weekday === 0 || weekday === 6;
}

export function weekendNoteValue(
	note: string | null | undefined,
	isoDate: string,
	values: Record<string, string | number | null | undefined>,
) {
	if (!note?.trim() || !isWeekendIso(isoDate)) return "";
	return fillPlaceholders(note, values);
}

export const SAMPLE_EMPLOYEE_DATE = "2027-01-16";

const SAMPLE_CEO_MARKS: CeoYearMark[] = [
	{
		displayName: "Alex Rivera",
		date: "2027-01-12",
		years: 5,
		officeName: "Virginia - Fairfax",
		homeAddress: "18 Courtland St Apt 4, Fairfax, VA 22030",
	},
	{
		displayName: "Jordan Lee",
		date: "2027-01-04",
		years: 1,
		officeName: "Florida - Lake Worth",
		homeAddress: "412 Maple Ave, Lake Worth, FL 33460",
	},
	{
		displayName: "Riley Chen",
		date: "2027-01-27",
		years: 15,
		officeName: "Maryland - Baltimore",
		homeAddress: "220 Light St, Baltimore, MD 21202",
	},
	{
		displayName: "Sam Ortiz",
		date: "2027-01-20",
		years: 10,
		officeName: "Ohio - Columbus",
		homeAddress: "901 High St, Columbus, OH 43215",
	},
];

export function previewPlaceholders(
	kind: TemplateKind,
	formatDate: (iso: string) => string,
	milestoneType: MilestoneType = "birthday",
) {
	if (kind === "manager_monthly" || kind === "bll_monthly") {
		return {
			managerName: "Jordan Lee",
			leaderName: "Morgan Blake",
			month: "January 2027",
			count: 2,
			employeeList:
				"• Alex Rivera — birthday January 12 · Virginia - Fairfax\n• Sam Ortiz — birthday January 20 · Ohio - Columbus",
		};
	}
	if (isLocationKind(kind)) {
		return {
			state: "all states",
			month: "January 2027",
			count: 4,
			employeeList:
				"Florida\nFlorida - Lake Worth\n• Alex Rivera — birthday January 12\n\nOhio\nOhio - Columbus\n• Sam Ortiz — birthday January 20\n\nRemote\nRemote\n• Riley Chen — birthday January 27\n\nUnknown\nCT02\n• Jordan Lee — birthday January 30",
		};
	}
	if (kind === "new_hire_weekly") {
		return {
			startDate: formatDate("2027-01-09"),
			weekOf: formatDate("2027-01-11"),
			endDate: formatDate("2027-01-15"),
			sendDate: formatDate("2027-01-15"),
			count: 2,
			employeeList:
				"• Alex Rivera — hired January 12, 2027 · Project Engineer · Virginia - Fairfax · 18 Courtland St Apt 4, Fairfax, VA 22030\n• Sam Ortiz — hired January 15, 2027 · Inspector · Ohio - Columbus · 901 High St, Columbus, OH 43215",
		};
	}
	if (kind === "ceo_bll_birthday") {
		return {
			month: "January 2027",
			count: 2,
			employeeList:
				"• Morgan Blake — birthday January 12 · Virginia - Fairfax\n• Riley Chen — birthday January 20 · Ohio - Columbus",
		};
	}
	if (kind === "ceo_anniversary") {
		const first = SAMPLE_CEO_MARKS[0];
		return {
			month: "January 2027",
			count: SAMPLE_CEO_MARKS.length,
			employeeList: employeeListText(
				SAMPLE_CEO_MARKS.map((person) => ({
					...person,
					officeName: person.homeAddress,
				})),
				formatDate,
			),
			employeeName: first.displayName,
			firstName: firstName(first.displayName),
			date: formatDate(first.date),
			years: first.years,
			office: first.officeName ?? "",
		};
	}
	const sample = "Alex Rivera";
	const office = "Virginia - Fairfax";
	const date = formatDate(SAMPLE_EMPLOYEE_DATE);
	return {
		employeeName: sample,
		firstName: firstName(sample),
		milestoneType,
		date,
		years: 5,
		office,
		weekendNote: "",
		employeeList: `• ${sample} — anniversary ${date} (5 years) · ${office}`,
	};
}
