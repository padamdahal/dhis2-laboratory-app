import express from "express";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const HOST = "0.0.0.0";
const DHIS2_BASE_URL = (process.env.DHIS2_BASE_URL || "").replace(/\/$/, "");
const DHIS2_USERNAME = process.env.DHIS2_USERNAME || "";
const DHIS2_PASSWORD = process.env.DHIS2_PASSWORD || "";

interface DataValue {
  dataElement: string;
  value: string;
}

interface TrackerEvent {
  event: string;
  occurredAt: string;
  program: string;
  programStage: string;
  trackedEntity: string;
  enrollment: string;
  orgUnit: string;
  status: string;
  dataValues: DataValue[];
}

function generateUid(): string {
  const letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
  const alnum = letters + "0123456789";
  let uid = letters.charAt(Math.floor(Math.random() * letters.length));
  for (let i = 0; i < 10; i++) {
    uid += alnum.charAt(Math.floor(Math.random() * alnum.length));
  }
  return uid;
}

function daysAgoIso(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() - days);
  return d.toISOString().slice(0, 10);
}

function stripJsonExt(id: string): string {
  return id.endsWith(".json") ? id.slice(0, -5) : id;
}

const OU_DISTRICT = "ouDistrict01";
const OU_CENTRAL = "ouFacility01";
const OU_EASTSIDE = "ouFacility02";
const PROGRAM_UID = "progEphc001";
const STAGE_ORDER = "stgOrd00001";
const STAGE_OPD = "stgOpd00001";
const STAGE_ANC = "stgAnc00001";
const STAGE_LAB = "stgLab00001";
const GROUP_SET_UID = "degsLabTest";

const DE = {
  orders: "deOrders001",
  labOrders: "deLabOrd001",
  status: "deStatus001",
  sampleId: "deSampId001",
  sampleType: "deSampTp001",
  orderEvent: "deOrdEvt001",
  requestedFrom: "deReqFrm001",
  labOrdered: "deLabFlag01",
  verifiedBy: "deVerBy0001",
  verifiedDate: "deVerDt0001",
  hb: "deResHb0001",
  wbc: "deResWbc001",
  platelets: "deResPlt001",
  rbs: "deResRbs001",
  urineProtein: "deResUpr001",
  urineGlucose: "deResUgl001",
  bloodGroup: "deResBgr001",
};

const ATTR = {
  firstName: "attrFirst01",
  middleName: "attrMid0001",
  lastName: "attrLast001",
  patientId: "attrPatId01",
  dob: "attrDob0001",
  sex: "attrSex0001",
  address: "attrAddr001",
  ward: "attrWard001",
  contactNumber: "attrPhone01",
};

const ORG_UNITS: Record<
  string,
  { id: string; name: string; shortName: string; displayName: string; displayShortName: string; parent?: string }
> = {
  [OU_DISTRICT]: {
    id: OU_DISTRICT,
    name: "Central District Health Office",
    shortName: "Central District",
    displayName: "Central District Health Office",
    displayShortName: "Central District",
  },
  [OU_CENTRAL]: {
    id: OU_CENTRAL,
    name: "Central Primary Health Center",
    shortName: "Central PHC",
    displayName: "Central Primary Health Center",
    displayShortName: "Central PHC",
    parent: OU_DISTRICT,
  },
  [OU_EASTSIDE]: {
    id: OU_EASTSIDE,
    name: "Eastside Community Health Post",
    shortName: "Eastside HP",
    displayName: "Eastside Community Health Post",
    displayShortName: "Eastside HP",
    parent: OU_DISTRICT,
  },
};

const ACCESSIBLE_OUS = new Set([OU_DISTRICT, OU_CENTRAL, OU_EASTSIDE]);

const labConfig = {
  apiBaseUrl: "/api",
  programUid: PROGRAM_UID,
  orderStageUid: STAGE_ORDER,
  laboratoryStageUid: STAGE_LAB,
  testGroupSetUid: GROUP_SET_UID,
  orgUnitMode: "ACCESSIBLE",
  sampleId: { prefix: "LAB", separator: "-", sequenceDigits: 6 },
  sampleTypes: [
    { code: "BLOOD", name: "Whole Blood (EDTA)" },
    { code: "SERUM", name: "Serum" },
    { code: "URINE", name: "Urine" },
  ],
  patientAttributes: ATTR,
  dataElements: {
    orders: DE.orders,
    labOrders: DE.labOrders,
    status: DE.status,
    sampleId: DE.sampleId,
    sampleType: DE.sampleType,
    orderEvent: DE.orderEvent,
    requestedFrom: DE.requestedFrom,
    labOrdered: DE.labOrdered,
    verifiedBy: DE.verifiedBy,
    verifiedDate: DE.verifiedDate,
  },
};

const programStages = [
  { id: STAGE_ORDER, name: "Laboratory Order", shortName: "Lab Order", displayName: "Laboratory Order", displayShortName: "Lab Order" },
  { id: STAGE_OPD, name: "Outpatient Department (OPD)", shortName: "OPD", displayName: "Outpatient Department (OPD)", displayShortName: "OPD" },
  { id: STAGE_ANC, name: "Antenatal Care (ANC)", shortName: "ANC", displayName: "Antenatal Care (ANC)", displayShortName: "ANC" },
  { id: STAGE_LAB, name: "Laboratory", shortName: "Laboratory", displayName: "Laboratory", displayShortName: "Laboratory" },
];

