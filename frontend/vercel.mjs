const renderUrl = process.env.VITE_RENDER_BACKEND_URL?.trim();
const target = renderUrl ? new URL(renderUrl) : null;
if (target && (target.protocol !== "https:" || target.username || target.password ||
  target.pathname !== "/" || target.search || target.hash)) {
  throw new Error("VITE_RENDER_BACKEND_URL must be the HTTPS origin of the Render service.");
}

const proxiedRoutes = target ? [
  { source: "/api/:rest*", destination: `${target.origin}/api/:rest*` },
  { source: "/auth/:rest*", destination: `${target.origin}/auth/:rest*` },
  { source: "/socket.io", destination: `${target.origin}/socket.io/` },
] : [];

export const config = {
  framework: "vite",
  installCommand: "npm ci --include=dev",
  buildCommand: "npm run build",
  outputDirectory: "dist",
  rewrites: [
    ...proxiedRoutes,
    { source: "/privacy", destination: "/privacy.html" },
    { source: "/terms", destination: "/terms.html" },
    { source: "/(.*)", destination: "/index.html" },
  ],
};
