import { describe, expect, it } from "vitest";
import { formatDate } from "#/lib/dates";
import { locationMonthMarks } from "#/lib/schedule";
import type { EmployeeRow } from "#/lib/types";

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
		officeCode: "FL01",
		officeName: "Florida - Lake Worth",
		officeState: "FL",
		homeAddress: null,
		jobTitle: null,
		...partial,
	};
}

describe("locationMonthMarks", () => {
	it("returns typed CSV rows in the same state and office order as the email list", () => {
		const marks = locationMonthMarks(
			[
				employee({
					associateOID: "sam",
					displayName: "Sam Ortiz",
					birthDate: "1988-01-20",
					officeCode: "OH01",
					officeName: "Ohio - Columbus",
					officeState: "OH",
				}),
				employee({
					associateOID: "alex",
					displayName: "Alex Rivera",
					birthDate: "1990-01-12",
				}),
			],
			"birthday",
			formatDate,
			14,
			"2026-12-10",
		);
		expect(marks.month).toBe("January 2027");
		expect(marks.count).toBe(2);
		expect(marks.rows).toEqual([
			{
				state: "Florida",
				office: "Florida - Lake Worth",
				name: "Alex Rivera",
				kind: "birthday",
				date: "Jan 12",
				years: "",
			},
			{
				state: "Ohio",
				office: "Ohio - Columbus",
				name: "Sam Ortiz",
				kind: "birthday",
				date: "Jan 20",
				years: "",
			},
		]);
		expect(marks.employeeList).toContain("Florida");
		expect(marks.employeeList).toContain("Alex Rivera");
	});
});
