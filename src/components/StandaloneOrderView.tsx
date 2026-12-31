import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useDataEngine, useDataMutation } from "@dhis2/app-runtime";
import { Button, NoticeBox } from "@dhis2/ui";
import {
  TRACKER_MUTATION,
  fetchAllTrackerEvents,
  fetchTrackedEntity,
  type DataEngineLike,
} from "../api/queries";
import type {
  LabConfig,
  LabMetadata,
  OrgUnitScope,
  StandaloneOrderParams,
  TrackedEntity,
  TrackerEvent,
  WorklistItem,
} from "../types/lab";
import {
  buildWorklistItems,
  generateUid,
  getDataValue,
  getPatientDisplay,
  resolveOrderOptionCode,
  sampleTypeName,
  serializeOrderCodes,
  stageName,
  testName,
  todayIso,
  trackerErrorMessage,
} from "../utils/labHelpers";
import { StatusChip } from "./StatusChip";

interface CreatedOrderBanner {
  names: string;
  occurredAt: string;
  eventId: string;
}

interface StandaloneOrderViewProps {
  params: StandaloneOrderParams;
  config: LabConfig;
  metadata: LabMetadata;
  orgUnitScope: OrgUnitScope;
  onToast: (message: string, type?: "success" | "error" | "warning" | "info") => void;
}

