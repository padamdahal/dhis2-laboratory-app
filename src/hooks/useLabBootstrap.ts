import { useEffect, useMemo, useState } from "react";
import { useDataEngine, useDataQuery } from "@dhis2/app-runtime";
import {
  BOOTSTRAP_QUERY,
  DATA_ELEMENT_GROUP_BY_ID_QUERY,
  METADATA_QUERY,
  type DataEngineLike,
} from "../api/queries";
import type {
  CurrentUser,
  IndividualTestEntry,
  LabConfig,
  LabMetadata,
  OrdersDataElementMeta,
  OrgUnitScope,
  PanelCatalogEntry,
  ResultDataElementMeta,
  TestCatalogEntry,
} from "../types/lab";
import {
  parseTokens,
  pickLabel,
  resolveUserOrgUnitScope,
  validateConfig,
} from "../utils/labHelpers";

interface ProgramStageItem {
  id: string;
  name?: string;
  shortName?: string;
  displayName?: string;
  displayShortName?: string;
}

interface DataElementItem {
  id: string;
  code?: string;
  name?: string;
  shortName?: string;
  displayName?: string;
  displayShortName?: string;
  description?: string;
}

interface DataElementGroupItem {
  id: string;
  code?: string;
  name?: string;
  shortName?: string;
  displayName?: string;
  displayShortName?: string;
  description?: string;
  dataElements?: DataElementItem[];
}

export interface LabBootstrapResult {
  loading: boolean;
  errorMessage: string | null;
  user: CurrentUser | null;
  config: LabConfig | null;
  metadata: LabMetadata | null;
  orgUnitScope: OrgUnitScope | null;
}

