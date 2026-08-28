import type { NextConfig } from 'next';

const isGitHubPages = process.env.GITHUB_PAGES === 'true';
const repositoryName =
  process.env.GITHUB_REPOSITORY?.split('/')[1] ?? 'near-horizontal-water-pressure-lab';

const nextConfig: NextConfig = isGitHubPages
  ? {
      output: 'export',
      assetPrefix: `/${repositoryName}`,
      trailingSlash: true,
      images: { unoptimized: true },
    }
  : {};

export default nextConfig;
