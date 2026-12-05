import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import {transformSync} from 'esbuild';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';

export default defineConfig(() => {
  return {
    base: './',
    plugins: [
      react(),
      tailwindcss(),
      {
        name: 'cr7-standalone-singlefile',
        transformIndexHtml: {
          order: 'pre',
          handler(html: string) {
            return html
              .replace(/<!-- CR7_STANDALONE_CSS_START -->[\s\S]*?<!-- CR7_STANDALONE_CSS_END -->/g, '')
              .replace(/<!-- CR7_STANDALONE_JS_START -->[\s\S]*?<!-- CR7_STANDALONE_JS_END -->/g, '');
          },
        },
      },
      // Copies src/assets into dist/ and embeds full HTML+CSS+JS into root index.html
      // so root index.html loads immediately on GitHub Pages / static hosts / file:// without extra build steps.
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

          if (process.env.CI) {
            return;
          }

          const distBundleDir = path.resolve(distDir, 'assets');
          const rootIndexPath = path.resolve(__dirname, 'index.html');
          if (fs.existsSync(distBundleDir) && fs.existsSync(rootIndexPath)) {
            const files = fs.readdirSync(distBundleDir, {withFileTypes: true});
            const jsFile = files.find((f) => f.isFile() && f.name.endsWith('.js'));
            const cssFile = files.find((f) => f.isFile() && f.name.endsWith('.css'));
            if (jsFile && cssFile) {
              const rawCss = fs.readFileSync(path.resolve(distBundleDir, cssFile.name), 'utf8');
              const safeCss = rawCss
                .replace(/^@charset\s+"[^"]+";\s*/i, '')
                .replace(/<\/style/gi, '<\\/style');

              const rawJs = fs.readFileSync(path.resolve(distBundleDir, jsFile.name), 'utf8');
              const iife = transformSync(rawJs, {
                format: 'iife',
                minify: true,
                target: ['es2020'],
              });
              const safeJs = iife.code.replace(/([^\\])<\/script/gi, '$1<\\/script');

              const cssBlock = `<!-- CR7_STANDALONE_CSS_START -->\n    <style id="cr7-standalone-css">${safeCss}</style>\n    <!-- CR7_STANDALONE_CSS_END -->`;
              const jsBlock = `<!-- CR7_STANDALONE_JS_START -->\n    <script>\n      if (!window.__CR7_APP_READY__ && !document.querySelector('script[src*="/@vite/client"]') && document.querySelector('script[src="/src/main.tsx"]')) {\n        ${safeJs}\n      }\n    </script>\n    <!-- CR7_STANDALONE_JS_END -->`;

              const currentHtml = fs.readFileSync(rootIndexPath, 'utf8');
              const updatedHtml = currentHtml
                .replace(
                  /<!-- CR7_STANDALONE_CSS_START -->[\s\S]*?<!-- CR7_STANDALONE_CSS_END -->/,
                  () => cssBlock
                )
                .replace(
                  /<!-- CR7_STANDALONE_JS_START -->[\s\S]*?<!-- CR7_STANDALONE_JS_END -->/,
                  () => jsBlock
                );

              if (updatedHtml !== currentHtml) {
                fs.writeFileSync(rootIndexPath, updatedHtml, 'utf8');
              }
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
