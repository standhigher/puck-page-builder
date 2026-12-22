import type { Data } from "@puckeditor/core";
import { AppProvider } from "@shopify/polaris";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import { createExtensionRegistry } from "../../puck-page-builder/src/core/extensions";
import { createPageDocument, migratePageDocument, type PageDocument } from "../../puck-page-builder/src/core/schema/page-document";
import { PageDocumentEditorShell, type PageDocumentEditorShellProps } from "../../puck-page-builder/src/editor/shell/PageDocumentEditorShell";
import type { DraftSaveInput, PublishActionInput } from "../../puck-page-builder/src/editor/contracts";
import { ReadyToGoToggleField } from "./ready-to-go";
import { bestTrackPageExtension, createReadyToGoSplitTemplate, createReadyToGoTemplate } from "./ready-to-go-definition";

// Keep the real inspector, document history, and persistence; the canvas engine
// has layout dependencies that jsdom cannot measure.
vi.mock("@puckeditor/core", () => {
  const passthrough = ({ children, data }: { children: ReactNode; data?: Data }) => {
    if (data) puck.appState.data = data;
    return <>{children}</>;
  };
  const puck = {
    appState: { data: { root: { props: {} }, content: [] } as Data },
    dispatch: vi.fn(),
    refreshPermissions: vi.fn(),
    getSelectorForId: () => null,
    get selectedItem() { return puck.appState.data.content[0] ?? null; }
  };
  return {
    Puck: Object.assign(passthrough, { Layout: passthrough, Preview: () => null }),
    usePuck: () => puck
  };
});

const registry = createExtensionRegistry([bestTrackPageExtension]);

function deliveryDocument(showCarrier?: boolean) {
  return createPageDocument({
    pageId: "carrier-toggle",
    blocks: [{
      id: "delivery",
      type: "besttrack.ready-to-go.delivery",
      version: 1,
      props: {
        heading: "Shipping Details",
        contentsHeading: "Package Contents",
        carrierHeading: "Carrier",
        ...(showCarrier === undefined ? {} : { showCarrier })
      }
    }]
  });
}

function editor(props: Partial<PageDocumentEditorShellProps> = {}) {
  return <AppProvider i18n={{}}>
    <PageDocumentEditorShell registry={registry} iframe={false} autoSave={false} initialDocument={deliveryDocument()} {...props} />
  </AppProvider>;
}

function carrierToggle() {
  return screen.findByRole("switch", { name: "Show carrier" });
}

describe("Ready-to-go query inspector", () => {
  it.each([undefined, "tabs"])("hides Heading for layout %s and preserves saved values", async (queryLayout) => {
    const initialDocument = createReadyToGoTemplate().create();
    const query = initialDocument.blocks[0]!;
    query.props.heading = "Saved title";
    if (queryLayout) query.props.queryLayout = queryLayout;
    const onDocumentChange = vi.fn<(document: PageDocument) => void>();
    render(editor({ initialDocument, onDocumentChange }));
    fireEvent.change(await screen.findByLabelText("Button label"), { target: { value: "Search" } });
    expect(screen.queryByLabelText("Heading")).toBeNull();
    expect(onDocumentChange.mock.lastCall?.[0].blocks[0]!.props).toMatchObject({ heading: "Saved title", submitLabel: "Search" });
  });

  it("keeps Heading editable for Split", async () => {
    const initialDocument = createReadyToGoSplitTemplate().create();
    const onDocumentChange = vi.fn<(document: PageDocument) => void>();
    render(editor({ initialDocument, onDocumentChange }));
    const heading = await screen.findByLabelText("Heading");
    expect(heading).toHaveValue("Track Your Order");
    fireEvent.change(heading, { target: { value: "Find shipment" } });
    expect(onDocumentChange.mock.lastCall?.[0].blocks[0]!.props.heading).toBe("Find shipment");
  });
});

