import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useConfig, useDataEngine, useDataMutation } from "@dhis2/app-runtime";
import {
  AlertBar,
  AlertStack,
  Button,
  CircularLoader,
  CssReset,
  CssVariables,
  NoticeBox,
} from "@dhis2/ui";
import {
  ORG_UNIT_BY_ID_QUERY,
  TRACKER_MUTATION,
  fetchAllTrackerEvents,
  fetchTrackedEntity,
  type DataEngineLike,
} from "./api/queries";
import {
  openAppShellServerSwitcher,
  resetToLocalDevServer,
  type DevProxyStatus,
} from "./utils/shellConfig";
import { DirectOrderView } from "./components/DirectOrderView";
import { OrderDetailView } from "./components/OrderDetailView";
import { StandaloneOrderView } from "./components/StandaloneOrderView";
import { WorklistView } from "./components/WorklistView";
import { useLabBootstrap } from "./hooks/useLabBootstrap";
import type { ToastItem, TrackedEntity, WorklistItem } from "./types/lab";
import {
  buildLabReportHtml,
  buildWorklistItems,
  deriveOrderStatus,
  getDataValue,
  getPatientDisplay,
  isPendingOrder,
  lookbackCutoffIso,
  parseStandaloneOrderParams,
  pickLabel,
  printHtmlDocument,
  trackerErrorMessage,
} from "./utils/labHelpers";

type ActiveView = "worklist" | "order" | "direct";

interface LabAppProps {
  /** Optional location override for testing standalone order mode cleanly */
  initialSearch?: string;
  initialPathname?: string;
  /** Optional dev proxy connection info when running in local App Shell dev mode */
  devProxyStatus?: DevProxyStatus | null;
}

