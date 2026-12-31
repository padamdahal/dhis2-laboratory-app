import { fileURLToPath, URL } from "node:url";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

const eventsPolyfillPath = fileURLToPath(new URL("./src/polyfills/events.ts", import.meta.url));

export default defineConfig(({ command, mode }) => {
  const isProd = command === "build" || mode === "production";
  return {
    base: "./",
    plugins: [react(), tailwindcss()],
    resolve: {
      alias: {
        events: eventsPolyfillPath,
      },
    },
    define: {
      // Required by @dhis2/app-adapter and @dhis2/pwa in Vite browser builds
      "process.env.NODE_ENV": JSON.stringify(isProd ? "production" : "development"),
      "process.env.PUBLIC_URL": JSON.stringify(""),
      "process.env.REACT_APP_DHIS2_BASE_URL": JSON.stringify(
        process.env.REACT_APP_DHIS2_BASE_URL || process.env.VITE_DHIS2_BASE_URL || ""
      ),
      "process.env.REACT_APP_DHIS2_APP_PWA_ENABLED": JSON.stringify("false"),
      "process.env.REACT_APP_DHIS2_APP_NAME": JSON.stringify("Laboratory"),
    },
    server: {
      host: "0.0.0.0",
      port: 3000,
      hmr: false,
    },
    build: {
      outDir: "dist",
      sourcemap: false,
      rollupOptions: {
        input: {
          main: fileURLToPath(new URL("./index.html", import.meta.url)),
          order: fileURLToPath(new URL("./order.html", import.meta.url)),
        },
      },
    },
  };
});