export const StandaloneOrderView: React.FC<StandaloneOrderViewProps> = ({
  params,
  config,
  metadata,
  orgUnitScope,
  onToast,
}) => {
  const engine = useDataEngine() as unknown as DataEngineLike;
  const [mutateTracker] = useDataMutation(TRACKER_MUTATION);

  const [patient, setPatient] = useState<TrackedEntity | null>(null);
  const [enrollmentId, setEnrollmentId] = useState(params.enrollmentId);
  const [orgUnitId, setOrgUnitId] = useState(params.orgUnitId);
  const [orderDate, setOrderDate] = useState(params.orderDate || todayIso());
  const [requestedFrom, setRequestedFrom] = useState(params.requestedFrom);
  const [search, setSearch] = useState("");
  const [sampleFilter, setSampleFilter] = useState("ALL");
  const [selectedTests, setSelectedTests] = useState<Set<string>>(new Set());
  const [submitting, setSubmitting] = useState(false);
  const [createdBanner, setCreatedBanner] = useState<CreatedOrderBanner | null>(null);
  const [existingOrders, setExistingOrders] = useState<WorklistItem[]>([]);
  const [loadingOrders, setLoadingOrders] = useState(false);

  const programId = params.programId || config.programUid;
  const targetStage = params.programStage || config.orderStageUid || config.laboratoryStageUid;
  const targetStageLabel = stageName(targetStage, metadata);

  const loadPatientOrders = useCallback(async () => {
    if (!params.teiId) return;
    setLoadingOrders(true);
    try {
      const events = await fetchAllTrackerEvents(engine, {
        program: programId,
        trackedEntity: params.teiId,
        ouMode: orgUnitScope.ouMode,
      });
      const orderEvents = events.filter(
        (e) =>
          e.programStage === targetStage ||
          e.programStage === config.orderStageUid ||
          e.programStage === config.laboratoryStageUid
      );
      const sampleEvents = events.filter((e) => e.programStage === config.laboratoryStageUid);
      setExistingOrders(buildWorklistItems(orderEvents, sampleEvents, config));
    } catch (err) {
      console.error(err);
    } finally {
      setLoadingOrders(false);
    }
  }, [engine, params.teiId, programId, targetStage, config, orgUnitScope]);

  useEffect(() => {
    if (!params.teiId) return;
    let cancelled = false;
    fetchTrackedEntity(engine, params.teiId)
      .then((tei) => {
        if (cancelled) return;
        setPatient(tei);
        const enrollments = tei.enrollments || [];
        const matched =
          (params.enrollmentId
            ? enrollments.find((e) => e.enrollment === params.enrollmentId)
            : null) ||
          enrollments.find((e) => e.program === programId && e.status === "ACTIVE") ||
          enrollments[0];

        if (!params.enrollmentId && matched?.enrollment) {
          setEnrollmentId(matched.enrollment);
        }
        if (!params.orgUnitId) {
          setOrgUnitId(matched?.orgUnit || orgUnitScope.orgUnitId || "");
        }
      })
      .catch((err) => {
        console.error(err);
        if (!params.orgUnitId && orgUnitScope.orgUnitId) {
          setOrgUnitId(orgUnitScope.orgUnitId);
        }
      });

    loadPatientOrders();
    return () => {
      cancelled = true;
    };
  }, [
    engine,
    params.teiId,
    params.enrollmentId,
    params.orgUnitId,
    programId,
    orgUnitScope,
    loadPatientOrders,
  ]);

  const allTestCodes = useMemo(
    () =>
      Object.keys(metadata.tests).sort((a, b) =>
        testName(a, metadata).localeCompare(testName(b, metadata))
      ),
    [metadata]
  );

  const sampleTypesPresent = useMemo(() => {
    const codes = new Set<string>();
    Object.values(metadata.tests).forEach((t) => {
      if (t.sampleType) codes.add(t.sampleType);
    });
    return Array.from(codes).sort();
  }, [metadata.tests]);

  const filteredTests = useMemo(() => {
    const q = search.toLowerCase().trim();
    return allTestCodes.filter((code) => {
      const t = metadata.tests[code];
      if (sampleFilter !== "ALL" && t.sampleType !== sampleFilter) return false;
      if (!q) return true;
      const hay = `${t.name} ${t.fullName} ${code} ${sampleTypeName(
        t.sampleType,
        config
      )} ${t.parameters.join(" ")}`.toLowerCase();
      return hay.includes(q);
    });
  }, [allTestCodes, metadata.tests, search, sampleFilter, config]);

  if (!params.teiId) {
    return (
      <div className="max-w-[980px] mx-auto" data-testid="standalone-order-view">
        <NoticeBox error title="Missing required URL parameter">
          Pass <code>teiId</code> (or <code>trackedEntity</code>), <code>enrollmentId</code>, and
          optionally <code>programId</code>, <code>orgUnitId</code>, <code>programStage</code>, and{" "}
          <code>requestedFrom</code> in the URL query string.
          <div className="mt-2 font-mono text-xs">
            order.html?teiId=&lt;UID&gt;&amp;enrollmentId=&lt;UID&gt;&amp;programId=&lt;UID&gt;&amp;orgUnitId=&lt;UID&gt;
          </div>
        </NoticeBox>
      </div>
    );
  }

  const disp = getPatientDisplay(patient, config);
  const selectedCodes = Array.from(selectedTests);

  function toggleTest(code: string, checked: boolean) {
    setSelectedTests((prev) => {
      const next = new Set(prev);
      if (checked) next.add(code);
      else next.delete(code);
      return next;
    });
  }

  async function handleSubmitOrder() {
    if (submitting) return;
    const selected = Array.from(selectedTests);
    if (!selected.length) {
      onToast("Select at least one laboratory test.", "error");
      return;
    }
    if (!enrollmentId) {
      onToast("Missing enrollmentId — cannot create a tracker event without an enrollment.", "error");
      return;
    }
    if (!orgUnitId) {
      onToast("Missing orgUnitId — pass orgUnitId in the URL or assign a user org unit.", "error");
      return;
    }

    const resolvedCodes = selected.map((c) =>
      resolveOrderOptionCode(c, metadata.ordersMeta, metadata.tests)
    );
    const meta = metadata.ordersMeta;

    if (
      meta.optionSet &&
      meta.valueType &&
      meta.valueType !== "MULTI_TEXT" &&
      resolvedCodes.length > 1
    ) {
      onToast(
        `Multiple tests selected, but the orders data element uses single-select OptionSet ${meta.optionSet.id} (${meta.valueType}). Change Value Type to MULTI_TEXT in DHIS2, or select 1 test.`,
        "error"
      );
      return;
    }

    if (meta.optionSet?.options?.length) {
      const validSet = new Set(meta.optionSet.options.map((o) => o.code));
      const invalid = resolvedCodes.filter((c) => !validSet.has(c));
      if (invalid.length > 0) {
        onToast(
          `Test code(s) not found in OptionSet ${meta.optionSet.id}: ${invalid.join(", ")}`,
          "error"
        );
        return;
      }
    }

    const occurredAt = orderDate || todayIso();
    const eventId = generateUid();
    const dataValues = [
      { dataElement: config.dataElements.orders, value: serializeOrderCodes(resolvedCodes) },
    ];
    if (config.dataElements.requestedFrom && requestedFrom.trim()) {
      dataValues.push({
        dataElement: config.dataElements.requestedFrom,
        value: requestedFrom.trim(),
      });
    }

    const orderEvent: TrackerEvent = {
      event: eventId,
      trackedEntity: params.teiId,
      program: programId,
      programStage: targetStage,
      enrollment: enrollmentId,
      orgUnit: orgUnitId,
      occurredAt,
      status: "ACTIVE",
      dataValues,
    };

    setSubmitting(true);
    try {
      await mutateTracker({ importStrategy: "CREATE", events: [orderEvent] });
      const names = resolvedCodes.map((c) => testName(c, metadata)).join(", ");
      onToast("Laboratory order created.", "success");
      setCreatedBanner({ names, occurredAt, eventId });
      setSelectedTests(new Set());
      await loadPatientOrders();

      if (window.parent && window.parent !== window) {
        try {
          window.parent.postMessage({ type: "DHIS2_LAB_ORDER_CREATED", event: orderEvent }, "*");
        } catch {
          // ignore cross-origin restrictions
        }
      }
    } catch (err) {
      console.error(err);
      onToast(trackerErrorMessage(err, "Unable to submit the laboratory order."), "error");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="max-w-[980px] mx-auto space-y-4" data-testid="standalone-order-view">
      {/* Success confirmation banner */}
      {createdBanner && (
        <div
          role="status"
          className="bg-[#e1f3e8] border border-[#bce2cb] text-[#1f7a4d] rounded-lg px-4 py-3 text-[13.5px] leading-relaxed"
        >
          <strong>Lab order submitted.</strong> Ordered <strong>{createdBanner.names}</strong> on{" "}
          {createdBanner.occurredAt} (Event ID:{" "}
          <code className="font-mono bg-[rgba(16,27,32,0.07)] px-1.5 py-0.5 rounded text-xs">
            {createdBanner.eventId}
          </code>
          ).
        </div>
      )}

      {/* Patient context card */}
      <div className="bg-white border border-[#d7e0e0] rounded-xl p-5 shadow-xs">
        <div className="flex justify-between items-start gap-4 flex-wrap">
          <div>
            <div className="text-[19px] font-bold text-[#101b20]">
              {patient ? disp.name : `Patient ${params.teiId}`}
            </div>
            <div className="text-[12.5px] text-[#4c5c62] mt-1 flex flex-wrap gap-x-3.5 gap-y-1">
              <span>
                Patient ID{" "}
                <strong className="font-mono text-[#101b20]">
                  {disp.patientId || params.teiId}
                </strong>
              </span>
              {disp.age !== "" && <span>{disp.age} yrs</span>}
              {disp.dob && (
                <span>
                  DOB <strong className="text-[#101b20]">{disp.dob}</strong>
                </span>
              )}
              {disp.sex && <span>{disp.sex}</span>}
            </div>
          </div>
          <span className="text-[11.5px] text-[#4c5c62] bg-[#f5f8f8] border border-[#d7e0e0] rounded px-2.5 py-1">
            Target stage: <strong className="text-[#101b20]">{targetStageLabel}</strong>
          </span>
        </div>

        <div className="flex flex-wrap gap-1.5 mt-3 pt-3 border-t border-[#d7e0e0]">
          <span className="text-[11.5px] text-[#4c5c62] bg-[#f5f8f8] border border-[#d7e0e0] rounded px-2 py-0.5">
            TEI: <strong className="font-mono text-[#101b20]">{params.teiId}</strong>
          </span>
          <span className="text-[11.5px] text-[#4c5c62] bg-[#f5f8f8] border border-[#d7e0e0] rounded px-2 py-0.5">
            Enrollment: <strong className="font-mono text-[#101b20]">{enrollmentId || "—"}</strong>
          </span>
          <span className="text-[11.5px] text-[#4c5c62] bg-[#f5f8f8] border border-[#d7e0e0] rounded px-2 py-0.5">
            Program: <strong className="font-mono text-[#101b20]">{programId}</strong>
          </span>
          <span className="text-[11.5px] text-[#4c5c62] bg-[#f5f8f8] border border-[#d7e0e0] rounded px-2 py-0.5">
            Org Unit: <strong className="font-mono text-[#101b20]">{orgUnitId || "—"}</strong>
          </span>
        </div>
      </div>

      {/* Test selection & order form card */}
      <div className="bg-white border border-[#d7e0e0] rounded-xl p-5 shadow-xs">
        <div className="flex items-center justify-between gap-3 flex-wrap mb-3.5">
          <h2 className="text-[15px] font-bold text-[#101b20] m-0">Select laboratory tests</h2>
          <span className="text-xs text-[#4c5c62]">
            {filteredTests.length} of {allTestCodes.length} test
            {allTestCodes.length === 1 ? "" : "s"}
          </span>
        </div>

        {/* Search toolbar */}
        <div className="flex flex-wrap items-center gap-2.5 mb-3.5">
          <div className="relative flex-1 min-w-[240px]">
            <svg
              className="w-4 h-4 text-[#7c8b90] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
              viewBox="0 0 20 20"
              fill="none"
              aria-hidden="true"
            >
              <circle cx="8.5" cy="8.5" r="6" stroke="currentColor" strokeWidth="1.6" />
              <path
                d="M17 17l-4-4"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="round"
              />
            </svg>
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search test name, code, or parameter…"
              aria-label="Search laboratory tests"
              className="w-full pl-8 pr-3 py-2 text-sm border border-[#b7c6c6] rounded-md bg-white text-[#101b20] placeholder:text-[#7c8b90] focus:outline-none focus:ring-2 focus:ring-[#0b6e63]"
            />
          </div>
          {selectedTests.size > 0 && (
            <button
              type="button"
              onClick={() => setSelectedTests(new Set())}
              className="px-2.5 py-1.5 text-xs font-semibold text-[#07524a] bg-transparent hover:bg-[#e2f1ee] rounded cursor-pointer border-0"
            >
              Clear selection
            </button>
          )}
        </div>

        {/* Sample type filter pills */}
        {sampleTypesPresent.length > 0 && (
          <div className="flex flex-wrap gap-1.5 mb-3.5">
            <button
              type="button"
              onClick={() => setSampleFilter("ALL")}
              className={`px-3 py-1 rounded-full text-xs font-semibold border cursor-pointer transition-colors ${
                sampleFilter === "ALL"
                  ? "bg-[#0b6e63] text-white border-[#0b6e63]"
                  : "bg-[#f5f8f8] text-[#4c5c62] border-[#d7e0e0] hover:border-[#b7c6c6] hover:text-[#101b20]"
              }`}
            >
              All tests
            </button>
            {sampleTypesPresent.map((code) => (
              <button
                key={code}
                type="button"
                onClick={() => setSampleFilter(code)}
                className={`px-3 py-1 rounded-full text-xs font-semibold border cursor-pointer transition-colors ${
                  sampleFilter === code
                    ? "bg-[#0b6e63] text-white border-[#0b6e63]"
                    : "bg-[#f5f8f8] text-[#4c5c62] border-[#d7e0e0] hover:border-[#b7c6c6] hover:text-[#101b20]"
                }`}
              >
                {sampleTypeName(code, config)}
              </button>
            ))}
          </div>
        )}

        {/* Test catalog grid */}
        {allTestCodes.length === 0 ? (
          <div className="py-5 px-4 text-center text-sm text-[#4c5c62] bg-[#f9fbfb] border border-dashed border-[#b7c6c6] rounded-lg">
            No tests configured in testGroupSetUid.
          </div>
        ) : filteredTests.length === 0 ? (
          <div className="py-5 px-4 text-center text-sm text-[#4c5c62] bg-[#f9fbfb] border border-dashed border-[#b7c6c6] rounded-lg">
            No tests match your filter.
          </div>
        ) : (
          <div className="grid grid-cols-[repeat(auto-fill,minmax(250px,1fr))] gap-2.5">
            {filteredTests.map((code) => {
              const t = metadata.tests[code];
              const checked = selectedTests.has(code);
              const paramsText = t.parameters.join(", ");
              return (
                <label
                  key={code}
                  className={`flex items-start gap-2.5 border rounded-lg px-3 py-3 cursor-pointer select-none transition-colors ${
                    checked
                      ? "border-[#0b6e63] bg-[#e2f1ee]"
                      : "border-[#d7e0e0] bg-white hover:border-[#b7c6c6] hover:bg-[#fafcfc]"
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={(e) => toggleTest(code, e.target.checked)}
                    className="w-4 h-4 mt-0.5 accent-[#0b6e63] shrink-0 cursor-pointer"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="font-bold text-[13.5px] text-[#101b20] leading-snug">
                        {t.name}
                      </span>
                      <span className="font-mono text-[11px] text-[#4c5c62] shrink-0">{code}</span>
                    </div>
                    {t.sampleType && (
                      <div className="text-[11.5px] font-semibold text-[#07524a] mt-0.5">
                        {sampleTypeName(t.sampleType, config)}
                      </div>
                    )}
                    {paramsText && (
                      <div
                        className="text-[11.5px] text-[#4c5c62] truncate mt-0.5"
                        title={paramsText}
                      >
                        {paramsText}
                      </div>
                    )}
                  </div>
                </label>
              );
            })}
          </div>
        )}

        {/* Order metadata fields */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 mt-4 pt-4 border-t border-[#d7e0e0]">
          <div>
            <label
              htmlFor="standaloneOrderDate"
              className="block text-[12.5px] font-semibold text-[#4c5c62] mb-1.5"
            >
              Order date
            </label>
            <input
              id="standaloneOrderDate"
              type="date"
              value={orderDate}
              onChange={(e) => setOrderDate(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-[#b7c6c6] rounded-md bg-white text-[#101b20]"
            />
          </div>
          {config.dataElements.requestedFrom && (
            <div>
              <label
                htmlFor="standaloneRequestedFrom"
                className="block text-[12.5px] font-semibold text-[#4c5c62] mb-1.5"
              >
                Ordered from (clinic / stage)
              </label>
              <input
                id="standaloneRequestedFrom"
                type="text"
                value={requestedFrom}
                onChange={(e) => setRequestedFrom(e.target.value)}
                placeholder="e.g. OPD, ANC, Emergency"
                className="w-full px-3 py-2 text-sm border border-[#b7c6c6] rounded-md bg-white text-[#101b20]"
              />
            </div>
          )}
        </div>

        {/* Selected summary with removable chips */}
        {selectedCodes.length > 0 && (
          <div className="mt-3.5 p-3.5 bg-[#f5f8f8] border border-[#d7e0e0] rounded-lg">
            <div className="text-xs text-[#4c5c62]">
              <strong className="text-[#101b20]">
                {selectedCodes.length} test{selectedCodes.length === 1 ? "" : "s"} selected
              </strong>
            </div>
            <div className="flex flex-wrap gap-1.5 mt-2">
              {selectedCodes.map((code) => (
                <span
                  key={code}
                  className="inline-flex items-center gap-1.5 bg-white border border-[#b8d8d2] text-[#07524a] rounded-full pl-2.5 pr-2 py-0.5 text-xs font-semibold"
                >
                  <span>{testName(code, metadata)}</span>
                  <button
                    type="button"
                    aria-label={`Remove ${testName(code, metadata)}`}
                    onClick={() => toggleTest(code, false)}
                    className="bg-transparent border-0 p-0 text-sm leading-none text-[#4c5c62] hover:text-[#ac2b22] cursor-pointer"
                  >
                    &times;
                  </button>
                </span>
              ))}
            </div>
          </div>
        )}

        {/* Submit bar */}
        <div className="flex items-center justify-between flex-wrap gap-3 mt-4">
          <span className="text-xs text-[#4c5c62]">
            {selectedCodes.length > 0
              ? `Creates a new laboratory order event in ${targetStageLabel}.`
              : "Select one or more tests to place a laboratory order."}
          </span>
          <Button
            primary
            disabled={selectedCodes.length === 0 || submitting}
            onClick={handleSubmitOrder}
            dataTest="submit-standalone-order-btn"
          >
            {submitting ? "Submitting…" : "Submit lab order"}
          </Button>
        </div>
      </div>

      {/* Existing orders card */}
      <div className="bg-white border border-[#d7e0e0] rounded-xl p-5 shadow-xs">
        <div className="flex items-center justify-between gap-2 mb-3.5">
          <h2 className="text-[15px] font-bold text-[#101b20] m-0">
            Existing lab orders for this patient
          </h2>
          <Button secondary small onClick={loadPatientOrders}>
            Refresh
          </Button>
        </div>
        {loadingOrders ? (
          <div className="text-xs text-[#4c5c62]">Loading existing lab orders…</div>
        ) : existingOrders.length === 0 ? (
          <div className="py-5 text-center text-sm text-[#4c5c62] bg-[#f9fbfb] border border-dashed border-[#b7c6c6] rounded-lg">
            No laboratory orders recorded for this patient yet.
          </div>
        ) : (
          <div className="divide-y divide-[#d7e0e0]">
            {existingOrders.map((item) => {
              const e = item.sourceEvent;
              const explicitOrigin = config.dataElements.requestedFrom
                ? getDataValue(e, config.dataElements.requestedFrom)
                : null;
              return (
                <div
                  key={e.event}
                  className="flex items-start justify-between gap-3 py-2.5 first:pt-0 last:pb-0"
                >
                  <div>
                    <div className="font-semibold text-[13.5px] text-[#101b20]">
                      {item.tests.map((c) => testName(c, metadata)).join(", ")}
                    </div>
                    <div className="text-xs text-[#4c5c62] mt-0.5">
                      {e.occurredAt || ""}
                      {explicitOrigin ? ` · ${explicitOrigin}` : ""}
                      {" · "}
                      <span className="font-mono">{e.event}</span>
                      {item.samples.length > 0
                        ? ` · ${item.samples.length} sample${item.samples.length === 1 ? "" : "s"}`
                        : ""}
                    </div>
                  </div>
                  <StatusChip status={item.status} />
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
