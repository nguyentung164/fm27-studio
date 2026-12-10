import { readFileSync } from "node:fs";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

const appPkg = JSON.parse(
  readFileSync(new URL("./package.json", import.meta.url), "utf8")
) as { version?: string };

const CORE_UTIL_CHUNK_FILES = [
  "/src/utils/fieldMeta.ts",
  "/src/utils/appHelpers.ts",
  "/src/utils/presets.ts",
  "/src/utils/playerTemplates.ts",
  "/src/utils/ramEntityHydrator.ts",
  "/src/utils/quickSearch.ts",
  "/src/utils/text.ts",
  "/src/utils/devTracker.ts",
  "/src/utils/entityTabs.ts",
  "/src/utils/coachingCalc.ts",
  "/src/utils/clubAudit.ts",
  "/src/utils/bridgeVersionCheck.ts",
];

const ENTITY_PANEL_CHUNK_FILES = [
  "/src/components/ClubTeamsInspectorPanel.tsx",
  "/src/components/DevelopmentTrackerPanel.tsx",
  "/src/components/DynamicTablesPanel.tsx",
  "/src/components/EditHistorySplitPanel.tsx",
  "/src/components/SeasonStatsPanel.tsx",
  "/src/components/SimilarPlayersModal.tsx",
];

export default defineConfig({
  plugins: [react(), tailwindcss()],
  define: {
    __APP_VERSION__: JSON.stringify(appPkg.version || "7.1.0"),
  },
  clearScreen: false,
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          const normalized = id.replace(/\\/g, "/");
          if (
            normalized.includes("/node_modules/react/") ||
            normalized.includes("/node_modules/react-dom/") ||
            normalized.includes("/node_modules/scheduler/")
          ) {
            return "vendor-react";
          }
          if (normalized.includes("/node_modules/lucide-react/")) {
            return "vendor-icons";
          }
          if (normalized.endsWith("/src/api.ts")) {
            return "bridge-api";
          }
          if (CORE_UTIL_CHUNK_FILES.some((file) => normalized.endsWith(file))) {
            return "core-utils";
          }
          if (
            ENTITY_PANEL_CHUNK_FILES.some((file) => normalized.endsWith(file))
          ) {
            return "entity-panels";
          }
        },
      },
    },
  },
  server: {
    port: 1420,
    strictPort: true,
    watch: {
      ignored: ["**/src-tauri/**"],
    },
  },
});
