import { describe, expect, it } from "vitest";
import { MOCK_CONFIG, MOCK_EVENTS, MOCK_TEST_GROUP_SET, MOCK_USER } from "../test-utils";
import {
  buildWorklistItems,
  deriveOrderStatus,
  isOrderEvent,
  isOutOfRange,
  parseLabOrders,
  resolveOrderOptionCode,
  resolveUserOrgUnitScope,
  serializeOrderCodes,
} from "../utils/labHelpers";

describe("DHIS2 Laboratory domain helpers", () => {
  it("resolves logged-in user orgUnit with ACCESSIBLE mode at load time", () => {
    const scope = resolveUserOrgUnitScope(MOCK_USER, MOCK_CONFIG);
    expect(scope.orgUnitId).toBe("ouFacility01");
    expect(scope.orgUnitName).toBe("Central PHC");
    expect(scope.ouMode).toBe("ACCESSIBLE");
  });

  it("falls back to dataViewOrganisationUnits when capture organisationUnits is empty", () => {
    const scope = resolveUserOrgUnitScope(
      { ...MOCK_USER, organisationUnits: [] },
      MOCK_CONFIG
    );
    expect(scope.orgUnitId).toBe("ouDistrict01");
    expect(scope.ouMode).toBe("ACCESSIBLE");
  });

  it("filters out sample events so worklist lists only order-type events", () => {
    const orderEvt = MOCK_EVENTS[0];
    const sampleEvt = MOCK_EVENTS[2];

    expect(isOrderEvent(orderEvt, MOCK_CONFIG)).toBe(true);
    expect(isOrderEvent(sampleEvt, MOCK_CONFIG)).toBe(false);

    // Even if both order and sample events arrive in the same array (same stage),
    // buildWorklistItems must only return order-type rows and attach samples to them.
    const items = buildWorklistItems(MOCK_EVENTS, MOCK_EVENTS, MOCK_CONFIG);
    expect(items).toHaveLength(2);
    expect(items.map((i) => i.sourceEvent.event)).toEqual(["evtOrd00001", "evtOrd00004"]);

    const eastsideOrder = items.find((i) => i.sourceEvent.event === "evtOrd00004");
    expect(eastsideOrder?.samples).toHaveLength(1);
    expect(eastsideOrder?.status).toBe("COLLECTED");
  });

  it("serializes and parses DHIS2 MULTI_TEXT comma-separated OptionSet codes", () => {
    const serialized = serializeOrderCodes(["Blood Grouping", "DC", "RBS"]);
    expect(serialized).toBe("Blood Grouping,DC,RBS");
    expect(parseLabOrders(serialized)).toEqual(["Blood Grouping", "DC", "RBS"]);
    expect(parseLabOrders('["CBC","RBS"]')).toEqual(["CBC", "RBS"]);
  });

  it("resolves OptionSet codes case-insensitively or by option display name", () => {
    const ordersMeta = {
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
    };
    const testsMap = {
      "blood grouping": {
        code: "blood grouping",
        name: "Blood Grouping",
        fullName: "Blood Grouping & Rh",
        sampleType: "BLOOD",
        resultDataElement: ["deResBgr001"],
        parameters: ["ABO / Rh"],
      },
    };
    expect(resolveOrderOptionCode("blood grouping", ordersMeta, testsMap)).toBe("Blood Grouping");
  });

  it("derives order status from least-advanced sample", () => {
    expect(deriveOrderStatus([], MOCK_CONFIG)).toBe("ORDERED");
    expect(deriveOrderStatus([MOCK_EVENTS[2]], MOCK_CONFIG)).toBe("COLLECTED");
  });

  it("flags numeric values outside reference bounds", () => {
    expect(isOutOfRange("162", "70-140")).toBe(true);
    expect(isOutOfRange("110", "70-140")).toBe(false);
    expect(isOutOfRange("Negative", "Negative")).toBe(false);
  });
});
