type Queryable = {
	request: () => {
		query: (statement: string) => Promise<{
			recordset?: Array<Record<string, unknown>>;
		}>;
	};
};

export type OfficeMatch = {
	officeName: string | null;
	state: string | null;
};

function text(value: unknown) {
	const next = String(value ?? "").trim();
	return next || null;
}

export async function officeByCode(pool: Queryable) {
	const result = await pool.request().query(`
		SELECT
			NULLIF(LTRIM(RTRIM([Code])), N'') AS code,
			NULLIF(LTRIM(RTRIM([ADP CODE])), N'') AS adpCode,
			NULLIF(LTRIM(RTRIM([Office Name])), N'') AS officeName,
			NULLIF(LTRIM(RTRIM([State])), N'') AS state
		FROM [OF].[OfficeMETA]
	`);
	const rows = (result.recordset ?? []).map((row) => ({
		code: text(row.code)?.toUpperCase() ?? null,
		adpCode: text(row.adpCode)?.toUpperCase() ?? null,
		office: {
			officeName: text(row.officeName),
			state: text(row.state)?.toUpperCase() ?? null,
		} satisfies OfficeMatch,
	}));
	const byCode = new Map<string, OfficeMatch>();
	for (const row of rows) {
		if (row.adpCode) byCode.set(row.adpCode, row.office);
	}
	for (const row of rows) {
		if (row.code) byCode.set(row.code, row.office);
	}
	return byCode;
}
