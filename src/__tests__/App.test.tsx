import React from "react";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import App from "../App";
import { MOCK_EVENTS, createDefaultMockData, renderWithDhis2Provider } from "../test-utils";

interface TrackerMutationPayload {
  params?: { importStrategy?: string };
  data?: {
    events?: Array<{
      programStage: string;
      dataValues: Array<{ dataElement: string; value: string }>;
    }>;
  };
}

describe("DHIS2 Laboratory App (CustomDataProvider integration tests)", () => {
  it("loads lab events at startup using the logged-in user orgUnit with ACCESSIBLE mode and lists only order events", async () => {
    const trackerEventsSpy = vi.fn(
      (_type: string, query: { params?: Record<string, string> }) => {
        const stage = query.params?.programStage;
        return {
          events: stage
            ? MOCK_EVENTS.filter((e) => e.programStage === stage)
            : MOCK_EVENTS,
        };
      }
    );

    renderWithDhis2Provider(<App initialSearch="" initialPathname="/" />, {
      data: createDefaultMockData({
        "tracker/events": trackerEventsSpy,
      }),
    });

    // Wait for the worklist table & accessible scope badge to render
    expect(await screen.findByTestId("worklist-view")).toBeInTheDocument();
    expect(screen.getByTestId("orgunit-scope-indicator")).toHaveTextContent(
      "Central PHC (ACCESSIBLE)"
    );

    // Verify tracker/events was queried with ouMode=ACCESSIBLE and without orgUnit=
    await waitFor(() => {
      expect(trackerEventsSpy).toHaveBeenCalled();
    });
    const queries = trackerEventsSpy.mock.calls.map((call) => call[1]?.params);
    expect(queries.length).toBeGreaterThanOrEqual(2);
    queries.forEach((params) => {
      expect(params?.orgUnit).toBeUndefined();
      expect(params?.ouMode).toBe("ACCESSIBLE");
      expect(params?.program).toBe("progEphc001");
    });

    // Only the 2 order events appear as worklist rows (sample evtLab00005 is NOT listed as a row)
    expect(await screen.findByText("Asha Thapa")).toBeInTheDocument();
    expect(await screen.findByText("Nabin Shrestha")).toBeInTheDocument();
    expect(screen.getByText("evtOrd00001")).toBeInTheDocument();
    expect(screen.getByText("evtOrd00004")).toBeInTheDocument();
    expect(screen.queryByText("evtLab00005")).not.toBeInTheDocument();
  });

  it("opens an order and submits a new sample via DHIS2 tracker CREATE mutation", async () => {
    const user = userEvent.setup();
    const trackerMutateSpy = vi.fn((_type: string, _mutation: TrackerMutationPayload) => ({
      status: "OK",
    }));

    renderWithDhis2Provider(<App initialSearch="" initialPathname="/" />, {
      data: createDefaultMockData({
        tracker: trackerMutateSpy,
      }),
    });

    const patientCell = await screen.findByText("Asha Thapa");
    const row = patientCell.closest("tr");
    expect(row).not.toBeNull();

    // Open Asha's order (evtOrd00001) using the row's Open button
    await user.click(within(row as HTMLElement).getByRole("button", { name: "Open" }));
    expect(await screen.findByTestId("order-detail-view")).toBeInTheDocument();

    // Select CBC checkbox and collect sample
    const cbcCheckbox = screen.getByRole("checkbox", { name: /CBC/i });
    await user.click(cbcCheckbox);
    await user.click(screen.getByRole("button", { name: "Collect sample" }));

    await waitFor(() => {
      expect(trackerMutateSpy).toHaveBeenCalledTimes(1);
    });

    const mutation = trackerMutateSpy.mock.calls[0][1];
    expect(mutation.params?.importStrategy).toBe("CREATE");
    const created = mutation.data?.events?.[0];
    expect(created?.programStage).toBe("stgLab00001");
    expect(created?.dataValues).toEqual(
      expect.arrayContaining([
        { dataElement: "deOrdEvt001", value: "evtOrd00001" },
        { dataElement: "deLabOrd001", value: "CBC" },
        { dataElement: "deStatus001", value: "COLLECTED" },
      ])
    );
  });

  it("renders standalone health worker order page from URL query params and posts comma-separated MULTI_TEXT option codes", async () => {
    const user = userEvent.setup();
    const trackerMutateSpy = vi.fn((_type: string, _mutation: TrackerMutationPayload) => ({
      status: "OK",
    }));

    renderWithDhis2Provider(
      <App
        initialPathname="/order.html"
        initialSearch="?teiId=teiPat00001&enrollmentId=enrPat00001&programId=progEphc001&requestedFrom=OPD"
      />,
      {
        data: createDefaultMockData({
          tracker: trackerMutateSpy,
        }),
      }
    );

    expect(await screen.findByTestId("standalone-order-view")).toBeInTheDocument();
    expect(await screen.findByText("Asha Thapa")).toBeInTheDocument();

    // Displays resolved Org Unit name and rich patient attributes, without raw UID tags or Target stage
    expect(await screen.findByText("Central Primary Health Center")).toBeInTheDocument();
    const attrGrid = screen.getByTestId("patient-attributes-grid");
    expect(attrGrid).toHaveTextContent("1992-04-12");
    expect(attrGrid).toHaveTextContent("Female");
    expect(attrGrid).toHaveTextContent("Kathmandu Metropolitan City");
    expect(attrGrid).toHaveTextContent("Ward 4");
    expect(attrGrid).toHaveTextContent("9841001122");
    expect(screen.queryByText(/Target stage:/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/TEI:/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Enrollment:/i)).not.toBeInTheDocument();

    await user.click(screen.getByRole("checkbox", { name: /Blood Grouping/i }));
    await user.click(screen.getByRole("checkbox", { name: /Blood Sugar \(RBS\)/i }));
    await user.click(screen.getByRole("button", { name: "Submit lab order" }));

    await waitFor(() => {
      expect(trackerMutateSpy).toHaveBeenCalledTimes(1);
    });

    const mutation = trackerMutateSpy.mock.calls[0][1];
    const orderEvent = mutation.data?.events?.[0];
    expect(orderEvent?.programStage).toBe("stgOrd00001");
    expect(orderEvent?.dataValues).toEqual(
      expect.arrayContaining([
        { dataElement: "deOrders001", value: "Blood Grouping,RBS" },
        { dataElement: "deLabFlag01", value: "true" },
        { dataElement: "deReqFrm001", value: "OPD" },
      ])
    );
  });

  it("allows deleting pending orders with confirmation while hiding delete on orders with collected samples", async () => {
    const user = userEvent.setup();
    const trackerMutateSpy = vi.fn((_type: string, _mutation: TrackerMutationPayload) => ({
      status: "OK",
    }));

    renderWithDhis2Provider(<App initialSearch="" initialPathname="/" />, {
      data: createDefaultMockData({
        tracker: trackerMutateSpy,
      }),
    });

    const pendingRow = (await screen.findByText("evtOrd00001")).closest("tr") as HTMLElement;
    const collectedRow = (await screen.findByText("evtOrd00004")).closest("tr") as HTMLElement;

    // Pending order (0 samples) has a Delete button; collected order (1 sample) does not
    const deleteBtn = within(pendingRow).getByRole("button", { name: "Delete" });
    expect(deleteBtn).toBeInTheDocument();
    expect(within(collectedRow).queryByRole("button", { name: "Delete" })).not.toBeInTheDocument();

    // Clicking Delete opens confirmation modal; confirming sends DELETE mutation and removes the row
    await user.click(deleteBtn);
    const dialog = await screen.findByRole("dialog");
    expect(dialog).toHaveTextContent("Delete pending order");

    await user.click(within(dialog).getByRole("button", { name: "Delete order" }));

    await waitFor(() => {
      expect(trackerMutateSpy).toHaveBeenCalledTimes(1);
    });
    const mutation = trackerMutateSpy.mock.calls[0][1];
    expect(mutation.params?.importStrategy).toBe("DELETE");
    expect(mutation.data?.events?.[0]).toEqual(
      expect.objectContaining({ event: "evtOrd00001" })
    );

    await waitFor(() => {
      expect(screen.queryByText("evtOrd00001")).not.toBeInTheDocument();
    });
    expect(screen.getByText("evtOrd00004")).toBeInTheDocument();
  });

  it("renders Panels above All Tests when allTests is configured, auto-selects panel tests, and allows adding extra tests", async () => {
    const user = userEvent.setup();
    const trackerMutateSpy = vi.fn((_type: string, _mutation: TrackerMutationPayload) => ({
      status: "OK",
    }));

    const baseData = createDefaultMockData();
    const baseConfig = baseData["dataStore/laboratory/config"] as Record<string, unknown>;

    const customGroupSet = {
      id: "degsLabTest",
      dataElementGroups: [
        {
          id: "degCbcPanel",
          code: "CBC_PANEL",
          name: "CBC Panel",
          shortName: "CBC Panel",
          displayName: "CBC Panel",
          displayShortName: "CBC Panel",
          description: "SAMPLE:BLOOD",
          dataElements: [
            { id: "deHb", code: "HB", name: "Hemoglobin", shortName: "Hemoglobin", description: "UNIT:g/dL" },
            { id: "deWbc", code: "WBC", name: "White Blood Cells", shortName: "WBC", description: "UNIT:10^3/uL" },
            { id: "dePlt", code: "PLT", name: "Platelets", shortName: "Platelets", description: "UNIT:10^3/uL" },
          ],
        },
        // Include allTests group inside group set too to verify it is excluded from Panels
        {
          id: "degAllTests01",
          code: "ALL_TESTS",
          name: "All Individual Tests",
          shortName: "All Tests",
          dataElements: [
            { id: "deHb", code: "HB", name: "Hemoglobin", shortName: "Hemoglobin", description: "SAMPLE:BLOOD" },
            { id: "deWbc", code: "WBC", name: "White Blood Cells", shortName: "WBC", description: "SAMPLE:BLOOD" },
            { id: "dePlt", code: "PLT", name: "Platelets", shortName: "Platelets", description: "SAMPLE:BLOOD" },
            { id: "deRbs", code: "RBS", name: "Random Blood Sugar", shortName: "RBS", description: "SAMPLE:SERUM" },
            { id: "deUrine", code: "URINE_RE", name: "Urine R/E", shortName: "Urine R/E", description: "SAMPLE:URINE" },
          ],
        },
      ],
    };

    renderWithDhis2Provider(
      <App
        initialPathname="/order.html"
        initialSearch="?teiId=teiPat00001&enrollmentId=enrPat00001&programId=progEphc001"
      />,
      {
        data: createDefaultMockData({
          "dataStore/laboratory/config": { ...baseConfig, allTests: "degAllTests01" },
          dataElementGroupSets: customGroupSet,
          dataElements: {
            id: "deOrders001",
            valueType: "MULTI_TEXT",
            optionSet: {
              id: "KmDzx0T8N4y",
              options: [
                { code: "HB", name: "Hemoglobin" },
                { code: "WBC", name: "WBC" },
                { code: "PLT", name: "Platelets" },
                { code: "RBS", name: "RBS" },
                { code: "URINE_RE", name: "Urine R/E" },
              ],
            },
          },
          tracker: trackerMutateSpy,
        }),
      }
    );

    const panelsSection = await screen.findByTestId("panels-section");
    const allTestsSection = await screen.findByTestId("all-tests-section");

    // Panels section shows CBC Panel and does NOT list the allTests group as a panel
    expect(within(panelsSection).getByTestId("panel-card-CBC_PANEL")).toBeInTheDocument();
    expect(within(panelsSection).queryByTestId("panel-card-ALL_TESTS")).not.toBeInTheDocument();

    // Selecting CBC Panel auto-selects HB, WBC, PLT in All Tests section below
    await user.click(within(panelsSection).getByTestId("panel-card-CBC_PANEL"));
    expect(within(allTestsSection).getByRole("checkbox", { name: /Hemoglobin/i })).toBeChecked();
    expect(within(allTestsSection).getByRole("checkbox", { name: /WBC/i })).toBeChecked();
    expect(within(allTestsSection).getByRole("checkbox", { name: /Platelets/i })).toBeChecked();
    expect(within(allTestsSection).getByRole("checkbox", { name: /RBS/i })).not.toBeChecked();

    // Health worker adds an extra test (RBS) and unchecks one test (Platelets)
    await user.click(within(allTestsSection).getByRole("checkbox", { name: /RBS/i }));
    await user.click(within(allTestsSection).getByRole("checkbox", { name: /Platelets/i }));
    expect(within(panelsSection).getByTestId("panel-card-CBC_PANEL")).toHaveTextContent(
      "2/3 selected"
    );

    await user.click(screen.getByRole("button", { name: "Submit lab order" }));

    await waitFor(() => {
      expect(trackerMutateSpy).toHaveBeenCalledTimes(1);
    });
    const orderEvent = trackerMutateSpy.mock.calls[0][1].data?.events?.[0];
    expect(orderEvent?.dataValues).toEqual(
      expect.arrayContaining([
        { dataElement: "deOrders001", value: "HB,WBC,RBS" },
        { dataElement: "deLabFlag01", value: "true" },
      ])
    );
  });
});