const testGroupSet = {
  id: GROUP_SET_UID,
  dataElementGroups: [
    {
      id: "degCbc00001",
      code: "CBC",
      name: "Complete Blood Count (CBC)",
      shortName: "CBC",
      displayName: "Complete Blood Count (CBC)",
      displayShortName: "CBC",
      description: "SAMPLE:BLOOD",
      dataElements: [
        { id: DE.hb, name: "Hemoglobin (Hb)", shortName: "Hemoglobin", displayName: "Hemoglobin (Hb)", displayShortName: "Hemoglobin", description: "UNIT:g/dL,RANGE:12.0-16.5" },
        { id: DE.wbc, name: "White Blood Cell Count (WBC)", shortName: "WBC", displayName: "White Blood Cell Count (WBC)", displayShortName: "WBC", description: "UNIT:10^3/uL,RANGE:4.0-11.0" },
        { id: DE.platelets, name: "Platelets", shortName: "Platelets", displayName: "Platelets", displayShortName: "Platelets", description: "UNIT:10^3/uL,RANGE:150-450" },
      ],
    },
    {
      id: "degRbs00001",
      code: "RBS",
      name: "Random Blood Sugar (RBS)",
      shortName: "Blood Sugar (RBS)",
      displayName: "Random Blood Sugar (RBS)",
      displayShortName: "Blood Sugar (RBS)",
      description: "SAMPLE:SERUM",
      dataElements: [
        { id: DE.rbs, name: "Random Blood Glucose", shortName: "Glucose", displayName: "Random Blood Glucose", displayShortName: "Glucose", description: "UNIT:mg/dL,RANGE:70-140" },
      ],
    },
    {
      id: "degUrine001",
      code: "URINE",
      name: "Urinalysis (Dipstick)",
      shortName: "Urinalysis",
      displayName: "Urinalysis (Dipstick)",
      displayShortName: "Urinalysis",
      description: "SAMPLE:URINE",
      dataElements: [
        { id: DE.urineProtein, name: "Urine Protein", shortName: "Protein", displayName: "Urine Protein", displayShortName: "Protein", description: "UNIT:,RANGE:Negative" },
        { id: DE.urineGlucose, name: "Urine Glucose", shortName: "Urine Glucose", displayName: "Urine Glucose", displayShortName: "Urine Glucose", description: "UNIT:,RANGE:Negative" },
      ],
    },
    {
      id: "degBg000001",
      code: "Blood Grouping",
      name: "Blood Grouping & Rh",
      shortName: "Blood Grouping",
      displayName: "Blood Grouping & Rh",
      displayShortName: "Blood Grouping",
      description: "SAMPLE:BLOOD",
      dataElements: [
        { id: DE.bloodGroup, name: "ABO / Rh Type", shortName: "ABO / Rh", displayName: "ABO / Rh Type", displayShortName: "ABO / Rh", description: "UNIT:,RANGE:" },
      ],
    },
  ],
};

const trackedEntities = [
  {
    trackedEntity: "teiPat00001",
    attributes: [
      { attribute: ATTR.firstName, displayName: "First name", value: "Asha" },
      { attribute: ATTR.lastName, displayName: "Last name", value: "Thapa" },
      { attribute: ATTR.patientId, displayName: "Patient ID", value: "PT-1001" },
      { attribute: ATTR.dob, displayName: "Date of birth", value: "1992-04-12" },
      { attribute: ATTR.sex, displayName: "Sex", value: "Female" },
      { attribute: ATTR.address, displayName: "Address", value: "Kathmandu Metropolitan City" },
      { attribute: ATTR.ward, displayName: "Ward", value: "Ward 4" },
      { attribute: ATTR.contactNumber, displayName: "Contact Number", value: "9841001122" },
    ],
    enrollments: [{ enrollment: "enrPat00001", program: PROGRAM_UID, status: "ACTIVE", orgUnit: OU_CENTRAL }],
    orgUnits: [OU_CENTRAL],
  },
  {
    trackedEntity: "teiPat00002",
    attributes: [
      { attribute: ATTR.firstName, displayName: "First name", value: "Bikash" },
      { attribute: ATTR.lastName, displayName: "Last name", value: "Gurung" },
      { attribute: ATTR.patientId, displayName: "Patient ID", value: "PT-1002" },
      { attribute: ATTR.dob, displayName: "Date of birth", value: "1984-11-03" },
      { attribute: ATTR.sex, displayName: "Sex", value: "Male" },
    ],
    enrollments: [{ enrollment: "enrPat00002", program: PROGRAM_UID, status: "ACTIVE", orgUnit: OU_CENTRAL }],
    orgUnits: [OU_CENTRAL],
  },
  {
    trackedEntity: "teiPat00003",
    attributes: [
      { attribute: ATTR.firstName, displayName: "First name", value: "Sita" },
      { attribute: ATTR.lastName, displayName: "Last name", value: "Karki" },
      { attribute: ATTR.patientId, displayName: "Patient ID", value: "PT-1003" },
      { attribute: ATTR.dob, displayName: "Date of birth", value: "1996-08-21" },
      { attribute: ATTR.sex, displayName: "Sex", value: "Female" },
    ],
    enrollments: [{ enrollment: "enrPat00003", program: PROGRAM_UID, status: "ACTIVE", orgUnit: OU_CENTRAL }],
    orgUnits: [OU_CENTRAL],
  },
  {
    trackedEntity: "teiPat00004",
    attributes: [
      { attribute: ATTR.firstName, displayName: "First name", value: "Nabin" },
      { attribute: ATTR.lastName, displayName: "Last name", value: "Shrestha" },
      { attribute: ATTR.patientId, displayName: "Patient ID", value: "PT-1004" },
      { attribute: ATTR.dob, displayName: "Date of birth", value: "1979-02-18" },
      { attribute: ATTR.sex, displayName: "Sex", value: "Male" },
    ],
    enrollments: [{ enrollment: "enrPat00004", program: PROGRAM_UID, status: "ACTIVE", orgUnit: OU_EASTSIDE }],
    orgUnits: [OU_EASTSIDE],
  },
];

