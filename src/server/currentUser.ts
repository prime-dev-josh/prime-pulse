import { getRequestHeader } from "@tanstack/react-start/server";
import { localCliEmail } from "#/server/azureSql";

export async function currentUserEmail() {
	const fromAuth = easyAuthEmail();
	if (fromAuth) return fromAuth;
	return localCliEmail();
}

function easyAuthEmail() {
	try {
		const name = getRequestHeader("x-ms-client-principal-name")?.trim();
		if (name?.includes("@")) return name;
		const raw = getRequestHeader("x-ms-client-principal")?.trim();
		if (!raw) return null;
		const json = JSON.parse(Buffer.from(raw, "base64").toString("utf8")) as {
			userDetails?: string;
			claims?: Array<{ typ?: string; val?: string }>;
		};
		if (json.userDetails?.includes("@")) return json.userDetails.trim();
		for (const claim of json.claims ?? []) {
			const value = String(claim.val ?? "").trim();
			const type = String(claim.typ ?? "");
			if (value.includes("@") && /email|upn|preferred_username/i.test(type)) {
				return value;
			}
		}
	} catch {
		return null;
	}
	return null;
}
