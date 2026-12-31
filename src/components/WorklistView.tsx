import React, { useMemo, useState } from "react";
import {
  Button,
  CircularLoader,
  DataTable,
  DataTableBody,
  DataTableCell,
  DataTableColumnHeader,
  DataTableHead,
  DataTableRow,
} from "@dhis2/ui";
import type {
  LabConfig,
  LabMetadata,
  OrgUnitScope,
  TrackedEntity,
  WorklistItem,
} from "../types/lab";
import {
  LOOKBACK_OPTIONS,
  getDataValue,
  getSampleTests,
  isPendingOrder,
  testName,
} from "../utils/labHelpers";
import { ConfirmModal } from "./ConfirmModal";
import { StatusChip } from "./StatusChip";

interface WorklistViewProps {
  config: LabConfig;
  metadata: LabMetadata;
  orgUnitScope: OrgUnitScope;
  worklist: WorklistItem[];
  loading: boolean;
  lookbackDays: number;
  patientCache: Record<string, TrackedEntity>;
  onLookbackChange: (days: number) => void;
  onRefresh: () => void;
  onOpenOrder: (orderId: string) => void;
  onDeleteOrder: (item: WorklistItem) => Promise<boolean>;
  onPrintReport: (item: WorklistItem) => void;
  onNewDirectOrder: () => void;
}

