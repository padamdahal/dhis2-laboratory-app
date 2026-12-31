import React from "react";
import { render, type RenderOptions } from "@testing-library/react";
import { CustomDataProvider } from "@dhis2/app-runtime";
import type { LabConfig, TrackedEntity, TrackerEvent } from "./types/lab";

export const MOCK_CONFIG: LabConfig = {
  apiBaseUrl: "/api",
  programUid: "progEphc001",
  orderStageUid: "stgOrd00001",
  laboratoryStageUid: "stgLab00001",
  testGroupSetUid: "degsLabTest",
  orgUnitMode: "ACCESSIBLE",
  sampleId: { prefix: "LAB", separator: "-", sequenceDigits: 6 },
  sampleTypes: [
    { code: "BLOOD", name: "Whole Blood (EDTA)" },
    { code: "SERUM", name: "Serum" },
    { code: "URINE", name: "Urine" },
  ],
  patientAttributes: {
    firstName: "attrFirst01",
    lastName: "attrLast001",
    patientId: "attrPatId01",
    dob: "attrDob0001",
    sex: "attrSex0001",
    address: "attrAddr001",
    ward: "attrWard001",
    contactNumber: "attrPhone01",
  },
  dataElements: {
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
  },
};

export const MOCK_USER = {
  id: "usrLabTech01",
  username: "lab.tech",
  displayName: "Lab Technician",
  organisationUnits: [
    {
      id: "ouFacility01",
      name: "Central Primary Health Center",
      shortName: "Central PHC",
      displayName: "Central Primary Health Center",
      displayShortName: "Central PHC",
    },
  ],
  dataViewOrganisationUnits: [
    {
      id: "ouDistrict01",
      name: "Central District Health Office",
      shortName: "Central District",
    },
  ],
};

export const MOCK_TEST_GROUP_SET = {
  id: "degsLabTest",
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
        {
          id: "deResHb0001",
          name: "Hemoglobin (Hb)",
          shortName: "Hemoglobin",
          description: "UNIT:g/dL,RANGE:12.0-16.5",
        },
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
        {
          id: "deResRbs001",
          name: "Random Blood Glucose",
          shortName: "Glucose",
          description: "UNIT:mg/dL,RANGE:70-140",
        },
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
        {
          id: "deResBgr001",
          name: "ABO / Rh Type",
          shortName: "ABO / Rh",
          description: "UNIT:,RANGE:",
        },
      ],
    },
  ],
};

export const MOCK_PATIENTS: Record<string, TrackedEntity> = {
  teiPat00001: {
    trackedEntity: "teiPat00001",
    attributes: [
      { attribute: "attrFirst01", displayName: "First name", value: "Asha" },
      { attribute: "attrLast001", displayName: "Last name", value: "Thapa" },
      { attribute: "attrPatId01", displayName: "Patient ID", value: "PT-1001" },
      { attribute: "attrDob0001", displayName: "Date of birth", value: "1992-04-12" },
      { attribute: "attrSex0001", displayName: "Sex", value: "Female" },
      { attribute: "attrAddr001", displayName: "Address", value: "Kathmandu Metropolitan City" },
      { attribute: "attrWard001", displayName: "Ward", value: "Ward 4" },
      { attribute: "attrPhone01", displayName: "Contact Number", value: "9841001122" },
    ],
    enrollments: [
      {
        enrollment: "enrPat00001",
        program: "progEphc001",
        status: "ACTIVE",
        orgUnit: "ouFacility01",
      },
    ],
  },
  teiPat00004: {
    trackedEntity: "teiPat00004",
    attributes: [
      { attribute: "attrFirst01", value: "Nabin" },
      { attribute: "attrLast001", value: "Shrestha" },
      { attribute: "attrPatId01", value: "PT-1004" },
      { attribute: "attrDob0001", value: "1979-02-18" },
      { attribute: "attrSex0001", value: "Male" },
    ],
    enrollments: [
      {
        enrollment: "enrPat00004",
        program: "progEphc001",
        status: "ACTIVE",
        orgUnit: "ouFacility02",
      },
    ],
  },
};

