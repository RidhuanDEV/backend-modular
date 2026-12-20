import { existsSync } from "node:fs";
import { loadEnvFile } from "node:process";

if (existsSync(".env")) {
  loadEnvFile(".env");
}

// One origin for the page and the API, as in production. No CORS is needed
// and the refresh cookie stays first-party.
export default {
  "/api": { target: process.env["BACKEND_URL"] ?? "http://127.0.0.1:8080" },
};
