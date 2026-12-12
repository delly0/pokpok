import react from "@vitejs/plugin-react";
import { nitro } from "nitro/vite";
import { defineConfig } from "vite";
import { workflow } from "workflow/vite";

// React app + a Nitro server. Everything under /api is one Hono app (server/app.ts).
// workflow() compiles the "use workflow" / "use step" functions in workflows/.
export default defineConfig({
  plugins: [react(), nitro(), workflow()],
  nitro: {
    serverDir: "./server",
    routes: { "/api/**": "./server/app.ts" },
  },
});
