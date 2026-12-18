import type { NextConfig } from "next";
import { execSync } from "child_process";

// Build stamp shown under the logo: commit (Cloudflare Pages sets CF_PAGES_COMMIT_SHA) + build time.
function commitSha() {
  if (process.env.CF_PAGES_COMMIT_SHA) return process.env.CF_PAGES_COMMIT_SHA;
  try { return execSync("git rev-parse HEAD").toString().trim(); } catch { return ""; }
}

const nextConfig: NextConfig = {
  output: 'export',
  // The app lives at the root of its own domain (routecam.app). Set BASE_PATH (e.g. "/routecam")
  // only when it has to run in a sub-folder of another site.
  basePath: process.env.BASE_PATH || '',
  env: {
    NEXT_PUBLIC_BASE_PATH: process.env.BASE_PATH || '',
    NEXT_PUBLIC_BUILD_SHA: commitSha().slice(0, 7),
    NEXT_PUBLIC_BUILD_TIME: new Date().toISOString(),
  },
  images: {
    unoptimized: true,
  }
};

export default nextConfig;
