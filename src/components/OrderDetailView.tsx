import React, { useEffect, useMemo, useState } from "react";
import { useDataEngine, useDataMutation } from "@dhis2/app-runtime";
import { Button, NoticeBox, Tab, TabBar } from "@dhis2/ui";
import {
  TRACKER_MUTATION,
  type DataEngineLike,
} from "../api/queries";
import type {
  CurrentUser,
  DataValue,
  LabConfig,
  LabMetadata,
  LabStatus,
  TrackedEntity,
  TrackerEvent,
  WorklistItem,
} from "../types/lab";
import {
  barcodeText,
  buildSampleLabelsHtml,
  generateSampleId,
  getDataValue,
  getPatientDisplay,
  getSampleTests,
  isOutOfRange,
  isPendingOrder,
  printHtmlDocument,
  sampleTypeName,
  serializeOrderCodes,
  setDataValue,
  testName,
  todayIso,
  trackerErrorMessage,
} from "../utils/labHelpers";
import { ConfirmModal } from "./ConfirmModal";
import { OrderStepper } from "./OrderStepper";
import { StatusChip } from "./StatusChip";

interface OrderDetailViewProps {
  config: LabConfig;
  metadata: LabMetadata;
  user: CurrentUser | null;
  order: WorklistItem;
  patient: TrackedEntity | null;
  onBack: () => void;
  onRefreshOrder: (orderEventId: string) => Promise<void>;
  onDeleteOrder: (order: WorklistItem) => Promise<boolean>;
  onPrintReport: (order: WorklistItem, patient: TrackedEntity | null) => void;
  onToast: (message: string, type?: "success" | "error" | "warning" | "info") => void;
}

type DetailTab = "samples" | "results" | "verification";

interface ConfirmState {
  open: boolean;
  title: string;
  message: string;
  confirmLabel: string;
  destructive: boolean;
  onConfirm: () => void;
}

