import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = path.dirname(fileURLToPath(import.meta.url));
const apiProxyTarget = process.env.API_PROXY || 'https://muify.ir';

function rewriteCookieHeader(header: string): string {
  return header
    .replace(/;\s*Secure/gi, '')
    .replace(/;\s*Domain=[^;]*/gi, '')
    .replace(/;\s*SameSite=None/gi, '; SameSite=Lax');
}

export default defineConfig({
  root: path.join(rootDir, 'src/renderer'),
  base: './',
  publicDir: path.join(rootDir, 'public'),
  plugins: [react()],
  resolve: {
    alias: {
      '@web': path.join(rootDir, 'src/web'),
      '@shared': path.join(rootDir, 'src/shared')
    }
  },
  build: {
    outDir: path.join(rootDir, 'dist'),
    emptyOutDir: true,
    target: 'es2022',
    sourcemap: false,
    reportCompressedSize: true,
    chunkSizeWarningLimit: 600,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/react') || id.includes('node_modules/react-dom')) {
            return 'react-vendor';
          }
          if (id.includes('/i18n/en.ts')) return 'i18n-en';
          if (id.includes('/i18n/fa.ts')) return 'i18n-fa';
          return undefined;
        }
      }
    }
  },
  server: {
    port: 5175,
    strictPort: true,
    proxy: {
      '/v1': {
        target: apiProxyTarget,
        changeOrigin: true,
        secure: true,
        followRedirects: false,
        configure: (proxy) => {
          proxy.on('proxyRes', (proxyRes) => {
            const cookies = proxyRes.headers['set-cookie'];
            if (Array.isArray(cookies)) {
              proxyRes.headers['set-cookie'] = cookies.map(rewriteCookieHeader);
            }
          });
        }
      },
      '/health': {
        target: apiProxyTarget,
        changeOrigin: true,
        secure: true
      }
    }
  }
});
