import React from "react";
import type { LabStatus } from "../types/lab";

interface StatusChipProps {
  status: LabStatus | string;
}

export const StatusChip: React.FC<StatusChipProps> = ({ status }) => {
  const safeStatus = status || "ORDERED";
  return (
    <span className={`status-chip status-${safeStatus}`} data-testid="status-chip">
      <span className="status-chip-dot" aria-hidden="true" />
      {safeStatus}
    </span>
  );
};
