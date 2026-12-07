export type ServiceBusEmail = {
	Subject: string;
	Body: string;
	Recipients: string[];
	CcRecipients: string[];
};

export async function publishEmail(message: ServiceBusEmail) {
	const connection = process.env.VITE_SERVICE_BUS_CONNECTION_STRING?.trim();
	if (!connection) {
		throw new Error(
			"SERVICE_BUS_CONNECTION_STRING is not set. Add it to the environment before sending.",
		);
	}
	const queue = process.env.VITE_SERVICE_BUS_EMAIL_QUEUE?.trim() || "EmailDispatch";
	const packageName = ["@azure", "service-bus"].join("/");
	const { ServiceBusClient } = (await import(packageName)) as {
		ServiceBusClient: new (connectionString: string) => {
			createSender: (queueName: string) => {
				sendMessages: (message: {
					body: ServiceBusEmail;
					contentType: string;
				}) => Promise<void>;
				close: () => Promise<void>;
			};
			close: () => Promise<void>;
		};
	};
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
