import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  transpilePackages: ['@jobcraft/shared'],
  serverExternalPackages: ['unpdf'],
  images: {
    unoptimized: true,
  },
};

export default nextConfig;
