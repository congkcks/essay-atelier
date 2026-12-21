import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import tsconfigPaths from "vite-tsconfig-paths";
import { tanstackRouter } from "@tanstack/router-plugin/vite";

let socialOrigin: string | undefined;

export default defineConfig({
  plugins: [
    tanstackRouter({
      target: "react",
      autoCodeSplitting: true,
      routesDirectory: "./src/routes",
      generatedRouteTree: "./src/routeTree.gen.ts",
    }),
    {
      name: "easywrite-social-metadata",
      apply: "build",
      configResolved(config) {
        const publicUrl = config.env.VITE_PUBLIC_SITE_URL || process.env.RENDER_EXTERNAL_URL;
        socialOrigin = publicUrl ? new URL(publicUrl).origin : undefined;
      },
      transformIndexHtml(html) {
        if (!socialOrigin) return html;
        return {
          html: html.replaceAll(
            'content="/easywrite-social.png"',
            `content="${socialOrigin}/easywrite-social.png"`,
          ),
          tags: [{ tag: "meta", attrs: { property: "og:url", content: `${socialOrigin}/` } }],
        };
      },
    },
    react(),
    tailwindcss(),
    tsconfigPaths(),
  ],
  build: {
    outDir: "dist/client",
    emptyOutDir: true,
    sourcemap: false,
  },
  optimizeDeps: {
    include: ["recharts", "@radix-ui/react-tabs", "react-resizable-panels", "lucide-react"],
  },
  server: {
    fs: { deny: [".env", ".env.*", "*.{crt,pem}", "**/.git/**", "**/client_secret_*.json"] },
    port: 5173,
    proxy: {
      "/api": {
        target: "http://localhost:3000",
        changeOrigin: true,
      },
      "/dataset-assets": {
        target: "http://localhost:3000",
        changeOrigin: true,
      },
    },
  },
});
