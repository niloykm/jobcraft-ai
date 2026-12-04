import type { NextConfig } from 'next';
import { loadMonorepoRootEnv } from './src/lib/server/env';

loadMonorepoRootEnv();

const nextConfig: NextConfig = {
  transpilePackages: ['@jobcraft/shared'],
  serverExternalPackages: ['unpdf', 'nodemailer'],
  images: {
    formats: ['image/avif', 'image/webp'],
    remotePatterns: [
      { protocol: 'https', hostname: '**.googleusercontent.com' },
      { protocol: 'https', hostname: 'avatars.githubusercontent.com' },
    ],
  },
};

export default nextConfig;