describe("Ready-to-go recommendation inspector", () => {
  it.each([createReadyToGoTemplate(), createReadyToGoSplitTemplate()])("switches layouts without changing the selection for $id", async (template) => {
    const initialDocument = template.create();
    const block = initialDocument.blocks[3]!;
    initialDocument.blocks = [block];
    delete block.props.displayStyle;
    block.props.products = Array.from({ length: 8 }, (_, i) => ({ id: String(i), title: `Product ${i}` }));
    const onDocumentChange = vi.fn<(document: PageDocument) => void>();
    render(editor({ initialDocument, adminLocale: "zh-CN", onDocumentChange }));
    const carousel = await screen.findByRole("button", { name: "轮播式" });
    const grid = screen.getByRole("button", { name: "列表式" });
    expect(carousel).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(grid);
    expect(grid).toHaveAttribute("aria-pressed", "true");
    expect(onDocumentChange.mock.lastCall?.[0].blocks[0].props).toEqual({ ...block.props, displayStyle: "grid" });
    fireEvent.click(carousel);
    expect(onDocumentChange.mock.lastCall?.[0].blocks[0].props).toEqual({ ...block.props, displayStyle: "carousel" });
  });
});

describe("Ready-to-go Carrier inspector toggle", () => {
  it.each<PageDocument["blocks"][number]["props"]>([{}, { textColor: "" }, { textColor: "#cc3366" }])("removes the font color control without rewriting saved settings: %j", async (props) => {
    const onDocumentChange = vi.fn<(document: PageDocument) => void>();
    const initialDocument = createPageDocument({ pageId: "font-color", blocks: [{ id: "delivery", type: "besttrack.ready-to-go.progress", version: 1, props }] });
    render(editor({ initialDocument, onDocumentChange }));
    await screen.findByLabelText("Module background color");
    expect(screen.queryByLabelText("Font color")).toBeNull();
    expect(screen.getByLabelText("Progress color")).toBeInTheDocument();
    expect(onDocumentChange).toHaveBeenCalledTimes(1);
    expect(onDocumentChange.mock.lastCall?.[0]).toEqual(initialDocument);
  });

  it("converts legacy px control radii for display and saves percentage edits through history and reset", async () => {
    const onDocumentChange = vi.fn<(document: PageDocument) => void>();
    const initialDocument = createPageDocument({ pageId: "radius-percent", blocks: [{ id: "delivery", type: "besttrack.ready-to-go.query", version: 1, props: { inputRadius: "8px", buttonRadius: "100px" } }] });
    render(editor({ initialDocument, onDocumentChange }));
    const input = await screen.findByRole("slider", { name: "Input radius (%)" });
    const button = screen.getByRole("slider", { name: "Button radius (%)" });
    expect(input).toHaveValue("33");
    expect(input).toHaveAttribute("step", "1");
    expect(input).toHaveAttribute("aria-valuetext", "33%");
    expect(input).toHaveStyle({ "--pb-range-progress": "33%" });
    expect(button).toHaveValue("100");
    expect(button).toHaveStyle({ "--pb-range-progress": "100%" });
    expect(onDocumentChange.mock.lastCall?.[0]).toEqual(initialDocument);
    fireEvent.input(button, { target: { value: "30" } });
    expect(onDocumentChange.mock.lastCall?.[0].blocks[0]!.props.buttonRadius).toBe("30%");
    expect(button).toHaveStyle({ "--pb-range-progress": "30%" });
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(button).toHaveValue("100");
    expect(button).toHaveStyle({ "--pb-range-progress": "100%" });
    expect(onDocumentChange.mock.lastCall?.[0].blocks[0]!.props.buttonRadius).toBe("100px");
    fireEvent.click(screen.getByRole("button", { name: "Redo" }));
    expect(button).toHaveValue("30");
    expect(button).toHaveStyle({ "--pb-range-progress": "30%" });
    fireEvent.click(button.closest(".pb-inspector-field")!.querySelector<HTMLButtonElement>("button[aria-label=\"Reset to default\"]")!);
    expect(button).toHaveValue("28");
    expect(button).toHaveAttribute("aria-valuetext", "28%");
    expect(button).toHaveStyle({ "--pb-range-progress": "28%" });
    expect(onDocumentChange.mock.lastCall?.[0].blocks[0]!.props.buttonRadius).toBe("27.59%");
    fireEvent.change(input, { target: { value: "0" } });
    expect(onDocumentChange.mock.lastCall?.[0].blocks[0]!.props.inputRadius).toBe("0%");
    expect(input).toHaveStyle({ "--pb-range-progress": "0%" });
  });

  it.each([
    { field: "inputRadius", label: "Input radius (%)", saved: "54.18%", displayed: "54", edited: "55", storedEdit: "55%", defaultValue: "33.33%", defaultDisplay: "33" },
    { field: "buttonRadius", label: "Button radius (%)", saved: "55.17%", displayed: "55", edited: "56", storedEdit: "56%", defaultValue: "27.59%", defaultDisplay: "28" },
    { field: "shadowStrength", label: "Shadow strength (%)", saved: "0.2", displayed: "0", edited: "1", storedEdit: "1", defaultValue: "0", defaultDisplay: "0" }
  ])("shows whole percentages for saved $field without rewriting fractional values", async ({ field, label, saved, displayed, edited, storedEdit, defaultValue, defaultDisplay }) => {
    const onDocumentChange = vi.fn<(document: PageDocument) => void>();
    const initialDocument = createPageDocument({ pageId: "fractional-percent", blocks: [{ id: "delivery", type: "besttrack.ready-to-go.query", version: 1, props: { [field]: saved } }] });
    render(editor({ initialDocument, onDocumentChange }));
    const slider = await screen.findByRole("slider", { name: label });
    expect(slider).toHaveValue(displayed);
    expect(slider).toHaveAttribute("step", "1");
    expect(slider).toHaveAttribute("aria-valuetext", `${displayed}%`);
    expect(slider).toHaveStyle({ "--pb-range-progress": `${displayed}%` });
    expect(onDocumentChange).toHaveBeenCalledTimes(1);
    expect(onDocumentChange.mock.lastCall?.[0]).toEqual(initialDocument);
    // A fractional value that rounds to the default must still be resettable.
    const row = slider.closest(".pb-inspector-field")!;
    expect(row.querySelector("button[aria-label=\"Reset to default\"]")).not.toBeNull();
    fireEvent.change(slider, { target: { value: edited } });
    expect(onDocumentChange.mock.lastCall?.[0].blocks[0]!.props[field]).toBe(storedEdit);
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(onDocumentChange.mock.lastCall?.[0].blocks[0]!.props[field]).toBe(saved);
    expect(slider).toHaveValue(displayed);
    fireEvent.click(row.querySelector<HTMLButtonElement>("button[aria-label=\"Reset to default\"]")!);
    expect(onDocumentChange.mock.lastCall?.[0].blocks[0]!.props[field]).toBe(defaultValue);
    expect(slider).toHaveValue(defaultDisplay);
    expect(slider).toHaveAttribute("aria-valuetext", `${defaultDisplay}%`);
    expect(row.querySelector("button[aria-label=\"Reset to default\"]")).toBeNull();
  });

  it.each([undefined, false, true])("edits shadow strength with legacy hideShadow=%s through reset, history and persistence", async (hideShadow) => {
    const onDocumentChange = vi.fn<(document: PageDocument) => void>();
    const saveDraft = vi.fn<(input: DraftSaveInput) => Promise<{ revision: number }>>().mockResolvedValue({ revision: 2 });
    const publish = vi.fn<(input: PublishActionInput) => Promise<{ versionId: string }>>().mockResolvedValue({ versionId: "published-2" });
    const initialDocument = createPageDocument({
      pageId: "shadow-strength",
      blocks: [{ id: "delivery", type: "besttrack.ready-to-go.query", version: 1, props: hideShadow === undefined ? {} : { hideShadow } }]
    });
    const view = render(editor({ initialDocument, onDocumentChange, autoSave: true, autoSaveDelayMs: 1, draftRevision: 1, draftPersistence: { saveDraft }, publishAction: { publish } }));
    const slider = await screen.findByRole("slider", { name: "Shadow strength (%)" });
    expect(slider).toHaveValue("0");
    expect(slider).toHaveAttribute("aria-valuetext", "0%");
    expect(slider).toHaveStyle({ "--pb-range-progress": "0%" });
    expect(screen.queryByRole("switch", { name: "Hide shadow" })).not.toBeInTheDocument();
    expect(onDocumentChange.mock.lastCall?.[0]).toEqual(initialDocument);
    fireEvent.change(slider, { target: { value: "50" } });
    expect(onDocumentChange.mock.lastCall?.[0].blocks[0]!.props.shadowStrength).toBe("50");
    expect(slider).toHaveStyle({ "--pb-range-progress": "50%" });
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(onDocumentChange.mock.lastCall?.[0].blocks[0]!.props).not.toHaveProperty("shadowStrength");
    expect(slider).toHaveValue("0");
    expect(slider).toHaveStyle({ "--pb-range-progress": "0%" });
    fireEvent.click(screen.getByRole("button", { name: "Redo" }));
    expect(slider).toHaveValue("50");
    expect(slider).toHaveStyle({ "--pb-range-progress": "50%" });
    fireEvent.click(slider.closest(".pb-inspector-field")!.querySelector<HTMLButtonElement>("button[aria-label=\"Reset to default\"]")!);
    expect(slider).toHaveValue("0");
    expect(slider).toHaveStyle({ "--pb-range-progress": "0%" });
    expect(onDocumentChange.mock.lastCall?.[0].blocks[0]!.props.shadowStrength).toBe("0");
    await waitFor(() => expect(saveDraft).toHaveBeenCalledTimes(1));
    expect(saveDraft.mock.calls[0]![0].document.blocks[0]!.props.shadowStrength).toBe("0");
    await waitFor(() => expect(screen.getByTestId("page-document-editor")).toHaveAttribute("data-dirty", "false"));
    fireEvent.click(screen.getByRole("button", { name: "Publish" }));
    await waitFor(() => expect(publish).toHaveBeenCalledTimes(1));
    const published = publish.mock.calls[0]![0];
    expect(published.validationIssues).toEqual([]);
    const restored = migratePageDocument(JSON.parse(JSON.stringify(published.document)));
    expect(restored.success).toBe(true);
    if (!restored.success) throw new Error("Expected valid stored shadow strength.");
    view.unmount();
    render(editor({ initialDocument: restored.data }));
    expect(await screen.findByRole("slider", { name: "Shadow strength (%)" })).toHaveValue("0");
    expect(screen.getByRole("slider", { name: "Shadow strength (%)" })).toHaveStyle({ "--pb-range-progress": "0%" });
  });

  it("writes boolean values and preserves the unset default through undo and redo", async () => {
    const onDocumentChange = vi.fn<(document: PageDocument) => void>();
    render(editor({ onDocumentChange }));

    const toggle = await carrierToggle();
    expect(toggle).toHaveAttribute("aria-checked", "true");

    fireEvent.click(toggle);
    expect(onDocumentChange.mock.lastCall?.[0].blocks[0]!.props.showCarrier).toBe(false);
    expect(toggle).toHaveAttribute("aria-checked", "false");

    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(onDocumentChange.mock.lastCall?.[0].blocks[0]!.props).not.toHaveProperty("showCarrier");
    expect(toggle).toHaveAttribute("aria-checked", "true");

    fireEvent.click(screen.getByRole("button", { name: "Redo" }));
    expect(onDocumentChange.mock.lastCall?.[0].blocks[0]!.props.showCarrier).toBe(false);
    expect(toggle).toHaveAttribute("aria-checked", "false");

    fireEvent.click(toggle);
    expect(onDocumentChange.mock.lastCall?.[0].blocks[0]!.props.showCarrier).toBe(true);
  });

  it("autosaves and publishes false, then restores it when the stored document is reopened", async () => {
    const saveDraft = vi.fn<(input: DraftSaveInput) => Promise<{ revision: number }>>().mockResolvedValue({ revision: 2 });
    const publish = vi.fn<(input: PublishActionInput) => Promise<{ versionId: string }>>().mockResolvedValue({ versionId: "published-2" });
    const view = render(editor({ autoSave: true, autoSaveDelayMs: 1, draftRevision: 1, draftPersistence: { saveDraft }, publishAction: { publish } }));

    const toggle = await carrierToggle();
    fireEvent.click(toggle);
    await waitFor(() => expect(saveDraft).toHaveBeenCalledTimes(1));
    expect(saveDraft.mock.calls[0]![0].document.blocks[0]!.props.showCarrier).toBe(false);
    expect(saveDraft.mock.calls[0]![0].expectedRevision).toBe(1);
    await waitFor(() => expect(screen.getByTestId("page-document-editor")).toHaveAttribute("data-dirty", "false"));

    fireEvent.click(screen.getByRole("button", { name: "Publish" }));
    await waitFor(() => expect(publish).toHaveBeenCalledTimes(1));
    const published = publish.mock.calls[0]![0];
    expect(published.document.blocks[0]!.props.showCarrier).toBe(false);
    expect(published.expectedRevision).toBe(2);
    expect(published.validationIssues).toEqual([]);

    const restored = migratePageDocument(JSON.parse(JSON.stringify(published.document)));
    expect(restored.success).toBe(true);
    if (!restored.success) throw new Error("Expected the stored carrier setting to remain valid.");
    view.unmount();
    render(editor({ initialDocument: restored.data }));
    const restoredToggle = await carrierToggle();
    expect(restoredToggle).toHaveAttribute("aria-checked", "false");
  });

  it("does not expose editable controls in a read-only session", async () => {
    const onDocumentChange = vi.fn<(document: PageDocument) => void>();
    render(editor({
      onDocumentChange,
      sessionAdapter: { acquire: async () => ({ state: "readonly" }) }
    }));

    await waitFor(() => expect(screen.getByTestId("page-document-editor-session-state")).toHaveAttribute("data-editor-session-state", "readonly"));
    expect(screen.queryByRole("switch", { name: "Show carrier" })).not.toBeInTheDocument();
    expect(onDocumentChange).toHaveBeenCalledTimes(1);
    expect(onDocumentChange.mock.lastCall?.[0]).toEqual(deliveryDocument());
  });

  it("renders the switch in the Carrier heading card with the help text under its label", async () => {
    render(editor());
    const toggle = await carrierToggle();
    expect(toggle.previousElementSibling).toHaveClass("pb-inspector-field__heading");
    expect(toggle.previousElementSibling).toHaveTextContent("Carrier heading");
    expect(toggle.previousElementSibling).toHaveTextContent("When off, hide the carrier.");
    expect(toggle.closest(".pb-inspector-field")).toContainElement(screen.getByLabelText("Carrier heading"));
    expect(screen.getAllByRole("switch")).toHaveLength(1);
  });

  it("disables the Carrier heading input while the carrier is hidden", async () => {
    render(editor({ initialDocument: deliveryDocument(false) }));
    const toggle = await carrierToggle();
    expect(screen.getByLabelText("Carrier heading")).toBeDisabled();
    fireEvent.click(toggle);
    expect(screen.getByLabelText("Carrier heading")).not.toBeDisabled();
  });

  it("keeps the clickable area on the switch track instead of the whole inspector row", () => {
    const onChange = vi.fn();
    render(<ReadyToGoToggleField label="Show carrier" value onChange={onChange} />);

    const toggle = screen.getByRole("switch", { name: "Show carrier" });
    expect(toggle).toHaveStyle({ justifySelf: "end", width: "32px", height: "16px" });
  });

  it("disables the custom switch without emitting changes", () => {
    const onChange = vi.fn();
    render(<ReadyToGoToggleField label="Show carrier" value={false} disabled onChange={onChange} />);

    const toggle = screen.getByRole("switch", { name: "Show carrier" });
    expect(toggle).toBeDisabled();
    expect(toggle).toHaveAttribute("aria-checked", "false");
    fireEvent.click(toggle);
    expect(onChange).not.toHaveBeenCalled();
  });
});
