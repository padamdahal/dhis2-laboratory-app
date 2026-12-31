import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useDataEngine, useDataMutation } from "@dhis2/app-runtime";
import { Button, NoticeBox } from "@dhis2/ui";
import {
  ORG_UNIT_BY_ID_QUERY,
  TRACKER_MUTATION,
  fetchAllTrackerEvents,
  fetchTrackedEntity,
  type DataEngineLike,
} from "../api/queries";
import type {
  IndividualTestEntry,
  LabConfig,
  LabMetadata,
  OrgUnitRef,
  OrgUnitScope,
  PanelCatalogEntry,
  StandaloneOrderParams,
  TrackedEntity,
  TrackerEvent,
  WorklistItem,
} from "../types/lab";
import {
  buildOrderEventDataValues,
  buildWorklistItems,
  generateUid,
  getDataValue,
  getPatientDisplay,
  resolveOrderOptionCode,
  sampleTypeName,
  testName,
  todayIso,
  togglePanelSelection,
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
  const [orgUnitName, setOrgUnitName] = useState("");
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

  useEffect(() => {
    if (!orgUnitId) {
      setOrgUnitName("");
      return;
    }
    let cancelled = false;
    if (orgUnitId === orgUnitScope.orgUnitId && orgUnitScope.orgUnitName) {
      setOrgUnitName(orgUnitScope.orgUnitName);
    }
    engine
      .query(ORG_UNIT_BY_ID_QUERY, { variables: { id: orgUnitId } })
      .then((res) => {
        if (cancelled) return;
        const ou = res.orgUnit as OrgUnitRef | undefined;
        const resolved = ou?.displayName || ou?.name || ou?.displayShortName || ou?.shortName || "";
        if (resolved) setOrgUnitName(resolved);
      })
      .catch(() => {
        // Keep existing fallback name if orgUnit lookup fails
      });
    return () => {
      cancelled = true;
    };
  }, [engine, orgUnitId, orgUnitScope.orgUnitId, orgUnitScope.orgUnitName]);

  const hasAllTestsCatalog = Boolean(config.allTests && metadata.individualTests.length > 0);

  const sortedPanels = useMemo<PanelCatalogEntry[]>(
    () => [...metadata.panels].sort((a, b) => a.name.localeCompare(b.name)),
    [metadata.panels]
  );

  const sortedIndividualTests = useMemo<IndividualTestEntry[]>(
    () => [...metadata.individualTests].sort((a, b) => a.name.localeCompare(b.name)),
    [metadata.individualTests]
  );

  const panelNameByCode = useMemo(() => {
    const map: Record<string, string> = {};
    metadata.panels.forEach((p) => {
      map[p.code] = p.name;
    });
    return map;
  }, [metadata.panels]);

  const allTestCodes = useMemo(
    () =>
      Object.keys(metadata.tests).sort((a, b) =>
        testName(a, metadata).localeCompare(testName(b, metadata))
      ),
    [metadata]
  );

  const sampleTypesPresent = useMemo(() => {
    const codes = new Set<string>();
    if (hasAllTestsCatalog) {
      metadata.panels.forEach((p) => {
        if (p.sampleType) codes.add(p.sampleType);
      });
      metadata.individualTests.forEach((t) => {
        if (t.sampleType) codes.add(t.sampleType);
      });
    } else {
      Object.values(metadata.tests).forEach((t) => {
        if (t.sampleType) codes.add(t.sampleType);
      });
    }
    return Array.from(codes).sort();
  }, [hasAllTestsCatalog, metadata.panels, metadata.individualTests, metadata.tests]);

  const filteredPanels = useMemo(() => {
    if (!hasAllTestsCatalog) return [];
    const q = search.toLowerCase().trim();
    return sortedPanels.filter((panel) => {
      if (sampleFilter !== "ALL") {
        const panelMatchesSample =
          panel.sampleType === sampleFilter ||
          panel.testCodes.some((code) => metadata.tests[code]?.sampleType === sampleFilter);
        if (!panelMatchesSample) return false;
      }
      if (!q) return true;
      const hay = `${panel.name} ${panel.fullName} ${panel.code} ${sampleTypeName(
        panel.sampleType,
        config
      )} ${panel.parameters.join(" ")} ${panel.testCodes.join(" ")}`.toLowerCase();
      return hay.includes(q);
    });
  }, [hasAllTestsCatalog, sortedPanels, search, sampleFilter, metadata.tests, config]);

  const filteredIndividualTests = useMemo(() => {
    if (!hasAllTestsCatalog) return [];
    const q = search.toLowerCase().trim();
    return sortedIndividualTests.filter((t) => {
      if (sampleFilter !== "ALL" && t.sampleType !== sampleFilter) return false;
      if (!q) return true;
      const panelLabels = t.panelCodes.map((pc) => panelNameByCode[pc] || pc).join(" ");
      const hay = `${t.name} ${t.fullName} ${t.code} ${sampleTypeName(
        t.sampleType,
        config
      )} ${panelLabels}`.toLowerCase();
      return hay.includes(q);
    });
  }, [hasAllTestsCatalog, sortedIndividualTests, search, sampleFilter, panelNameByCode, config]);

  const filteredTests = useMemo(() => {
    if (hasAllTestsCatalog) return [];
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
  }, [hasAllTestsCatalog, allTestCodes, metadata.tests, search, sampleFilter, config]);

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

  const fullySelectedPanels = hasAllTestsCatalog
    ? sortedPanels.filter(
        (p) => p.testCodes.length > 0 && p.testCodes.every((code) => selectedTests.has(code))
      )
    : [];

  function toggleTest(code: string, checked: boolean) {
    setSelectedTests((prev) => {
      const next = new Set(prev);
      if (checked) next.add(code);
      else next.delete(code);
      return next;
    });
  }

  function handleTogglePanel(panel: PanelCatalogEntry) {
    setSelectedTests((prev) => togglePanelSelection(prev, panel, sortedPanels));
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
    const dataValues = buildOrderEventDataValues(config, resolvedCodes, requestedFrom);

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
            {disp.patientId && (
              <div className="text-[12.5px] text-[#4c5c62] mt-0.5">
                Patient ID{" "}
                <strong className="font-mono text-[#101b20]">{disp.patientId}</strong>
              </div>
            )}
          </div>
          {orgUnitName && (
            <span className="text-xs text-[#4c5c62] bg-[#f5f8f8] border border-[#d7e0e0] rounded-md px-2.5 py-1">
              Org Unit: <strong className="text-[#101b20]">{orgUnitName}</strong>
            </span>
          )}
        </div>

        {(() => {
          const detailItems: Array<{ key: string; label: string; value: string }> = [];
          const seenLabels = new Set<string>();
          const pushItem = (key: string, label: string, value: string) => {
            if (!value) return;
            const norm = label.trim().toLowerCase();
            if (seenLabels.has(norm)) return;
            seenLabels.add(norm);
            detailItems.push({ key, label, value });
          };

          if (disp.dob) {
            pushItem(
              "dob",
              "Date of Birth",
              disp.age !== "" ? `${disp.dob} (${disp.age} yrs)` : disp.dob
            );
          } else if (disp.age !== "") {
            pushItem("age", "Age", `${disp.age} yrs`);
          }
          if (disp.sex) {
            pushItem("gender", "Gender", disp.sex);
          }
          disp.extraAttributes.forEach((attr) => {
            pushItem(attr.key, attr.label, attr.value);
          });

          if (!detailItems.length) return null;
          return (
            <dl
              className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-x-5 gap-y-2.5 mt-3.5 pt-3.5 border-t border-[#d7e0e0] m-0"
              data-testid="patient-attributes-grid"
            >
              {detailItems.map((item) => (
                <div key={item.key} className="min-w-0">
                  <dt className="text-[11px] font-semibold uppercase tracking-wide text-[#7c8b90]">
                    {item.label}
                  </dt>
                  <dd className="text-[13px] font-medium text-[#101b20] m-0 mt-0.5 break-words">
                    {item.value}
                  </dd>
                </div>
              ))}
            </dl>
          );
        })()}
      </div>

      {/* Test selection & order form card */}
      <div className="bg-white border border-[#d7e0e0] rounded-xl p-5 shadow-xs">
        <div className="flex items-center justify-between gap-3 flex-wrap mb-3.5">
          <h2 className="text-[15px] font-bold text-[#101b20] m-0">Select laboratory tests</h2>
          <span className="text-xs text-[#4c5c62]">
            {hasAllTestsCatalog ? (
              <>
                {sortedPanels.length > 0 && (
                  <>
                    {filteredPanels.length} of {sortedPanels.length} panel
                    {sortedPanels.length === 1 ? "" : "s"} &middot;{" "}
                  </>
                )}
                {filteredIndividualTests.length} of {sortedIndividualTests.length} test
                {sortedIndividualTests.length === 1 ? "" : "s"}
              </>
            ) : (
              <>
                {filteredTests.length} of {allTestCodes.length} test
                {allTestCodes.length === 1 ? "" : "s"}
              </>
            )}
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
              placeholder={
                hasAllTestsCatalog
                  ? "Search panel, test name, or code…"
                  : "Search test name, code, or parameter…"
              }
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
          <div className="flex flex-wrap gap-1.5 mb-4">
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

        {/* Panels + All Individual Tests catalog (when config.allTests is configured) */}
        {hasAllTestsCatalog ? (
          <div>
            {sortedPanels.length > 0 && (
              <section aria-label="Laboratory panels" data-testid="panels-section">
                <div className="flex items-baseline justify-between gap-2 mb-2.5">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-[#4c5c62] m-0">
                    Panels
                  </h3>
                  <span className="text-[11.5px] text-[#7c8b90]">
                    Selecting a panel auto-selects its individual tests below
                  </span>
                </div>

                {filteredPanels.length === 0 ? (
                  <div className="py-4 px-4 text-center text-xs text-[#4c5c62] bg-[#f9fbfb] border border-dashed border-[#b7c6c6] rounded-lg">
                    No panels match your filter.
                  </div>
                ) : (
                  <div className="grid grid-cols-[repeat(auto-fill,minmax(250px,1fr))] gap-2.5">
                    {filteredPanels.map((panel) => {
                      const totalCount = panel.testCodes.length;
                      const selectedCount = panel.testCodes.filter((c) =>
                        selectedTests.has(c)
                      ).length;
                      const isFull = totalCount > 0 && selectedCount === totalCount;
                      const isPartial = selectedCount > 0 && selectedCount < totalCount;
                      const paramsText = panel.parameters.join(", ");

                      return (
                        <label
                          key={panel.id}
                          data-testid={`panel-card-${panel.code}`}
                          className={`flex items-start gap-2.5 border rounded-lg px-3 py-3 cursor-pointer select-none transition-colors ${
                            isFull
                              ? "border-[#0b6e63] bg-[#e2f1ee]"
                              : isPartial
                                ? "border-[#0b6e63]/60 bg-[#f2f9f7]"
                                : "border-[#d7e0e0] bg-white hover:border-[#b7c6c6] hover:bg-[#fafcfc]"
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={isFull}
                            ref={(el) => {
                              if (el) el.indeterminate = isPartial;
                            }}
                            onChange={() => handleTogglePanel(panel)}
                            className="w-4 h-4 mt-0.5 accent-[#0b6e63] shrink-0 cursor-pointer"
                          />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-baseline justify-between gap-2">
                              <span className="font-bold text-[13.5px] text-[#101b20] leading-snug">
                                {panel.name}
                              </span>
                              <span className="font-mono text-[11px] text-[#4c5c62] shrink-0">
                                {panel.code}
                              </span>
                            </div>
                            <div className="flex items-center justify-between gap-2 mt-0.5">
                              {panel.sampleType ? (
                                <span className="text-[11.5px] font-semibold text-[#07524a]">
                                  {sampleTypeName(panel.sampleType, config)}
                                </span>
                              ) : (
                                <span />
                              )}
                              <span className="text-[11px] font-semibold text-[#4c5c62]">
                                {isPartial
                                  ? `${selectedCount}/${totalCount} selected`
                                  : `${totalCount} test${totalCount === 1 ? "" : "s"}`}
                              </span>
                            </div>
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
              </section>
            )}

            <section
              aria-label="All individual tests"
              data-testid="all-tests-section"
              className={sortedPanels.length > 0 ? "mt-5 pt-4 border-t border-[#d7e0e0]" : ""}
            >
              <div className="flex items-baseline justify-between gap-2 mb-2.5">
                <h3 className="text-xs font-bold uppercase tracking-wider text-[#4c5c62] m-0">
                  All tests
                </h3>
                <span className="text-[11.5px] text-[#7c8b90]">
                  Add or remove individual tests
                </span>
              </div>

              {filteredIndividualTests.length === 0 ? (
                <div className="py-5 px-4 text-center text-sm text-[#4c5c62] bg-[#f9fbfb] border border-dashed border-[#b7c6c6] rounded-lg">
                  No individual tests match your filter.
                </div>
              ) : (
                <div className="grid grid-cols-[repeat(auto-fill,minmax(250px,1fr))] gap-2.5">
                  {filteredIndividualTests.map((t) => {
                    const checked = selectedTests.has(t.code);
                    const panelLabels = t.panelCodes
                      .map((pc) => panelNameByCode[pc] || pc)
                      .join(", ");
                    return (
                      <label
                        key={t.id}
                        data-testid={`test-card-${t.code}`}
                        className={`flex items-start gap-2.5 border rounded-lg px-3 py-2.5 cursor-pointer select-none transition-colors ${
                          checked
                            ? "border-[#0b6e63] bg-[#e2f1ee]"
                            : "border-[#d7e0e0] bg-white hover:border-[#b7c6c6] hover:bg-[#fafcfc]"
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) => toggleTest(t.code, e.target.checked)}
                          className="w-4 h-4 mt-0.5 accent-[#0b6e63] shrink-0 cursor-pointer"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-baseline justify-between gap-2">
                            <span className="font-semibold text-[13.5px] text-[#101b20] leading-snug">
                              {t.name}
                            </span>
                            {t.code !== t.id && (
                              <span className="font-mono text-[11px] text-[#4c5c62] shrink-0">
                                {t.code}
                              </span>
                            )}
                          </div>
                          {t.sampleType && (
                            <div className="text-[11.5px] font-semibold text-[#07524a] mt-0.5">
                              {sampleTypeName(t.sampleType, config)}
                            </div>
                          )}
                          {panelLabels && (
                            <div
                              className="text-[11px] text-[#4c5c62] truncate mt-0.5"
                              title={`Part of ${panelLabels}`}
                            >
                              Panel: {panelLabels}
                            </div>
                          )}
                        </div>
                      </label>
                    );
                  })}
                </div>
              )}
            </section>
          </div>
        ) : allTestCodes.length === 0 ? (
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
            <div className="flex items-center justify-between flex-wrap gap-2 text-xs text-[#4c5c62]">
              <strong className="text-[#101b20]">
                {selectedCodes.length} test{selectedCodes.length === 1 ? "" : "s"} selected
              </strong>
              {fullySelectedPanels.length > 0 && (
                <span>
                  Panels:{" "}
                  <strong className="text-[#07524a]">
                    {fullySelectedPanels.map((p) => p.name).join(", ")}
                  </strong>
                </span>
              )}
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
              ? `Ready to submit ${selectedCodes.length} test${selectedCodes.length === 1 ? "" : "s"} for this patient.`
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
