import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { newsServer, PORT } from "./server/plugin";

export default defineConfig({
  plugins: [react(), newsServer()],
  // The SDK is linked from ../../javascript, which has its own React for its build.
  resolve: { dedupe: ["react", "react-dom"] },
  // Article pages are client-side routes, served index.html like the home page.
  appType: "spa",
  server: { port: PORT, strictPort: true },
  preview: { port: PORT, strictPort: true },
  build: { target: "es2022" },
});
