import { describe, expect, it, vi } from "vitest";
import { SUPPORTED_LOCALES } from "../i18n/locales";
import {
  buildShopifyRecommendPayload,
  buildShopifyTrackQueryPayload,
  createShopifyRecommendationsQuery,
  createShopifyTrackQuery,
  mapShopifyRecommendationsResponse,
  mapShopifyTrackQueryResponse,
  readTrackingQueryFromLocation,
  readTrackingQueryLocationState,
  scrollToTrackingResult,
  shouldHidePoweredBy,
  syncTrackingQueryToUrl,
  withShopifyAppProxyPrefix,
  withShopifyTrackCacheBust
} from "./track-query";
import { formatEstimatedDelivery, shouldShowEstimatedDelivery, trackingResultScrollOffset } from "./timeline";
import type { PackageItem, TrackMilestone } from "./types";

const transitMilestone: TrackMilestone = {
  tracking_number: "BT-2048",
  carrier: "BestTrack",
  package_items: [{ product_id: "gid://shopify/Product/1", variant_id: "gid://shopify/ProductVariant/1", title: "Tote", variant_title: "Black", image_url: "https://cdn.example.test/tote.png", quantity: 1 }],
  nodeList: [{
    node: "InTransit_Other",
    description: "Accepted at the hub",
    time: "2026-09-17 10:00",
    location: "Shanghai",
    country: "CN",
    state: "Shanghai",
    city: "Shanghai",
    street: "12 Secret Street",
    carrier: "BestTrack"
  }],
  estimated_delivery: {
    from: "2027-09-22",
    to: "2027-09-24",
    source: "carrier",
    display_state: "in_transit"
  }
};

