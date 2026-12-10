import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

const legalPages = {
  "/privacy": new URL("../privacy-policy/index.html", import.meta.url),
  "/terms": new URL("../privacy-policy/terms.html", import.meta.url),
};

function serveLegalPages(server) {
  server.middlewares.use((request, response, next) => {
    const page = legalPages[request.url.split("?")[0]];
    if (!page || !["GET", "HEAD"].includes(request.method)) return next();
    response.setHeader("Content-Type", "text/html; charset=utf-8");
    response.end(request.method === "HEAD" ? undefined : readFileSync(page));
  });
}

export default defineConfig({
  plugins: [{
    name: "mailpilot-legal-pages",
    configureServer: serveLegalPages,
    configurePreviewServer: serveLegalPages,
    generateBundle() {
      for (const [path, file] of Object.entries(legalPages)) {
        this.addWatchFile(fileURLToPath(file));
        this.emitFile({ type: "asset", fileName: path.slice(1) + ".html", source: readFileSync(file) });
      }
    },
  }],
});
