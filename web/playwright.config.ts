import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "e2e",
  reporter: "list",
  use: { baseURL: process.env.BASE_URL ?? "http://localhost:3080" },
});
