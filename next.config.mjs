/** @type {import('next').NextConfig} */
const nextConfig = {
  output: "export",
  trailingSlash: true,
  reactStrictMode: true,
  images: {
    unoptimized: true,
  },
  eslint: {
    ignoreDuringBuilds: true,
  },
};

// Keep production compilation separate from the running development server.
export default (phase) => ({
  ...nextConfig,
  output: phase === "phase-development-server" ? undefined : "export",
  distDir: phase === "phase-development-server" ? ".next-dev" : ".next",
});
