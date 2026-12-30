import { describe, expect, it } from "vitest";
import type { EmailTemplate, EmployeeRow } from "#/lib/types";
import { upcomingSends } from "#/lib/upcoming";

function employee(
	partial: Pick<EmployeeRow, "associateOID" | "displayName"> &
		Partial<EmployeeRow>,
): EmployeeRow {
	return {
		email: `${partial.associateOID}@primeeng.com`,
		anniversaryDate: null,
		anniversarySource: null,
		hireDate: null,
		seniorityDate: null,
		birthDate: null,
		managerOID: null,
		managerName: null,
		managerEmail: null,
		officeCode: "VA01",
		officeName: "Virginia - Fairfax",
		officeState: "VA",
		homeAddress: null,
		jobTitle: null,
		...partial,
	};
}

function template(
	partial: Pick<EmailTemplate, "id" | "kind" | "milestoneTypes"> &
		Partial<EmailTemplate>,
): EmailTemplate {
	return {
		name: partial.kind,
		daysBeforeMonthStart: 7,
		sendWeekday: 5,
		anniversaryYears: [],
		toEmails: ["hr@primeeng.com"],
		ccEmails: [],
		sendAt: "09:00",
		sendUntil: "11:00",
		emailSubject: "{{month}}",
		emailBody: "{{employeeList}}",
		weekendNote: "",
		emailMedia: [],
		enabled: true,
		createdAt: "2026-01-01T00:00:00.000Z",
		updatedAt: "2026-01-01T00:00:00.000Z",
		...partial,
	};
}

const employees = [
	employee({
		associateOID: "feb",
		displayName: "February Person",
		birthDate: "1990-02-12",
	}),
	employee({
		associateOID: "mar",
		displayName: "March Person",
		birthDate: "1991-03-08",
	}),
	employee({
		associateOID: "apr",
		displayName: "April Person",
		birthDate: "1992-04-19",
	}),
	employee({
		associateOID: "may",
		displayName: "May Person",
		birthDate: "1993-05-02",
	}),
];

describe("upcomingSends 3-month forecast", () => {
	it("includes every location digest whose send day falls in the next 3 months", () => {
		const sends = upcomingSends(
			[
				template({
					id: 6,
					kind: "location_monthly",
					milestoneTypes: "birthday",
				}),
			],
			employees,
			"2026-12-29",
		);
		expect(sends.map((send) => send.sendDate)).toEqual([
			"2027-01-25",
			"2027-02-22",
			"2027-03-25",
		]);
		expect(sends.map((send) => send.cohortMonth)).toEqual([
			"February 2027",
			"March 2027",
			"April 2027",
		]);
		expect(sends.some((send) => send.cohortMonth === "May 2027")).toBe(false);
		expect(sends.some((send) => send.cohortMonth === "January 2027")).toBe(
			false,
		);
	});

	it("includes manager digests for each month in the same window", () => {
		const manager = employee({
			associateOID: "mgr",
			displayName: "Morgan Manager",
			email: "morgan@primeeng.com",
		});
		const reports = employees.map((person) => ({
			...person,
			managerOID: manager.associateOID,
			managerName: manager.displayName,
			managerEmail: manager.email,
		}));
		const sends = upcomingSends(
			[
				template({
					id: 2,
					kind: "manager_monthly",
					milestoneTypes: "birthday",
				}),
			],
			[manager, ...reports],
			"2026-12-29",
		);
		expect(sends.map((send) => send.sendDate)).toEqual([
			"2027-01-25",
			"2027-02-22",
			"2027-03-25",
		]);
		expect(sends.every((send) => send.recipientName === "Morgan Manager")).toBe(
			true,
		);
	});
});
