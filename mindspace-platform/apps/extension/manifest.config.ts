import { defineManifest } from "@crxjs/vite-plugin";

export default defineManifest({
  manifest_version: 3,
  name: "MindSpace AI",
  version: "1.0.0",
  description:
    "Capture webpage context or drag-snip screen regions via Alt+B, scrub PII locally, stream SSE summaries in Shadow DOM, and approve calendar tasks.",
  permissions: ["activeTab", "scripting", "storage", "alarms", "notifications", "tabs"],
  host_permissions: [
    "http://localhost:3001/*",
    "http://127.0.0.1:3001/*",
    "http://localhost:4000/*",
    "http://127.0.0.1:4000/*",
    "https://*/*",
  ],
  background: {
    service_worker: "src/background/service-worker.ts",
    type: "module",
  },
  action: {
    default_title: "MindSpace AI",
  },
  commands: {
    "toggle-mindspace-overlay": {
      suggested_key: {
        default: "Alt+B",
        mac: "Alt+B",
      },
      description: "Capture active webpage and open MindSpace Shadow DOM command bar",
    },
    "start-region-snip": {
      suggested_key: {
        default: "Alt+Shift+B",
        mac: "Alt+Shift+B",
      },
      description: "Drag-to-snip a screen region for multimodal capture",
    },
  },
  content_scripts: [
    {
      matches: ["<all_urls>"],
      js: ["src/content/index.tsx"],
      run_at: "document_idle",
    },
  ],
});