export function useLabBootstrap(overrideProgramUid?: string): LabBootstrapResult {
  const engine = useDataEngine() as unknown as DataEngineLike;
  const { loading: bootLoading, error: bootError, data: bootData } = useDataQuery(BOOTSTRAP_QUERY);

  const [metadata, setMetadata] = useState<LabMetadata | null>(null);
  const [metaLoading, setMetaLoading] = useState<boolean>(false);
  const [metaError, setMetaError] = useState<string | null>(null);

  const user = (bootData?.me as CurrentUser | undefined) ?? null;
  const rawConfig = (bootData?.config as LabConfig | undefined) ?? null;

  const missingKeys = useMemo(
    () => (rawConfig ? validateConfig(rawConfig) : []),
    [rawConfig]
  );

  const config = rawConfig && missingKeys.length === 0 ? rawConfig : null;

  const orgUnitScope = useMemo(
    () => (config ? resolveUserOrgUnitScope(user, config) : null),
    [user, config]
  );

  useEffect(() => {
    if (!config) return;
    let cancelled = false;
    setMetaLoading(true);
    setMetaError(null);

    const programUid = overrideProgramUid || config.programUid;

    const loadMetadata = async () => {
      const res = await engine.query(METADATA_QUERY, {
        variables: {
          programUid,
          testGroupSetUid: config.testGroupSetUid,
          ordersDeUid: config.dataElements.orders,
        },
      });
      if (cancelled) return;

      const stagesPayload = res.programStages as { programStages?: ProgramStageItem[] } | undefined;
      const stageNames: Record<string, string> = {};
      (stagesPayload?.programStages || []).forEach((s) => {
        stageNames[s.id] = pickLabel(s);
      });

      const groupSetPayload = res.testGroupSet as
        | { dataElementGroups?: DataElementGroupItem[] }
        | undefined;
      const allGroups = groupSetPayload?.dataElementGroups || [];
      const allTestsGroupId = config.allTests?.trim() || "";

      let allTestsGroup: DataElementGroupItem | null = null;
      if (allTestsGroupId) {
        allTestsGroup = allGroups.find((g) => g.id === allTestsGroupId) || null;
        if (!allTestsGroup) {
          const degRes = await engine.query(DATA_ELEMENT_GROUP_BY_ID_QUERY, {
            variables: { id: allTestsGroupId },
          });
          if (cancelled) return;
          allTestsGroup = (degRes.dataElementGroup as DataElementGroupItem | undefined) || null;
        }
      }

      const panelGroups = allTestsGroupId
        ? allGroups.filter((g) => g.id !== allTestsGroupId)
        : allGroups;

      const tests: Record<string, TestCatalogEntry> = {};
      const resultDataElements: Record<string, ResultDataElementMeta> = {};
      const deIdToPanelCodes: Record<string, string[]> = {};
      const deIdToPanelSampleType: Record<string, string> = {};

      panelGroups.forEach((g) => {
        const groupTokens = parseTokens(g.description);
        const key = g.code || g.id;
        const elements = g.dataElements || [];
        tests[key] = {
          id: g.id,
          code: key,
          name: pickLabel(g),
          fullName: g.displayName || g.name || key,
          sampleType: groupTokens.SAMPLE || "",
          resultDataElement: elements.map((d) => d.id),
          parameters: elements.map((d) => pickLabel(d)),
        };
        elements.forEach((d) => {
          const deTokens = parseTokens(d.description);
          resultDataElements[d.id] = {
            id: d.id,
            name: pickLabel(d),
            unit: deTokens.UNIT || "",
            range: deTokens.RANGE || "",
          };
          if (!deIdToPanelCodes[d.id]) deIdToPanelCodes[d.id] = [];
          deIdToPanelCodes[d.id].push(key);
          if (groupTokens.SAMPLE && !deIdToPanelSampleType[d.id]) {
            deIdToPanelSampleType[d.id] = groupTokens.SAMPLE;
          }
        });
      });

      const individualTests: IndividualTestEntry[] = [];
      const panels: PanelCatalogEntry[] = [];

      if (allTestsGroup) {
        const deIdToTestCode: Record<string, string> = {};
        const seenDeIds = new Set<string>();

        (allTestsGroup.dataElements || []).forEach((d) => {
          if (seenDeIds.has(d.id)) return;
          seenDeIds.add(d.id);
          const deTokens = parseTokens(d.description);
          const code = d.code || d.id;
          const label = pickLabel(d) || code;
          const fullName = d.displayName || d.name || label;
          const sampleType = deTokens.SAMPLE || deIdToPanelSampleType[d.id] || "";

          deIdToTestCode[d.id] = code;
          resultDataElements[d.id] = {
            id: d.id,
            name: label,
            unit: deTokens.UNIT || "",
            range: deTokens.RANGE || "",
          };

          individualTests.push({
            id: d.id,
            code,
            name: label,
            fullName,
            sampleType,
            panelCodes: deIdToPanelCodes[d.id] || [],
            unit: deTokens.UNIT || "",
            range: deTokens.RANGE || "",
          });

          if (!tests[code]) {
            tests[code] = {
              id: d.id,
              code,
              name: label,
              fullName,
              sampleType,
              resultDataElement: [d.id],
              parameters: [label],
            };
          }
        });

        panelGroups.forEach((g) => {
          const groupTokens = parseTokens(g.description);
          const key = g.code || g.id;
          const elements = g.dataElements || [];
          const testCodes = Array.from(
            new Set(
              elements.map((d) => {
                if (deIdToTestCode[d.id]) return deIdToTestCode[d.id];
                const fallbackCode = d.code || d.id;
                if (!tests[fallbackCode]) {
                  const deTokens = parseTokens(d.description);
                  const label = pickLabel(d) || fallbackCode;
                  tests[fallbackCode] = {
                    id: d.id,
                    code: fallbackCode,
                    name: label,
                    fullName: d.displayName || d.name || label,
                    sampleType: deTokens.SAMPLE || groupTokens.SAMPLE || "",
                    resultDataElement: [d.id],
                    parameters: [label],
                  };
                }
                return fallbackCode;
              })
            )
          );

          panels.push({
            id: g.id,
            code: key,
            name: pickLabel(g),
            fullName: g.displayName || g.name || key,
            sampleType: groupTokens.SAMPLE || "",
            testCodes,
            dataElementIds: elements.map((d) => d.id),
            parameters: elements.map((d) => pickLabel(d)),
          });
        });
      }

      const ordersDe = res.ordersDataElement as Partial<OrdersDataElementMeta> | undefined;
      const ordersMeta: OrdersDataElementMeta = {
        id: ordersDe?.id || config.dataElements.orders,
        valueType: ordersDe?.valueType || "",
        optionSet: ordersDe?.optionSet || null,
      };

      setMetadata({ stageNames, tests, panels, individualTests, resultDataElements, ordersMeta });
    };

    loadMetadata()
      .catch((err) => {
        if (cancelled) return;
        console.error("Failed to load DHIS2 laboratory metadata:", err);
        setMetaError(
          "Unable to load DHIS2 test catalog metadata. Verify testGroupSetUid, allTests, and dataElements.orders in laboratory/config."
        );
      })
      .finally(() => {
        if (!cancelled) setMetaLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [config, engine, overrideProgramUid]);

  let errorMessage: string | null = null;
  if (bootError) {
    errorMessage =
      bootError.message ||
      "Unable to load laboratory configuration from DHIS2 Data Store (laboratory/config).";
  } else if (rawConfig && missingKeys.length > 0) {
    errorMessage = `Datastore 'laboratory/config' is missing required field(s): ${missingKeys.join(", ")}.`;
  } else if (metaError) {
    errorMessage = metaError;
  }

  return {
    loading: bootLoading || metaLoading || (Boolean(config) && !metadata && !metaError),
    errorMessage,
    user,
    config,
    metadata,
    orgUnitScope,
  };
}
