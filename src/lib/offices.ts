import officesFile from "#/data/offices.json";

export type Office = {
	officeName: string;
	hours: string;
	officeManager: string | null;
	latitude: number | null;
	longitude: number | null;
	state: string;
	adpCode: string | null;
};

export const OFFICES: Office[] = officesFile.offices;

const byAdpCode = new Map(
	OFFICES.flatMap((office) =>
		office.adpCode ? ([[office.adpCode.toUpperCase(), office]] as const) : [],
	),
);

export function officeForAdpCode(code: string | null | undefined) {
	const key = code?.trim().toUpperCase();
	if (!key) return null;
	return byAdpCode.get(key) ?? null;
}

export function officeNameForAdpCode(code: string | null | undefined) {
	return officeForAdpCode(code)?.officeName ?? null;
}
