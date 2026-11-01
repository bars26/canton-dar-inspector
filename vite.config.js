import { defineConfig } from "vite";
import { readFileSync } from "node:fs";

// Serve `vite preview` with the same security headers as production (vercel.json).
const prodHeaders = Object.fromEntries(
  JSON.parse(readFileSync(new URL("./vercel.json", import.meta.url), "utf8")).headers[0].headers.map((h) => [h.key, h.value]),
);

export default defineConfig({
  server: { port: 5181, strictPort: true },
  preview: { port: 4181, strictPort: true, headers: prodHeaders },
  build: { target: "es2022" },
});
