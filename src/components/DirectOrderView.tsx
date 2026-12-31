import React, { useMemo, useState } from "react";
import { useDataEngine, useDataMutation } from "@dhis2/app-runtime";
import { Button, NoticeBox } from "@dhis2/ui";
import {
  SEARCH_TRACKED_ENTITIES_QUERY,
  TRACKER_MUTATION,
  fetchAllTrackerEvents,
  type DataEngineLike,
} from "../api/queries";
import type {
  LabConfig,
  LabMetadata,
  OrgUnitScope,
  TrackedEntity,
  TrackedEntityEnrollment,
  TrackerEvent,
  WorklistItem,
} from "../types/lab";
import {
  buildWorklistItems,
  generateUid,
  getPatientDisplay,
  resolveOrderOptionCode,
  serializeOrderCodes,
  testName,
  todayIso,
  trackerErrorMessage,
} from "../utils/labHelpers";
import { StatusChip } from "./StatusChip";

interface DirectOrderViewProps {
  config: LabConfig;
  metadata: LabMetadata;
  orgUnitScope: OrgUnitScope;
  onBack: () => void;
  onOrderCreated: (item: WorklistItem, patient: TrackedEntity) => void;
  onOpenExistingOrder: (orderId: string) => void;
  onToast: (message: string, type?: "success" | "error" | "warning" | "info") => void;
}

