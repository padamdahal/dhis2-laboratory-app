import type {
  CurrentUser,
  DataValue,
  LabConfig,
  LabMetadata,
  LabStatus,
  OrdersDataElementMeta,
  OrgUnitRef,
  OrgUnitScope,
  PatientDisplay,
  StandaloneOrderParams,
  TestCatalogEntry,
  TrackedEntity,
  TrackerEvent,
  WorklistItem,
} from "../types/lab";

export const STATUS_FLOW: LabStatus[] = [
  "ORDERED",
  "COLLECTED",
  "PROCESSING",
  "COMPLETED",
  "VERIFIED",
];

export const LOOKBACK_OPTIONS = [
  { value: 7, label: "Last 7 days" },
  { value: 14, label: "Last 14 days" },
  { value: 30, label: "Last 30 days" },
  { value: 90, label: "Last 90 days" },
  { value: 0, label: "All time" },
];

export const REQUIRED_CONFIG_KEYS = [
  "programUid",
  "orderStageUid",
  "laboratoryStageUid",
  "testGroupSetUid",
  "sampleTypes",
  "dataElements.orders",
  "dataElements.labOrders",
  "dataElements.status",
  "dataElements.sampleId",
  "dataElements.sampleType",
  "dataElements.orderEvent",
];

export function getByPath(obj: unknown, path: string): unknown {
  return path.split(".").reduce<unknown>((acc, key) => {
    if (acc && typeof acc === "object" && key in (acc as Record<string, unknown>)) {
      return (acc as Record<string, unknown>)[key];
    }
    return undefined;
  }, obj);
}

export function validateConfig(config: unknown): string[] {
  return REQUIRED_CONFIG_KEYS.filter((path) => getByPath(config, path) === undefined);
}

/**
 * Resolves the load-time organisation unit scope from the logged-in DHIS2 user
 * using ACCESSIBLE mode so lab staff see all lab events within their accessible
 * org unit hierarchy immediately on load.
 */
export function resolveUserOrgUnitScope(
  user: CurrentUser | null,
  config: LabConfig
): OrgUnitScope {
  const userCaptureOu: OrgUnitRef | undefined = user?.organisationUnits?.[0];
  const userViewOu: OrgUnitRef | undefined = user?.dataViewOrganisationUnits?.[0];
  const primaryOu = userCaptureOu || userViewOu;

  if (primaryOu?.id) {
    return {
      orgUnitId: primaryOu.id,
      orgUnitName: pickLabel(primaryOu) || primaryOu.id,
      ouMode: "ACCESSIBLE",
    };
  }

  if (config.orgUnitUid) {
    return {
      orgUnitId: config.orgUnitUid,
      orgUnitName: config.orgUnitUid,
      ouMode: "ACCESSIBLE",
    };
  }

  return {
    orgUnitId: null,
    orgUnitName: "Accessible org units",
    ouMode: "ACCESSIBLE",
  };
}

export function pickLabel(
  obj?: {
    displayShortName?: string;
    shortName?: string;
    displayName?: string;
    name?: string;
  } | null
): string {
  if (!obj) return "";
  return obj.displayShortName || obj.shortName || obj.displayName || obj.name || "";
}

