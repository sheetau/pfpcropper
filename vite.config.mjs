import { readFile } from "node:fs/promises";
import { defineConfig } from "vite";
import { devHandoff } from "./scripts/dev-handoff.mjs";

// Only the compiled renderer is served. Keep Vite's filesystem boundary intact.
const engine = new URL("../color-assets/dist/colors.wasm", import.meta.url);

export default defineConfig({
  plugins: [devHandoff, {
    name: "local-color-engine",
    configureServer(server) {
      server.middlewares.use("/cropper/colors.wasm", async (_req, res, next) => {
        try {
          const bytes = await readFile(engine);
          res.setHeader("Content-Type", "application/wasm");
          res.end(bytes);
        } catch (error) {
          if (error.code !== "ENOENT") return next(error);
          res.writeHead(404).end();
        }
      });
    },
  }],
});
