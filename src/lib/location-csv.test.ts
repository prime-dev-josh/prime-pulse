import { describe, expect, it } from "vitest";
import {
	csvFileName,
	csvTable,
	type LocationCsvRow,
	locationCsvAttachment,
	locationTableCsv,
} from "#/lib/location-csv";

const birthdayRows: LocationCsvRow[] = [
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
		name: 'Sam "Ortiz"',
		kind: "birthday",
		date: "Jan 20",
		years: "",
	},
];

describe("csvTable", () => {
	it("quotes cells that contain commas, quotes, or line breaks", () => {
		const csv = csvTable(
			[{ name: 'Lee, "Pat"', note: "line\nbreak" }],
			[
				{ header: "Name", value: (row) => row.name },
				{ header: "Note", value: (row) => row.note },
			],
		);
		expect(csv).toBe('\uFEFFName,Note\r\n"Lee, ""Pat""","line\nbreak"\r\n');
	});
});

describe("locationTableCsv", () => {
	it("builds birthday columns from typed rows", () => {
		const csv = locationTableCsv(birthdayRows);
		expect(csv).toContain("State,Office,Teammate,Date");
		expect(csv).toContain("Florida,Florida - Lake Worth,Alex Rivera,Jan 12");
		expect(csv).toContain('Ohio,Ohio - Columbus,"Sam ""Ortiz""",Jan 20');
		expect(csv).not.toContain("Milestone");
		expect(csv).not.toContain("Years");
	});

	it("adds Years when anniversary rows include a year count", () => {
		const csv = locationTableCsv([
			{
				state: "Virginia",
				office: "Virginia - Fairfax",
				name: "Jordan Lee",
				kind: "anniversary",
				date: "Mar 4, 2027",
				years: "5",
			},
		]);
		expect(csv).toContain("State,Office,Teammate,Date,Years");
		expect(csv).toContain(
			'Virginia,Virginia - Fairfax,Jordan Lee,"Mar 4, 2027",5',
		);
	});

	it("adds Milestone when more than one kind is present", () => {
		const first = birthdayRows[0];
		if (!first) throw new Error("Expected a birthday row");
		const csv = locationTableCsv([
			first,
			{
				state: "Ohio",
				office: "Ohio - Columbus",
				name: "Riley Chen",
				kind: "anniversary",
				date: "Jan 20",
				years: "10",
			},
		]);
		expect(csv).toContain("State,Office,Teammate,Milestone,Date,Years");
		expect(csv).toContain("Birthday");
		expect(csv).toContain("Anniversary");
	});
});

describe("locationCsvAttachment", () => {
	it("names the file from the template kind and month", () => {
		expect(csvFileName("location_monthly", "January 2027")).toBe(
			"location-monthly-january-2027.csv",
		);
		const attachment = locationCsvAttachment(
			birthdayRows,
			"location_monthly",
			"January 2027",
		);
		expect(attachment?.Name).toBe("location-monthly-january-2027.csv");
		expect(attachment?.ContentType).toBe("text/csv");
		const decoded = Buffer.from(
			attachment?.ContentBytes ?? "",
			"base64",
		).toString("utf8");
		expect(decoded).toContain("Alex Rivera");
	});

	it("returns null when the template kind does not attach a CSV", () => {
		expect(
			locationCsvAttachment(birthdayRows, "manager_monthly", "January 2027"),
		).toBeNull();
	});
});