export function escapeHtml(v: unknown): string {
  if (v == null) return "";
  return String(v)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

export function todayIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(
    d.getDate()
  ).padStart(2, "0")}`;
}

export function todayCompact(): string {
  return todayIso().replace(/-/g, "");
}

export function lookbackCutoffIso(days: number): string | undefined {
  if (!days || days <= 0) return undefined;
  const d = new Date();
  d.setDate(d.getDate() - days);
  return d.toISOString().slice(0, 10);
}

export function dataValue(de: string, value: unknown): DataValue {
  return { dataElement: de, value: value == null ? "" : String(value) };
}

export function getDataValue(event: TrackerEvent | null | undefined, de?: string): string | null {
  if (!event || !event.dataValues || !de) return null;
  const found = event.dataValues.find((v) => v.dataElement === de);
  return found ? found.value : null;
}

export function setDataValue(values: DataValue[], de: string, v: unknown): void {
  const strVal = v == null ? "" : String(v);
  const existing = values.find((a) => a.dataElement === de);
  if (existing) existing.value = strVal;
  else values.push(dataValue(de, strVal));
}

export function parseTokens(str?: string): Record<string, string> {
  const out: Record<string, string> = {};
  if (!str) return out;
  String(str)
    .split(",")
    .forEach((pair) => {
      const idx = pair.indexOf(":");
      if (idx === -1) return;
      const key = pair.slice(0, idx).trim().toUpperCase();
      const val = pair.slice(idx + 1).trim();
      if (key) out[key] = val;
    });
  return out;
}

export function parseRangeBounds(range?: string): { low: number; high: number } | null {
  if (!range) return null;
  const m = String(range).match(/^\s*(-?\d+(?:\.\d+)?)\s*-\s*(-?\d+(?:\.\d+)?)\s*$/);
  if (!m) return null;
  return { low: parseFloat(m[1]), high: parseFloat(m[2]) };
}

export function isOutOfRange(value: string | null | undefined, range?: string): boolean {
  if (value == null || value === "") return false;
  const bounds = parseRangeBounds(range);
  if (!bounds) return false;
  const num = parseFloat(value);
  if (Number.isNaN(num)) return false;
  return num < bounds.low || num > bounds.high;
}

export function parseLabOrders(value: unknown): string[] {
  if (!value) return [];
  if (Array.isArray(value)) return value.map(String).filter(Boolean);
  if (typeof value === "object") {
    return Object.keys(value as Record<string, unknown>).filter(
      (k) => (value as Record<string, unknown>)[k] === true
    );
  }
  const s = String(value).trim();
  if (!s) return [];
  try {
    const parsed = JSON.parse(s);
    if (Array.isArray(parsed)) return parsed.map(String).filter(Boolean);
  } catch {
    // Comma-separated DHIS2 MULTI_TEXT format falls through here
  }
  return s
    .replace(/^\[/, "")
    .replace(/\]$/, "")
    .replace(/["']/g, "")
    .split(/[,;|]/)
    .map((x) => x.trim())
    .filter(Boolean);
}

/**
 * DHIS2 MULTI_TEXT OptionSets require a comma-separated string of option codes
 * (e.g. "Blood Grouping,DC,RBS"), never a JSON array.
 */
export function serializeOrderCodes(codes: string[]): string {
  return codes.map((c) => c.trim()).filter(Boolean).join(",");
}

export function resolveOrderOptionCode(
  testCode: string,
  ordersMeta: OrdersDataElementMeta | null | undefined,
  tests: Record<string, TestCatalogEntry>
): string {
  const opts = ordersMeta?.optionSet?.options;
  if (!opts || !opts.length) return testCode;

  const exact = opts.find((o) => o.code === testCode);
  if (exact) return exact.code;

  const lower = testCode.toLowerCase();
  const ci = opts.find((o) => String(o.code || "").toLowerCase() === lower);
  if (ci) return ci.code;

  const t = tests[testCode];
  if (t?.id) {
    const byId = opts.find((o) => o.code === t.id);
    if (byId) return byId.code;
  }

  const candidates = [testCode, t?.name, t?.fullName]
    .filter(Boolean)
    .map((s) => String(s).toLowerCase());
  const byName = opts.find((o) => {
    const n = String(o.name || "").toLowerCase();
    const dn = String(o.displayName || "").toLowerCase();
    return candidates.includes(n) || candidates.includes(dn);
  });
  return byName ? byName.code : testCode;
}

/**
 * Toggles a panel's constituent individual test codes inside the current selection.
 * - Selecting a panel adds all of its individual tests (preserving any other tests already selected).
 * - Deselecting a fully-selected panel removes its tests except those still covered by another
 *   currently fully-selected panel.
 */
export function togglePanelSelection(
  currentSelected: Set<string>,
  panel: { code: string; testCodes: string[] },
  allPanels: Array<{ code: string; testCodes: string[] }>
): Set<string> {
  const next = new Set(currentSelected);
  if (!panel.testCodes.length) return next;

  const isFullySelected = panel.testCodes.every((code) => currentSelected.has(code));
  if (!isFullySelected) {
    panel.testCodes.forEach((code) => next.add(code));
    return next;
  }

  const protectedCodes = new Set<string>();
  allPanels.forEach((other) => {
    if (other.code === panel.code || !other.testCodes.length) return;
    if (other.testCodes.every((code) => currentSelected.has(code))) {
      other.testCodes.forEach((code) => protectedCodes.add(code));
    }
  });

  panel.testCodes.forEach((code) => {
    if (!protectedCodes.has(code)) next.delete(code);
  });
  return next;
}

export function getOrderedTests(event: TrackerEvent, config: LabConfig): string[] {
  return parseLabOrders(getDataValue(event, config.dataElements.orders));
}

export function getSampleTests(sampleEvent: TrackerEvent, config: LabConfig): string[] {
  return parseLabOrders(getDataValue(sampleEvent, config.dataElements.labOrders));
}

/**
 * True only for order-type events (not collected samples or empty events).
 * Prevents sample events from ever appearing as top-level worklist rows even
 * when orderStageUid and laboratoryStageUid refer to the same program stage.
 */
export function isOrderEvent(event: TrackerEvent | null | undefined, config: LabConfig): boolean {
  if (!event) return false;
  const linkDe = config.dataElements.orderEvent || config.dataElements.opdEvent;
  if (linkDe && getDataValue(event, linkDe)) return false;
  if (config.dataElements.sampleId && getDataValue(event, config.dataElements.sampleId)) return false;
  if (
    config.dataElements.labOrders &&
    config.dataElements.labOrders !== config.dataElements.orders &&
    getDataValue(event, config.dataElements.labOrders)
  ) {
    return false;
  }
  return getOrderedTests(event, config).length > 0;
}

export function deriveOrderStatus(samples: TrackerEvent[], config: LabConfig): LabStatus {
  if (!samples.length) return "ORDERED";
  const statuses = samples.map(
    (s) => (getDataValue(s, config.dataElements.status) as LabStatus) || "COLLECTED"
  );
  if (statuses.every((s) => s === "VERIFIED")) return "VERIFIED";
  if (statuses.every((s) => s === "VERIFIED" || s === "COMPLETED")) return "COMPLETED";
  if (statuses.some((s) => s === "PROCESSING")) return "PROCESSING";
  return "COLLECTED";
}

export function isPendingOrder(item: WorklistItem | null | undefined): boolean {
  if (!item) return false;
  return item.status === "ORDERED" && item.samples.length === 0;
}

export function buildWorklistItems(
  orderEvents: TrackerEvent[],
  sampleEvents: TrackerEvent[],
  config: LabConfig
): WorklistItem[] {
  const linkDe = config.dataElements.orderEvent || config.dataElements.opdEvent;
  const samplesByOrder: Record<string, TrackerEvent[]> = {};

  sampleEvents.forEach((s) => {
    const link = linkDe ? getDataValue(s, linkDe) : null;
    if (!link) return;
    if (!samplesByOrder[link]) samplesByOrder[link] = [];
    samplesByOrder[link].push(s);
  });

  return orderEvents
    .filter((e) => isOrderEvent(e, config))
    .map((e) => {
      const tests = getOrderedTests(e, config);
      const samples = samplesByOrder[e.event] || [];
      return {
        sourceEvent: e,
        tests,
        samples,
        status: deriveOrderStatus(samples, config),
        patientName: null,
        patientId: null,
      };
    })
    .sort((a, b) =>
      String(b.sourceEvent.occurredAt || "").localeCompare(String(a.sourceEvent.occurredAt || ""))
    );
}

/**
 * Builds the dataValues array for a newly created laboratory order event,
 * applying DataStore-configured order flag (`dataElements.labOrdered`) and
 * any additional default data values (`orderDefaults`) without hardcoding UIDs.
 */
export function buildOrderEventDataValues(
  config: LabConfig,
  resolvedOrderCodes: string[],
  requestedFrom?: string
): DataValue[] {
  const values: DataValue[] = [
    { dataElement: config.dataElements.orders, value: serializeOrderCodes(resolvedOrderCodes) },
  ];

  if (config.dataElements.labOrdered) {
    setDataValue(values, config.dataElements.labOrdered, "true");
  }

  if (config.dataElements.requestedFrom && requestedFrom?.trim()) {
    setDataValue(values, config.dataElements.requestedFrom, requestedFrom.trim());
  }

  if (config.orderDefaults && typeof config.orderDefaults === "object") {
    Object.entries(config.orderDefaults).forEach(([deUid, val]) => {
      if (!deUid || val === undefined || val === null) return;
      if (deUid === config.dataElements.orders) return;
      setDataValue(values, deUid, typeof val === "boolean" ? (val ? "true" : "false") : String(val));
    });
  }

  return values;
}

export function getPatientDisplay(tei: TrackedEntity | null, config: LabConfig): PatientDisplay {
  if (!tei) {
    return {
      name: "Unknown patient",
      patientId: "",
      age: "",
      dob: "",
      sex: "",
      address: "",
      ward: "",
      contactNumber: "",
      extraAttributes: [],
    };
  }
  const map = config.patientAttributes || {};
  const attrs = tei.attributes || [];
  const usedUids = new Set<string>();

  const byUid = (uid?: string): string => {
    if (!uid) return "";
    usedUids.add(uid);
    const a = attrs.find((x) => x.attribute === uid);
    return a?.value ? String(a.value).trim() : "";
  };

  const byDisplayName = (candidates: string[]): string => {
    const normalized = candidates.map((c) => c.toLowerCase());
    const found = attrs.find(
      (a) =>
        a.value &&
        a.displayName &&
        normalized.includes(a.displayName.trim().toLowerCase())
    );
    if (found) {
      usedUids.add(found.attribute);
      return String(found.value).trim();
    }
    return "";
  };

  let name = [byUid(map.firstName), byUid(map.middleName), byUid(map.lastName)]
    .filter(Boolean)
    .join(" ");

  if (!name) {
    name = byDisplayName(["First name", "Name", "Patient Name", "Full Name"]);
  }

  const patientId = byUid(map.patientId) || tei.trackedEntity;
  const dob = byUid(map.dob) || byDisplayName(["Date of birth", "DOB", "Birth date"]);
  const sex = byUid(map.sex) || byUid(map.gender) || byDisplayName(["Gender", "Sex"]);
  const address =
    byUid(map.address) ||
    byDisplayName(["Address", "Permanent Address", "Current Address", "Municipality", "Village"]);
  const ward = byUid(map.ward) || byDisplayName(["Ward", "Ward No", "Ward Number"]);
  const contactNumber =
    byUid(map.contactNumber) ||
    byUid(map.phone) ||
    byDisplayName([
      "Contact Number",
      "Phone Number",
      "Mobile Number",
      "Phone",
      "Mobile",
      "Contact",
      "Telephone",
    ]);

  let age: number | "" = "";
  if (dob) {
    const d = new Date(dob);
    if (!Number.isNaN(d.getTime())) {
      age = Math.floor((Date.now() - d.getTime()) / (365.25 * 24 * 3600 * 1000));
    }
  }

  const extraAttributes: PatientDisplay["extraAttributes"] = [];
  if (Array.isArray(config.patientDisplayAttributes) && config.patientDisplayAttributes.length > 0) {
    config.patientDisplayAttributes.forEach((entry) => {
      const uid = typeof entry === "string" ? entry : entry.attribute;
      const customLabel = typeof entry === "string" ? undefined : entry.label;
      if (!uid) return;
      const found = attrs.find((a) => a.attribute === uid);
      const val = found?.value ? String(found.value).trim() : "";
      if (!val) return;
      extraAttributes.push({
        key: uid,
        label: customLabel || found?.displayName || uid,
        value: val,
      });
    });
  } else {
    if (address) extraAttributes.push({ key: "address", label: "Address", value: address });
    if (ward) extraAttributes.push({ key: "ward", label: "Ward", value: ward });
    if (contactNumber) {
      extraAttributes.push({ key: "contactNumber", label: "Contact Number", value: contactNumber });
    }
    attrs.forEach((a) => {
      const val = a.value ? String(a.value).trim() : "";
      if (!val || usedUids.has(a.attribute) || !a.displayName) return;
      extraAttributes.push({
        key: a.attribute,
        label: a.displayName,
        value: val,
      });
    });
  }

  return {
    name: name || "Unknown patient",
    patientId,
    age,
    dob,
    sex,
    address,
    ward,
    contactNumber,
    extraAttributes,
  };
}

export function sampleTypeName(code: string | null | undefined, config: LabConfig): string {
  const found = (config.sampleTypes || []).find((s) => s.code === code);
  return found ? found.name : code || "Unknown";
}

export function testName(code: string, metadata: LabMetadata): string {
  return metadata.tests[code]?.name || code;
}

export function stageName(uid: string, metadata: LabMetadata): string {
  return metadata.stageNames[uid] || uid;
}

export function requestedFromLabel(
  order: TrackerEvent,
  config: LabConfig,
  metadata: LabMetadata
): string {
  if (config.dataElements.requestedFrom) {
    const v = getDataValue(order, config.dataElements.requestedFrom);
    if (v) return v;
  }
  return stageName(order.programStage, metadata);
}

export function generateSampleId(config: LabConfig): string {
  const cfg = config.sampleId || {};
  const digits = cfg.sequenceDigits || 6;
  const n = Math.floor(Math.random() * Math.pow(10, digits))
    .toString()
    .padStart(digits, "0");
  const sep = cfg.separator || "-";
  const prefix = cfg.prefix || "LAB";
  return `${prefix}${sep}${todayCompact()}${sep}${n}`;
}

export function barcodeText(value: string): string {
  return `*${value}*`;
}

export function generateUid(): string {
  const letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
  const alnum = letters + "0123456789";
  let uid = letters.charAt(Math.floor(Math.random() * letters.length));
  for (let i = 0; i < 10; i++) {
    uid += alnum.charAt(Math.floor(Math.random() * alnum.length));
  }
  return uid;
}

export function trackerErrorMessage(err: unknown, fallback: string): string {
  try {
    const e = err as {
      details?: {
        validationReport?: { errorReports?: Array<{ message: string }> };
        message?: string;
      };
      message?: string;
    };
    const reports = e?.details?.validationReport?.errorReports;
    if (reports && reports.length) {
      return reports
        .slice(0, 2)
        .map((r) => r.message)
        .join(" — ");
    }
    if (e?.details?.message) return e.details.message;
    if (e?.message) return e.message;
  } catch {
    // ignore parse failures
  }
  return fallback;
}

export function parseStandaloneOrderParams(
  search: string,
  pathname: string
): StandaloneOrderParams {
  const raw = new URLSearchParams(search);
  const map: Record<string, string> = {};
  raw.forEach((value, key) => {
    const k = key.toLowerCase();
    if (map[k] === undefined && value.trim() !== "") map[k] = value.trim();
  });

  const firstOf = (keys: string[]): string => {
    for (const key of keys) {
      const val = map[key.toLowerCase()];
      if (val) return val;
    }
    return "";
  };

  const teiId = firstOf([
    "teiId",
    "tieid",
    "tei",
    "trackedEntity",
    "trackedEntityId",
    "trackedEntityInstance",
  ]);
  const view = firstOf(["view"]).toLowerCase();
  const isOrderPath = pathname.endsWith("/order.html") || pathname.endsWith("/order");

  return {
    isStandalone: isOrderPath || view === "order" || Boolean(teiId),
    teiId,
    enrollmentId: firstOf(["enrollmentId", "enrollment"]),
    programId: firstOf(["programId", "program"]),
    orgUnitId: firstOf(["orgUnitId", "orgUnit", "ou"]),
    programStage: firstOf(["programStage", "stageId", "stage"]),
    requestedFrom: firstOf(["requestedFrom", "from", "origin", "sourceStage"]),
    orderDate: firstOf(["occurredAt", "eventDate", "date"]) || todayIso(),
    embedded:
      firstOf(["embedded", "compact"]) === "1" ||
      firstOf(["embedded", "compact"]).toLowerCase() === "true",
  };
}

/**
 * Prints an HTML document via an invisible sandboxed iframe so printing works
 * inside DHIS2 and iframe previews without requiring window.open popups.
 */
export function printHtmlDocument(html: string): void {
  const iframe = document.createElement("iframe");
  iframe.style.position = "fixed";
  iframe.style.right = "0";
  iframe.style.bottom = "0";
  iframe.style.width = "0";
  iframe.style.height = "0";
  iframe.style.border = "0";
  document.body.appendChild(iframe);

  const doc = iframe.contentWindow?.document;
  if (!doc) {
    document.body.removeChild(iframe);
    return;
  }
  doc.open();
  doc.write(html);
  doc.close();

  setTimeout(() => {
    iframe.contentWindow?.focus();
    iframe.contentWindow?.print();
    setTimeout(() => {
      if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
    }, 1000);
  }, 150);
}

export function buildSampleLabelsHtml(
  labels: Array<{ patientName: string; sid: string; typeName: string }>
): string {
  const body = labels
    .map(
      (l) =>
        `<div class="label"><div class="patient">${escapeHtml(l.patientName)}</div>` +
        `<div class="sample">${escapeHtml(l.sid)}</div>` +
        `<div class="barcode">${escapeHtml(barcodeText(l.sid))}</div>` +
        `<div class="type">${escapeHtml(l.typeName)}</div></div>`
    )
    .join("");

  return `<!DOCTYPE html><html><head><title>Laboratory Sample Labels</title><style>
