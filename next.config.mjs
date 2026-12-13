/** @type {import('next').NextConfig} */
const isProd = process.env.NODE_ENV === 'production';
const repoPath = '/Jungle-Rush-';

const nextConfig = {
  output: 'export',
  trailingSlash: true,
  images: {
    unoptimized: true,
  },
  basePath: isProd ? repoPath : '',
  assetPrefix: isProd ? `${repoPath}/` : '',
  env: {
    NEXT_PUBLIC_BASE_PATH: isProd ? repoPath : '',
  },
};

export default nextConfig;
