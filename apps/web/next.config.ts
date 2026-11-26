import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  transpilePackages: ['@jobcraft/shared'],
  serverExternalPackages: ['unpdf'],
};

export default nextConfig;
