import type {
  OrgUnitMode,
  TrackedEntity,
  TrackerEvent,
} from "../types/lab";

/**
 * Standard @dhis2/app-runtime declarative queries & mutations.
 * Keeping every DHIS2 resource definition in one module lets both the live
 * application (<Provider>) and tests (<CustomDataProvider>) share the exact
 * same resource keys and parameter contracts.
 */

export const NETWORK_PAGE_SIZE = 200;

export const EVENT_FIELDS =
  "event,occurredAt,programStage,trackedEntity,enrollment,orgUnit,status,dataValues";

export const BOOTSTRAP_QUERY = {
  me: {
    resource: "me",
    params: {
      fields: [
        "id",
        "username",
        "displayName",
        "organisationUnits[id,name,shortName,displayName,displayShortName]",
        "dataViewOrganisationUnits[id,name,shortName,displayName,displayShortName]",
      ],
    },
  },
  config: {
    resource: "dataStore/laboratory/config",
  },
};

export const METADATA_QUERY = {
  programStages: {
    resource: "programStages",
    params: ({ programUid }: { programUid: string }) => ({
      filter: `program.id:eq:${programUid}`,
      fields: "id,name,shortName,displayName,displayShortName",
      paging: false,
    }),
  },
  testGroupSet: {
    resource: "dataElementGroupSets",
    id: ({ testGroupSetUid }: { testGroupSetUid: string }) => testGroupSetUid,
    params: {
      fields:
        "id,dataElementGroups[id,code,name,shortName,displayName,displayShortName,description,dataElements[id,code,name,shortName,displayName,displayShortName,description]]",
    },
  },
  ordersDataElement: {
    resource: "dataElements",
    id: ({ ordersDeUid }: { ordersDeUid: string }) => ordersDeUid,
    params: {
      fields: "id,valueType,optionSet[id,options[code,name,displayName]]",
    },
  },
};

export const DATA_ELEMENT_GROUP_BY_ID_QUERY = {
  dataElementGroup: {
    resource: "dataElementGroups",
    id: ({ id }: { id: string }) => id,
    params: {
      fields:
        "id,code,name,shortName,displayName,displayShortName,description,dataElements[id,code,name,shortName,displayName,displayShortName,description]",
    },
  },
};

export const TRACKER_EVENTS_QUERY = {
  events: {
    resource: "tracker/events",
    params: ({
      program,
      programStage,
      orgUnit,
      ouMode,
      occurredAfter,
      trackedEntity,
      pageSize,
      page,
    }: {
      program: string;
      programStage?: string;
      orgUnit?: string | null;
      ouMode?: OrgUnitMode;
      occurredAfter?: string;
      trackedEntity?: string;
      pageSize?: number;
      page?: number;
    }) => {
      const params: Record<string, string | number> = {
        program,
        pageSize: pageSize || NETWORK_PAGE_SIZE,
        page: page || 1,
        fields: EVENT_FIELDS,
      };
      if (programStage) params.programStage = programStage;
      if (ouMode) params.ouMode = ouMode;
      const ouModeForbidsOrgUnit =
        ouMode === "ACCESSIBLE" || ouMode === "CAPTURE" || ouMode === "ALL";
      if (orgUnit && !ouModeForbidsOrgUnit) params.orgUnit = orgUnit;
      if (occurredAfter) params.occurredAfter = occurredAfter;
      if (trackedEntity) params.trackedEntity = trackedEntity;
      return params;
    },
  },
};

export const TRACKED_ENTITY_BY_ID_QUERY = {
  entity: {
    resource: "tracker/trackedEntities",
    id: ({ id }: { id: string }) => id,
    params: {
      fields: "trackedEntity,attributes,enrollments[enrollment,program,status,orgUnit],orgUnits",
    },
  },
};

export const SEARCH_TRACKED_ENTITIES_QUERY = {
  entities: {
    resource: "tracker/trackedEntities",
    params: ({
      program,
      filter,
      orgUnit,
      ouMode,
    }: {
      program: string;
      filter: string;
      orgUnit?: string | null;
      ouMode?: OrgUnitMode;
    }) => {
      const params: Record<string, string | number> = {
        program,
        filter,
        fields: "trackedEntity,attributes,enrollments[enrollment,program,status,orgUnit]",
        pageSize: 15,
      };
      if (ouMode) params.ouMode = ouMode;
      const ouModeForbidsOrgUnit =
        ouMode === "ACCESSIBLE" || ouMode === "CAPTURE" || ouMode === "ALL";
      if (orgUnit && !ouModeForbidsOrgUnit) params.orgUnit = orgUnit;
      return params;
    },
  },
};

export const ORG_UNIT_BY_ID_QUERY = {
  orgUnit: {
    resource: "organisationUnits",
    id: ({ id }: { id: string }) => id,
    params: {
      fields: "id,name,shortName,displayName,displayShortName",
    },
  },
};

export const TRACKER_MUTATION = {
  resource: "tracker",
  type: "create" as const,
  params: (variables: Record<string, unknown>) => ({
    async: false,
    importStrategy: String(variables.importStrategy || "CREATE_AND_UPDATE"),
  }),
  data: (variables: Record<string, unknown>) => ({
    events: (variables.events as TrackerEvent[]) || [],
  }),
};

export interface DataEngineLike {
  query: (query: Record<string, unknown>, options?: { variables?: Record<string, unknown> }) => Promise<Record<string, unknown>>;
  mutate: (mutation: Record<string, unknown>, options?: { variables?: Record<string, unknown> }) => Promise<unknown>;
}

/**
 * Pages through /tracker/events via the DHIS2 App Runtime DataEngine until
 * a short page signals the final chunk.
 */
export async function fetchAllTrackerEvents(
  engine: DataEngineLike,
  options: {
    program: string;
    programStage?: string;
    orgUnit?: string | null;
    ouMode?: OrgUnitMode;
    occurredAfter?: string;
    trackedEntity?: string;
  }
): Promise<TrackerEvent[]> {
  const all: TrackerEvent[] = [];
  let page = 1;

  while (true) {
    const res = await engine.query(TRACKER_EVENTS_QUERY, {
      variables: {
        ...options,
        pageSize: NETWORK_PAGE_SIZE,
        page,
      },
    });
    const payload = res.events as { events?: TrackerEvent[]; instances?: TrackerEvent[] } | undefined;
    const chunk = payload?.events || payload?.instances || [];
    all.push(...chunk);
    if (chunk.length < NETWORK_PAGE_SIZE) break;
    page += 1;
  }

  return all;
}

export async function fetchTrackedEntity(
  engine: DataEngineLike,
  id: string
): Promise<TrackedEntity> {
  const res = await engine.query(TRACKED_ENTITY_BY_ID_QUERY, { variables: { id } });
  return res.entity as TrackedEntity;
}
