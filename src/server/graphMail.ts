import {
	ClientSecretCredential,
	ManagedIdentityCredential,
	type TokenCredential,
} from "@azure/identity";

export type OutboundEmail = {
	Subject: string;
	Body: string;
	Recipients: string[];
	CcRecipients: string[];
};

const GRAPH_SCOPE = "https://graph.microsoft.com/.default";

function inAzure() {
	return Boolean(
		process.env.WEBSITE_INSTANCE_ID ||
			process.env.IDENTITY_ENDPOINT ||
			process.env.MSI_ENDPOINT,
	);
}

function senderUpn() {
	const upn = process.env.GRAPH_SENDER_UPN?.trim();
	if (!upn) {
		throw new Error(
			"GRAPH_SENDER_UPN is not set. Add the mailbox Microsoft Graph sends as before sending.",
		);
	}
	return upn;
}

function graphCredential(): TokenCredential {
	if (inAzure()) {
		return new ManagedIdentityCredential({
			clientId: process.env.AZURE_CLIENT_ID,
		});
	}
	const tenantId = process.env.AZURE_TENANT_ID?.trim();
	const clientId = process.env.GRAPH_APP_CLIENT_ID?.trim();
	const secret = process.env.GRAPH_APP_CLIENT_SECRET?.trim();
	if (!tenantId || !clientId || !secret) {
		throw new Error(
			"Local Graph send needs AZURE_TENANT_ID, GRAPH_APP_CLIENT_ID, and GRAPH_APP_CLIENT_SECRET on an Entra app registration with application Mail.Send. Stay signed in as yourself for SQL. Do not sign in as GRAPH_SENDER_UPN.",
		);
	}
	return new ClientSecretCredential(tenantId, clientId, secret);
}

function graphRecipient(address: string) {
	return { emailAddress: { address } };
}

function graphError(status: number, body: string) {
	try {
		const parsed = JSON.parse(body) as { error?: { message?: string } };
		const message = parsed.error?.message?.trim();
		if (message) {
			if (status === 403) {
				return `Microsoft Graph rejected the send (403): this app cannot send as GRAPH_SENDER_UPN. Confirm application Mail.Send is granted with admin consent, and that GRAPH_SENDER_UPN is a real mailbox.`;
			}
			return `Microsoft Graph rejected the send (${status}): ${message}`;
		}
	} catch {
		/* body was not JSON */
	}
	return `Microsoft Graph rejected the send (${status})`;
}

export async function publishEmail(message: OutboundEmail) {
	const sender = senderUpn();
	const token = await graphCredential().getToken(GRAPH_SCOPE);
	if (!token?.token) throw new Error("No Microsoft Graph access token");
	const response = await fetch(
		`https://graph.microsoft.com/v1.0/users/${encodeURIComponent(sender)}/sendMail`,
		{
			method: "POST",
			headers: {
				Authorization: `Bearer ${token.token}`,
				"Content-Type": "application/json",
			},
			body: JSON.stringify({
				message: {
					subject: message.Subject,
					body: { contentType: "HTML", content: message.Body },
					toRecipients: message.Recipients.map(graphRecipient),
					ccRecipients: message.CcRecipients.map(graphRecipient),
				},
				saveToSentItems: false,
			}),
		},
	);
	if (response.ok) return;
	const detail = await response.text().catch(() => "");
	throw new Error(graphError(response.status, detail));
}
