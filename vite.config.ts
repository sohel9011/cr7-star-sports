import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';

export default defineConfig(() => {
  return {
    base: './',
    plugins: [
      react(),
      tailwindcss(),
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(__dirname, 'dist');
          const srcAssets = path.resolve(__dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }

          // Sync single-bundle JS & CSS to /standalone so root index.html renders immediately on static hosts / raw GitHub Pages
          const distBundleDir = path.resolve(distDir, 'assets');
          const standaloneDir = path.resolve(__dirname, 'standalone');
          if (fs.existsSync(distBundleDir)) {
            const files = fs.readdirSync(distBundleDir, {withFileTypes: true});
            const jsFile = files.find((f) => f.isFile() && f.name.endsWith('.js'));
            const cssFile = files.find((f) => f.isFile() && f.name.endsWith('.css'));
            if (jsFile && cssFile) {
              fs.mkdirSync(standaloneDir, {recursive: true});
              fs.copyFileSync(
                path.resolve(distBundleDir, jsFile.name),
                path.resolve(standaloneDir, 'app.js')
              );
              fs.copyFileSync(
                path.resolve(distBundleDir, cssFile.name),
                path.resolve(standaloneDir, 'app.css')
              );
            }
          }
        },
      },
    ],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
