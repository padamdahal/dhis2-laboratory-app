import React from "react";
import type { LabStatus } from "../types/lab";

const STEPS: Array<{ key: LabStatus; label: string }> = [
  { key: "ORDERED", label: "Ordered" },
  { key: "COLLECTED", label: "Collected" },
  { key: "PROCESSING", label: "Processing" },
  { key: "COMPLETED", label: "Completed" },
  { key: "VERIFIED", label: "Verified" },
];

const CURRENT_COLORS: Record<LabStatus, string> = {
  ORDERED: "border-[#93630f] text-[#93630f]",
  COLLECTED: "border-[#1d5da6] text-[#1d5da6]",
  PROCESSING: "border-[#6a4c9c] text-[#6a4c9c]",
  COMPLETED: "border-[#9c5417] text-[#9c5417]",
  VERIFIED: "border-[#1f7a4d] text-[#1f7a4d]",
};

interface OrderStepperProps {
  status: LabStatus;
}

export const OrderStepper: React.FC<OrderStepperProps> = ({ status }) => {
  const currentIdx = Math.max(
    0,
    STEPS.findIndex((s) => s.key === status)
  );

  return (
    <ol className="flex list-none m-0 p-0 isolate" aria-label="Sample workflow progress">
      {STEPS.map((step, i) => {
        const isDone = i < currentIdx;
        const isCurrent = i === currentIdx;
        return (
          <li key={step.key} className="flex-1 flex flex-col items-center relative text-center">
            {i > 0 && (
              <span
                aria-hidden="true"
                className={`absolute top-[13px] right-1/2 w-full h-[2px] z-0 ${
                  isDone || isCurrent ? "bg-[#0b6e63]" : "bg-[#d7e0e0]"
                }`}
              />
            )}
            <span
              className={`relative z-[1] w-[26px] h-[26px] rounded-full flex items-center justify-center text-[11.5px] font-bold border-2 ${
                isDone
                  ? "bg-[#0b6e63] border-[#0b6e63] text-white"
                  : isCurrent
                    ? `bg-white ${CURRENT_COLORS[step.key]}`
                    : "bg-white border-[#d7e0e0] text-[#7c8b90]"
              }`}
            >
              {isDone ? "\u2713" : i + 1}
            </span>
            <span
              className={`text-[11px] mt-1.5 font-semibold ${
                isCurrent ? "text-[#101b20]" : "text-[#4c5c62]"
              }`}
            >
              {step.label}
            </span>
          </li>
        );
      })}
    </ol>
  );
};
