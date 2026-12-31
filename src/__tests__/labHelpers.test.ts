import { describe, expect, it } from "vitest";
import { MOCK_CONFIG, MOCK_EVENTS, MOCK_PATIENTS, MOCK_TEST_GROUP_SET, MOCK_USER } from "../test-utils";
import {
  buildOrderEventDataValues,
  buildWorklistItems,
  deriveOrderStatus,
  getPatientDisplay,
  isOrderEvent,
  isOutOfRange,
  isPendingOrder,
  parseLabOrders,
  resolveOrderOptionCode,
  resolveUserOrgUnitScope,
  serializeOrderCodes,
  togglePanelSelection,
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

  it("builds order dataValues with DataStore labOrdered flag and orderDefaults", () => {
    const values = buildOrderEventDataValues(
      {
        ...MOCK_CONFIG,
        orderDefaults: { deExtraFlag: true, dePriority: "ROUTINE" },
      },
      ["CBC", "RBS"],
      "OPD"
    );
    expect(values).toEqual(
      expect.arrayContaining([
        { dataElement: "deOrders001", value: "CBC,RBS" },
        { dataElement: "deLabFlag01", value: "true" },
        { dataElement: "deReqFrm001", value: "OPD" },
        { dataElement: "deExtraFlag", value: "true" },
        { dataElement: "dePriority", value: "ROUTINE" },
      ])
    );
  });

  it("extracts DOB, Gender, Address, Ward, Contact Number, and extra attributes for patient display", () => {
    const disp = getPatientDisplay(MOCK_PATIENTS.teiPat00001, MOCK_CONFIG);
    expect(disp.name).toBe("Asha Thapa");
    expect(disp.dob).toBe("1992-04-12");
    expect(disp.sex).toBe("Female");
    expect(disp.address).toBe("Kathmandu Metropolitan City");
    expect(disp.ward).toBe("Ward 4");
    expect(disp.contactNumber).toBe("9841001122");
    expect(disp.extraAttributes).toEqual([
      { key: "address", label: "Address", value: "Kathmandu Metropolitan City" },
      { key: "ward", label: "Ward", value: "Ward 4" },
      { key: "contactNumber", label: "Contact Number", value: "9841001122" },
    ]);
  });

  it("derives order status from least-advanced sample and identifies pending orders", () => {
    expect(deriveOrderStatus([], MOCK_CONFIG)).toBe("ORDERED");
    expect(deriveOrderStatus([MOCK_EVENTS[2]], MOCK_CONFIG)).toBe("COLLECTED");

    const items = buildWorklistItems(MOCK_EVENTS, MOCK_EVENTS, MOCK_CONFIG);
    const pendingOrder = items.find((i) => i.sourceEvent.event === "evtOrd00001");
    const sampledOrder = items.find((i) => i.sourceEvent.event === "evtOrd00004");
    expect(isPendingOrder(pendingOrder)).toBe(true);
    expect(isPendingOrder(sampledOrder)).toBe(false);
  });

  it("flags numeric values outside reference bounds", () => {
    expect(isOutOfRange("162", "70-140")).toBe(true);
    expect(isOutOfRange("110", "70-140")).toBe(false);
    expect(isOutOfRange("Negative", "Negative")).toBe(false);
  });

  it("auto-selects panel individual tests and preserves shared or manually added tests on deselect", () => {
    const cbc = { code: "CBC", testCodes: ["HB", "WBC", "PLT"] };
    const anc = { code: "ANC", testCodes: ["HB", "RBS"] };
    const panels = [cbc, anc];

    // Start with a manually selected test, then select CBC panel
    const afterCbc = togglePanelSelection(new Set(["URINE"]), cbc, panels);
    expect(Array.from(afterCbc).sort()).toEqual(["HB", "PLT", "URINE", "WBC"]);

    // Also select ANC panel (shares HB with CBC)
    const afterAnc = togglePanelSelection(afterCbc, anc, panels);
    expect(Array.from(afterAnc).sort()).toEqual(["HB", "PLT", "RBS", "URINE", "WBC"]);

    // Deselect CBC: removes WBC and PLT, keeps HB (covered by ANC), RBS, and manual URINE
    const afterDeselectCbc = togglePanelSelection(afterAnc, cbc, panels);
    expect(Array.from(afterDeselectCbc).sort()).toEqual(["HB", "RBS", "URINE"]);
  });
});
