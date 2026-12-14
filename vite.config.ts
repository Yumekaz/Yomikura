import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { minify } from "terser";
import { compactGraphqlSdk } from "./src/api/graphql/compactSdkBuild.ts";

export default defineConfig({
  // Suwayomi can inject its own base element when it serves Custom WebUI under a path.
  base: "./",
  plugins: [react(), {
    name: "compact-library-documents", enforce: "pre",
    transform(code, id) {
      if (!id.replace(/\\/g, "/").endsWith("/api/graphql/generated/graphql.ts")) return;
      return { code: compactGraphqlSdk(code), map: null };
    },
  }, {
    name: "yomikura-offline-shell", apply: "build",
    generateBundle: {
      // Vite emits the final HTML from its own generateBundle hook.
      order: "post",
      async handler(_options, bundle) {
        // Full dependency notices must accompany builds whose minified chunks
        // omit repeated inline license banners. pnpm build creates this file.
        const notices = readFileSync(new URL("./public/licenses/THIRD_PARTY_NPM.txt", import.meta.url), "utf8");
        if (!notices.startsWith("Third-party JavaScript")) throw new Error("Generate runtime license notices before building");
        const template = readFileSync(new URL("./public/sw.js", import.meta.url), "utf8");
        const artwork = [
          ...["moonlit-courier", "paper-garden", "moonlit-courier-page", "paper-garden-page"].map((name) => `/demo/${name}.webp`),
          ...readdirSync(new URL("./public/identity/", import.meta.url)).filter((name) => name.endsWith(".webp")).map((name) => `/identity/${name}`),
        ];
        const assets = ["/index.html", "/yomikura-logo.png", "/placeholder-cover.svg", "/manifest.webmanifest", ...artwork, ...Object.keys(bundle).filter((name) => /\.(?:js|css|woff2?)$/.test(name)).map((name) => `/${name}`)].sort();
        if (bundle["index.html"]?.type !== "asset") throw new Error("The offline shell is missing its generated HTML");
        const hash = createHash("sha256").update(template).update(JSON.stringify(assets));
        const directories: Record<string, string[]> = {};
        for (const asset of assets) {
          // The browser compares the worker's bytes when checking for an update.
          // Include the contents of every precached file, even at stable URLs.
          const output = bundle[asset.slice(1)];
          const bytes = output
            ? output.type === "asset" ? output.source : output.code
            : readFileSync(new URL(`./public${asset}`, import.meta.url));
          hash.update(createHash("sha256").update(bytes).digest());
          const filenameStart = asset.lastIndexOf("/") + 1;
          (directories[asset.slice(1, filenameStart)] ??= []).push(asset.slice(filenameStart));
        }
        const version = hash.digest("hex").slice(0, 20);
        const worker = template.replace('"__YOMIKURA_BUILD_ID__"', JSON.stringify(version)).replace("/*__YOMIKURA_PRECACHE__*/{}", JSON.stringify(directories));
        const { code } = await minify(worker, {
          compress: { passes: 2 },
          mangle: { toplevel: true, reserved: ["BUILD_ID"] },
          format: { comments: false },
        });
        if (!code) throw new Error("The offline shell worker could not be generated");
        this.emitFile({ type: "asset", fileName: "sw.js", source: code });
      },
    },
  }],
  server: {
    port: 5173,
    strictPort: true,
    host: true,
    // Trace HTML and local inspection outputs must not reload an open reading session.
    watch: {
      ignored: ["**/.cache/**", "**/.pnpm-store/**", "**/.reference-mihon/**", "**/.audit-output/**", "**/test-results/**", "**/playwright-report/**", "**/src-tauri/target/**"],
    },
  },
  optimizeDeps: { entries: ["index.html"] },
  build: {
    rollupOptions: {
      output: {
        // Lazy imports and offline precaching repeat these names in the packaged JS.
        entryFileNames: "assets/[hash].js",
        chunkFileNames: ({ name, moduleIds }) => moduleIds.some((id) => id.endsWith("/features/reader/readerSequencePolicy.ts") || id.endsWith("/features/manga/useChapterGroups.tsx") || id.endsWith("/features/library/LibraryToolbarPanel.tsx")) ? "assets/LibraryControls-[hash].js" : ["BackupSchedulePanel","DesktopSignIn", "hostedLogin", "updateScope", "libraryInsights", "ExternalSyncPanel", "ReaderSync", "migrationProgress", "migrationExtras", "migrationJournal", "migrationSearch", "MigrationRecovery", "DownloadPresets", "HorizontalStrip", "spreadExport", "BookExtras", "RemoveCopies", "ManageCopies", "manualRemoval", "SourceVisibility", "CatalogReview", "SourceBrowsePage", "GlobalSearchPage", "SourcesPage", "libraryFacets", "settingsSearchIndex", "ReaderShortcutHelp", "QuickOpen", "AddToLibraryDialog", "CategoryDialog", "useCoverAccent", "ReaderPage", "SettingsPage", "DeviceRecoveryPanel", "RestoreBackupDialog", "backupUpload", "pageArchive", "CoverActions", "LibraryIdentityPanel", "RemoteLibraryRelink", "ReaderChapterActions", "ReaderChapterPicker", "ReaderImageFilters", "ReaderImagePreview", "UpdatesPage", "HistoryPage", "DownloadsPage", "StorageLocations", "StartupAttempts", "SupportReport", "PortableStoragePanel", "progressGuard", "LibraryPage", "MangaDetailPage", "MangaCategoryModal", "BookTags", "BookDetailDialog", "NotesEditor", "bookNoteSync", "TrackerPanel", "ExtensionsPage", "ReposPage", "BatchMigrationPanel", "SourceMigrationDialog", "InsightsPage", "LocalImportSection", "NewChapterNotice", "ChapterNoticeSettings", "readerWake", "DesktopLaunch", "FirstShelf", "ReadingRoom", "BrowserSetupPage", "BookShortcutAction", "BookShortcutPage", "bookShortcuts", "Tooltip", "AmbientUnreadUpdates", "BrowserExternalOpen", "externalOpen", "TrackerAccountSignIn"].includes(name) || /^(reading|guide)-[a-z]{2}$/.test(name)
          ? "assets/[name]-[hash].js"
          : "assets/[hash].js",
      },
    },
    minify: "terser",
    terserOptions: {
      compress: { passes: 2 },
      format: { comments: false },
    },
  },
  // Complete notices ship separately; repeating banners in every lazy chunk
  // needlessly inflates executable assets after the patched Tauri API update.
  esbuild: { legalComments: "none" },
});