export const WorklistView: React.FC<WorklistViewProps> = ({
  config,
  metadata,
  orgUnitScope,
  worklist,
  loading,
  lookbackDays,
  onLookbackChange,
  onRefresh,
  onOpenOrder,
  onDeleteOrder,
  onPrintReport,
  onNewDirectOrder,
}) => {
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [pageSize, setPageSize] = useState(25);
  const [page, setPage] = useState(1);
  const [pendingDeleteItem, setPendingDeleteItem] = useState<WorklistItem | null>(null);
  const [deletingOrderId, setDeletingOrderId] = useState<string | null>(null);

  const stats = useMemo(() => {
    let ordered = 0;
    let inLab = 0;
    let completed = 0;
    worklist.forEach((item) => {
      if (item.status === "ORDERED") ordered += 1;
      else if (item.status === "COLLECTED" || item.status === "PROCESSING") inLab += 1;
      else if (item.status === "COMPLETED") completed += 1;
    });
    return { total: worklist.length, ordered, inLab, completed };
  }, [worklist]);

  const filtered = useMemo(() => {
    const q = search.toLowerCase().trim();
    return worklist.filter((item) => {
      if (statusFilter !== "ALL" && item.status !== statusFilter) return false;
      if (!q) return true;
      const e = item.sourceEvent;
      const sampleIds = item.samples
        .map((s) => getDataValue(s, config.dataElements.sampleId))
        .filter(Boolean);
      const names = item.tests.map((code) => testName(code, metadata));
      const display = item.patientName || `Patient ${e.trackedEntity}`;
      const haystack = `${display} ${item.patientId || ""} ${e.event} ${names.join(
        " "
      )} ${sampleIds.join(" ")}`.toLowerCase();
      return haystack.includes(q);
    });
  }, [worklist, search, statusFilter, config, metadata]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pageItems = filtered.slice((safePage - 1) * pageSize, safePage * pageSize);

  return (
    <div data-testid="worklist-view">
      {/* Stat strip */}
      <div className="flex flex-wrap gap-2.5 mb-4">
        {[
          { n: stats.total, label: "Total orders" },
          { n: stats.ordered, label: "Awaiting collection" },
          { n: stats.inLab, label: "In the lab" },
          { n: stats.completed, label: "Awaiting verification" },
        ].map((chip) => (
          <div
            key={chip.label}
            className="bg-white border border-[#d7e0e0] rounded-lg px-3.5 py-2.5 min-w-[132px] shadow-xs"
          >
            <div className="text-xl font-bold font-mono text-[#101b20]">{chip.n}</div>
            <div className="text-[11px] uppercase tracking-wider text-[#4c5c62] font-semibold">
              {chip.label}
            </div>
          </div>
        ))}
      </div>

      {/* Main worklist card */}
      <div className="bg-white border border-[#d7e0e0] rounded-xl p-5 shadow-xs">
        <div className="flex items-center justify-between flex-wrap gap-2 mb-4">
          <h2 className="text-[15px] font-bold text-[#101b20] m-0">Laboratory worklist</h2>
          <div
            className="text-xs text-[#4c5c62] bg-[#f5f8f8] border border-[#d7e0e0] rounded-md px-2.5 py-1"
            data-testid="orgunit-scope-indicator"
          >
            Org unit: <strong className="text-[#101b20]">{orgUnitScope.orgUnitName}</strong>{" "}
            <span className="font-mono text-[11px] text-[#0b6e63] font-semibold">
              ({orgUnitScope.ouMode})
            </span>
          </div>
        </div>

        {/* Toolbar */}
        <div className="flex flex-wrap items-center gap-2.5 mb-4">
          <div className="relative flex-1 min-w-[230px] max-w-[360px]">
            <input
              type="search"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Search patient, order, sample or test"
              aria-label="Search worklist"
              className="w-full px-3 py-2 text-sm border border-[#b7c6c6] rounded-md bg-white text-[#101b20] placeholder:text-[#7c8b90] focus:outline-none focus:ring-2 focus:ring-[#0b6e63]"
            />
          </div>

          <select
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setPage(1);
            }}
            aria-label="Filter by status"
            className="px-3 py-2 text-sm border border-[#b7c6c6] rounded-md bg-white text-[#101b20]"
          >
            <option value="ALL">All statuses</option>
            <option value="ORDERED">Ordered</option>
            <option value="COLLECTED">Collected</option>
            <option value="PROCESSING">Processing</option>
            <option value="COMPLETED">Completed</option>
            <option value="VERIFIED">Verified</option>
          </select>

          <select
            value={lookbackDays}
            onChange={(e) => {
              onLookbackChange(Number(e.target.value));
              setPage(1);
            }}
            aria-label="Lookback range"
            className="px-3 py-2 text-sm border border-[#b7c6c6] rounded-md bg-white text-[#101b20]"
          >
            {LOOKBACK_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>

          <select
            value={pageSize}
            onChange={(e) => {
              setPageSize(Number(e.target.value));
              setPage(1);
            }}
            aria-label="Rows per page"
            className="px-3 py-2 text-sm border border-[#b7c6c6] rounded-md bg-white text-[#101b20]"
          >
            <option value={25}>25 / page</option>
            <option value={50}>50 / page</option>
            <option value={100}>100 / page</option>
          </select>

          <Button secondary small onClick={onRefresh}>
            Refresh
          </Button>
          <Button primary small onClick={onNewDirectOrder} dataTest="new-direct-order-btn">
            + New direct test
          </Button>
        </div>

        {loading ? (
          <div className="flex flex-col items-center justify-center py-12 gap-3 text-[#4c5c62]">
            <CircularLoader small />
            <span className="text-sm">Loading laboratory orders…</span>
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <DataTable dataTest="worklist-table">
                <DataTableHead>
                  <DataTableRow>
                    <DataTableColumnHeader>Patient</DataTableColumnHeader>
                    <DataTableColumnHeader>Order ID</DataTableColumnHeader>
                    <DataTableColumnHeader>Ordered tests</DataTableColumnHeader>
                    <DataTableColumnHeader>Samples</DataTableColumnHeader>
                    <DataTableColumnHeader>Order date</DataTableColumnHeader>
                    <DataTableColumnHeader>Status</DataTableColumnHeader>
                    <DataTableColumnHeader>Actions</DataTableColumnHeader>
                  </DataTableRow>
                </DataTableHead>
                <DataTableBody>
                  {pageItems.length === 0 ? (
                    <DataTableRow>
                      <DataTableCell colSpan="7">
                        <div className="py-7 text-center text-[#4c5c62] text-sm">
                          No laboratory orders match this view.
                        </div>
                      </DataTableCell>
                    </DataTableRow>
                  ) : (
                    pageItems.map((item) => {
                      const e = item.sourceEvent;
                      const names = item.tests.map((code) => testName(code, metadata));
                      const display = item.patientName || `Patient ${e.trackedEntity}`;
                      const patientId = item.patientId || e.trackedEntity;
                      const explicitOrigin = config.dataElements.requestedFrom
                        ? getDataValue(e, config.dataElements.requestedFrom)
                        : null;

                      const collected = new Set<string>();
                      item.samples.forEach((s) =>
                        getSampleTests(s, config).forEach((t) => collected.add(t))
                      );

                      return (
                        <DataTableRow key={e.event} dataTest={`worklist-row-${e.event}`}>
                          <DataTableCell>
                            <div className="font-semibold text-[#101b20]">{display}</div>
                            <div className="text-xs font-mono text-[#4c5c62]">{patientId}</div>
                          </DataTableCell>
                          <DataTableCell>
                            <div className="text-xs font-mono text-[#101b20]">{e.event}</div>
                            {explicitOrigin && (
                              <div className="text-xs text-[#4c5c62] mt-0.5">{explicitOrigin}</div>
                            )}
                          </DataTableCell>
                          <DataTableCell>
                            <div className="flex flex-col gap-0.5 text-sm">
                              {names.map((n) => (
                                <span key={n}>{n}</span>
                              ))}
                            </div>
                          </DataTableCell>
                          <DataTableCell>
                            {item.samples.length === 0 ? (
                              <span className="text-xs text-[#4c5c62]">None yet</span>
                            ) : (
                              <div>
                                {item.samples.map((s) => (
                                  <div key={s.event} className="text-xs font-mono text-[#4c5c62]">
                                    {getDataValue(s, config.dataElements.sampleId) || s.event}
                                  </div>
                                ))}
                                {collected.size < item.tests.length && (
                                  <div className="text-xs text-[#4c5c62] mt-0.5">
                                    {collected.size}/{item.tests.length} tests sampled
                                  </div>
                                )}
                              </div>
                            )}
                          </DataTableCell>
                          <DataTableCell>{e.occurredAt || "—"}</DataTableCell>
                          <DataTableCell>
                            <StatusChip status={item.status} />
                          </DataTableCell>
                          <DataTableCell>
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <Button
                                primary
                                small
                                onClick={() => onOpenOrder(e.event)}
                                dataTest={`open-order-${e.event}`}
                              >
                                Open
                              </Button>
                              {isPendingOrder(item) && (
                                <Button
                                  destructive
                                  small
                                  disabled={deletingOrderId === e.event}
                                  onClick={() => setPendingDeleteItem(item)}
                                  dataTest={`delete-order-${e.event}`}
                                >
                                  {deletingOrderId === e.event ? "Deleting…" : "Delete"}
                                </Button>
                              )}
                              {item.status === "VERIFIED" && (
                                <Button
                                  secondary
                                  small
                                  onClick={() => onPrintReport(item)}
                                  dataTest={`print-order-${e.event}`}
                                >
                                  Print
                                </Button>
                              )}
                            </div>
                          </DataTableCell>
                        </DataTableRow>
                      );
                    })
                  )}
                </DataTableBody>
              </DataTable>
            </div>

            {filtered.length > 0 && (
              <div className="flex items-center justify-between flex-wrap gap-3 pt-4 mt-2 border-t border-[#d7e0e0]">
                <span className="text-xs text-[#4c5c62]">
                  Showing {(safePage - 1) * pageSize + 1}–
                  {Math.min(filtered.length, safePage * pageSize)} of {filtered.length}
                </span>
                <div className="flex items-center gap-2">
                  <Button
                    secondary
                    small
                    disabled={safePage <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                  >
                    Previous
                  </Button>
                  <span className="text-xs text-[#4c5c62]">
                    Page {safePage} of {totalPages}
                  </span>
                  <Button
                    secondary
                    small
                    disabled={safePage >= totalPages}
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  >
                    Next
                  </Button>
                </div>
              </div>
            )}
          </>
        )}
      </div>

      <ConfirmModal
        open={Boolean(pendingDeleteItem)}
        title="Delete pending order"
        message={
          pendingDeleteItem
            ? `Permanently delete the pending order ${pendingDeleteItem.sourceEvent.event} for ${
                pendingDeleteItem.patientName || `Patient ${pendingDeleteItem.sourceEvent.trackedEntity}`
              } (${pendingDeleteItem.tests
                .map((c) => testName(c, metadata))
                .join(", ")})? Use this when merging separate pending orders into one order. This can't be undone.`
            : ""
        }
        confirmLabel="Delete order"
        destructive
        onCancel={() => setPendingDeleteItem(null)}
        onConfirm={async () => {
          const target = pendingDeleteItem;
          if (!target) return;
          setPendingDeleteItem(null);
          setDeletingOrderId(target.sourceEvent.event);
          try {
            await onDeleteOrder(target);
          } finally {
            setDeletingOrderId(null);
          }
        }}
      />
    </div>
  );
};