export const App: React.FC<LabAppProps> = ({
  initialSearch,
  initialPathname,
  devProxyStatus,
}) => {
  const searchStr =
    initialSearch !== undefined
      ? initialSearch
      : typeof window !== "undefined"
        ? window.location.search
        : "";
  const pathnameStr =
    initialPathname !== undefined
      ? initialPathname
      : typeof window !== "undefined"
        ? window.location.pathname
        : "/";

  const standaloneParams = useMemo(
    () => parseStandaloneOrderParams(searchStr, pathnameStr),
    [searchStr, pathnameStr]
  );

  const engine = useDataEngine() as unknown as DataEngineLike;
  const [mutateTracker] = useDataMutation(TRACKER_MUTATION);
  const runtimeConfig = useConfig();
  const appName = runtimeConfig?.appName || "Laboratory";
  const isRemoteDevServer = devProxyStatus?.mode === "remote" && Boolean(devProxyStatus.targetUrl);
  const remoteServerLabel = useMemo(() => {
    if (!devProxyStatus?.targetUrl) return "";
    try {
      const parsed = new URL(devProxyStatus.targetUrl);
      const suffix = parsed.pathname && parsed.pathname !== "/" ? parsed.pathname : "";
      return `${parsed.host}${suffix}`;
    } catch {
      return devProxyStatus.targetUrl;
    }
  }, [devProxyStatus?.targetUrl]);

  const { loading, errorMessage, user, config, metadata, orgUnitScope } = useLabBootstrap(
    standaloneParams.programId || undefined
  );

  const [activeView, setActiveView] = useState<ActiveView>("worklist");
  const [worklist, setWorklist] = useState<WorklistItem[]>([]);
  const [worklistLoading, setWorklistLoading] = useState<boolean>(false);
  const [lookbackDays, setLookbackDays] = useState<number>(30);
  const [currentOrderId, setCurrentOrderId] = useState<string | null>(null);
  const [patientCache, setPatientCache] = useState<Record<string, TrackedEntity>>({});
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const fetchingPatientsRef = useRef<Set<string>>(new Set());
  const orgUnitNameCacheRef = useRef<Record<string, string>>({});

  const addToast = useCallback(
    (message: string, type: ToastItem["type"] = "info") => {
      const id = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      setToasts((prev) => [...prev, { id, message, type }]);
    },
    []
  );

  const removeToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  /**
   * Loads laboratory worklist events at load time using the logged-in user's
   * organisation unit with `ouMode=ACCESSIBLE`.
   */
  const loadWorklist = useCallback(async () => {
    if (!config || !orgUnitScope) return;
    setWorklistLoading(true);
    try {
      const cutoff = lookbackCutoffIso(lookbackDays);
      const sameStage = config.orderStageUid === config.laboratoryStageUid;
      let orderEvents;
      let sampleEvents;

      if (sameStage) {
        const events = await fetchAllTrackerEvents(engine, {
          program: config.programUid,
          programStage: config.orderStageUid,
          ouMode: orgUnitScope.ouMode,
          occurredAfter: cutoff,
        });
        orderEvents = events;
        sampleEvents = events;
      } else {
        [orderEvents, sampleEvents] = await Promise.all([
          fetchAllTrackerEvents(engine, {
            program: config.programUid,
            programStage: config.orderStageUid,
            ouMode: orgUnitScope.ouMode,
            occurredAfter: cutoff,
          }),
          fetchAllTrackerEvents(engine, {
            program: config.programUid,
            programStage: config.laboratoryStageUid,
            ouMode: orgUnitScope.ouMode,
            occurredAfter: cutoff,
          }),
        ]);
      }

      const items = buildWorklistItems(orderEvents, sampleEvents, config);
      setWorklist(items);
    } catch (err) {
      console.error("Failed to load worklist:", err);
      addToast("Unable to load the laboratory worklist.", "error");
    } finally {
      setWorklistLoading(false);
    }
  }, [config, orgUnitScope, lookbackDays, engine, addToast]);

  useEffect(() => {
    if (!standaloneParams.isStandalone && config && metadata && orgUnitScope) {
      loadWorklist();
    }
  }, [standaloneParams.isStandalone, config, metadata, orgUnitScope, loadWorklist]);

  // Hydrate patient names & IDs lazily for worklist items
  useEffect(() => {
    if (!config || !worklist.length) return;
    const missingTeis = Array.from(
      new Set(
        worklist
          .map((w) => w.sourceEvent.trackedEntity)
          .filter((id) => id && !patientCache[id] && !fetchingPatientsRef.current.has(id))
      )
    );
    if (!missingTeis.length) return;

    missingTeis.forEach((id) => fetchingPatientsRef.current.add(id));

    Promise.allSettled(
      missingTeis.map(async (id) => {
        const tei = await fetchTrackedEntity(engine, id);
        return { id, tei };
      })
    ).then((results) => {
      const updates: Record<string, TrackedEntity> = {};
      results.forEach((r) => {
        if (r.status === "fulfilled") {
          updates[r.value.id] = r.value.tei;
        }
      });
      if (Object.keys(updates).length) {
        setPatientCache((prev) => ({ ...prev, ...updates }));
      }
    });
  }, [worklist, patientCache, config, engine]);

  // Merge hydrated patient names onto worklist items without mutating state
  const hydratedWorklist = useMemo(() => {
    if (!config) return worklist;
    return worklist.map((item) => {
      const tei = patientCache[item.sourceEvent.trackedEntity];
      if (!tei) return item;
      const disp = getPatientDisplay(tei, config);
      return {
        ...item,
        patientName: disp.name,
        patientId: disp.patientId,
      };
    });
  }, [worklist, patientCache, config]);

  const currentOrder = useMemo(
    () =>
      currentOrderId
        ? hydratedWorklist.find((w) => w.sourceEvent.event === currentOrderId) || null
        : null,
    [hydratedWorklist, currentOrderId]
  );

  const refreshOrderData = useCallback(
    async (orderEventId: string) => {
      if (!config || !orgUnitScope) return;
      const target = worklist.find((w) => w.sourceEvent.event === orderEventId);
      if (!target) return;

      const labEvents = await fetchAllTrackerEvents(engine, {
        program: config.programUid,
        programStage: config.laboratoryStageUid,
        trackedEntity: target.sourceEvent.trackedEntity,
        ouMode: orgUnitScope.ouMode,
      });

      const linkDe = config.dataElements.orderEvent || config.dataElements.opdEvent;
      const linkedSamples = labEvents.filter(
        (e) => linkDe && getDataValue(e, linkDe) === orderEventId
      );
      const nextStatus = deriveOrderStatus(linkedSamples, config);

      setWorklist((prev) =>
        prev.map((item) =>
          item.sourceEvent.event === orderEventId
            ? { ...item, samples: linkedSamples, status: nextStatus }
            : item
        )
      );
    },
    [config, orgUnitScope, worklist, engine]
  );

  const resolveOrgUnitName = useCallback(
    async (uid: string): Promise<string> => {
      if (!uid) return "";
      if (orgUnitNameCacheRef.current[uid]) return orgUnitNameCacheRef.current[uid];
      try {
        const res = await engine.query(ORG_UNIT_BY_ID_QUERY, { variables: { id: uid } });
        const ou = res.orgUnit as {
          name?: string;
          shortName?: string;
          displayName?: string;
          displayShortName?: string;
        };
        const label = pickLabel(ou);
        orgUnitNameCacheRef.current[uid] = label;
        return label;
      } catch {
        return "";
      }
    },
    [engine]
  );

  const handlePrintReport = useCallback(
    async (order: WorklistItem, existingPatient?: TrackedEntity | null) => {
      if (!config || !metadata) return;
      const verifiedSamples = order.samples.filter(
        (s) => (getDataValue(s, config.dataElements.status) || "") === "VERIFIED"
      );
      if (!verifiedSamples.length) {
        addToast(
          "No verified results yet on this order — only verified results can be printed for a patient.",
          "warning"
        );
        return;
      }

      let tei: TrackedEntity | null =
        existingPatient || patientCache[order.sourceEvent.trackedEntity] || null;
      if (!tei) {
        try {
          const fetched = await fetchTrackedEntity(engine, order.sourceEvent.trackedEntity);
          tei = fetched;
          setPatientCache((prev) => ({ ...prev, [order.sourceEvent.trackedEntity]: fetched }));
        } catch {
          tei = null;
        }
      }

      const facilityName = await resolveOrgUnitName(order.sourceEvent.orgUnit);
      const patientDisplay = tei
        ? getPatientDisplay(tei, config)
        : {
            name: order.patientName || `Patient ${order.sourceEvent.trackedEntity}`,
            patientId: order.patientId || order.sourceEvent.trackedEntity,
            age: "" as const,
            dob: "",
            sex: "",
            address: "",
            ward: "",
            contactNumber: "",
            extraAttributes: [],
          };

      const html = buildLabReportHtml({
        facilityName,
        order,
        patientDisplay,
        verifiedSamples,
        config,
        metadata,
      });
      printHtmlDocument(html);
    },
    [config, metadata, patientCache, engine, resolveOrgUnitName, addToast]
  );

  const handleDeletePendingOrder = useCallback(
    async (order: WorklistItem): Promise<boolean> => {
      if (!isPendingOrder(order)) {
        addToast("Only pending orders with no collected samples can be deleted.", "warning");
        return false;
      }
      try {
        await mutateTracker({
          importStrategy: "DELETE",
          events: [order.sourceEvent],
        });
        setWorklist((prev) =>
          prev.filter((item) => item.sourceEvent.event !== order.sourceEvent.event)
        );
        if (currentOrderId === order.sourceEvent.event) {
          setCurrentOrderId(null);
          setActiveView("worklist");
        }
        addToast("Pending order deleted.", "success");
        return true;
      } catch (err) {
        console.error("Failed to delete pending order:", err);
        addToast(trackerErrorMessage(err, "Unable to delete the pending order."), "error");
        return false;
      }
    },
    [mutateTracker, currentOrderId, addToast]
  );

  return (
    <div className="min-h-full bg-[#eef2f2] text-[#101b20]">
      <CssReset />
      <CssVariables spacers colors />

      {/* Compact clinical sub-header below the official DHIS2 App Shell HeaderBar */}
      {!standaloneParams.embedded && (
        <div className="bg-white border-b border-[#d7e0e0] px-5 py-2.5">
          <div className="max-w-[1320px] mx-auto flex items-center justify-between gap-4 flex-wrap">
            <div className="flex items-center gap-2.5">
              <svg
                className="w-5 h-5 text-[#0b6e63] shrink-0"
                viewBox="0 0 32 32"
                fill="none"
                aria-hidden="true"
              >
                <path d="M12 3h8" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
                <path
                  d="M14 3v9.6L7.4 24.2C6.2 26.4 7.8 29 10.3 29h11.4c2.5 0 4.1-2.6 2.9-4.8L18 12.6V3"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  strokeLinejoin="round"
                  strokeLinecap="round"
                />
                <path d="M9.6 21h12.8" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
              </svg>
              <div>
                <div className="text-sm font-bold text-[#101b20] leading-tight">
                  {standaloneParams.isStandalone ? "Order Laboratory Tests" : "Laboratory Worklist"}
                </div>
                <div className="text-[11.5px] text-[#4c5c62] leading-tight">
                  {standaloneParams.isStandalone
                    ? "Health worker lab request form"
                    : "DHIS2 Tracker sample tracking & results"}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-3 flex-wrap">
              {!standaloneParams.isStandalone && orgUnitScope && (
                <span className="text-xs text-[#4c5c62]">
                  Scope:{" "}
                  <strong className="text-[#101b20]">
                    {orgUnitScope.orgUnitName} ({orgUnitScope.ouMode})
                  </strong>
                </span>
              )}
              {import.meta.env.DEV && (
                <div className="flex items-center gap-2">
                  {isRemoteDevServer && (
                    <span className="text-xs text-[#07524a] font-medium">
                      Instance: <span className="font-mono">{remoteServerLabel}</span>
                    </span>
                  )}
                  <Button
                    small
                    secondary
                    onClick={() => openAppShellServerSwitcher(appName)}
                  >
                    Switch DHIS2 server
                  </Button>
                  {isRemoteDevServer && (
                    <Button
                      small
                      secondary
                      onClick={() => resetToLocalDevServer(appName)}
                    >
                      Use local mock
                    </Button>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Alerts / Toasts */}
      <AlertStack>
        {toasts.map((t) => (
          <AlertBar
            key={t.id}
            success={t.type === "success"}
            critical={t.type === "error"}
            warning={t.type === "warning"}
            duration={4500}
            onHidden={() => removeToast(t.id)}
          >
            {t.message}
          </AlertBar>
        ))}
      </AlertStack>

      <main className="max-w-[1320px] mx-auto px-5 py-5 pb-16">
        {loading && (
          <div className="flex flex-col items-center justify-center py-20 gap-3 text-[#4c5c62]">
            <CircularLoader />
            <span className="text-sm">Loading DHIS2 laboratory configuration…</span>
          </div>
        )}

        {!loading && errorMessage && (
          <NoticeBox error title="Configuration error">
            {errorMessage}
          </NoticeBox>
        )}

        {!loading && !errorMessage && config && metadata && orgUnitScope && (
          <>
            {standaloneParams.isStandalone ? (
              <StandaloneOrderView
                params={standaloneParams}
                config={config}
                metadata={metadata}
                orgUnitScope={orgUnitScope}
                onToast={addToast}
              />
            ) : activeView === "order" && currentOrder ? (
              <OrderDetailView
                config={config}
                metadata={metadata}
                user={user}
                order={currentOrder}
                patient={patientCache[currentOrder.sourceEvent.trackedEntity] || null}
                onBack={() => {
                  setCurrentOrderId(null);
                  setActiveView("worklist");
                  loadWorklist();
                }}
                onRefreshOrder={refreshOrderData}
                onDeleteOrder={handleDeletePendingOrder}
                onPrintReport={handlePrintReport}
                onToast={addToast}
              />
            ) : activeView === "direct" ? (
              <DirectOrderView
                config={config}
                metadata={metadata}
                orgUnitScope={orgUnitScope}
                onBack={() => {
                  setActiveView("worklist");
                  loadWorklist();
                }}
                onOrderCreated={(item, patient) => {
                  setPatientCache((prev) => ({ ...prev, [patient.trackedEntity]: patient }));
                  setWorklist((prev) => [item, ...prev]);
                  setCurrentOrderId(item.sourceEvent.event);
                  setActiveView("order");
                }}
                onOpenExistingOrder={(orderId) => {
                  setCurrentOrderId(orderId);
                  setActiveView("order");
                }}
                onToast={addToast}
              />
            ) : (
              <WorklistView
                config={config}
                metadata={metadata}
                orgUnitScope={orgUnitScope}
                worklist={hydratedWorklist}
                loading={worklistLoading}
                lookbackDays={lookbackDays}
                patientCache={patientCache}
                onLookbackChange={setLookbackDays}
                onRefresh={loadWorklist}
                onOpenOrder={(orderId) => {
                  setCurrentOrderId(orderId);
                  setActiveView("order");
                }}
                onDeleteOrder={handleDeletePendingOrder}
                onPrintReport={(item) => handlePrintReport(item)}
                onNewDirectOrder={() => setActiveView("direct")}
              />
            )}
          </>
        )}
      </main>
    </div>
  );
};

export default App;
