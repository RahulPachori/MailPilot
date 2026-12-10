const renderUrl = process.env.VITE_RENDER_BACKEND_URL?.trim();
const target = renderUrl ? new URL(renderUrl) : null;
const privacyUrl = process.env.VITE_PRIVACY_POLICY_URL?.trim();
const privacy = privacyUrl ? new URL(privacyUrl) : null;
if (target && (target.protocol !== "https:" || target.username || target.password ||
  target.pathname !== "/" || target.search || target.hash)) {
  throw new Error("VITE_RENDER_BACKEND_URL must be the HTTPS origin of the Render service.");
}
if (privacy && (privacy.protocol !== "https:" || privacy.username || privacy.password ||
  privacy.search || privacy.hash)) {
  throw new Error("VITE_PRIVACY_POLICY_URL must be the public HTTPS URL of the privacy policy.");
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
    ...(privacy ? [
      { source: "/privacy", destination: privacy.href },
      { source: "/terms", destination: new URL("terms.html", privacy).href },
    ] : []),
    { source: "/(.*)", destination: "/index.html" },
  ],
};
