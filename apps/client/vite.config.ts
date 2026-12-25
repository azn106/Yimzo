import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import legacy from '@vitejs/plugin-legacy';
import path from 'path';
import {defineConfig} from 'vite';
import {legacyCssPlugin} from './vite-plugin-legacy-css';

function fixSafari12LegacyDetector(): any {
  return {
    name: 'fix-safari12-legacy-detector',
    enforce: 'post',
    transformIndexHtml(html: string) {
      let result = html.replace(
        'import.meta.url;import("_").catch(()=>1);(async function*(){})().next();',
        'import.meta.url;import("_").catch(()=>1);(async function*(){})().next();if(typeof BigInt==="undefined"||typeof globalThis==="undefined")throw new Error("legacy");'
      );

      // Ensure <meta charset="UTF-8"> and head metadata remain at the very top of <head>
      // by moving any Vite legacy modern polyfill script after the metadata and before the entry script.
      const polyfillScriptMatch = result.match(/<head>\s*(<script type="module" crossorigin src="[^"]*polyfills[^"]*"><\/script>)/i);
      if (polyfillScriptMatch) {
        const polyfillScript = polyfillScriptMatch[1];
        result = result.replace(polyfillScriptMatch[0], '<head>\n');
        result = result.replace(/(<script type="module" crossorigin src="[^"]*index[^"]*"><\/script>)/i, `${polyfillScript}\n    $1`);
      }

      return result;
    },
  };
}

const DEFAULT_ALLOWED_HOSTS = [
  'localhost',
  '127.0.0.1',
  'yimly.robinhort.link', // legacy hostname resolves to the Yimzo experience
  'yimsta.robinhort.link',
  'yimzo.robinhort.link',
] as const;

const PREVIEW_ALLOWED_HOST_SUFFIXES = ['.run.app', '.aistudio.google.com'] as const;

export function resolveAllowedHosts(env: Record<string, string | undefined> = process.env): string[] {
  const hosts = new Set<string>(DEFAULT_ALLOWED_HOSTS);

  const configuredOrigins = env.APP_ORIGIN ?? '';
  for (const rawEntry of configuredOrigins.split(',')) {
    const entry = rawEntry.trim();
    if (!entry) continue;
    try {
      const parsed = new URL(entry);
      if (parsed.hostname) {
        hosts.add(parsed.hostname.toLowerCase());
        continue;
      }
    } catch {
      // Fall through to bare host[:port] parsing when APP_ORIGIN entry is not a full URL.
    }
    const bareHost = entry.replace(/^https?:\/\//i, '').split('/')[0]?.split(':')[0]?.trim().toLowerCase();
    if (bareHost) {
      hosts.add(bareHost);
    }
  }

  if (env.PREVIEW_MODE === 'true') {
    for (const suffix of PREVIEW_ALLOWED_HOST_SUFFIXES) {
      hosts.add(suffix);
    }
  }

  return Array.from(hosts);
}

export default defineConfig(() => {
  return {
    plugins: [
      react(),
      tailwindcss(),
      legacy({
        targets: ['ios >= 10', 'safari >= 10', 'chrome >= 60'],
        modernTargets: ['safari >= 14', 'ios >= 14', 'chrome >= 80', 'firefox >= 78', 'edge >= 80'],
        modernPolyfills: true,
        renderLegacyChunks: true,
        additionalLegacyPolyfills: ['regenerator-runtime/runtime'],
      }),
      fixSafari12LegacyDetector(),
      legacyCssPlugin(),
    ],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, 'src'), // Fix alias to point to src!
      },
    },
    build: {
      outDir: 'dist/client',
      target: 'es2015',
    },
    server: {
      host: '0.0.0.0',
      port: Number(process.env.PORT) || 5173,
      allowedHosts: resolveAllowedHosts(),
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modifyâfile watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
      proxy: {
        '/api': {
          target: process.env.VITE_API_URL || 'http://127.0.0.1:3001',
          changeOrigin: false,
        },
        '/socket.io': {
          target: process.env.VITE_API_URL || 'http://127.0.0.1:3001',
          ws: true,
          changeOrigin: false,
        },
      },
    },
  };
});