let trackerEvents: TrackerEvent[] = [
  {
    event: "evtOrd00001",
    occurredAt: daysAgoIso(0),
    program: PROGRAM_UID,
    programStage: STAGE_ORDER,
    trackedEntity: "teiPat00001",
    enrollment: "enrPat00001",
    orgUnit: OU_CENTRAL,
    status: "ACTIVE",
    dataValues: [
      { dataElement: DE.orders, value: "CBC,RBS" },
      { dataElement: DE.requestedFrom, value: "OPD" },
    ],
  },
  {
    event: "evtOrd00002",
    occurredAt: daysAgoIso(1),
    program: PROGRAM_UID,
    programStage: STAGE_ORDER,
    trackedEntity: "teiPat00002",
    enrollment: "enrPat00002",
    orgUnit: OU_CENTRAL,
    status: "ACTIVE",
    dataValues: [
      { dataElement: DE.orders, value: "RBS" },
      { dataElement: DE.requestedFrom, value: "OPD" },
    ],
  },
  {
    event: "evtLab00002",
    occurredAt: daysAgoIso(1),
    program: PROGRAM_UID,
    programStage: STAGE_LAB,
    trackedEntity: "teiPat00002",
    enrollment: "enrPat00002",
    orgUnit: OU_CENTRAL,
    status: "ACTIVE",
    dataValues: [
      { dataElement: DE.sampleId, value: "LAB-20261230-004821" },
      { dataElement: DE.sampleType, value: "SERUM" },
      { dataElement: DE.status, value: "COMPLETED" },
      { dataElement: DE.orderEvent, value: "evtOrd00002" },
      { dataElement: DE.labOrders, value: "RBS" },
      { dataElement: DE.rbs, value: "162" },
    ],
  },
  {
    event: "evtOrd00003",
    occurredAt: daysAgoIso(2),
    program: PROGRAM_UID,
    programStage: STAGE_ORDER,
    trackedEntity: "teiPat00003",
    enrollment: "enrPat00003",
    orgUnit: OU_CENTRAL,
    status: "ACTIVE",
    dataValues: [
      { dataElement: DE.orders, value: "CBC,URINE" },
      { dataElement: DE.requestedFrom, value: "ANC" },
    ],
  },
  {
    event: "evtLab00003",
    occurredAt: daysAgoIso(2),
    program: PROGRAM_UID,
    programStage: STAGE_LAB,
    trackedEntity: "teiPat00003",
    enrollment: "enrPat00003",
    orgUnit: OU_CENTRAL,
    status: "COMPLETED",
    dataValues: [
      { dataElement: DE.sampleId, value: "LAB-20261229-003194" },
      { dataElement: DE.sampleType, value: "BLOOD" },
      { dataElement: DE.status, value: "VERIFIED" },
      { dataElement: DE.orderEvent, value: "evtOrd00003" },
      { dataElement: DE.labOrders, value: "CBC" },
      { dataElement: DE.hb, value: "12.8" },
      { dataElement: DE.wbc, value: "6.9" },
      { dataElement: DE.platelets, value: "240" },
      { dataElement: DE.verifiedBy, value: "lab.supervisor" },
      { dataElement: DE.verifiedDate, value: daysAgoIso(2) + "T10:15:00.000Z" },
    ],
  },
  {
    event: "evtLab00004",
    occurredAt: daysAgoIso(2),
    program: PROGRAM_UID,
    programStage: STAGE_LAB,
    trackedEntity: "teiPat00003",
    enrollment: "enrPat00003",
    orgUnit: OU_CENTRAL,
    status: "COMPLETED",
    dataValues: [
      { dataElement: DE.sampleId, value: "LAB-20261229-003195" },
      { dataElement: DE.sampleType, value: "URINE" },
      { dataElement: DE.status, value: "VERIFIED" },
      { dataElement: DE.orderEvent, value: "evtOrd00003" },
      { dataElement: DE.labOrders, value: "URINE" },
      { dataElement: DE.urineProtein, value: "Negative" },
      { dataElement: DE.urineGlucose, value: "Negative" },
      { dataElement: DE.verifiedBy, value: "lab.supervisor" },
      { dataElement: DE.verifiedDate, value: daysAgoIso(2) + "T10:18:00.000Z" },
    ],
  },
  // Accessible sibling/outreach facility order (visible in ouMode=ACCESSIBLE)
  {
    event: "evtOrd00004",
    occurredAt: daysAgoIso(0),
    program: PROGRAM_UID,
    programStage: STAGE_ORDER,
    trackedEntity: "teiPat00004",
    enrollment: "enrPat00004",
    orgUnit: OU_EASTSIDE,
    status: "ACTIVE",
    dataValues: [
      { dataElement: DE.orders, value: "Blood Grouping,RBS" },
      { dataElement: DE.requestedFrom, value: "Emergency" },
    ],
  },
  {
    event: "evtLab00005",
    occurredAt: daysAgoIso(0),
    program: PROGRAM_UID,
    programStage: STAGE_LAB,
    trackedEntity: "teiPat00004",
    enrollment: "enrPat00004",
    orgUnit: OU_EASTSIDE,
    status: "ACTIVE",
    dataValues: [
      { dataElement: DE.sampleId, value: "LAB-20261231-009102" },
      { dataElement: DE.sampleType, value: "BLOOD" },
      { dataElement: DE.status, value: "COLLECTED" },
      { dataElement: DE.orderEvent, value: "evtOrd00004" },
      { dataElement: DE.labOrders, value: "Blood Grouping" },
    ],
  },
];

