import { tmpdir } from "node:os";
import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: ".",
  testMatch: "*.pw.ts",
  // The images of a state that doesn't match
  outputDir: `${tmpdir()}/calmlens-visual/results`,
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  reporter: process.env.CI ? "github" : "line",
  use: { ...devices["Desktop Chrome"], locale: "en-US", timezoneId: "UTC" },
  projects: [
    {
      name: "chromium",
      // Full software rasterization keeps rounded edges the same from one capture to the next
      use: { launchOptions: { args: ["--disable-partial-raster", "--disable-gpu"] } },
    },
  ],
});