describe("Shopify Track Page query helpers", () => {
  it("appends a cache-bust timestamp to the legacy query path", () => {
    expect(withShopifyTrackCacheBust("/track/query", 1700000000000)).toBe("/track/query?_t=1700000000000");
    expect(withShopifyTrackCacheBust("/track/query?lang=EN", 1700000000000)).toBe("/track/query?lang=EN&_t=1700000000000");
  });

  it("builds the snake_case body used by /track/query", () => {
    expect(buildShopifyTrackQueryPayload({ mode: "tracking", trackingNumber: "BT-2048" }, "ZH-HANS")).toEqual({
      order_number: "",
      email: "",
      tracking_number: "BT-2048",
      lang: "ZH-HANS"
    });
    expect(buildShopifyTrackQueryPayload({ mode: "order", orderNumber: "#2048", email: "buyer@example.test" })).toEqual({
      order_number: "#2048",
      email: "buyer@example.test",
      tracking_number: "",
      lang: "EN"
    });
  });

  it("uses the current language for both lookup modes after each language change", async () => {
    const post = vi.fn().mockResolvedValue({ code: 0, data: { mileStoneList: [transitMilestone] } });
    let selected = SUPPORTED_LOCALES[0];
    const query = createShopifyTrackQuery({ post, locale: () => selected, retries: 0 });
    for (const code of SUPPORTED_LOCALES) {
      selected = code;
      await query({ mode: "tracking", trackingNumber: "BT-2048" });
      expect(post).toHaveBeenLastCalledWith(expect.stringMatching(/^\/track\/query\?/), {
        lang: code, tracking_number: "BT-2048", order_number: "", email: ""
      });
      await query({ mode: "order", orderNumber: "#2048", email: "buyer@example.test" });
      expect(post).toHaveBeenLastCalledWith(expect.stringMatching(/^\/track\/query\?/), {
        lang: code, tracking_number: "", order_number: "#2048", email: "buyer@example.test"
      });
    }
    expect(post).toHaveBeenCalledTimes(SUPPORTED_LOCALES.length * 2);
  });

  it("prefixes Track Page paths the way the original App Proxy helper did", () => {
    expect(withShopifyAppProxyPrefix("/track/query", "/apps/bestrack")).toBe("/apps/bestrack/track/query");
    expect(withShopifyAppProxyPrefix("track/query", "/apps/bestrack/")).toBe("/apps/bestrack/track/query");
    expect(withShopifyAppProxyPrefix("/products/recommend", "/")).toBe("/products/recommend");
    expect(buildShopifyRecommendPayload()).toEqual({ page: 1, page_size: 20 });
  });

  it("maps a successful legacy envelope onto the display-safe runtime result", () => {
    const result = mapShopifyTrackQueryResponse({
      code: 0,
      data: {
        order_number: "#2048",
        mileStoneList: [transitMilestone],
        ad_config: { image_url: "https://cdn.example.test/promo.png", link_url: "shop.example.test/promo" },
        trace_id: "trace"
      }
    }, { mode: "tracking", trackingNumber: "BT-2048" });

    expect(result.outcome).toBe("found");
    expect(result.trackingNumber).toBe("BT-2048");
    expect(result.status).toBe("In Transit");
    expect(result.carrier).toBe("BestTrack");
    expect(result.destination).toBe("Shanghai, Shanghai, CN");
    expect(result.destination).not.toContain("Secret Street");
    expect(result.ad).toEqual({ imageUrl: "https://cdn.example.test/promo.png", href: "https://shop.example.test/promo" });
    expect(result.orderItems?.[0]).toMatchObject({
      id: "gid://shopify/ProductVariant/1",
      title: "Tote",
      description: "Black",
      quantity: 1,
      imageUrl: "https://cdn.example.test/tote.png",
      href: `${window.location.origin}/products/1`
    });
    expect(result.progress?.map((step) => step.state)).toEqual(["complete", "complete", "current", "upcoming", "upcoming"]);
    expect(result.events?.[0]?.title).toContain("Accepted at the hub");
    expect(result.estimatedDelivery).toBe(formatEstimatedDelivery(transitMilestone.estimated_delivery, "EN")?.dateText);
  });

  it.each([
    ["Black / XL", "Black / XL"],
    [" Black / XL ", "Black / XL"],
    ["Default Title", undefined],
    [" Default Title ", undefined],
    ["", undefined],
    ["   ", undefined],
    [null, undefined],
    [undefined, undefined]
  ])("maps variant_title %j to a separate description", (variantTitle, description) => {
    const item = {
      product_id: "gid://shopify/Product/1",
      variant_id: "gid://shopify/ProductVariant/1",
      title: "Snowboard",
      quantity: 2,
      image_url: "https://cdn.example.test/snowboard.png",
      ...(variantTitle === undefined ? {} : { variant_title: variantTitle })
    } as PackageItem;
    const result = mapShopifyTrackQueryResponse({
      code: 0,
      data: {
        order_number: "#2048",
        mileStoneList: [{ ...transitMilestone, package_items: [item] }],
        ad_config: { image_url: "", link_url: "" },
        trace_id: ""
      }
    }, { mode: "tracking", trackingNumber: "BT-2048" });

    expect(result.orderItems?.[0]).toEqual({
      id: "gid://shopify/ProductVariant/1",
      title: "Snowboard",
      description,
      quantity: 2,
      imageUrl: "https://cdn.example.test/snowboard.png",
      href: `${window.location.origin}/products/1`
    });
    expect(result.shipments?.[0]?.orderItems).toEqual(result.orderItems);
  });

  it("keeps product titles unchanged while mapping each shipment's variants", () => {
    const result = mapShopifyTrackQueryResponse({
      code: 0,
      data: {
        order_number: "#2048",
        mileStoneList: [
          { ...transitMilestone, package_items: [{ ...transitMilestone.package_items[0], title: " Default Title ", variant_title: " Black / XL " }] },
          { ...transitMilestone, tracking_number: "BT-2049", package_items: [{ ...transitMilestone.package_items[0], title: "Snowboard - Blue", variant_title: " Default Title " }] }
        ],
        ad_config: { image_url: "", link_url: "" },
        trace_id: ""
      }
    }, { mode: "order", orderNumber: "#2048", email: "buyer@example.test" });

    expect(result.shipments?.[0]?.orderItems?.[0]).toMatchObject({ title: " Default Title ", description: "Black / XL" });
    expect(result.shipments?.[1]?.orderItems?.[0]).toMatchObject({ title: "Snowboard - Blue", description: undefined });
    expect(result.orderItems).toEqual(result.shipments?.[0]?.orderItems);
  });

  it("keeps events and steps when carrier timestamps are null or omitted", () => {
    const result = mapShopifyTrackQueryResponse({
      code: 0,
      data: {
        order_number: "1001",
        mileStoneList: [{
          tracking_number: "HA252201148441",
          carrier: "HYE",
          package_items: [],
          nodeList: [{
            node: "InfoReceived",
            description: "Submit Forecast",
            time: null as unknown as string,
            location: "",
            country: "",
            state: "",
            city: "",
            street: "",
            carrier: ""
          }],
          rawEventList: [
            {
              stage: "Order Confirmed",
              sub_status: "",
              description: "The order has been placed and confirmed.",
              time: "2026-09-11T00:33:10Z",
              location: "",
              country: "",
              state: "",
              city: "",
              street: ""
            },
            {
              stage: "InfoReceived",
              sub_status: "InfoReceived",
              description: "Submit Forecast",
              time: null as unknown as string,
              location: "",
              country: "",
              state: "",
              city: "",
              street: ""
            },
            {
              stage: "",
              sub_status: "InfoReceived",
              description: "Create Order",
              time: null as unknown as string,
              location: "",
              country: "",
              state: "",
              city: "",
              street: ""
            }
          ]
        }],
        ad_config: { image_url: "", link_url: "" },
        trace_id: "trace-missing-time"
      }
    }, { mode: "tracking", trackingNumber: "HA252201148441" });

    expect(result.outcome).toBe("found");
    expect(result.progress?.[0]).toMatchObject({ id: "ordered", state: "current" });
    expect(result.events?.some((event) => event.title === "Submit Forecast")).toBe(true);
    expect(result.events?.some((event) => event.title === "Create Order")).toBe(true);
    expect(result.events?.find((event) => event.title === "Submit Forecast")?.at).toBeUndefined();
  });

  it("keeps the original default Ordered steps when the lookup succeeds with no milestones", () => {
    const result = mapShopifyTrackQueryResponse({
      code: 0,
      data: { order_number: "#2048", mileStoneList: [], ad_config: { image_url: "", link_url: "" }, trace_id: "" }
    }, { mode: "order", orderNumber: "#2048", email: "buyer@example.test" });
    expect(result.outcome).toBe("found");
    expect(result.status).toBe("Ordered");
    expect(result.progress?.map((step) => step.state)).toEqual(["current", "upcoming", "upcoming", "upcoming", "upcoming"]);
    expect(result.shipments).toEqual([]);
  });

  it("maps a non-zero business code to the empty outcome instead of throwing", () => {
    expect(mapShopifyTrackQueryResponse({ code: 404, data: null }, { mode: "tracking", trackingNumber: "missing" })).toEqual({
      outcome: "empty",
      trackingNumber: "",
      status: ""
    });
  });

  it("hides estimated delivery after an actual delivery, matching the original page rule", () => {
    const delivered: TrackMilestone = {
      ...transitMilestone,
      rawEventList: [{
        stage: "Delivered",
        sub_status: "Delivered_Other",
        description: "Left at the door",
        time: "2026-09-20 09:00",
        location: "Shanghai",
        country: "CN",
        state: "Shanghai",
        city: "Shanghai",
        street: ""
      }]
    };
    expect(shouldShowEstimatedDelivery(transitMilestone, new Date("2026-09-18T00:00:00"))).toBe(true);
    expect(shouldShowEstimatedDelivery(delivered, new Date("2026-09-18T00:00:00"))).toBe(false);
  });

  it("retries a thrown lookup and cache-busts each attempt", async () => {
    const post = vi.fn()
      .mockRejectedValueOnce(new Error("timeout"))
      .mockResolvedValueOnce({ code: 0, data: { order_number: "", mileStoneList: [transitMilestone], ad_config: { image_url: "", link_url: "" }, trace_id: "" } });
    const query = createShopifyTrackQuery({ post, retries: 1, locale: "EN" });
    const result = await query({ mode: "tracking", trackingNumber: "BT-2048" });
    expect(result.status).toBe("In Transit");
    expect(post).toHaveBeenCalledTimes(2);
    expect(String(post.mock.calls[0]?.[0])).toMatch(/^\/track\/query\?_t=\d+$/);
    expect(post.mock.calls[0]?.[1]).toEqual({
      order_number: "",
      email: "",
      tracking_number: "BT-2048",
      lang: "EN"
    });
  });

  it("treats exhausted lookup throws as a missing order, matching the original page", async () => {
    const post = vi.fn().mockRejectedValue(new Error("timeout"));
    const query = createShopifyTrackQuery({ post, retries: 1, locale: "EN" });
    await expect(query({ mode: "tracking", trackingNumber: "BT-2048" })).resolves.toEqual({
      outcome: "empty",
      trackingNumber: "",
      status: ""
    });
    expect(post).toHaveBeenCalledTimes(2);
  });

  it("sends the current locale and falls back to English after a business miss", async () => {
    const post = vi.fn()
      .mockResolvedValueOnce({ code: 404, data: null })
      .mockResolvedValueOnce({ code: 0, data: { order_number: "", mileStoneList: [transitMilestone], ad_config: { image_url: "", link_url: "" }, trace_id: "" } });
    const query = createShopifyTrackQuery({ post, locale: () => "ZH-HANS", fallbackToEnglish: true, retries: 0 });
    const result = await query({ mode: "tracking", trackingNumber: "BT-2048" });
    expect(result.status).toBe("In Transit");
    expect(post.mock.calls[0]?.[1]).toMatchObject({ lang: "ZH-HANS", tracking_number: "BT-2048" });
    expect(post.mock.calls[1]?.[1]).toMatchObject({ lang: "EN", tracking_number: "BT-2048" });
  });

  it("maps the independent recommend payload without joining the tracking query", () => {
    expect(mapShopifyRecommendationsResponse({
      data: {
        currencyCode: "$",
        products: [{
          id: "gid://shopify/Product/9",
          title: "Travel tote",
          handle: "travel-tote",
          onlineStoreUrl: "https://shop.example.test/products/travel-tote",
          featuredImage: { url: "https://cdn.example.test/tote.png" },
          price: "12.00"
        }]
      }
    })).toEqual([{
      id: "gid://shopify/Product/9",
      title: "Travel tote",
      description: "",
      imageUrl: "https://cdn.example.test/tote.png",
      href: "https://shop.example.test/products/travel-tote",
      displayPrice: "$ 12.00"
    }]);
  });

  it.each([
    ["€", "12.34"],
    ["৳", "1025.00"],
    ["JP¥", "1025.00"],
    ["KD", "1.234"],
    ["$", "0.00"],
    ["$", "90071992547409.92"]
  ] as const)("renders the %s symbol and raw recommendation price %s without conversion", (currencyCode, price) => {
    const products = mapShopifyRecommendationsResponse({
      data: {
        currencyCode,
        products: [{ id: "tote", title: "Travel tote", price }]
      }
    });

    expect(products[0]?.displayPrice).toBe(`${currencyCode} ${price}`);
    expect(products[0]?.price).toBeUndefined();
  });

  it("reads the new response envelope and keeps the recommendation request unchanged", async () => {
    const post = vi.fn().mockResolvedValue({
      code: 0,
      msg: "ok",
      trace_id: "recommend-trace",
      data: {
        page: 1,
        pageSize: 20,
        total: 1,
        hasRemain: false,
        currencyCode: "€",
        products: [{
          id: "gid://shopify/Product/10342059278657",
          title: "The Collection Snowboard: Oxygen",
          handle: "the-collection-snowboard-oxygen",
          status: "ACTIVE",
          publishedAt: "2026-08-11T11:39:12Z",
          onlineStoreUrl: null,
          featuredImage: { url: "https://cdn.shopify.com/oxygen.png", altText: "Oxygen snowboard" },
          variants: [{
            id: "gid://shopify/ProductVariant/52075367072065",
            price: "1025.00",
            compareAtPrice: "",
            availableForSale: true,
            inventoryQuantity: 8986
          }]
        }]
      }
    });

    const products = await createShopifyRecommendationsQuery(post)();

    expect(post).toHaveBeenCalledExactlyOnceWith("/products/recommend", { page: 1, page_size: 20 });
    expect(products).toEqual([{
      id: "gid://shopify/Product/10342059278657",
      title: "The Collection Snowboard: Oxygen",
      description: "",
      imageUrl: "https://cdn.shopify.com/oxygen.png",
      href: `${window.location.origin}/products/the-collection-snowboard-oxygen`,
      displayPrice: "€ 1025.00"
    }]);
  });

  it.each(["/apps/bestrack-test", "/apps/custom-tracking/"])("lets the host configure the recommendation App Proxy prefix as %s", async (prefix) => {
    const post = vi.fn().mockResolvedValue({ code: 0, data: { currencyCode: "USD", products: [] } });
    const queryRecommendations = createShopifyRecommendationsQuery((url, body) =>
      post(withShopifyAppProxyPrefix(url, prefix), body)
    );

    await expect(queryRecommendations()).resolves.toEqual([]);
    expect(post).toHaveBeenCalledExactlyOnceWith(`${prefix.replace(/\/$/, "")}/products/recommend`, { page: 1, page_size: 20 });
  });

  it("prefers product prices and falls back only to the first variant price", () => {
    const products = mapShopifyRecommendationsResponse({
      data: {
        currencyCode: "€",
        products: [
          { id: "product-price", title: "Product price", price: "15.00", variants: [{ price: "12.00" }] },
          { id: "variant-price", title: "Variant price", variants: [{ price: "12.00" }, { price: "8.00" }] }
        ]
      }
    });

    expect(products.map((product) => product.displayPrice)).toEqual(["€ 15.00", "€ 12.00"]);
  });

  it.each([undefined, null, "", " "])("keeps recommendation cards without prices when the symbol is missing: %s", (currencyCode) => {
    const products = mapShopifyRecommendationsResponse({
      data: {
        currencyCode: currencyCode as string | undefined,
        products: [
          { id: "product-price", title: "Product price", price: "12.00" },
          { id: "variant-price", title: "Variant price", variants: [{ price: "8.00" }] }
        ]
      }
    });

    expect(products).toHaveLength(2);
    expect(products.map(({ id, title, displayPrice }) => ({ id, title, displayPrice }))).toEqual([
      { id: "product-price", title: "Product price", displayPrice: undefined },
      { id: "variant-price", title: "Variant price", displayPrice: undefined }
    ]);
  });

  it.each(["", " ", "-12.00", "$12.00", "bad", "NaN", "Infinity", "12x", "1,025.00", "1e2"])("keeps recommendation cards without malformed price %s", (price) => {
    const products = mapShopifyRecommendationsResponse({
      data: {
        currencyCode: "$",
        products: [
          { id: "product-price", title: "Product price", price },
          { id: "variant-price", title: "Variant price", variants: [{ price }] }
        ]
      }
    });

    expect(products).toHaveLength(2);
    expect(products.map(({ id, title, displayPrice }) => ({ id, title, displayPrice }))).toEqual([
      { id: "product-price", title: "Product price", displayPrice: undefined },
      { id: "variant-price", title: "Variant price", displayPrice: undefined }
    ]);
  });

  it("falls back to /products/:handle when the recommend API omits onlineStoreUrl", () => {
    expect(mapShopifyRecommendationsResponse({
      data: { products: [{ id: "gid://shopify/Product/9", title: "Travel tote", handle: "travel-tote" }] }
    })[0]?.href).toMatch(/\/products\/travel-tote$/);
  });

  it("swallows recommend transport failures the way the original carousel did", async () => {
    const queryRecommendations = createShopifyRecommendationsQuery(vi.fn().mockRejectedValue(new Error("offline")));
    await expect(queryRecommendations()).resolves.toEqual([]);
  });

  it("reads tracking and mixed hash/query-string deep links the way the original page did", () => {
    expect(readTrackingQueryFromLocation("?tracking_number=BT-1", "")).toEqual({ mode: "tracking", trackingNumber: "BT-1" });
    expect(readTrackingQueryFromLocation("", "#order_number=%232048&email=buyer@example.test")).toEqual({
      mode: "order",
      orderNumber: "#2048",
      email: "buyer@example.test"
    });
    expect(readTrackingQueryFromLocation("?order_number=1001", "#email=buyer@example.test")).toEqual({
      mode: "order",
      orderNumber: "1001",
      email: "buyer@example.test"
    });
    expect(readTrackingQueryFromLocation("", "#tracking_number=AB%26C%3D1%232")).toEqual({
      mode: "tracking",
      trackingNumber: "AB&C=1#2"
    });
    expect(readTrackingQueryLocationState("?order_number=1001", "")).toEqual({
      tab: "order",
      trackingNumber: "",
      orderNumber: "1001",
      email: "",
      canAutoQuery: false
    });
  });

  it("percent-encodes reserved query values into the hash the way the original page did", () => {
    window.history.replaceState(null, "", "/apps/bestrack/track?shop=demo");
    const replaceState = vi.spyOn(window.history, "replaceState");
    syncTrackingQueryToUrl("order", "#2048", "buyer@example.test");
    const written = String(replaceState.mock.calls.at(-1)?.[2]);
    expect(written).toContain("#order_number=%232048&email=buyer%40example.test");
    expect(written).not.toContain("order_number=#2048");
    replaceState.mockClear();
    syncTrackingQueryToUrl("tracking", "AB&C=1#2");
    expect(String(replaceState.mock.calls.at(-1)?.[2])).toContain("#tracking_number=AB%26C%3D1%232");
    replaceState.mockRestore();
  });

  it("scrolls to the tracking result after the result region mounts", () => {
    const scrollTo = vi.spyOn(window, "scrollTo").mockImplementation(() => undefined);
    const target = document.createElement("section");
    target.setAttribute("data-tracking-result", "");
    let present = false;
    const root = { querySelector: () => (present ? target : null) } as unknown as ParentNode;
    let frames = 0;
    scrollToTrackingResult(root, (callback) => {
      frames += 1;
      if (frames === 3) present = true;
      callback();
    });
    expect(frames).toBe(3);
    expect(scrollTo).toHaveBeenCalledWith({ behavior: "smooth", top: 0 });
    scrollTo.mockRestore();
  });

  it("skips a queued scroll when its query is no longer current", () => {
    const target = document.createElement("section");
    target.setAttribute("data-tracking-result", "");
    document.body.append(target);
    const callbacks: Array<() => void> = [];
    const scrollTo = vi.spyOn(window, "scrollTo").mockImplementation(() => undefined);

    let current = true;
    scrollToTrackingResult(document, (callback) => callbacks.push(callback), () => current);
    current = false;
    callbacks[0]?.();
    expect(scrollTo).not.toHaveBeenCalled();
    target.remove();
    scrollTo.mockRestore();
  });

  it("leaves the tracking number below overlapping sticky bars", () => {
    const box = (top: number, height: number, width = 800) => ({
      x: 0, y: top, top, left: 0, right: width, bottom: top + height, width, height, toJSON() { return {}; }
    }) as DOMRect;
    const nav = document.createElement("nav");
    nav.style.position = "sticky";
    nav.style.top = "0px";
    nav.getBoundingClientRect = () => box(0, 52);
    const preview = document.createElement("header");
    preview.style.position = "sticky";
    preview.style.top = "0px";
    preview.getBoundingClientRect = () => box(52, 56);
    const target = document.createElement("section");
    target.setAttribute("data-tracking-result", "");
    target.getBoundingClientRect = () => box(400, 320);
    const later = document.createElement("nav");
    later.style.position = "sticky";
    later.style.top = "0px";
    later.getBoundingClientRect = () => box(900, 40);
    document.body.append(nav, preview, target, later);
    expect(trackingResultScrollOffset(target)).toBe(64);
    const scrollTo = vi.spyOn(window, "scrollTo").mockImplementation(() => undefined);
    scrollToTrackingResult(document, (callback) => callback());
    expect(scrollTo).toHaveBeenCalledWith({ behavior: "smooth", top: 336 });
    scrollTo.mockRestore();
    nav.remove();
    preview.remove();
    target.remove();
    later.remove();
  });

  it("protects the result from a custom sticky header wrapper", () => {
    const box = (top: number, height: number, width = 800) => ({
      x: 0, y: top, top, left: 0, right: width, bottom: top + height, width, height, toJSON() { return {}; }
    }) as DOMRect;
    const header = document.createElement("sticky-header");
    // Themes may promote this wrapper to sticky only while the page is
    // scrolling; the marker still lets us reserve its visible header height.
    header.style.position = "static";
    header.getBoundingClientRect = () => box(0, 96);
    const target = document.createElement("section");
    target.setAttribute("data-tracking-result", "");
    target.getBoundingClientRect = () => box(400, 320);
    document.body.append(header, target);

    expect(trackingResultScrollOffset(target)).toBe(104);

    header.remove();
    target.remove();
  });

  it("hides powered-by for the original storefront allow-list and feature flag", () => {
    const hidden = {
      location: { hostname: "shop.example", search: "?shop=wavvveglobal.com", hash: "" },
      Shopify: {}
    } as unknown as Window;
    expect(shouldHidePoweredBy(hidden)).toBe(true);
    const flagged = {
      location: { hostname: "shop.example", search: "", hash: "" },
      __BESTRACK__: { featureFlags: { enableTrackingPageWatermarkRemoval: true } }
    } as unknown as Window;
    expect(shouldHidePoweredBy(flagged)).toBe(true);
    const visible = {
      location: { hostname: "shop.example", search: "", hash: "" }
    } as unknown as Window;
    expect(shouldHidePoweredBy(visible)).toBe(false);
  });

  it("hides powered-by only when #besttrack-page-bootstrap featureFlags enable watermark removal", () => {
    const windowWithBootstrap = (raw: string | null) =>
      ({
        location: { hostname: "shop.example", search: "", hash: "" },
        document: {
          getElementById: (id: string) =>
            id === "besttrack-page-bootstrap" && raw != null ? { textContent: raw } : null
        }
      }) as unknown as Window;

    expect(shouldHidePoweredBy(windowWithBootstrap(JSON.stringify({
      queryPath: "/apps/bestrack-test/track/query",
      featureFlags: { enableTrackingPageWatermarkRemoval: true }
    })))).toBe(true);
    expect(shouldHidePoweredBy(windowWithBootstrap(JSON.stringify({
      queryPath: "/apps/bestrack-test/track/query",
      featureFlags: { enableTrackingPageWatermarkRemoval: "true" }
    })))).toBe(false);
    // The top-level field is a bootstrap default, not the shop's authorization.
    expect(shouldHidePoweredBy(windowWithBootstrap(JSON.stringify({
      queryPath: "/apps/bestrack-test/track/query",
      enableTrackingPageWatermarkRemoval: true
    })))).toBe(false);
    expect(shouldHidePoweredBy(windowWithBootstrap(null))).toBe(false);
  });
});
