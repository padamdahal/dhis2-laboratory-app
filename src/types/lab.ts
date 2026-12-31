export type LabStatus = "ORDERED" | "COLLECTED" | "PROCESSING" | "COMPLETED" | "VERIFIED";

export type OrgUnitMode = "ACCESSIBLE" | "SELECTED" | "CHILDREN" | "DESCENDANTS" | "CAPTURE" | "ALL";

export interface SampleTypeConfig {
  code: string;
  name: string;
}

export interface PatientAttributesConfig {
  firstName?: string;
  middleName?: string;
  lastName?: string;
  patientId?: string;
  dob?: string;
  sex?: string;
}

export interface LabDataElementsConfig {
  orders: string;
  labOrders: string;
  status: string;
  sampleId: string;
  sampleType: string;
  orderEvent: string;
  opdEvent?: string;
  requestedFrom?: string;
  verifiedBy?: string;
  verifiedDate?: string;
}

export interface LabConfig {
  apiBaseUrl?: string;
  programUid: string;
  orderStageUid: string;
  laboratoryStageUid: string;
  testGroupSetUid: string;
  orgUnitUid?: string;
  orgUnitMode?: OrgUnitMode;
  sampleId?: {
    prefix?: string;
    separator?: string;
    sequenceDigits?: number;
  };
  sampleTypes: SampleTypeConfig[];
  patientAttributes?: PatientAttributesConfig;
  dataElements: LabDataElementsConfig;
}

export interface OrgUnitRef {
  id: string;
  name?: string;
  shortName?: string;
  displayName?: string;
  displayShortName?: string;
}

export interface CurrentUser {
  id?: string;
  username: string;
  displayName?: string;
  organisationUnits?: OrgUnitRef[];
  dataViewOrganisationUnits?: OrgUnitRef[];
}

export interface OrgUnitScope {
  orgUnitId: string | null;
  orgUnitName: string;
  ouMode: OrgUnitMode;
}

export interface TestCatalogEntry {
  code: string;
  name: string;
  fullName: string;
  sampleType: string;
  resultDataElement: string[];
  parameters: string[];
}

export interface ResultDataElementMeta {
  id: string;
  name: string;
  unit: string;
  range: string;
}

export interface OptionSetOption {
  code: string;
  name?: string;
  displayName?: string;
}

export interface OrdersDataElementMeta {
  id: string;
  valueType: string;
  optionSet: {
    id: string;
    options: OptionSetOption[];
  } | null;
}

export interface DataValue {
  dataElement: string;
  value: string;
}

export interface TrackerEvent {
  event: string;
  occurredAt?: string;
  program?: string;
  programStage: string;
  trackedEntity: string;
  enrollment: string;
  orgUnit: string;
  status?: string;
  dataValues?: DataValue[];
}

export interface TrackedEntityAttribute {
  attribute: string;
  displayName?: string;
  value?: string;
}

export interface TrackedEntityEnrollment {
  enrollment: string;
  program: string;
  status: string;
  orgUnit: string;
}

export interface TrackedEntity {
  trackedEntity: string;
  attributes?: TrackedEntityAttribute[];
  enrollments?: TrackedEntityEnrollment[];
  orgUnits?: string[];
}

export interface PatientDisplay {
  name: string;
  patientId: string;
  age: number | "";
  dob: string;
  sex: string;
}

export interface WorklistItem {
  sourceEvent: TrackerEvent;
  tests: string[];
  samples: TrackerEvent[];
  status: LabStatus;
  patientName: string | null;
  patientId: string | null;
}

export interface LabMetadata {
  stageNames: Record<string, string>;
  tests: Record<string, TestCatalogEntry>;
  resultDataElements: Record<string, ResultDataElementMeta>;
  ordersMeta: OrdersDataElementMeta;
}

export interface ToastItem {
  id: string;
  message: string;
  type: "success" | "error" | "warning" | "info";
}

export interface StandaloneOrderParams {
  isStandalone: boolean;
  teiId: string;
  enrollmentId: string;
  programId: string;
  orgUnitId: string;
  programStage: string;
  requestedFrom: string;
  orderDate: string;
  embedded: boolean;
}
