import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// Builds the single-page app into dist/client, which the Worker serves as
// static assets after its session check (see wrangler.jsonc).
// The day the app was built (Africa/Johannesburg), shown beside the title as
// the last update.
const buildDate = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Johannesburg" }).format(new Date());

export default defineConfig({
  plugins: [react()],
  define: { __BUILD_DATE__: JSON.stringify(buildDate) },
  publicDir: "static",
  build: {
    outDir: "dist/client",
    emptyOutDir: true,
    sourcemap: false,
  },
});
