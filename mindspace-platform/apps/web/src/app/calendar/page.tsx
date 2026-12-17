"use client";

import * as React from "react";

import { CalendarTimelineView } from "@/components/calendar/CalendarTimelineView";
import { WorkspaceShell } from "@/components/layout/WorkspaceShell";
import type { DataSourceMode } from "@/lib/api";

export default function CalendarPage() {
  const [sourceMode, setSourceMode] = React.useState<DataSourceMode>("live");

  return (
    <WorkspaceShell sourceMode={sourceMode} subtitle="Built-In Calendar & Conflict Resolver">
      <CalendarTimelineView onSourceModeChange={setSourceMode} />
    </WorkspaceShell>
  );
}