body{font-family:Arial,Helvetica,sans-serif;margin:0}
.label{padding:25px}.label:not(:last-child){page-break-after:always}
.patient{font-size:14px;margin-bottom:6px}
.sample{font-size:22px;font-weight:bold}
.barcode{font-family:'Courier New',monospace;font-size:38px;letter-spacing:3px;margin:16px 0}
.type{font-size:13px;color:#333}
</style></head><body>${body}</body></html>`;
}

export function buildLabReportHtml(params: {
  facilityName: string;
  order: WorklistItem;
  patientDisplay: PatientDisplay;
  verifiedSamples: TrackerEvent[];
  config: LabConfig;
  metadata: LabMetadata;
}): string {
  const { facilityName, order, patientDisplay, verifiedSamples, config, metadata } = params;
  const sections = verifiedSamples
    .map((sample) => {
      const sid = getDataValue(sample, config.dataElements.sampleId) || sample.event;
      const type = sampleTypeName(getDataValue(sample, config.dataElements.sampleType), config);
      const verifiedBy = config.dataElements.verifiedBy
        ? getDataValue(sample, config.dataElements.verifiedBy) || ""
        : "";
      const verifiedDate = config.dataElements.verifiedDate
        ? getDataValue(sample, config.dataElements.verifiedDate) || ""
        : "";

      const rows = getSampleTests(sample, config)
        .flatMap((code) => {
          const test = metadata.tests[code];
          if (!test) return [];
          return test.resultDataElement.map((de) => {
            const meta = metadata.resultDataElements[de] || {
              id: de,
              name: de,
              unit: "",
              range: "",
            };
            const val = getDataValue(sample, de) || "—";
            const abnormal = isOutOfRange(val, meta.range);
            return `<tr><td>${escapeHtml(meta.name)}</td><td class="val${
              abnormal ? " abn" : ""
            }">${escapeHtml(val)}${abnormal ? " *" : ""}</td><td class="unit">${escapeHtml(
              meta.unit
            )}</td><td class="unit">${escapeHtml(meta.range)}</td></tr>`;
          });
        })
        .join("");

      return (
        `<h4>${escapeHtml(type)} &middot; <span class="mono">${escapeHtml(sid)}</span></h4>` +
        `<table><thead><tr><th>Test</th><th>Result</th><th>Unit</th><th>Ref range</th></tr></thead><tbody>${rows}</tbody></table>` +
        `<div class="footnote">Collected ${escapeHtml(sample.occurredAt || "")}` +
        (verifiedBy ? ` &middot; Verified by ${escapeHtml(verifiedBy)}` : "") +
        (verifiedDate ? ` on ${escapeHtml(verifiedDate.slice(0, 10))}` : "") +
        `</div>`
      );
    })
    .join("");

  return `<!DOCTYPE html><html><head><title>Laboratory Report - ${escapeHtml(
    patientDisplay.name
  )}</title><style>
