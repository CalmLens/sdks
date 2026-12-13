import { svelte } from "@sveltejs/vite-plugin-svelte";
import react from "@vitejs/plugin-react";
import vue from "@vitejs/plugin-vue";
import { defineConfig } from "vite";
import { playgroundServer } from "./server/playground-server";

export default defineConfig({
  plugins: [
    react(),
    vue(),
    svelte(),
    playgroundServer(),
    process.env.PLAYWRIGHT_TEST === "1" && {
      name: "hydration-fixtures",
      configureServer(server) {
        server.middlewares.use("/hydration", async (req, res, next) => {
          try {
            const url = new URL(req.url!, "http://localhost");
            const { html } = await server.ssrLoadModule("/e2e/hydration/server.ts");
            res.setHeader("Content-Type", "text/html");
            res.end(await html(url.searchParams.get("framework"), url.searchParams.has("fresh")));
          } catch (error) {
            next(error);
          }
        });
      },
    },
  ],
  // The SDK is linked from ../../javascript, which has its own copies of these for its build.
  resolve: { dedupe: ["react", "react-dom", "vue", "svelte"] },
  // The SDK's Svelte components ship as source, so Vite compiles them instead of pre-bundling.
  optimizeDeps: {
    exclude: ["calmlens"],
    entries:
      process.env.PLAYWRIGHT_TEST === "1"
        ? ["index.html", "e2e/hydration/client.ts", "e2e/hydration/bindings.ts"]
        : undefined,
    include:
      process.env.PLAYWRIGHT_TEST === "1"
        ? [
            "react-dom/client",
            "vue",
            "svelte",
            "react/jsx-runtime",
            "react",
            "react/jsx-dev-runtime",
            "pdfjs-dist",
            "pdfjs-dist/build/pdf.worker.min.mjs",
          ]
        : [],
  },

  server: { hmr: process.env.PLAYWRIGHT_TEST === "1" ? false : undefined },
  build: { target: "es2022" },
  esbuild: { target: "es2022" },
});
