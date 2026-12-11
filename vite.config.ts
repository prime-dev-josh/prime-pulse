import tailwindcss from "@tailwindcss/vite";
import { devtools } from "@tanstack/devtools-vite";

import { tanstackStart } from "@tanstack/react-start/plugin/vite";

import viteReact from "@vitejs/plugin-react";
import { nitro } from "nitro/vite";
import { defineConfig, type Plugin } from "vite";

function rewriteTrackingGif(): Plugin {
	const rewrite = (
		req: { url?: string },
		_res: unknown,
		next: () => void,
	) => {
		const url = req.url ?? "";
		const path = url.split("?")[0] ?? "";
		if (path.startsWith("/t/o/") && path.endsWith(".gif")) {
			const query = url.includes("?") ? url.slice(url.indexOf("?")) : "";
			req.url = `${path.slice(0, -4)}${query}`;
		}
		next();
	};
	return {
		name: "tracking-open-gif",
		configureServer(server) {
			server.middlewares.use(rewrite);
		},
		configurePreviewServer(server) {
			server.middlewares.use(rewrite);
		},
	};
}

const config = defineConfig({
	resolve: {
		tsconfigPaths: true,
		dedupe: ["react", "react-dom"],
	},
	ssr: {
		external: [
			"mssql",
			"tedious",
			"@azure/identity",
			"@azure/service-bus",
			"@react-pdf/renderer",
		],
	},
	optimizeDeps: {
		include: [
			"react",
			"react-dom",
			"react/jsx-runtime",
			"@react-pdf/renderer",
			"base64-js",
		],
	},
	plugins: [
		rewriteTrackingGif(),
		devtools(),
		nitro({
			rollupConfig: {
				external: [
					/^@sentry\//,
					"mssql",
					"tedious",
					"@azure/identity",
					"@azure/service-bus",
				],
			},
		}),
		tailwindcss(),
		tanstackStart(),
		viteReact(),
	],
});

export default config;