body{font-family:Arial,Helvetica,sans-serif;color:#111;padding:34px;max-width:680px;margin:auto}
h1{font-size:19px;margin:0 0 2px}.subtitle{font-size:13px;color:#555;margin:0 0 18px}
.meta{font-size:12.5px;margin-bottom:3px}.meta b{display:inline-block;min-width:120px;color:#333}
hr{border:none;border-top:2px solid #0b6e63;margin:16px 0 20px}
h4{font-size:13.5px;margin:20px 0 6px}
table{width:100%;border-collapse:collapse;font-size:12.5px}
th{text-align:left;border-bottom:1px solid #ccc;padding:6px 4px;color:#555;font-size:11px;text-transform:uppercase}
td{padding:5px 4px;border-bottom:1px solid #eee}.val{font-weight:bold}.val.abn{color:#ac2b22}.unit{color:#666}
.mono{font-family:'Courier New',monospace;font-weight:normal;font-size:12px}
.footnote{font-size:11px;color:#777;margin-top:4px}
</style></head><body>
<h1>${escapeHtml(facilityName || "Laboratory")}</h1>
<div class="subtitle">Laboratory Report</div>
<div class="meta"><b>Patient</b>${escapeHtml(patientDisplay.name)}</div>
${patientDisplay.dob ? `<div class="meta"><b>Date of birth</b>${escapeHtml(patientDisplay.dob)}</div>` : ""}
${patientDisplay.sex ? `<div class="meta"><b>Sex</b>${escapeHtml(patientDisplay.sex)}</div>` : ""}
<div class="meta"><b>Patient ID</b>${escapeHtml(patientDisplay.patientId)}</div>
<div class="meta"><b>Ordered from</b>${escapeHtml(
    requestedFromLabel(order.sourceEvent, config, metadata)
  )} on ${escapeHtml(order.sourceEvent.occurredAt || "")}</div>
<hr>${sections}</body></html>`;
}