function createMockDhis2Router(): express.Router {
  const router = express.Router();

  router.get(["/system/info", "/system/info.json"], (_req, res) => {
    res.json({
      version: "2.41.1",
      revision: "dev",
      contextPath: "",
      calendar: "iso8601",
      dateFormat: "yyyy-MM-dd",
      serverTimeZoneId: "UTC",
      systemName: "DHIS2 Laboratory (Dev)",
    });
  });

  router.get(["/me", "/me.json"], (_req, res) => {
    res.json({
      id: "usrLabTech01",
      username: "lab.tech",
      name: "Lab Technician",
      displayName: "Lab Technician",
      email: "lab.tech@dhis2.org",
      authorities: ["ALL"],
      settings: {
        keyUiLocale: "en",
        keyDbLocale: "en",
        keyAnalysisDisplayProperty: "name",
      },
      organisationUnits: [ORG_UNITS[OU_CENTRAL]],
      dataViewOrganisationUnits: [ORG_UNITS[OU_DISTRICT]],
    });
  });

  router.get(["/me/dashboard", "/me/dashboard.json"], (_req, res) => {
    res.json({
      unreadMessageConversations: 0,
      unreadInterpretations: 0,
    });
  });

  router.get(["/userSettings", "/userSettings.json"], (_req, res) => {
    res.json({
      keyUiLocale: "en",
      keyDbLocale: "en",
      keyAnalysisDisplayProperty: "name",
    });
  });

  router.get("/systemSettings/applicationTitle", (_req, res) => {
    res.json({ applicationTitle: "DHIS2" });
  });

  router.get("/systemSettings/helpPageLink", (_req, res) => {
    res.json({ helpPageLink: "https://docs.dhis2.org" });
  });

  router.get("/systemSettings/keyCustomTranslationsEnabled", (_req, res) => {
    res.json({ keyCustomTranslationsEnabled: false });
  });

  router.get("/staticContent/logo_banner", (_req, res) => {
    res.json({ images: {} });
  });

  router.get(["/loginConfig", "/loginConfig.json"], (_req, res) => {
    res.json({
      apiVersion: "2.41.1",
      uiLocale: "en",
    });
  });

  router.post("/auth/login", (_req, res) => {
    res.json({ loginStatus: "SUCCESS" });
  });

  router.get("/dataStore/laboratory/config", (_req, res) => {
    res.json(labConfig);
  });

  router.get(["/programStages", "/programStages.json"], (_req, res) => {
    res.json({ programStages });
  });

  router.get("/dataElementGroupSets/:uid", (_req, res) => {
    res.json(testGroupSet);
  });

  router.get("/dataElementGroups/:uid", (req, res) => {
    const uid = stripJsonExt(req.params.uid);
    const matched = testGroupSet.dataElementGroups.find((g) => g.id === uid);
    if (matched) return res.json(matched);
    const allElements = testGroupSet.dataElementGroups.flatMap((g) => g.dataElements || []);
    return res.json({
      id: uid,
      code: "ALL_TESTS",
      name: "All Laboratory Tests",
      shortName: "All Tests",
      displayName: "All Laboratory Tests",
      displayShortName: "All Tests",
      dataElements: allElements,
    });
  });

  router.get("/dataElements/:uid", (req, res) => {
    const uid = stripJsonExt(req.params.uid);
    if (uid === DE.orders || uid === DE.labOrders) {
      return res.json({
        id: uid,
        valueType: "MULTI_TEXT",
        optionSet: {
          id: "KmDzx0T8N4y",
          options: testGroupSet.dataElementGroups.map((g) => ({
            code: g.code,
            name: g.name,
            displayName: g.displayName,
          })),
        },
      });
    }
    return res.json({ id: uid, valueType: "TEXT", optionSet: null });
  });

  router.get("/organisationUnits/:uid", (req, res) => {
    const uid = stripJsonExt(req.params.uid);
    const ou = ORG_UNITS[uid] || ORG_UNITS[OU_CENTRAL];
    res.json(ou);
  });

  router.get("/tracker/events", (req, res) => {
    const programStage = req.query.programStage ? String(req.query.programStage) : "";
    const trackedEntity = req.query.trackedEntity ? String(req.query.trackedEntity) : "";
    const occurredAfter = req.query.occurredAfter ? String(req.query.occurredAfter) : "";
    const orgUnit = req.query.orgUnit ? String(req.query.orgUnit) : "";
    const ouMode = String(req.query.ouMode || req.query.orgUnitMode || "SELECTED").toUpperCase();
    const page = Math.max(1, parseInt(String(req.query.page || "1"), 10) || 1);
    const pageSize = Math.max(1, parseInt(String(req.query.pageSize || "200"), 10) || 200);

    let results = trackerEvents.slice();
    if (programStage) {
      results = results.filter((e) => e.programStage === programStage);
    }
    if (trackedEntity) {
      results = results.filter((e) => e.trackedEntity === trackedEntity);
    }
    if (occurredAfter) {
      results = results.filter((e) => !e.occurredAt || e.occurredAt >= occurredAfter);
    }
    if (ouMode === "ACCESSIBLE" || ouMode === "ALL") {
      results = results.filter((e) => ACCESSIBLE_OUS.has(e.orgUnit));
    } else if (orgUnit) {
      const requestedOus = new Set(orgUnit.split(",").map((s) => s.trim()));
      results = results.filter((e) => requestedOus.has(e.orgUnit));
    }

    const start = (page - 1) * pageSize;
    res.json({ events: results.slice(start, start + pageSize), page, pageSize, total: results.length });
  });

  router.get("/tracker/trackedEntities", (req, res) => {
    const filterParam = req.query.filter ? String(req.query.filter) : "";
    let results = trackedEntities.slice();
    if (filterParam) {
      const parts = filterParam.split(":");
      const attrUid = parts[0];
      const needle = (parts.slice(2).join(":") || "").toLowerCase();
      results = results.filter((tei) =>
        (tei.attributes || []).some(
          (a) => a.attribute === attrUid && String(a.value || "").toLowerCase().includes(needle)
        )
      );
    }
    res.json({ trackedEntities: results });
  });

  router.get("/tracker/trackedEntities/:id", (req, res) => {
    const id = stripJsonExt(req.params.id);
    const tei = trackedEntities.find((t) => t.trackedEntity === id);
    if (!tei) return res.status(404).json({ message: "Tracked entity not found" });
    return res.json(tei);
  });

  router.post("/tracker", (req, res) => {
    const strategy = String(req.query.importStrategy || "CREATE_AND_UPDATE").toUpperCase();
    const incoming: TrackerEvent[] = Array.isArray(req.body?.events) ? req.body.events : [];

    // Enforce OptionSet validation on orders data element (matching real DHIS2 MULTI_TEXT behavior)
    const validOptionCodes = new Set(testGroupSet.dataElementGroups.map((g) => g.code));
    for (const evt of incoming) {
      if (strategy === "DELETE") continue;
      for (const dv of evt.dataValues || []) {
        if (dv.dataElement === DE.orders && dv.value) {
          const trimmed = dv.value.trim();
          if (trimmed.startsWith("[")) {
            return res.status(409).json({
              status: "ERROR",
              validationReport: {
                errorReports: [
                  {
                    message: `Value \`${trimmed}\` is not a valid option code in OptionSet \`KmDzx0T8N4y\``,
                  },
                ],
              },
            });
          }
          const codes = trimmed.split(",").map((s) => s.trim()).filter(Boolean);
          const bad = codes.find((c) => !validOptionCodes.has(c));
          if (bad) {
            return res.status(409).json({
              status: "ERROR",
              validationReport: {
                errorReports: [
                  {
                    message: `Value \`${bad}\` is not a valid option code in OptionSet \`KmDzx0T8N4y\``,
                  },
                ],
              },
            });
          }
        }
      }
    }

    for (const evt of incoming) {
      if (strategy === "DELETE") {
        trackerEvents = trackerEvents.filter((e) => e.event !== evt.event);
      } else if (strategy === "CREATE") {
        const created = { ...evt, event: evt.event || generateUid() };
        trackerEvents.unshift(created);
      } else {
        const idx = trackerEvents.findIndex((e) => e.event === evt.event);
        if (idx >= 0) trackerEvents[idx] = { ...trackerEvents[idx], ...evt };
        else trackerEvents.unshift({ ...evt, event: evt.event || generateUid() });
      }
    }

    return res.json({ status: "OK", stats: { imported: incoming.length } });
  });

  return router;
}