export const DirectOrderView: React.FC<DirectOrderViewProps> = ({
  config,
  metadata,
  orgUnitScope,
  onBack,
  onOrderCreated,
  onOpenExistingOrder,
  onToast,
}) => {
  const engine = useDataEngine() as unknown as DataEngineLike;
  const [mutateTracker] = useDataMutation(TRACKER_MUTATION);

  const [query, setQuery] = useState("");
  const [searching, setSearching] = useState(false);
  const [searchResults, setSearchResults] = useState<TrackedEntity[] | null>(null);
  const [searchError, setSearchError] = useState<string | null>(null);

  const [selectedPatient, setSelectedPatient] = useState<TrackedEntity | null>(null);
  const [selectedEnrollment, setSelectedEnrollment] = useState<TrackedEntityEnrollment | null>(null);
  const [checkingExisting, setCheckingExisting] = useState(false);
  const [existingOrders, setExistingOrders] = useState<WorklistItem[]>([]);
  const [showNewForm, setShowNewForm] = useState(false);

  const [selectedTests, setSelectedTests] = useState<Set<string>>(new Set());
  const [submitting, setSubmitting] = useState(false);

  const sortedTestCodes = useMemo(
    () =>
      Object.keys(metadata.tests).sort((a, b) =>
        testName(a, metadata).localeCompare(testName(b, metadata))
      ),
    [metadata]
  );

  async function handleSearch() {
    const trimmed = query.trim();
    if (!trimmed) {
      setSearchResults(null);
      return;
    }
    const attrUid = config.patientAttributes?.patientId;
    if (!attrUid) {
      onToast(
        "Set patientAttributes.patientId in the laboratory config to enable patient search.",
        "warning"
      );
      return;
    }

    setSearching(true);
    setSearchError(null);
    try {
      const res = await engine.query(SEARCH_TRACKED_ENTITIES_QUERY, {
        variables: {
          program: config.programUid,
          filter: `${attrUid}:like:${trimmed}`,
          ouMode: orgUnitScope.ouMode,
        },
      });
      const payload = res.entities as {
        trackedEntities?: TrackedEntity[];
        instances?: TrackedEntity[];
      };
      setSearchResults(payload?.trackedEntities || payload?.instances || []);
    } catch (err) {
      console.error(err);
      setSearchError(
        "Patient search failed. Check that patientAttributes.patientId in the config matches a real attribute UID."
      );
    } finally {
      setSearching(false);
    }
  }

  async function handleSelectPatient(tei: TrackedEntity) {
    const enrollment =
      (tei.enrollments || []).find(
        (e) => e.program === config.programUid && e.status === "ACTIVE"
      ) || null;
    setSelectedPatient(tei);
    setSelectedEnrollment(enrollment);
    setExistingOrders([]);
    setShowNewForm(false);
    setSelectedTests(new Set());

    if (!enrollment) return;

    setCheckingExisting(true);
    try {
      const events = await fetchAllTrackerEvents(engine, {
        program: config.programUid,
        trackedEntity: tei.trackedEntity,
        ouMode: orgUnitScope.ouMode,
      });
      const orderEvents = events.filter((e) => e.programStage === config.orderStageUid);
      const sampleEvents = events.filter((e) => e.programStage === config.laboratoryStageUid);
      const items = buildWorklistItems(orderEvents, sampleEvents, config);
      setExistingOrders(items);
      if (items.length === 0) {
        setShowNewForm(true);
      }
    } catch (err) {
      console.error(err);
      setShowNewForm(true);
    } finally {
      setCheckingExisting(false);
    }
  }

  function resetPatientSelection() {
    setSelectedPatient(null);
    setSelectedEnrollment(null);
    setExistingOrders([]);
    setShowNewForm(false);
    setSelectedTests(new Set());
  }

  async function handleCreateDirectOrder() {
    if (!selectedPatient || !selectedEnrollment) return;
    const selected = Array.from(selectedTests);
    if (!selected.length) {
      onToast("Select at least one test.", "error");
      return;
    }

    const resolvedCodes = selected.map((c) =>
      resolveOrderOptionCode(c, metadata.ordersMeta, metadata.tests)
    );
    const eventId = generateUid();
    const orderEvent: TrackerEvent = {
      event: eventId,
      trackedEntity: selectedPatient.trackedEntity,
      program: config.programUid,
      programStage: config.orderStageUid,
      enrollment: selectedEnrollment.enrollment,
      orgUnit: selectedEnrollment.orgUnit,
      occurredAt: todayIso(),
      status: "ACTIVE",
      dataValues: [
        { dataElement: config.dataElements.orders, value: serializeOrderCodes(resolvedCodes) },
      ],
    };

    setSubmitting(true);
    try {
      await mutateTracker({ importStrategy: "CREATE", events: [orderEvent] });
      const disp = getPatientDisplay(selectedPatient, config);
      onToast("Order registered.", "success");
      onOrderCreated(
        {
          sourceEvent: orderEvent,
          tests: resolvedCodes,
          samples: [],
          status: "ORDERED",
          patientName: disp.name,
          patientId: disp.patientId,
        },
        selectedPatient
      );
    } catch (err) {
      console.error(err);
      onToast(trackerErrorMessage(err, "Unable to register the order."), "error");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="bg-white border border-[#d7e0e0] rounded-xl p-5 shadow-xs" data-testid="direct-order-view">
      <Button secondary small onClick={onBack}>
        &larr; Worklist
      </Button>

      <h2 className="text-[15px] font-bold text-[#101b20] mt-4 mb-1">Register a walk-in test</h2>
      <p className="text-xs text-[#4c5c62] mb-4">
        For patients requesting a lab test directly without a clinician&apos;s order from another stage.
        The patient must already be registered and enrolled in the program.
      </p>

      {!selectedPatient ? (
        <div>
          <label htmlFor="directSearchBox" className="block text-xs font-semibold text-[#4c5c62] mb-1.5">
            Search by patient ID
          </label>
          <div className="flex gap-2 max-w-lg">
            <input
              id="directSearchBox"
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") handleSearch();
              }}
              placeholder="Enter patient ID (e.g. PT-1001)"
              className="flex-1 px-3 py-2 text-sm border border-[#b7c6c6] rounded-md"
            />
            <Button primary small disabled={searching} onClick={handleSearch}>
              {searching ? "Searching…" : "Search"}
            </Button>
          </div>

          {searchError && (
            <div className="mt-3">
              <NoticeBox warning title="Search failed">
                {searchError}
              </NoticeBox>
            </div>
          )}

          {searchResults && (
            <div className="mt-3 space-y-2">
              {searchResults.length === 0 ? (
                <div className="py-5 text-center text-sm text-[#4c5c62] bg-[#f9fbfb] border border-dashed border-[#b7c6c6] rounded-lg">
                  No patients found for that ID.
                </div>
              ) : (
                searchResults.map((tei) => {
                  const disp = getPatientDisplay(tei, config);
                  return (
                    <div
                      key={tei.trackedEntity}
                      className="flex items-center justify-between gap-3 border border-[#d7e0e0] rounded-md px-3.5 py-2.5"
                    >
                      <div>
                        <div className="font-semibold text-sm text-[#101b20]">{disp.name}</div>
                        <div className="text-xs font-mono text-[#4c5c62]">
                          ID {disp.patientId}
                          {disp.age !== "" ? ` · ${disp.age} yrs` : ""}
                          {disp.sex ? ` · ${disp.sex}` : ""}
                        </div>
                      </div>
                      <Button primary small onClick={() => handleSelectPatient(tei)}>
                        Select
                      </Button>
                    </div>
                  );
                })
              )}
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-3 bg-[#e2f1ee] border border-[#bfdcd6] rounded-lg p-3.5">
            <div>
              <div className="font-bold text-sm text-[#101b20]">
                {getPatientDisplay(selectedPatient, config).name}
              </div>
              <div className="text-xs text-[#4c5c62]">
                ID {getPatientDisplay(selectedPatient, config).patientId}
              </div>
            </div>
            <Button secondary small onClick={resetPatientSelection}>
              Change patient
            </Button>
          </div>

          {!selectedEnrollment ? (
            <NoticeBox warning title="No active enrollment">
              This patient isn&apos;t actively enrolled in the program, so a lab order can&apos;t be
              created for them here yet.
            </NoticeBox>
          ) : checkingExisting ? (
            <div className="text-xs text-[#4c5c62]">Checking for existing lab activity…</div>
          ) : existingOrders.length > 0 && !showNewForm ? (
            <div className="space-y-3">
              <NoticeBox title="Existing lab activity found">
                This patient already has lab activity on record. Open one to add tests to it, or
                register a separate new order below.
              </NoticeBox>
              <div className="space-y-2">
                {existingOrders.map((item) => (
                  <div
                    key={item.sourceEvent.event}
                    className="flex items-center justify-between gap-3 border border-[#d7e0e0] rounded-md px-3.5 py-2.5"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <strong className="text-sm">
                          {item.tests.length
                            ? item.tests.map((c) => testName(c, metadata)).join(", ")
                            : item.sourceEvent.event}
                        </strong>
                        <StatusChip status={item.status} />
                      </div>
                      <div className="text-xs font-mono text-[#4c5c62] mt-0.5">
                        {item.sourceEvent.occurredAt || ""} &middot; {item.sourceEvent.event}
                      </div>
                    </div>
                    <Button
                      primary
                      small
                      onClick={() => onOpenExistingOrder(item.sourceEvent.event)}
                    >
                      Open
                    </Button>
                  </div>
                ))}
              </div>
              <Button secondary small onClick={() => setShowNewForm(true)}>
                Register a new order instead
              </Button>
            </div>
          ) : (
            <div>
              <div className="text-xs font-semibold text-[#4c5c62] mb-2">Tests to order</div>
              <div className="space-y-1.5 mb-3">
                {sortedTestCodes.map((code) => (
                  <label key={code} className="flex items-center gap-2.5 text-sm cursor-pointer">
                    <input
                      type="checkbox"
                      checked={selectedTests.has(code)}
                      onChange={(e) => {
                        setSelectedTests((prev) => {
                          const next = new Set(prev);
                          if (e.target.checked) next.add(code);
                          else next.delete(code);
                          return next;
                        });
                      }}
                      className="accent-[#0b6e63]"
                    />
                    <span>{testName(code, metadata)}</span>
                  </label>
                ))}
              </div>
              <p className="text-xs text-[#4c5c62] mb-3">
                Sample collection happens next, on the order screen — same as any other order.
              </p>
              <Button
                primary
                small
                disabled={submitting || selectedTests.size === 0}
                onClick={handleCreateDirectOrder}
                dataTest="create-direct-order-btn"
              >
                {submitting ? "Registering…" : "Register order"}
              </Button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
