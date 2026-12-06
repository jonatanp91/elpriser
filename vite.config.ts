import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// BASE_PATH sätts av publiceringsflödet (GitHub Pages: /elpriser/).
export default defineConfig({
  base: process.env.BASE_PATH ?? '/',
  plugins: [react()],
});