interface DevProxyState {
  mode: "disconnected" | "remote" | "mock";
  targetUrl: string;
  authHeader: string;
  upstreamCookie: string;
  username: string;
  displayName: string;
  serverVersion: string;
}

const initialAuthHeader =
  DHIS2_USERNAME && DHIS2_PASSWORD
    ? `Basic ${Buffer.from(`${DHIS2_USERNAME}:${DHIS2_PASSWORD}`).toString("base64")}`
    : "";

const devProxyState: DevProxyState = {
  mode: DHIS2_BASE_URL ? "remote" : "disconnected",
  targetUrl: DHIS2_BASE_URL,
  authHeader: initialAuthHeader,
  upstreamCookie: "",
  username: DHIS2_USERNAME,
  displayName: "",
  serverVersion: "",
};

function validateRemoteDhis2Url(raw: string): { ok: true; url: string } | { ok: false; error: string } {
  const trimmed = String(raw || "").trim().replace(/\/+$/, "");
  if (!trimmed) {
    return { ok: false, error: "Please enter a DHIS2 server URL (for example, https://play.im.dhis2.org/stable-2-41-3)." };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: "Invalid server URL. Include https:// or http:// (for example, https://play.im.dhis2.org/stable-2-41-3)." };
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return { ok: false, error: "Server URL must use http:// or https://." };
  }

  const host = parsed.hostname.toLowerCase();
  if (
    host === "metadata.google.internal" ||
    host === "metadata" ||
    host === "0.0.0.0" ||
    host.startsWith("169.254.") ||
    host.startsWith("fe80:") ||
    host.startsWith("fd00:")
  ) {
    return { ok: false, error: "That host address is not allowed." };
  }

  if ((host === "localhost" || host === "127.0.0.1") && String(parsed.port || "80") === String(PORT)) {
    return { ok: false, error: "Cannot proxy to this dev server itself. Click 'Use local mock server' instead." };
  }

  return { ok: true, url: `${parsed.origin}${parsed.pathname.replace(/\/+$/, "")}` };
}

