import { readFileSync } from "node:fs";

const pkg = JSON.parse(
  readFileSync(new URL("./package.json", import.meta.url), "utf8")
);

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: false,
  env: {
    NEXT_PUBLIC_APP_VERSION: process.env.APP_VERSION || pkg.version,
  },
  async rewrites() {
    return [
      {
        source: "/backend/:path*",
        destination: `http://backend:8080/:path*`,
      },
    ];
  },
};

export default nextConfig;
