import { Suspense } from "react";
import { DriverIssuesClient } from "./driver-issues-client";

export default function DriverIssuesPage() {
  return (
    <Suspense fallback={null}>
      <DriverIssuesClient />
    </Suspense>
  );
}