export const MOCK_EVENTS: TrackerEvent[] = [
  {
    event: "evtOrd00001",
    occurredAt: "2026-12-31",
    program: "progEphc001",
    programStage: "stgOrd00001",
    trackedEntity: "teiPat00001",
    enrollment: "enrPat00001",
    orgUnit: "ouFacility01",
    status: "ACTIVE",
    dataValues: [
      { dataElement: "deOrders001", value: "CBC,RBS" },
      { dataElement: "deReqFrm001", value: "OPD" },
    ],
  },
  {
    event: "evtOrd00004",
    occurredAt: "2026-12-30",
    program: "progEphc001",
    programStage: "stgOrd00001",
    trackedEntity: "teiPat00004",
    enrollment: "enrPat00004",
    orgUnit: "ouFacility02",
    status: "ACTIVE",
    dataValues: [
      { dataElement: "deOrders001", value: "Blood Grouping,RBS" },
      { dataElement: "deReqFrm001", value: "Emergency" },
    ],
  },
  // Sample event (should NEVER appear as its own top-level row in the worklist)
  {
    event: "evtLab00005",
    occurredAt: "2026-12-30",
    program: "progEphc001",
    programStage: "stgLab00001",
    trackedEntity: "teiPat00004",
    enrollment: "enrPat00004",
    orgUnit: "ouFacility02",
    status: "ACTIVE",
    dataValues: [
      { dataElement: "deSampId001", value: "LAB-20261230-009102" },
      { dataElement: "deSampTp001", value: "BLOOD" },
      { dataElement: "deStatus001", value: "COLLECTED" },
      { dataElement: "deOrdEvt001", value: "evtOrd00004" },
      { dataElement: "deLabOrd001", value: "Blood Grouping" },
    ],
  },
];

export type MockDataMap = Record<string, unknown>;

export function createDefaultMockData(overrides: MockDataMap = {}): MockDataMap {
  return {
    me: MOCK_USER,
    "dataStore/laboratory/config": MOCK_CONFIG,
    programStages: {
      programStages: [
        { id: "stgOrd00001", name: "Laboratory Order", shortName: "Lab Order" },
        { id: "stgLab00001", name: "Laboratory", shortName: "Laboratory" },
      ],
    },
    dataElementGroupSets: MOCK_TEST_GROUP_SET,
    dataElements: {
      id: "deOrders001",
      valueType: "MULTI_TEXT",
      optionSet: {
        id: "KmDzx0T8N4y",
        options: MOCK_TEST_GROUP_SET.dataElementGroups.map((g) => ({
          code: g.code,
          name: g.name,
          displayName: g.displayName,
        })),
      },
    },
    organisationUnits: {
      id: "ouFacility01",
      name: "Central Primary Health Center",
      shortName: "Central PHC",
    },
    "tracker/events": (_type: string, query: { params?: Record<string, string> }) => {
      const stage = query.params?.programStage;
      const tei = query.params?.trackedEntity;
      let list = MOCK_EVENTS.slice();
      if (stage) list = list.filter((e) => e.programStage === stage);
      if (tei) list = list.filter((e) => e.trackedEntity === tei);
      return { events: list };
    },
    "tracker/trackedEntities": (_type: string, query: { id?: string }) => {
      if (query.id && MOCK_PATIENTS[query.id]) {
        return MOCK_PATIENTS[query.id];
      }
      return { trackedEntities: Object.values(MOCK_PATIENTS) };
    },
    tracker: () => ({ status: "OK" }),
    ...overrides,
  };
}

/**
 * Standard DHIS2 App Platform custom render utility wrapping components in
 * @dhis2/app-runtime's <CustomDataProvider>.
 */
export function renderWithDhis2Provider(
  ui: React.ReactElement,
  {
    data = createDefaultMockData(),
    ...options
  }: { data?: MockDataMap } & Omit<RenderOptions, "wrapper"> = {}
) {
  const Wrapper: React.FC<{ children: React.ReactNode }> = ({ children }) => (
    <CustomDataProvider data={data as never}>{children}</CustomDataProvider>
  );
  return render(ui, { wrapper: Wrapper, ...options });
}
