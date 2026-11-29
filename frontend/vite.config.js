import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const apiTarget = process.env.CHITOTALK_DEV_API_URL || 'http://127.0.0.1:18081';
const matrixTarget = process.env.CHITOTALK_DEV_MATRIX_URL || 'http://127.0.0.1:8008';

export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      '/api': { target: apiTarget },
      '/_matrix': { target: matrixTarget },
    },
  },
});
