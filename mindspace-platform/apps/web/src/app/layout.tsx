import type { Metadata } from "next";
import "./globals.css";

import { QueryProvider } from "@/components/providers/QueryProvider";

export const metadata: Metadata = {
  title: "MindSpace — Personal AI Memory & Knowledge Workspace",
  description:
    "Citation-backed Hybrid RAG workspace, semantic React Flow knowledge graph, and built-in conflict-resolving calendar.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <QueryProvider>{children}</QueryProvider>
      </body>
    </html>
  );
}
