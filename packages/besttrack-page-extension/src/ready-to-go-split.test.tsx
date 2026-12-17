import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { createExtensionRegistry, validatePageDocumentWithRegistry } from "../../puck-page-builder/src/core/extensions";
import { canDeleteBlock } from "../../puck-page-builder/src/editor/policy";
import { bestTrackDocumentValidationExtensions } from "./validation";
import { ReadyToGoProgressEditor, ReadyToGoQueryBlock, ReadyToGoQueryEditor, ReadyToGoRuntimeProvider } from "./ready-to-go";
import { bestTrackPageExtension, createReadyToGoSplitTemplate, createReadyToGoTemplate } from "./ready-to-go-definition";
import type { TrackingPageQuery } from "./tracking-page-runtime";

const registry = createExtensionRegistry([bestTrackPageExtension]);
const serverRegistry = createExtensionRegistry(bestTrackDocumentValidationExtensions);

describe("Ready-to-go Split template", () => {
  it("registers a second built-in template that reuses Ready-to-go blocks with a spread query layout", () => {
    const template = registry.getTemplate("besttrack.ready-to-go-split");
    const document = template?.create();
    const original = createReadyToGoTemplate().create();

    expect(template).toMatchObject({ id: "besttrack.ready-to-go-split", name: "Ready-to-go Split", source: "built-in", version: 1 });
    expect(document?.blocks.map((block) => block.type)).toEqual([
      "besttrack.ready-to-go.query",
      "besttrack.ready-to-go.progress",
      "besttrack.ready-to-go.delivery",
      "besttrack.ready-to-go.recommendations"
    ]);
    expect(document?.blocks[0]?.props).toMatchObject({ queryLayout: "spread", defaultQueryMode: "order", heading: "Track Your Order", shadowStrength: "0", moduleRadius: "0px", inputRadius: "0%", buttonRadius: "0%" });
    expect(original.blocks[0]?.props.queryLayout).toBeUndefined();
    expect(original.blocks[0]?.props.heading).toBe("");
    expect(original.blocks[0]?.props.shadowStrength).toBe("0");
    expect(createReadyToGoSplitTemplate().create().templateId).toBe("besttrack.ready-to-go-split");
    expect(validatePageDocumentWithRegistry(document!, registry)).toEqual([]);
    expect(validatePageDocumentWithRegistry(document!, serverRegistry)).toEqual([]);

    const query = document!.blocks.find((block) => block.type === "besttrack.ready-to-go.query")!;
    expect(canDeleteBlock(query, document!.blocks, registry.getBlock(query.type), undefined)).toBe(false);
  });

  it.each([createReadyToGoTemplate(), createReadyToGoSplitTemplate()])("validates recommendation visibility for $id", (template) => {
    const document = template.create();
    const recommendations = document.blocks[3]!;
    for (const registryToCheck of [registry, serverRegistry]) {
      recommendations.props.visible = false;
      expect(validatePageDocumentWithRegistry(document, registryToCheck)).toEqual([]);
      recommendations.props.visible = "false";
      expect(validatePageDocumentWithRegistry(document, registryToCheck).map((issue) => issue.path)).toEqual(["blocks[3].props.visible"]);
    }
  });

  it.each([createReadyToGoTemplate(), createReadyToGoSplitTemplate()])("shares responsive styles between canvas and storefront for $id", (template) => {
    const query = template.create().blocks[0]!;
    const { container } = render(
      <div className="pb-canvas-frame" data-device="mobile">
        <ReadyToGoQueryEditor {...query.props} blockId="query" selected onPropsChange={() => undefined} />
        <ReadyToGoProgressEditor blockId="progress" selected={false} onPropsChange={() => undefined} />
      </div>
    );
    const css = Array.from(container.querySelectorAll("style"), style => style.textContent).join(" ").replace(/\s+/g, " ");
    const canvas = ':where(.pb-canvas-frame[data-device="mobile"])';
    expect(css).toContain("@media (max-width: 640px)");
    expect(css).toContain(`${canvas} { .bt-progress-content { --bt-progress-padding: 20px; }`);
    expect(css).toContain(`${canvas} { .bt-translate-updates__trigger`);
    if (query.props.queryLayout === "spread") {
      expect(css).toContain("container: bt-split / inline-size");
      expect(css).toContain("@container bt-split (max-width: 632px) { .bt-query-split-title");
      const labels = ".bt-query-split__label";
      expect(container.querySelectorAll(labels)).toHaveLength(3);
      expect(css).toContain(`${labels} { display: none; }`);
    } else {
      expect(container.querySelector(".bt-query-split-tabs")).toBeNull();
    }
  });

  it("renders square corners when Split radii are omitted", () => {
    render(<ReadyToGoRuntimeProvider><ReadyToGoQueryBlock queryLayout="spread" /></ReadyToGoRuntimeProvider>);
    const card = screen.getByRole("region", { name: "Ready-to-go tracking query" });
    expect(card).toHaveStyle({ borderRadius: "0px" });
    for (const control of card.querySelectorAll('input, button[type="submit"]')) {
      expect(control).toHaveStyle({ borderRadius: "0px" });
    }
  });

  it("rejects an unknown query layout through both registries", () => {
    const document = createReadyToGoSplitTemplate().create();
    document.blocks[0]!.props.queryLayout = "stacked";
    expect(validatePageDocumentWithRegistry(document, registry).map((issue) => issue.path)).toEqual(["blocks[0].props.queryLayout"]);
    expect(validatePageDocumentWithRegistry(document, serverRegistry).map((issue) => issue.path)).toEqual(["blocks[0].props.queryLayout"]);
  });

  it.each(["tabs", "spread"])("reserves space below the %s query card while searching", async (queryLayout) => {
    const query: TrackingPageQuery = () => new Promise(() => undefined);
    render(
      <ReadyToGoRuntimeProvider query={query}>
        <ReadyToGoQueryBlock queryLayout={queryLayout} />
      </ReadyToGoRuntimeProvider>
    );

    const card = screen.getByRole("region", { name: "Ready-to-go tracking query" });
    const input = within(card).getByLabelText("Tracking number");
    fireEvent.change(input, { target: { value: "BT-1001" } });
    fireEvent.submit(input.closest("form")!);

    const status = await screen.findByRole("status", { name: "Searching..." });
    expect(status.parentElement).toBe(card.closest("section"));
    expect(card.compareDocumentPosition(status) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(status).toHaveStyle({ marginTop: "128px" });
  });

  it.each(["editor", "storefront"])("opens Split on Tracking Number and allows switching in the %s", surface => {
    window.history.replaceState(null, "", "/");
    render(
      <ReadyToGoRuntimeProvider autoQueryFromUrl>
        {surface === "editor"
          ? <ReadyToGoQueryEditor queryLayout="spread" defaultQueryMode="tracking" blockId="query" selected onPropsChange={() => undefined} />
          : <ReadyToGoQueryBlock queryLayout="spread" defaultQueryMode="tracking" />}
      </ReadyToGoRuntimeProvider>
    );
    const [tracking, order] = document.querySelectorAll(".bt-query-split-tabs button");
    expect(tracking).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(order!);
    expect(order).toHaveAttribute("aria-pressed", "true");
    expect(tracking).toHaveAttribute("aria-pressed", "false");
  });

  it("opens Split on Tracking Number when a tracking link supplies a number", () => {
    window.history.replaceState(null, "", "/#tracking_number=BT-1001");
    try {
      render(
        <ReadyToGoRuntimeProvider autoQueryFromUrl query={() => new Promise(() => undefined)}>
          <ReadyToGoQueryBlock queryLayout="spread" defaultQueryMode="order" />
        </ReadyToGoRuntimeProvider>
      );
      expect(document.querySelector('.bt-query-split-tabs [aria-pressed="true"]')).toHaveTextContent("Tracking Number");
      expect(screen.getByLabelText("Tracking number")).toHaveValue("BT-1001");
    } finally {
      window.history.replaceState(null, "", "/");
    }
  });

  it("spreads tracking number and order number instead of using tabs", async () => {
    const query = vi.fn<TrackingPageQuery>().mockResolvedValue({ trackingNumber: "BT-1001", status: "In transit" });
    render(
      <ReadyToGoRuntimeProvider query={query}>
        <ReadyToGoQueryBlock queryLayout="spread" />
      </ReadyToGoRuntimeProvider>
    );

    expect(screen.queryByRole("tab")).not.toBeInTheDocument();
    const tabs = Array.from(document.querySelectorAll(".bt-query-split-tabs button"));
    expect(tabs.map(tab => tab.textContent)).toEqual(["Tracking Number", "Order Number"]);
    expect(screen.getByRole("heading", { name: "Track Your Order" })).toBeInTheDocument();
    expect(screen.getByRole("separator", { name: "or" })).toBeInTheDocument();
    const trackingForm = screen.getByRole("form", { name: "Tracking number query" });
    const orderForm = screen.getByRole("form", { name: "Order number query" });
    expect(screen.getAllByRole("form")).toEqual([trackingForm, orderForm]);
    expect(within(trackingForm).getByLabelText("Tracking number")).toHaveAttribute("placeholder", "Tracking Number");
    expect(within(orderForm).getByLabelText("Order number")).toHaveAttribute("placeholder", "Order Number");
    expect(within(orderForm).getByLabelText("Email")).toHaveAttribute("placeholder", "Email");

    fireEvent.click(within(trackingForm).getByRole("button", { name: "Track Your Order" }));
    expect(within(trackingForm).getByRole("alert")).toHaveTextContent("Please enter your tracking number");
    expect(query).not.toHaveBeenCalled();

    fireEvent.change(within(trackingForm).getByLabelText("Tracking number"), { target: { value: "BT-1001" } });
    fireEvent.click(within(trackingForm).getByRole("button", { name: "Track Your Order" }));
    await waitFor(() => expect(query).toHaveBeenCalledExactlyOnceWith({ mode: "tracking", trackingNumber: "BT-1001" }));
  });

  it("submits the order form with the same Ready-to-go validation", async () => {
    const query = vi.fn<TrackingPageQuery>().mockResolvedValue({ trackingNumber: "ORDER-2048", status: "In transit" });
    render(
      <ReadyToGoRuntimeProvider query={query}>
        <ReadyToGoQueryBlock queryLayout="spread" />
      </ReadyToGoRuntimeProvider>
    );

    const orderForm = screen.getByRole("form", { name: "Order number query" });
    fireEvent.click(within(orderForm).getByRole("button", { name: "Track Your Order" }));
    expect(within(orderForm).getByRole("alert")).toHaveTextContent("Please enter your order number and email address");
    expect(query).not.toHaveBeenCalled();

    fireEvent.change(within(orderForm).getByLabelText("Order number"), { target: { value: "ORDER-2048" } });
    fireEvent.change(within(orderForm).getByLabelText("Email"), { target: { value: "customer@example.test" } });
    fireEvent.click(within(orderForm).getByRole("button", { name: "Track Your Order" }));
    await waitFor(() => expect(query).toHaveBeenCalledExactlyOnceWith({
      mode: "order",
      orderNumber: "ORDER-2048",
      email: "customer@example.test"
    }));
  });

  it.each(["canvas", "preview", "storefront"])("only links the Split watermark on the storefront: %s", (target) => {
    render(<ReadyToGoRuntimeProvider watermark={{ visible: true }} transport={target === "storefront" ? { post: vi.fn() } : undefined}>
      {target === "canvas"
        ? <ReadyToGoQueryEditor queryLayout="spread" blockId="query" selected onPropsChange={() => undefined} />
        : <ReadyToGoQueryBlock queryLayout="spread" />}
    </ReadyToGoRuntimeProvider>);
    if (target !== "storefront") {
      expect(screen.getByText("Powered by BestTrack").closest("a")).toBeNull();
      return;
    }
    const link = screen.getByRole("link", { name: "Powered by BestTrack" });
    expect(link).toHaveAttribute("href", "https://apps.shopify.com/besttrack");
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
  });

  it("keeps the original tab layout and configured radii on mobile", () => {
    const media = Object.assign(new EventTarget(), { matches: true });
    const matchMedia = vi.spyOn(window, "matchMedia").mockReturnValue(media as MediaQueryList);
    try {
      const props = createReadyToGoTemplate().create().blocks[0]!.props;
      const { container } = render(<ReadyToGoRuntimeProvider storefront watermark={{ visible: true }}>
        <ReadyToGoQueryBlock {...props} />
      </ReadyToGoRuntimeProvider>);
      expect(container.querySelector(".bt-query-split-tabs")).toBeNull();
      const tabs = screen.getAllByRole("tab");
      expect(Array.from(tabs, tab => tab.textContent)).toEqual(["Tracking Number", "Order Number"]);
      expect(tabs[0]).toHaveAttribute("aria-selected", "true");
      expect(screen.queryByRole("heading")).toBeNull();
      expect(screen.getByRole("button", { name: "Track Your Order" })).toHaveStyle({ borderRadius: "8px" });
      expect(screen.getByLabelText("Tracking number")).toHaveStyle({ height: "48px", borderRadius: "8px" });
      expect(screen.getByText("Powered by BestTrack").closest("a")).toBeNull();
      expect(props.moduleRadius).toBe("16px");
    } finally {
      matchMedia.mockRestore();
    }
  });

  it("previews both query methods on the canvas without tab switching", () => {
    const onPropsChange = vi.fn();
    render(
      <ReadyToGoQueryEditor
        queryLayout="spread"
        blockId="query"
        selected
        defaultTrackingNumber="Enter a tracking number"
        defaultOrderNumber="Enter an order number"
        emailPlaceholder="Email used at checkout"
        onPropsChange={onPropsChange}
      />
    );

    expect(screen.queryByRole("tab")).not.toBeInTheDocument();
    const tabs = Array.from(document.querySelectorAll(".bt-query-split-tabs button"));
    expect(tabs.map(tab => tab.textContent)).toEqual(["Tracking Number", "Order Number"]);
    expect(screen.getByRole("heading", { name: "Track Your Order" })).toBeInTheDocument();
    expect(screen.getByRole("separator", { name: "or" })).toBeInTheDocument();
    expect(screen.getAllByLabelText(/^Canvas .* number placeholder$/)).toEqual([
      screen.getByLabelText("Canvas tracking number placeholder"),
      screen.getByLabelText("Canvas order number placeholder")
    ]);
    expect(screen.getByLabelText("Canvas tracking number placeholder")).toHaveValue("Enter a tracking number");
    expect(screen.getByLabelText("Canvas order number placeholder")).toHaveValue("Enter an order number");
    expect(screen.getByLabelText("Canvas email placeholder")).toHaveValue("Email used at checkout");

    fireEvent.change(screen.getByLabelText("Canvas heading"), { target: { value: "Find shipment" } });
    fireEvent.change(screen.getByLabelText("Canvas trackingTabLabel"), { target: { value: "Parcel ID" } });
    fireEvent.change(screen.getByLabelText("Canvas orderTabLabel"), { target: { value: "Order ID" } });
    expect(onPropsChange).toHaveBeenCalledWith({ heading: "Find shipment" });
    expect(onPropsChange).toHaveBeenCalledWith({ trackingTabLabel: "Parcel ID" });
    expect(onPropsChange).toHaveBeenCalledWith({ orderTabLabel: "Order ID" });
  });
});
