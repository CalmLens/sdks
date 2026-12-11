import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { kitchenSinkServer, PORT } from "./server/plugin";

export default defineConfig({
  plugins: [react(), kitchenSinkServer()],
  // The SDK is linked from ../../javascript, which has its own React for its build.
  resolve: { dedupe: ["react", "react-dom"] },
  // Every feature page is a client-side route, served index.html like the home page.
  appType: "spa",
  server: { port: PORT, strictPort: true },
  preview: { port: PORT, strictPort: true },
  build: { target: "es2022" },
});