function mergeCookies(existing: string, headers: Headers): string {
  const setCookies =
    typeof (headers as unknown as { getSetCookie?: () => string[] }).getSetCookie === "function"
      ? (headers as unknown as { getSetCookie: () => string[] }).getSetCookie()
      : headers.get("set-cookie")
        ? [headers.get("set-cookie") as string]
        : [];

  if (!setCookies.length) return existing;

  const jar = new Map<string, string>();
  existing
    .split(";")
    .map((p) => p.trim())
    .filter(Boolean)
    .forEach((pair) => {
      const idx = pair.indexOf("=");
      if (idx > 0) jar.set(pair.slice(0, idx).trim(), pair.slice(idx + 1).trim());
    });

  for (const rawCookie of setCookies) {
    const firstPart = rawCookie.split(";")[0]?.trim() || "";
    const idx = firstPart.indexOf("=");
    if (idx > 0) {
      jar.set(firstPart.slice(0, idx).trim(), firstPart.slice(idx + 1).trim());
    }
  }

  return Array.from(jar.entries())
    .map(([k, v]) => `${k}=${v}`)
    .join("; ");
}

function createDynamicProxyMiddleware(): express.RequestHandler {
  return async (req, res) => {
    if (devProxyState.mode !== "remote" || !devProxyState.targetUrl) {
      res.status(401).json({ message: "Not connected to a remote DHIS2 server" });
      return;
    }

    try {
      const upstreamUrl = `${devProxyState.targetUrl}${req.originalUrl}`;
      const headers: Record<string, string> = {};

      if (req.headers.accept) {
        headers["Accept"] = String(req.headers.accept);
      } else {
        headers["Accept"] = "application/json, */*";
      }
      if (req.headers["content-type"]) {
        headers["Content-Type"] = String(req.headers["content-type"]);
      }
      if (req.headers.authorization) {
        headers["Authorization"] = String(req.headers.authorization);
      } else if (devProxyState.authHeader) {
        headers["Authorization"] = devProxyState.authHeader;
      }
      if (devProxyState.upstreamCookie) {
        headers["Cookie"] = devProxyState.upstreamCookie;
      }

      const init: RequestInit = {
        method: req.method,
        headers,
        redirect: "manual",
      };

      if (!["GET", "HEAD"].includes(req.method) && req.body !== undefined) {
        if (typeof req.body === "string") {
          init.body = req.body;
        } else if (req.is("application/x-www-form-urlencoded")) {
          init.body = new URLSearchParams(req.body as Record<string, string>).toString();
        } else if (Object.keys(req.body as Record<string, unknown>).length > 0 || Array.isArray(req.body)) {
          init.body = JSON.stringify(req.body);
          if (!headers["Content-Type"]) {
            headers["Content-Type"] = "application/json";
          }
        }
      }

      const upstream = await fetch(upstreamUrl, init);
      devProxyState.upstreamCookie = mergeCookies(devProxyState.upstreamCookie, upstream.headers);

      // Treat redirects to DHIS2 login pages as 401 so AppAdapter/UI doesn't choke on HTML
      if (upstream.status >= 300 && upstream.status < 400) {
        const loc = upstream.headers.get("location") || "";
        if (loc.includes("login") || loc.includes("security")) {
          res.status(401).json({ message: "DHIS2 session expired or unauthorized" });
          return;
        }
      }

      const buffer = Buffer.from(await upstream.arrayBuffer());
      res.status(upstream.status);
      const contentType = upstream.headers.get("content-type");
      if (contentType) res.setHeader("Content-Type", contentType);
      const cacheControl = upstream.headers.get("cache-control");
      if (cacheControl) res.setHeader("Cache-Control", cacheControl);
      res.send(buffer);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Network error";
      console.error("DHIS2 proxy error:", msg);
      res.status(502).json({ message: `Failed to reach remote DHIS2 server: ${msg}` });
    }
  };
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: "10mb" }));
  app.use(express.urlencoded({ extended: true }));

  const mockRouter = createMockDhis2Router();
  const dynamicProxy = createDynamicProxyMiddleware();

  // Dev App Shell server-connection control endpoints (never expose password/authHeader)
  app.get("/dev-proxy/status", (_req, res) => {
    res.json({
      mode: devProxyState.mode,
      targetUrl: devProxyState.mode === "remote" ? devProxyState.targetUrl : "",
      username: devProxyState.mode === "remote" ? devProxyState.username : "",
      displayName: devProxyState.mode === "remote" ? devProxyState.displayName : "",
      serverVersion: devProxyState.mode === "remote" ? devProxyState.serverVersion : "",
    });
  });

  app.post("/dev-proxy/connect", async (req, res) => {
    const { targetUrl: rawUrl, username, password } = (req.body || {}) as {
      targetUrl?: string;
      username?: string;
      password?: string;
    };

    const validated = validateRemoteDhis2Url(rawUrl || "");
    if (!validated.ok) {
      return res.status(400).json({ message: validated.error });
    }

    const userStr = String(username || "").trim();
    const passStr = String(password || "");
    if (!userStr || !passStr) {
      return res.status(400).json({ message: "Username and password are required." });
    }

    const authHeader = `Basic ${Buffer.from(`${userStr}:${passStr}`).toString("base64")}`;
    const targetUrl = validated.url;

    try {
      let activeAuthHeader = authHeader;
      let upstreamCookie = "";

      let meResp = await fetch(`${targetUrl}/api/me?fields=id,username,displayName,name`, {
        method: "GET",
        headers: {
          Accept: "application/json",
          Authorization: activeAuthHeader,
        },
        redirect: "manual",
      });

      // Fallback for DHIS2 2.41+ instances where Basic Auth is disabled and /api/auth/login is required
      if (meResp.status === 401 || meResp.status === 403 || (meResp.status >= 300 && meResp.status < 400)) {
        try {
          const loginResp = await fetch(`${targetUrl}/api/auth/login`, {
            method: "POST",
            headers: {
              Accept: "application/json",
              "Content-Type": "application/json",
            },
            body: JSON.stringify({ username: userStr, password: passStr }),
            redirect: "manual",
          });
          upstreamCookie = mergeCookies(upstreamCookie, loginResp.headers);
          if (loginResp.ok && upstreamCookie) {
            activeAuthHeader = "";
            meResp = await fetch(`${targetUrl}/api/me?fields=id,username,displayName,name`, {
              method: "GET",
              headers: {
                Accept: "application/json",
                Cookie: upstreamCookie,
              },
              redirect: "manual",
            });
          }
        } catch {
          // Keep original auth failure response
        }
      }

      if (meResp.status === 401 || meResp.status === 403 || (meResp.status >= 300 && meResp.status < 400)) {
        return res.status(401).json({
          message: "Authentication failed. Check your DHIS2 username and password.",
        });
      }

      const meContentType = (meResp.headers.get("content-type") || "").toLowerCase();
      if (!meResp.ok || !meContentType.includes("json")) {
        return res.status(400).json({
          message: `Remote server returned HTTP ${meResp.status} instead of a DHIS2 JSON API response. Verify the server URL (including context path if any).`,
        });
      }

      const meData = (await meResp.json()) as {
        id?: string;
        username?: string;
        displayName?: string;
        name?: string;
      };
      if (!meData?.id) {
        return res.status(400).json({
          message: "Connected server did not return a valid DHIS2 user profile (/api/me).",
        });
      }

      upstreamCookie = mergeCookies(upstreamCookie, meResp.headers);
      let serverVersion = "";

      try {
        const infoHeaders: Record<string, string> = { Accept: "application/json" };
        if (activeAuthHeader) infoHeaders["Authorization"] = activeAuthHeader;
        if (upstreamCookie) infoHeaders["Cookie"] = upstreamCookie;

        const infoResp = await fetch(`${targetUrl}/api/system/info`, {
          method: "GET",
          headers: infoHeaders,
          redirect: "manual",
        });
        if (infoResp.ok) {
          upstreamCookie = mergeCookies(upstreamCookie, infoResp.headers);
          const infoData = (await infoResp.json()) as { version?: string };
          serverVersion = infoData.version || "";
        }
      } catch {
        // Optional version probe
      }

      devProxyState.mode = "remote";
      devProxyState.targetUrl = targetUrl;
      devProxyState.authHeader = activeAuthHeader;
      devProxyState.upstreamCookie = upstreamCookie;
      devProxyState.username = meData.username || userStr;
      devProxyState.displayName = meData.displayName || meData.name || userStr;
      devProxyState.serverVersion = serverVersion;

      console.log(`Connected DHIS2 App Shell dev proxy to ${targetUrl} as ${devProxyState.username}`);

      return res.json({
        ok: true,
        mode: "remote",
        targetUrl,
        username: devProxyState.username,
        displayName: devProxyState.displayName,
        serverVersion: devProxyState.serverVersion,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Unable to connect";
      return res.status(502).json({
        message: `Could not reach DHIS2 server at ${targetUrl}: ${msg}`,
      });
    }
  });

  app.post("/dev-proxy/use-mock", (_req, res) => {
    devProxyState.mode = "mock";
    devProxyState.targetUrl = "";
    devProxyState.authHeader = "";
    devProxyState.upstreamCookie = "";
    devProxyState.username = "lab.tech";
    devProxyState.displayName = "Lab Technician";
    devProxyState.serverVersion = "2.41.1";
    res.json({ ok: true, mode: "mock" });
  });

  app.post("/dev-proxy/disconnect", (_req, res) => {
    devProxyState.mode = "disconnected";
    devProxyState.targetUrl = "";
    devProxyState.authHeader = "";
    devProxyState.upstreamCookie = "";
    devProxyState.username = "";
    devProxyState.displayName = "";
    devProxyState.serverVersion = "";
    res.json({ ok: true, mode: "disconnected" });
  });

  // Always intercept DHIS2 HeaderBar logout so clicking "Log out" signs out cleanly to the App Shell login screen
  app.get("/dhis-web-commons-security/logout.action", (_req, res) => {
    devProxyState.mode = "disconnected";
    devProxyState.targetUrl = "";
    devProxyState.authHeader = "";
    devProxyState.upstreamCookie = "";
    devProxyState.username = "";
    devProxyState.displayName = "";
    devProxyState.serverVersion = "";
    res.redirect("/");
  });

  // Route DHIS2 API & App Shell endpoints dynamically based on active mode (remote proxy vs local mock)
  const routeByMode = (mockHandler: express.RequestHandler): express.RequestHandler => {
    return (req, res, next) => {
      if (devProxyState.mode === "remote") {
        return dynamicProxy(req, res, next);
      }
      if (devProxyState.mode === "mock") {
        return mockHandler(req, res, next);
      }
      res.status(401).json({ message: "Sign in to a DHIS2 server first" });
    };
  };

  app.use("/api/:version(\\d+)", routeByMode(mockRouter));
  app.use("/api", routeByMode(mockRouter));
  app.use("/ephc/api/:version(\\d+)", routeByMode(mockRouter));
  app.use("/ephc/api", routeByMode(mockRouter));

  app.get(
    "/dhis-web-commons/menu/getModules.action",
    routeByMode((req, res) => {
      const origin = `${req.protocol}://${req.get("host")}`;
      res.json({
        modules: [
          {
            name: "laboratory",
            namespace: "/laboratory",
            defaultAction: `${origin}/`,
            displayName: "Laboratory",
            icon: `${origin}/img/icon.png`,
            description: "Laboratory worklist, sample collection & results",
          },
          {
            name: "laboratory-order",
            namespace: "/laboratory-order",
            defaultAction: `${origin}/order.html?teiId=teiPat00001&enrollmentId=enrPat00001&programId=${PROGRAM_UID}&requestedFrom=OPD`,
            displayName: "Order Lab Tests (Demo)",
            icon: `${origin}/img/icon.png`,
            description: "Standalone health worker lab ordering form",
          },
        ],
      });
    })
  );

  app.use("/dhis-web-commons", dynamicProxy);
  app.use("/dhis-web-commons-security", routeByMode((_req, res) => res.json({ status: "OK" })));

  app.get("/laboratory-app.zip", (_req, res) => {
    const zipPath = path.join(__dirname, "build", "laboratory-app.zip");
    if (fs.existsSync(zipPath)) {
      return res.download(zipPath, "laboratory-app.zip");
    }
    return res.status(404).json({ message: "Run build.sh first to generate laboratory-app.zip" });
  });

  const isProd = process.env.NODE_ENV === "production";
  if (!isProd) {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: "spa",
    });

    // Serve the standalone /order.html entrypoint directly via Vite HTML transform
    app.get("/order.html", async (req, res, next) => {
      try {
        const htmlPath = path.join(__dirname, "order.html");
        const rawHtml = fs.readFileSync(htmlPath, "utf-8");
        const transformed = await vite.transformIndexHtml(req.originalUrl, rawHtml);
        res.status(200).set({ "Content-Type": "text/html" }).end(transformed);
      } catch (err) {
        next(err);
      }
    });

    app.use(vite.middlewares);
  } else {
    const distDir = path.join(__dirname, "dist");
    app.use(express.static(distDir));
    app.get("*", (_req, res) => {
      res.sendFile(path.join(distDir, "index.html"));
    });
  }

  app.listen(PORT, HOST, () => {
    console.log(`DHIS2 Laboratory React app running at http://${HOST}:${PORT}`);
  });
}

startServer();
