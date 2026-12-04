import type { EmployeeRow } from "#/lib/types";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const ROLE_CC = [
	{
		token: "{{managerEmail}}",
		label: "Manager",
		meaning: "The employee's manager work email from ADP",
	},
	{
		token: "{{supervisorEmail}}",
		label: "Supervisor",
		meaning: "The manager's manager work email",
	},
	{
		token: "{{businessLineLeaderEmail}}",
		label: "Business Line Leader",
		meaning: "The next leader up from the supervisor",
	},
	{
		token: "{{ceoEmail}}",
		label: "CEO",
		meaning: "The CEO work email (kbergman@primeeng.com, or PRIME_CEO_EMAIL)",
	},
] as const;

export const ROLE_CC_TOKENS = new Set<string>(
	ROLE_CC.map((item) => item.token),
);

export function isEmailAddress(value: string) {
	return EMAIL.test(value);
}

export function isNotifyPart(value: string) {
	return ROLE_CC_TOKENS.has(value) || EMAIL.test(value);
}

export function parseNotifyList(text: string) {
	const parts = text
		.split(/[\s,;]+/)
		.map((part) => part.trim())
		.filter(Boolean);
	const invalid = parts.filter((part) => !isNotifyPart(part));
	const emails: string[] = [];
	const seen = new Set<string>();
	for (const part of parts) {
		if (!isNotifyPart(part)) continue;
		const key = part.toLowerCase();
		if (seen.has(key)) continue;
		seen.add(key);
		emails.push(part);
	}
	return { emails, invalid };
}

export function formatNotifyList(emails: string[]) {
	return emails.join("\n");
}

function personByOid(employees: EmployeeRow[], oid: string | null) {
	if (!oid) return null;
	return employees.find((employee) => employee.associateOID === oid) ?? null;
}

function uniqueEmails(values: Array<string | null | undefined>) {
	const emails: string[] = [];
	const seen = new Set<string>();
	for (const value of values) {
		if (!value || !EMAIL.test(value)) continue;
		const key = value.toLowerCase();
		if (seen.has(key)) continue;
		seen.add(key);
		emails.push(value);
	}
	return emails;
}

export const DEFAULT_CEO_EMAIL = "kbergman@primeeng.com";
export const DEFAULT_LOCATION_EMAIL = "jen.allenjohns@primeeng.com";
export const DEFAULT_LOCATION_RECIPIENT = "Jennifer Marie Allen-Johns";

export function resolveCeoEmails(
	employees: EmployeeRow[],
	envValue?: string | null,
) {
	const fromEnv = parseNotifyList(envValue ?? "").emails.filter(isEmailAddress);
	if (fromEnv.length) return fromEnv;
	const fromAdp = employees.find(
		(employee) => employee.email?.toLowerCase() === DEFAULT_CEO_EMAIL,
	);
	return [fromAdp?.email ?? DEFAULT_CEO_EMAIL];
}

export function expandRoleRecipients(
	recipients: string[],
	person: EmployeeRow | null,
	employees: EmployeeRow[],
	ceoEmails: string[],
) {
	const manager = person ? personByOid(employees, person.managerOID) : null;
	const supervisor = manager
		? personByOid(employees, manager.managerOID)
		: null;
	const leader = supervisor
		? personByOid(employees, supervisor.managerOID)
		: null;
	const resolved: string[] = [];
	for (const item of recipients) {
		if (item === "{{managerEmail}}") {
			resolved.push(person?.managerEmail ?? manager?.email ?? "");
		} else if (item === "{{supervisorEmail}}") {
			resolved.push(manager?.managerEmail ?? supervisor?.email ?? "");
		} else if (item === "{{businessLineLeaderEmail}}") {
			resolved.push(supervisor?.managerEmail ?? leader?.email ?? "");
		} else if (item === "{{ceoEmail}}") {
			resolved.push(...ceoEmails);
		} else {
			resolved.push(item);
		}
	}
	return uniqueEmails(resolved);
}
