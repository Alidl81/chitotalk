import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const apiTarget = process.env.CHITOTALK_DEV_API_URL || 'http://127.0.0.1:18081';
const matrixTarget = process.env.CHITOTALK_DEV_MATRIX_URL || 'http://127.0.0.1:8008';
const targetTriple = process.env.TAURI_ENV_TARGET_TRIPLE || '';
const isWindowsRelease = (process.env.TAURI_ENV_PLATFORM === 'windows' || targetTriple.includes('-windows-'))
  && process.env.TAURI_ENV_DEBUG !== 'true';
const serverOriginValue = process.env.VITE_CHITOTALK_SERVER_ORIGIN?.trim()
  || (isWindowsRelease ? 'https://chitoproject.ir:10443' : '');
let serverOrigin = '';
if (serverOriginValue) {
  const parsedOrigin = new URL(serverOriginValue);
  const isLoopback = ['localhost', '127.0.0.1', '[::1]'].includes(parsedOrigin.hostname);
  if ((parsedOrigin.protocol !== 'https:' && !(parsedOrigin.protocol === 'http:' && isLoopback))
    || parsedOrigin.username || parsedOrigin.password
    || parsedOrigin.pathname !== '/' || parsedOrigin.search || parsedOrigin.hash) {
    throw new Error('VITE_CHITOTALK_SERVER_ORIGIN must be an HTTPS origin (HTTP is allowed for loopback development only).');
  }
  serverOrigin = parsedOrigin.origin;
}

export default defineConfig({
  plugins: [react()],
  define: { __CHITOTALK_SERVER_ORIGIN__: JSON.stringify(serverOrigin) },
  server: {
    proxy: {
      '/api': { target: apiTarget },
      '/_matrix': { target: matrixTarget },
    },
  },
});
