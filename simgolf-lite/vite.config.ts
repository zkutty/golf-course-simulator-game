import { configDefaults, defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import { sentryVitePlugin } from "@sentry/vite-plugin";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { existsSync, readFileSync, readdirSync, unlinkSync } from "node:fs";

const projectRoot = path.dirname(fileURLToPath(import.meta.url));

const pkg = JSON.parse(
  readFileSync(path.resolve(projectRoot, "package.json"), "utf-8")
) as { version: string };
const commitSha = process.env.GITHUB_SHA ?? process.env.VITE_COMMIT_SHA ?? "local";
const appRelease = process.env.SENTRY_RELEASE ?? `coursecraft@${pkg.version}+${commitSha.slice(0, 12)}`;
const sentryBuildEnabled = Boolean(
  process.env.COURSECRAFT_ZK682_STABILITY_BUILD !== "1"
    && process.env.SENTRY_AUTH_TOKEN && process.env.SENTRY_ORG && process.env.SENTRY_PROJECT
);
const rootAudioPattern = /\.(?:aac|flac|m4a|mp3|ogg|wav)$/i;

function pruneRootAudioFromBuild() {
  let outDir = "";
  return {
    name: "coursecraft-prune-root-audio",
    apply: "build" as const,
    configResolved(config: { build: { outDir: string } }) {
      outDir = config.build.outDir;
    },
    writeBundle() {
      const audioDir = path.resolve(outDir, "audio");
      if (!existsSync(audioDir)) return;
      for (const entry of readdirSync(audioDir, { withFileTypes: true })) {
        if (entry.isFile() && rootAudioPattern.test(entry.name)) {
          unlinkSync(path.join(audioDir, entry.name));
        }
      }
    },
  };
}

// https://vite.dev/config/
export default defineConfig({
  // Deploy target base path (e.g. /repo-name/ on GitHub Pages); defaults to root.
  base: process.env.VITE_BASE ?? "/",
  plugins: [
    pruneRootAudioFromBuild(),
    {
      name: "coursecraft-early-loading-screen",
      apply: "build",
      // Vite inserts blocking app styles in the head. Put them after the
      // static status so a delayed stylesheet cannot hide the retry link.
      transformIndexHtml: {
        order: "post",
        handler(html) {
          const styles = /<link\s+rel="stylesheet"[^>]*>/g;
          const links = html.match(styles);
          if (!links) return html;
          return html.replace(styles, "").replace("</body>", () => links.join("\n") + "\n  </body>");
        },
      },
    },
    react(),
    ...(sentryBuildEnabled ? [sentryVitePlugin({
      org: process.env.SENTRY_ORG,
      project: process.env.SENTRY_PROJECT,
      authToken: process.env.SENTRY_AUTH_TOKEN,
      telemetry: false,
      release: { name: appRelease },
      sourcemaps: {
        assets: "./dist/**",
        filesToDeleteAfterUpload: "./dist/**/*.map",
      },
    })] : []),
  ],
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
    __APP_RELEASE__: JSON.stringify(appRelease),
    __COMMIT_SHA__: JSON.stringify(commitSha),
    __ZK682_STABILITY_BUILD_ID__: JSON.stringify(process.env.ZK682_STABILITY_BUILD_ID ?? ""),
  },
  // Workers keep one IIFE bundle; optional topology reuse is split only in the app.
  worker: {
    // Vite builds workers separately. Give each bundle its own debug ID.
    // The main plugin uploads all scripts and maps together in one release.
    plugins: () => sentryBuildEnabled ? sentryVitePlugin({
      telemetry: false,
      release: { name: appRelease, create: false, finalize: false, inject: false },
      sourcemaps: { disable: "disable-upload" },
    }) : [],
    rollupOptions: { output: { inlineDynamicImports: true } },
  },
  test: {
    // Desktop shell tests use Node's built-in test runner so they can verify
    // fsync/rename behavior without Vitest transforming the Electron modules.
    exclude: [
      ...configDefaults.exclude,
      "desktop/**",
      "scripts/**/*.test.mjs",
      "worker/**/*.integration.test.ts",
    ],
    alias: {
      "cloudflare:workers": path.resolve(projectRoot, "worker/cloudflare-workers-test.ts"),
    },
  },
  build: {
    // The manifest is a build-time audit input only (the service worker skips
    // dot-directories). It makes initial versus on-demand residency explicit.
    manifest: true,
    // Maps are generated only for authenticated Sentry CI builds and deleted
    // after upload by the plugin, so they never ship with the game.
    sourcemap: sentryBuildEnabled ? "hidden" : false,
    rollupOptions: {
      output: {
        // Stable framework/renderer chunks stay browser-cacheable while game
        // systems and visual tuning iterate. Keep Pixi isolated because its
        // renderer backends already fan out into their own lazy chunks.
        manualChunks(id) {
          // Cache the shared English dictionary independently of simulation
          // releases. It remains part of the measured critical transfer.
          if (id.endsWith("/src/i18n/catalog.ts") || id.endsWith("/src/i18n/generatedCatalog.ts")) return "messages";
          // The public planner, Player Pro and save validation share one set
          // of physical rulings and retained motion. Cache those rules across
          // UI changes and include them in the initial transfer audit.
          if (id.includes("/src/game/rules/")) return "shot-rules";
          // Engineered multi-tile site planning is shared by setup, reducer,
          // save, and deferred rendering. Keep that stable contract in one
          // cacheable chunk instead of regressing the delivery-budgeted entry.
          if (
            id.endsWith("/src/game/models/buildings.ts")
            || id.endsWith("/src/game/models/buildingSiteGrade.ts")
            || id.endsWith("/src/game/property/starterArrival.ts")
          ) return "building-sites";
          if (!id.includes("node_modules")) return undefined;
          if (id.includes("/pixi.js/") || id.includes("/@pixi/")) return "pixi";
          // Sentry is loaded only after the production DSN gate resolves.
          // Route it before the React rule because @sentry/react paths also
          // contain /react/, which would otherwise make telemetry initial.
          if (id.includes("/@sentry/")) return "telemetry";
          if (id.includes("/react/") || id.includes("/react-dom/") || id.includes("/scheduler/")) return "react";
          return "vendor";
        },
      },
    },
  },
  resolve: {
    alias: {
      "@": path.resolve(projectRoot, "src"),
    },
  },
});
