import type { NextConfig } from 'next';
import { loadMonorepoRootEnv } from './src/lib/server/env';

loadMonorepoRootEnv();

const nextConfig: NextConfig = {
  transpilePackages: ['@jobcraft/shared'],
  serverExternalPackages: ['unpdf', 'nodemailer'],
  images: {
    unoptimized: true,
  },
};

export default nextConfig;
