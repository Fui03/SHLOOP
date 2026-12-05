import type { NextConfig } from 'next';
import path from 'node:path';

const api = process.env.SHLOOP_API ?? 'http://localhost:3000';

const config: NextConfig = {
  // The contracts (types + fixtures) live in ../server/src/contracts, outside this app.
  turbopack: { root: path.resolve(import.meta.dirname, '..') },
  outputFileTracingRoot: path.resolve(import.meta.dirname, '..'),
  // The browser calls /api/*; Next forwards it to the Nest server.
  async rewrites() {
    return [{ source: '/api/:path*', destination: `${api}/api/:path*` }];
  },
};

export default config;