export const OrderDetailView: React.FC<OrderDetailViewProps> = ({
  config,
  metadata,
  user,
  order,
  patient,
  onBack,
  onRefreshOrder,
  onDeleteOrder,
  onPrintReport,
  onToast,
}) => {
  const engine = useDataEngine() as unknown as DataEngineLike;
  const [mutateTracker] = useDataMutation(TRACKER_MUTATION);

  const [activeTab, setActiveTab] = useState<DetailTab>("samples");
  const [sampleType, setSampleType] = useState<string>(config.sampleTypes[0]?.code || "");
  const [sampleId, setSampleId] = useState<string>(() => generateSampleId(config));
  const [showBarcode, setShowBarcode] = useState<boolean>(true);
  const [selectedSampleTests, setSelectedSampleTests] = useState<Set<string>>(new Set());
  const [editingSampleId, setEditingSampleId] = useState<string | null>(null);
  const [submittingSample, setSubmittingSample] = useState<boolean>(false);
  const [deletingOrder, setDeletingOrder] = useState<boolean>(false);

  // Result drafts keyed by `${sampleEventId}::${deUid}`
  const [resultDrafts, setResultDrafts] = useState<Record<string, string>>({});
  const [savingSampleId, setSavingSampleId] = useState<string | null>(null);

  const [confirmState, setConfirmState] = useState<ConfirmState>({
    open: false,
    title: "",
    message: "",
    confirmLabel: "Confirm",
    destructive: false,
    onConfirm: () => {},
  });

  // Sync result drafts whenever order samples refresh
  useEffect(() => {
    const next: Record<string, string> = {};
    order.samples.forEach((sample) => {
      getSampleTests(sample, config).forEach((code) => {
        const test = metadata.tests[code];
        if (!test) return;
        test.resultDataElement.forEach((de) => {
          next[`${sample.event}::${de}`] = getDataValue(sample, de) || "";
        });
      });
    });
    setResultDrafts(next);
  }, [order.samples, config, metadata.tests]);

  const patientDisp = useMemo(() => {
    if (patient) return getPatientDisplay(patient, config);
    return {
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
  }, [patient, order, config]);

  const samplesForResults = useMemo(
    () =>
      order.samples.filter((s) => {
        const st = getDataValue(s, config.dataElements.status) || "COLLECTED";
        return st === "COLLECTED" || st === "PROCESSING";
      }),
    [order.samples, config.dataElements.status]
  );

  const samplesForVerification = useMemo(
    () =>
      order.samples.filter(
        (s) => (getDataValue(s, config.dataElements.status) || "") === "COMPLETED"
      ),
    [order.samples, config.dataElements.status]
  );

  const alreadyCollectedTests = useMemo(() => {
    const set = new Set<string>();
    order.samples.forEach((s) => {
      if (editingSampleId && s.event === editingSampleId) return;
      getSampleTests(s, config).forEach((t) => set.add(t));
    });
    return set;
  }, [order.samples, editingSampleId, config]);

  const additionalTestCodes = useMemo(() => {
    const orderedSet = new Set(order.tests);
    return Object.keys(metadata.tests)
      .filter((code) => !orderedSet.has(code))
      .sort((a, b) => testName(a, metadata).localeCompare(testName(b, metadata)));
  }, [metadata, order.tests]);

  function resetSampleForm() {
    setEditingSampleId(null);
    setSelectedSampleTests(new Set());
    setSampleType(config.sampleTypes[0]?.code || "");
    const nextId = generateSampleId(config);
    setSampleId(nextId);
    setShowBarcode(true);
  }

  function handleGenerateSampleId() {
    const nextId = generateSampleId(config);
    setSampleId(nextId);
    setShowBarcode(true);
  }

  function toggleSampleTest(code: string) {
    setSelectedSampleTests((prev) => {
      const next = new Set(prev);
      if (next.has(code)) next.delete(code);
      else next.add(code);
      return next;
    });
  }

  function startEditSample(sample: TrackerEvent) {
    setEditingSampleId(sample.event);
    setSampleId(getDataValue(sample, config.dataElements.sampleId) || sample.event);
    setSampleType(
      getDataValue(sample, config.dataElements.sampleType) || config.sampleTypes[0]?.code || ""
    );
    setSelectedSampleTests(new Set(getSampleTests(sample, config)));
    setShowBarcode(false);
  }

  async function updateSampleEvent(
    eventId: string,
    mutateValues: (values: DataValue[]) => void,
    successMessage: string,
    failMessage: string
  ) {
    const sample = order.samples.find((s) => s.event === eventId);
    if (!sample) return;

    const values: DataValue[] = (sample.dataValues || []).map((dv) => ({ ...dv }));
    mutateValues(values);

    const customStatus = values.find((v) => v.dataElement === config.dataElements.status)?.value;
    const nativeStatus = customStatus === "VERIFIED" ? "COMPLETED" : "ACTIVE";

    const payload: TrackerEvent = {
      event: sample.event,
      trackedEntity: sample.trackedEntity,
      program: config.programUid,
      programStage: config.laboratoryStageUid,
      enrollment: sample.enrollment,
      orgUnit: sample.orgUnit,
      occurredAt: sample.occurredAt || todayIso(),
      status: nativeStatus,
      dataValues: values,
    };

    setSavingSampleId(eventId);
    try {
      await mutateTracker({ importStrategy: "UPDATE", events: [payload] });
      onToast(successMessage, "success");
      await onRefreshOrder(order.sourceEvent.event);
    } catch (err) {
      console.error(err);
      onToast(trackerErrorMessage(err, failMessage), "error");
    } finally {
      setSavingSampleId(null);
    }
  }

  async function handleCollectOrSaveSample() {
    const selected = Array.from(selectedSampleTests);
    if (!selected.length) {
      onToast("Select at least one test for this sample.", "error");
      return;
    }

    if (editingSampleId) {
      setSubmittingSample(true);
      await updateSampleEvent(
        editingSampleId,
        (values) => {
          setDataValue(values, config.dataElements.labOrders, serializeOrderCodes(selected));
          setDataValue(values, config.dataElements.sampleType, sampleType);
        },
        "Sample updated.",
        "Unable to update the sample."
      );
      setSubmittingSample(false);
      resetSampleForm();
      return;
    }

    const sid = sampleId.trim() || generateSampleId(config);
    const src = order.sourceEvent;
    const newSample: TrackerEvent = {
      event: "",
      trackedEntity: src.trackedEntity,
      program: config.programUid,
      programStage: config.laboratoryStageUid,
      enrollment: src.enrollment,
      orgUnit: src.orgUnit,
      occurredAt: todayIso(),
      status: "ACTIVE",
      dataValues: [
        { dataElement: config.dataElements.sampleId, value: sid },
        { dataElement: config.dataElements.sampleType, value: sampleType },
        { dataElement: config.dataElements.status, value: "COLLECTED" },
        { dataElement: config.dataElements.orderEvent, value: src.event },
        { dataElement: config.dataElements.labOrders, value: serializeOrderCodes(selected) },
      ],
    };

    // Strip empty event UID so DHIS2 assigns one on CREATE
    const { event: _omit, ...createPayload } = newSample;

    setSubmittingSample(true);
    try {
      await mutateTracker({
        importStrategy: "CREATE",
        events: [createPayload as TrackerEvent],
      });
      onToast("Sample collected.", "success");
      await onRefreshOrder(src.event);
      resetSampleForm();
    } catch (err) {
      console.error(err);
      onToast(trackerErrorMessage(err, "Unable to create the laboratory sample."), "error");
    } finally {
      setSubmittingSample(false);
    }
  }

  function handleDeleteSample(sample: TrackerEvent) {
    const status = getDataValue(sample, config.dataElements.status) || "COLLECTED";
    if (status !== "COLLECTED") {
      onToast("Only samples still in Collected status can be deleted.", "warning");
      return;
    }

    setConfirmState({
      open: true,
      title: "Delete sample",
      message:
        "This permanently removes the sample record. Use this for a mis-collected or discarded specimen that needs to be recollected. This can't be undone.",
      confirmLabel: "Delete sample",
      destructive: true,
      onConfirm: async () => {
        setConfirmState((s) => ({ ...s, open: false }));
        try {
          await mutateTracker({ importStrategy: "DELETE", events: [sample] });
          onToast("Sample deleted.", "success");
          if (editingSampleId === sample.event) resetSampleForm();
          await onRefreshOrder(order.sourceEvent.event);
        } catch (err) {
          console.error(err);
          onToast(trackerErrorMessage(err, "Unable to delete the sample."), "error");
        }
      },
    });
  }

  function handleDeletePendingOrder() {
    if (!isPendingOrder(order)) {
      onToast("Only pending orders with no collected samples can be deleted.", "warning");
      return;
    }

    const testNames = order.tests.map((c) => testName(c, metadata)).join(", ");
    setConfirmState({
      open: true,
      title: "Delete pending order",
      message: `Permanently delete pending order ${order.sourceEvent.event} for ${patientDisp.name}${
        testNames ? ` (${testNames})` : ""
      }? Use this when merging separate pending orders into one order. This can't be undone.`,
      confirmLabel: "Delete order",
      destructive: true,
      onConfirm: async () => {
        setConfirmState((s) => ({ ...s, open: false }));
        setDeletingOrder(true);
        try {
          await onDeleteOrder(order);
        } finally {
          setDeletingOrder(false);
        }
      },
    });
  }

  async function executeSaveResult(sample: TrackerEvent, complete: boolean) {
    const deUids = getSampleTests(sample, config).flatMap(
      (code) => metadata.tests[code]?.resultDataElement || []
    );

    await updateSampleEvent(
      sample.event,
      (values) => {
        deUids.forEach((de) => {
          setDataValue(values, de, resultDrafts[`${sample.event}::${de}`] || "");
        });
        const currentStatus = getDataValue(sample, config.dataElements.status) || "COLLECTED";
        const nextStatus: LabStatus = complete
          ? "COMPLETED"
          : currentStatus === "COLLECTED"
            ? "PROCESSING"
            : (currentStatus as LabStatus);
        setDataValue(values, config.dataElements.status, nextStatus);
      },
      complete ? "Results completed and sent for verification." : "Draft saved.",
      "Unable to save results."
    );
  }

  async function handleSaveResult(sample: TrackerEvent, complete: boolean) {
    const deUids = getSampleTests(sample, config).flatMap(
      (code) => metadata.tests[code]?.resultDataElement || []
    );

    if (complete) {
      const missing = deUids.filter(
        (de) => (resultDrafts[`${sample.event}::${de}`] || "").trim() === ""
      );
      if (missing.length > 0) {
        onToast("Enter all result values before completing this sample.", "error");
        return;
      }

      setConfirmState({
        open: true,
        title: "Complete sample results",
        message:
          "This marks the sample as Completed and sends it to the Verification tab for review.",
        confirmLabel: "Complete sample",
        destructive: false,
        onConfirm: async () => {
          setConfirmState((s) => ({ ...s, open: false }));
          await executeSaveResult(sample, true);
        },
      });
      return;
    }

    await executeSaveResult(sample, false);
  }

  function handleVerifyOrReject(sample: TrackerEvent, nextStatus: "VERIFIED" | "COLLECTED") {
    const isVerify = nextStatus === "VERIFIED";
    setConfirmState({
      open: true,
      title: isVerify ? "Verify results" : "Return for correction",
      message: isVerify
        ? "This locks the results as final and records you as the verifier. Only do this once you've checked them against the bench."
        : "The sample goes back to the bench for re-entry. Its current results stay editable until it's completed again.",
      confirmLabel: isVerify ? "Verify results" : "Return sample",
      destructive: !isVerify,
      onConfirm: async () => {
        setConfirmState((s) => ({ ...s, open: false }));
        await updateSampleEvent(
          sample.event,
          (values) => {
            setDataValue(values, config.dataElements.status, nextStatus);
            if (isVerify) {
              if (config.dataElements.verifiedBy) {
                setDataValue(values, config.dataElements.verifiedBy, user?.username || "");
              }
              if (config.dataElements.verifiedDate) {
                setDataValue(values, config.dataElements.verifiedDate, new Date().toISOString());
              }
            }
          },
          isVerify ? "Results verified." : "Sample returned for correction.",
          "Unable to update the verification status."
        );
      },
    });
  }

  function handlePrintCurrentLabel() {
    if (!sampleId.trim()) {
      onToast("Generate a sample ID first.", "error");
      return;
    }
    const html = buildSampleLabelsHtml([
      {
        patientName: patientDisp.name,
        sid: sampleId.trim(),
        typeName: sampleTypeName(sampleType, config),
      },
    ]);
    printHtmlDocument(html);
  }

  function handlePrintAllLabels() {
    if (!order.samples.length) {
      onToast("No samples to print yet.", "warning");
      return;
    }
    const labels = order.samples.map((s) => ({
      patientName: patientDisp.name,
      sid: getDataValue(s, config.dataElements.sampleId) || s.event,
      typeName: sampleTypeName(getDataValue(s, config.dataElements.sampleType), config),
    }));
    printHtmlDocument(buildSampleLabelsHtml(labels));
  }

  // Keep engine referenced for any future direct queries
  void engine;

  return (
    <div data-testid="order-detail-view">
      {/* Sticky patient context bar */}
      <div className="sticky top-0 z-10 isolate bg-white border border-[#d7e0e0] rounded-xl p-5 mb-4 shadow-xs">
        <div className="flex justify-between items-start gap-4 flex-wrap mb-4">
          <div>
            <Button secondary small onClick={onBack} dataTest="back-to-worklist-btn">
              &larr; Worklist
            </Button>
            <div className="mt-2.5">
              <div className="text-lg font-bold text-[#101b20]">{patientDisp.name}</div>
              <div className="text-xs text-[#4c5c62] mt-0.5 flex flex-wrap gap-x-2 gap-y-1">
                <span>
                  Patient ID <strong className="font-mono text-[#101b20]">{patientDisp.patientId}</strong>
                </span>
                {patientDisp.age !== "" && <span>&middot; {patientDisp.age} yrs</span>}
                {patientDisp.sex && <span>&middot; {patientDisp.sex}</span>}
                {order.sourceEvent.occurredAt && <span>&middot; {order.sourceEvent.occurredAt}</span>}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {isPendingOrder(order) && (
              <Button
                destructive
                small
                disabled={deletingOrder}
                onClick={handleDeletePendingOrder}
                dataTest="delete-order-btn"
              >
                {deletingOrder ? "Deleting…" : "Delete order"}
              </Button>
            )}
            <Button
              secondary
              small
              onClick={() => onPrintReport(order, patient)}
              dataTest="print-report-btn"
            >
              Print report
            </Button>
          </div>
        </div>

        <OrderStepper status={order.status} />
      </div>

      {/* DHIS2 UI TabBar */}
      <div className="mb-4">
        <TabBar>
          <Tab
            selected={activeTab === "samples"}
            onClick={() => setActiveTab("samples")}
            dataTest="tab-samples"
          >
            Samples ({order.samples.length})
          </Tab>
          <Tab
            selected={activeTab === "results"}
            onClick={() => setActiveTab("results")}
            dataTest="tab-results"
          >
            Result entry{samplesForResults.length > 0 ? ` (${samplesForResults.length})` : ""}
          </Tab>
          <Tab
            selected={activeTab === "verification"}
            onClick={() => setActiveTab("verification")}
            dataTest="tab-verification"
          >
            Verification
            {samplesForVerification.length > 0 ? ` (${samplesForVerification.length})` : ""}
          </Tab>
        </TabBar>
      </div>

      {/* SAMPLES TAB */}
      {activeTab === "samples" && (
        <div className="space-y-4">
          <div className="bg-white border border-[#d7e0e0] rounded-xl p-5 shadow-xs">
            <h2 className="text-[15px] font-bold text-[#101b20] mb-3">Ordered investigations</h2>
            {order.tests.length === 0 ? (
              <div className="py-5 text-center text-sm text-[#4c5c62] bg-[#f9fbfb] border border-dashed border-[#b7c6c6] rounded-lg">
                No tests recorded on this order.
              </div>
            ) : (
              <div className="grid grid-cols-[repeat(auto-fill,minmax(160px,1fr))] gap-2">
                {order.tests.map((code) => {
                  const t = metadata.tests[code];
                  return (
                    <div
                      key={code}
                      className="border border-[#d7e0e0] rounded-md px-3 py-2 text-xs"
                    >
                      <div className="font-bold text-[#101b20]">{t ? t.name : code}</div>
                      {t?.sampleType && (
                        <div className="text-[11px] text-[#4c5c62] mt-0.5">
                          {sampleTypeName(t.sampleType, config)}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="bg-white border border-[#d7e0e0] rounded-xl p-5 shadow-xs">
            <h2 className="text-[15px] font-bold text-[#101b20] mb-3">
              {editingSampleId ? "Edit collected sample" : "Collect a new sample"}
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-4">
              <div>
                <label
                  htmlFor="sampleTypeSelect"
                  className="block text-xs font-semibold text-[#4c5c62] mb-1.5"
                >
                  Sample type
                </label>
                <select
                  id="sampleTypeSelect"
                  value={sampleType}
                  onChange={(e) => setSampleType(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-[#b7c6c6] rounded-md bg-white"
                >
                  {config.sampleTypes.map((st) => (
                    <option key={st.code} value={st.code}>
                      {st.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label
                  htmlFor="sampleIdInput"
                  className="block text-xs font-semibold text-[#4c5c62] mb-1.5"
                >
                  Sample ID
                </label>
                <input
                  id="sampleIdInput"
                  value={sampleId}
                  readOnly
                  className="w-full px-3 py-2 text-sm font-mono border border-[#b7c6c6] rounded-md bg-[#f5f7f7] text-[#4c5c62]"
                />
              </div>
            </div>

            <div className="mb-4">
              <div className="text-xs font-semibold text-[#4c5c62] mb-2">
                Tests to include in this sample
              </div>

              {order.tests.length > 0 && (
                <div className="mb-3">
                  <div className="text-[11px] uppercase tracking-wider font-bold text-[#4c5c62] mb-1">
                    Ordered
                  </div>
                  <div className="space-y-1.5">
                    {order.tests.map((code) => {
                      const already = alreadyCollectedTests.has(code);
                      const checked = selectedSampleTests.has(code);
                      return (
                        <label
                          key={code}
                          className={`flex items-center gap-2.5 text-sm ${
                            already ? "opacity-50 cursor-not-allowed" : "cursor-pointer"
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            disabled={already}
                            onChange={() => toggleSampleTest(code)}
                            className="accent-[#0b6e63]"
                          />
                          <span>
                            {testName(code, metadata)}
                            {already && (
                              <span className="ml-2 inline-block bg-[#eef2f2] text-[#4c5c62] rounded-full px-2 py-0.5 text-[10.5px] font-bold">
                                already sampled
                              </span>
                            )}
                          </span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              )}

              {additionalTestCodes.length > 0 && (
                <div>
                  <div className="text-[11px] uppercase tracking-wider font-bold text-[#4c5c62] mb-1">
                    Add another test
                  </div>
                  <div className="space-y-1.5">
                    {additionalTestCodes.map((code) => {
                      const already = alreadyCollectedTests.has(code);
                      const checked = selectedSampleTests.has(code);
                      return (
                        <label
                          key={code}
                          className={`flex items-center gap-2.5 text-sm ${
                            already ? "opacity-50 cursor-not-allowed" : "cursor-pointer"
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            disabled={already}
                            onChange={() => toggleSampleTest(code)}
                            className="accent-[#0b6e63]"
                          />
                          <span>
                            {testName(code, metadata)}
                            {already && (
                              <span className="ml-2 inline-block bg-[#eef2f2] text-[#4c5c62] rounded-full px-2 py-0.5 text-[10.5px] font-bold">
                                already sampled
                              </span>
                            )}
                          </span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            {showBarcode && sampleId && (
              <div className="my-3 p-3 bg-[#f9fbfb] border border-dashed border-[#b7c6c6] rounded-md">
                <div className="text-xs text-[#4c5c62]">Barcode</div>
                <div className="font-mono text-2xl tracking-[4px] mt-1">
                  {barcodeText(sampleId)}
                </div>
              </div>
            )}

            <div className="flex flex-wrap gap-2 mt-4">
              <Button
                secondary
                small
                disabled={Boolean(editingSampleId)}
                onClick={handleGenerateSampleId}
              >
                Generate sample ID
              </Button>
              <Button secondary small onClick={handlePrintCurrentLabel}>
                Print label
              </Button>
              <Button
                primary
                small
                disabled={submittingSample}
                onClick={handleCollectOrSaveSample}
                dataTest="collect-sample-btn"
              >
                {submittingSample
                  ? "Saving…"
                  : editingSampleId
                    ? "Save changes"
                    : "Collect sample"}
              </Button>
              {editingSampleId && (
                <Button secondary small onClick={resetSampleForm}>
                  Cancel edit
                </Button>
              )}
            </div>
          </div>

          <div className="bg-white border border-[#d7e0e0] rounded-xl p-5 shadow-xs">
            <div className="flex items-center justify-between gap-2 mb-3">
              <h2 className="text-[15px] font-bold text-[#101b20] m-0">Samples for this order</h2>
              {order.samples.length > 0 && (
                <Button secondary small onClick={handlePrintAllLabels}>
                  Print all labels
                </Button>
              )}
            </div>
            {order.samples.length === 0 ? (
              <div className="py-5 text-center text-sm text-[#4c5c62] bg-[#f9fbfb] border border-dashed border-[#b7c6c6] rounded-lg">
                No samples have been collected for this order yet.
              </div>
            ) : (
              <div className="grid grid-cols-[repeat(auto-fill,minmax(220px,1fr))] gap-2.5">
                {order.samples.map((sample) => {
                  const sid = getDataValue(sample, config.dataElements.sampleId) || sample.event;
                  const st = getDataValue(sample, config.dataElements.status) || "COLLECTED";
                  const type = sampleTypeName(
                    getDataValue(sample, config.dataElements.sampleType),
                    config
                  );
                  const tests = getSampleTests(sample, config);
                  return (
                    <div
                      key={sample.event}
                      className="border border-[#d7e0e0] rounded-md p-3 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <strong className="text-[#101b20]">{type}</strong>
                        <StatusChip status={st} />
                      </div>
                      <div className="font-mono text-[11px] text-[#4c5c62] mb-1.5">{sid}</div>
                      <div className="text-[#101b20]">
                        {tests.map((c) => testName(c, metadata)).join(", ")}
                      </div>
                      {st === "COLLECTED" && (
                        <div className="flex gap-3 mt-2">
                          <button
                            type="button"
                            onClick={() => startEditSample(sample)}
                            className="text-[11px] font-bold text-[#07524a] underline cursor-pointer bg-transparent border-0 p-0"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteSample(sample)}
                            className="text-[11px] font-bold text-[#ac2b22] underline cursor-pointer bg-transparent border-0 p-0"
                          >
                            Delete
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* RESULT ENTRY TAB */}
      {activeTab === "results" && (
        <div className="bg-white border border-[#d7e0e0] rounded-xl p-5 shadow-xs space-y-4">
          <h2 className="text-[15px] font-bold text-[#101b20] m-0">Result entry</h2>
          {samplesForResults.length === 0 ? (
            <div className="py-6 text-center text-sm text-[#4c5c62] bg-[#f9fbfb] border border-dashed border-[#b7c6c6] rounded-lg">
              No samples are waiting for result entry.
            </div>
          ) : (
            samplesForResults.map((sample) => {
              const sid = getDataValue(sample, config.dataElements.sampleId) || sample.event;
              const st = getDataValue(sample, config.dataElements.status) || "COLLECTED";
              const type = sampleTypeName(
                getDataValue(sample, config.dataElements.sampleType),
                config
              );
              const testCodes = getSampleTests(sample, config);

              return (
                <div
                  key={sample.event}
                  className="border border-[#d7e0e0] rounded-lg overflow-hidden"
                >
                  <div className="px-4 py-3 bg-[#f5f8f8] flex justify-between items-center gap-3 flex-wrap">
                    <div>
                      <strong className="text-sm text-[#101b20]">{type}</strong>
                      <div className="font-mono text-xs text-[#4c5c62]">{sid}</div>
                    </div>
                    <StatusChip status={st} />
                  </div>
                  <div className="p-4 space-y-3">
                    {testCodes.length === 0 && (
                      <NoticeBox warning title="No tests linked">
                        No tests are recorded against this sample.
                      </NoticeBox>
                    )}
                    {testCodes.map((code) => {
                      const t = metadata.tests[code];
                      if (!t) {
                        return (
                          <NoticeBox key={code} warning title={`Unknown test code: ${code}`} />
                        );
                      }
                      return (
                        <div key={code} className="border border-[#d7e0e0] rounded-md p-3.5">
                          <div className="font-bold text-sm text-[#101b20] mb-2">{t.name}</div>
                          <div className="divide-y divide-[#eef1f1]">
                            {t.resultDataElement.map((de) => {
                              const meta = metadata.resultDataElements[de] || {
                                id: de,
                                name: de,
                                unit: "",
                                range: "",
                              };
                              const key = `${sample.event}::${de}`;
                              const val = resultDrafts[key] ?? "";
                              const abnormal = isOutOfRange(val, meta.range);
                              const unitRange = [
                                meta.unit,
                                meta.range ? `Ref ${meta.range}` : "",
                              ]
                                .filter(Boolean)
                                .join(" · ");

                              return (
                                <div
                                  key={de}
                                  className="grid grid-cols-1 md:grid-cols-[1.5fr_1fr_0.6fr] gap-2.5 items-center py-2"
                                >
                                  <label
                                    htmlFor={`res_${sample.event}_${de}`}
                                    className="text-sm text-[#101b20]"
                                  >
                                    {meta.name}
                                  </label>
                                  <input
                                    id={`res_${sample.event}_${de}`}
                                    type="text"
                                    value={val}
                                    onChange={(e) =>
                                      setResultDrafts((prev) => ({
                                        ...prev,
                                        [key]: e.target.value,
                                      }))
                                    }
                                    className={`px-2.5 py-1.5 text-sm border rounded-md ${
                                      abnormal
                                        ? "border-[#ac2b22] text-[#ac2b22] font-semibold"
                                        : "border-[#b7c6c6] text-[#101b20]"
                                    }`}
                                  />
                                  <span className="text-xs text-[#7c8b90]">{unitRange}</span>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })}

                    <div className="flex flex-wrap gap-2 pt-2">
                      <Button
                        secondary
                        small
                        disabled={savingSampleId === sample.event}
                        onClick={() => handleSaveResult(sample, false)}
                        dataTest={`save-draft-${sample.event}`}
                      >
                        Save draft
                      </Button>
                      <Button
                        primary
                        small
                        disabled={savingSampleId === sample.event}
                        onClick={() => handleSaveResult(sample, true)}
                        dataTest={`complete-sample-${sample.event}`}
                      >
                        Complete sample
                      </Button>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {/* VERIFICATION TAB */}
      {activeTab === "verification" && (
        <div className="bg-white border border-[#d7e0e0] rounded-xl p-5 shadow-xs space-y-4">
          <h2 className="text-[15px] font-bold text-[#101b20] m-0">Verify results</h2>
          {samplesForVerification.length === 0 ? (
            <div className="py-6 text-center text-sm text-[#4c5c62] bg-[#f9fbfb] border border-dashed border-[#b7c6c6] rounded-lg">
              No completed samples are waiting for verification.
            </div>
          ) : (
            samplesForVerification.map((sample) => {
              const sid = getDataValue(sample, config.dataElements.sampleId) || sample.event;
              const st = getDataValue(sample, config.dataElements.status) || "COMPLETED";
              const type = sampleTypeName(
                getDataValue(sample, config.dataElements.sampleType),
                config
              );
              const testCodes = getSampleTests(sample, config);

              return (
                <div
                  key={sample.event}
                  className="border border-[#d7e0e0] rounded-lg overflow-hidden"
                >
                  <div className="px-4 py-3 bg-[#f5f8f8] flex justify-between items-center gap-3 flex-wrap">
                    <div>
                      <strong className="text-sm text-[#101b20]">{type}</strong>
                      <div className="font-mono text-xs text-[#4c5c62]">{sid}</div>
                    </div>
                    <StatusChip status={st} />
                  </div>
                  <div className="p-4 space-y-3">
                    {testCodes.map((code) => {
                      const t = metadata.tests[code];
                      if (!t) return null;
                      return (
                        <div key={code} className="border border-[#d7e0e0] rounded-md p-3.5">
                          <div className="font-bold text-sm text-[#101b20] mb-2">{t.name}</div>
                          <div className="divide-y divide-[#eef1f1]">
                            {t.resultDataElement.map((de) => {
                              const meta = metadata.resultDataElements[de] || {
                                id: de,
                                name: de,
                                unit: "",
                                range: "",
                              };
                              const val = getDataValue(sample, de) || "";
                              const abnormal = isOutOfRange(val, meta.range);
                              const unitRange = [
                                meta.unit,
                                meta.range ? `Ref ${meta.range}` : "",
                              ]
                                .filter(Boolean)
                                .join(" · ");

                              return (
                                <div
                                  key={de}
                                  className="grid grid-cols-1 md:grid-cols-[1.5fr_1fr_0.6fr] gap-2.5 items-center py-2"
                                >
                                  <div className="text-sm text-[#101b20]">{meta.name}</div>
                                  <div
                                    className={`font-mono font-bold text-sm ${
                                      abnormal ? "text-[#ac2b22]" : "text-[#101b20]"
                                    }`}
                                  >
                                    {val || "—"}
                                    {abnormal && (
                                      <span className="ml-2 inline-block bg-[#fbeae8] text-[#ac2b22] rounded-full px-2 py-0.5 text-[10.5px] font-bold">
                                        out of range
                                      </span>
                                    )}
                                  </div>
                                  <span className="text-xs text-[#7c8b90]">{unitRange}</span>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })}

                    <div className="flex flex-wrap gap-2 pt-2">
                      <Button
                        primary
                        small
                        disabled={savingSampleId === sample.event}
                        onClick={() => handleVerifyOrReject(sample, "VERIFIED")}
                        dataTest={`verify-sample-${sample.event}`}
                      >
                        Verify results
                      </Button>
                      <Button
                        destructive
                        small
                        disabled={savingSampleId === sample.event}
                        onClick={() => handleVerifyOrReject(sample, "COLLECTED")}
                        dataTest={`reject-sample-${sample.event}`}
                      >
                        Return for correction
                      </Button>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      <ConfirmModal
        open={confirmState.open}
        title={confirmState.title}
        message={confirmState.message}
        confirmLabel={confirmState.confirmLabel}
        destructive={confirmState.destructive}
        onConfirm={confirmState.onConfirm}
        onCancel={() => setConfirmState((s) => ({ ...s, open: false }))}
      />
    </div>
  );
};
