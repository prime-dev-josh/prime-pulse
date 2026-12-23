import { ServiceBusClient } from "@azure/service-bus";

export type ServiceBusAttachment = {
	Name: string;
	ContentType: string;
	ContentBytes: string;
};

export type ServiceBusEmail = {
	Subject: string;
	Body: string;
	Recipients: string[];
	CcRecipients: string[];
	Attachments?: ServiceBusAttachment[];
};

function envValue(name: string, viteName: string) {
	return process.env[name]?.trim() || process.env[viteName]?.trim() || "";
}

export async function publishEmail(message: ServiceBusEmail) {
	const connection = envValue(
		"SERVICE_BUS_CONNECTION_STRING",
		"VITE_SERVICE_BUS_CONNECTION_STRING",
	);
	if (!connection) {
		throw new Error(
			"SERVICE_BUS_CONNECTION_STRING is not set. Add the primeit-servicebus connection string before sending.",
		);
	}
	const queue = envValue(
		"SERVICE_BUS_EMAIL_QUEUE",
		"VITE_SERVICE_BUS_EMAIL_QUEUE",
	);
	if (!queue) {
		throw new Error(
			"SERVICE_BUS_EMAIL_QUEUE is not set. Use email-noreply-queue-staging to store JSON without mailing, or email-noreply-queue to send.",
		);
	}
	const client = new ServiceBusClient(connection);
	try {
		const sender = client.createSender(queue);
		try {
			// Pass the object. The SDK JSON-encodes it; stringify() double-encodes
			// and the isolated worker cannot bind the payload to EmailMessage.
			await sender.sendMessages({
				body: message,
				contentType: "application/json",
			});
		} finally {
			await sender.close();
		}
	} finally {
		await client.close();
	}
}
