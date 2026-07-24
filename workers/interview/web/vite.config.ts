import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// dev: vite(5173) → wrangler dev(8787)로 /api 프록시.
// localhost는 same-site라 SameSite=Strict 쿠키가 포트가 달라도 전송된다.
export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      "/api": { target: "http://localhost:8787", changeOrigin: false },
    },
  },
  build: { outDir: "dist" },
});
