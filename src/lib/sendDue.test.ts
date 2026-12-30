import { describe, expect, it } from "vitest";
import { buildDueMessages } from "#/lib/sendDue";
import type { EmailTemplate, EmployeeRow } from "#/lib/types";

const employee: EmployeeRow = {
	associateOID: "alex",
	displayName: "Alex Rivera",
	email: "alex.rivera@primeeng.com",
	anniversaryDate: null,
	anniversarySource: null,
	hireDate: null,
	seniorityDate: null,
	birthDate: "1990-02-12",
	managerOID: null,
	managerName: null,
	managerEmail: null,
	officeCode: "FL01",
	officeName: "Florida - Lake Worth",
	officeState: "FL",
	homeAddress: null,
	jobTitle: null,
};

const template: EmailTemplate = {
	id: 6,
	name: "Location Monthly Birthday Digest",
	kind: "location_monthly",
	milestoneTypes: "birthday",
	daysBeforeMonthStart: 7,
	sendWeekday: 5,
	anniversaryYears: [],
	toEmails: ["hr@primeeng.com"],
	ccEmails: [],
	sendAt: "09:00",
	sendUntil: "11:00",
	emailSubject: "Upcoming Birthdays in {{month}}",
	emailBody: "Hi,\n\n{{employeeList}}",
	weekendNote: "",
	emailMedia: [],
	enabled: true,
	createdAt: "2026-01-01T00:00:00.000Z",
	updatedAt: "2026-01-01T00:00:00.000Z",
};

describe("buildDueMessages location CSV", () => {
	it("attaches a CSV built from typed location rows", () => {
		const plan = buildDueMessages({
			templates: [template],
			employees: [employee],
			sent: new Set(),
			now: new Date("2027-01-25T15:00:00.000Z"),
		});
		expect(plan.messages).toHaveLength(1);
		const attachment = plan.messages[0]?.email.Attachments?.[0];
		expect(attachment?.Name).toBe("location-monthly-february-2027.csv");
		const csv = Buffer.from(attachment?.ContentBytes ?? "", "base64").toString(
			"utf8",
		);
		expect(csv).toContain("State,Office,Teammate,Date");
		expect(csv).toContain("Florida,Florida - Lake Worth,Alex Rivera,Feb 12");
		expect(csv).not.toContain("birthday February");
	});
});
