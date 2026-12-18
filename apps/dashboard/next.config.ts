import type { NextConfig } from 'next';

const config: NextConfig = {
  transpilePackages: ['@markzen/api-client'],
  poweredByHeader: false,
};
export default config;
