const STATE_NAME: Record<string, string> = {
	CT: "Connecticut",
	FL: "Florida",
	GA: "Georgia",
	IN: "Indiana",
	KY: "Kentucky",
	MD: "Maryland",
	NY: "New York",
	NC: "North Carolina",
	OH: "Ohio",
	PA: "Pennsylvania",
	SC: "South Carolina",
	TN: "Tennessee",
	VA: "Virginia",
};

export function stateName(code: string | null | undefined) {
	const key = code?.trim().toUpperCase();
	if (!key) return null;
	return STATE_NAME[key] ?? key;
}
