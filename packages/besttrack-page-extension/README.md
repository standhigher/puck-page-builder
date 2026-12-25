# @standhigher/besttrack-page-extension

This package provides the built-in Ready-to-go, Branded, and Sales tracking
templates for `@standhigher/puck-page-builder`. Each template has stable
namespaced v1 block IDs, default block order, theme tokens, and exported
`TemplatePolicy` metadata. All default blocks are singleton. Protected
query/structure blocks now use the core `BlockDefinition.policy` contract
(`required`, `singleton`, and `allowDelete: false`), which the editor enforces.
Recommendation blocks stay singleton and can be deleted.

## Editor interface language

Editor copy is owned by the package's dependency-free `/admin` entry. Supply the
same `adminLocale` used by `PageDocumentEditorShell`; the package supports English,
Simplified Chinese, Spanish, European Portuguese, and French. Regional language
tags such as `pt-PT` are normalized, and unknown or omitted languages use English.

```ts
import {
  createBestTrackAdminI18n,
  getReadyToGoEditorCopy,
  getRecommendationEditorCopy,
} from "@standhigher/besttrack-page-extension/admin";

const { t } = createBestTrackAdminI18n(adminLocale);
const { blockLabels, fieldLabels } = getReadyToGoEditorCopy(adminLocale);
const pickerCopy = getRecommendationEditorCopy(adminLocale);
const limit = t("editor.fields.style.limit", { max: 100 });
```

Use `blockLabels` and `fieldLabels` for editor registry metadata. Host-rendered
branding, preview, upload, and product picker UI can use the typed `t` function
or picker copy. Hosts retain their fetching, persistence, and selection adapters.
Changing the interface language never changes `defaultProps`, a merchant's
content, canvas text, or `PageDocument.settings.locale`.

## Storefront tracking language

**Translate updates** is a consumer-page control. It works on the published
tracking page and in the editor canvas. Both surfaces share
`TrackingRuntimeProvider` `locale`; switching language in the canvas is a
preview of the same runtime, not an editor-only toggle.

Default is **`EN`**. Resolution order is `?lang=`, then `bestrack_locale`,
then English. `resolveInitialLocale(fallbackLocale)` lets a host supply the
last fallback; `normalizeLocale` maps browser tags to supported codes. The
package does not read `navigator.language` itself. The editor and storefront menus share
22 language options. The `/admin` entry exports the ordered
`SUPPORTED_LOCALES` list for hosts that display localized language names.
Chinese is available in Simplified Chinese (`ZH-HANS`) only. The query
body preserves separate `PT-BR` / `PT-PT` and `NO` / `NB` codes. Both
Norwegian options use Bokmål interface text.

Hosts that fetch a default-language policy can pass a stable
`loadInitialLocale: (signal: AbortSignal) => Promise<Locale>` to the provider.
The host owns that request and browser-language selection. Runtime exposes
`localeReady` and waits before starting the first lookup and constructing
its language-dependent response mapper. The query form stays visible and
accepts submissions while initialization is pending; a submission enters
the normal loading state until initialization and the lookup finish.
Recommendations load independently. Automatic initialization only updates
Runtime memory; it never writes `?lang=` or `bestrack_locale`. A manual
selection during initialization wins. Unmounting or replacing the loader
aborts its signal and ignores the old result. A failed loader falls back to
the existing URL/storage/English resolution. Without a loader, readiness is
immediate and existing behavior is unchanged.

The menu sits in the top-right of the shipment progress card (Ready-to-go)
or next to the tracking timeline (Branded / Sales). Ready-to-go keeps the
tracking number centered when it fits on one row with the control. On
viewports or progress-card containers ≤640px, or when they cannot share one
row, the control moves above the tracking number. Desktop shows globe +
**Translate updates** + chevron. Viewport widths ≤640px show a short
**Translate** pill without a chevron; the accessible name stays the full
phrase.

It sets Runtime `locale`, persists `bestrack_locale`, and syncs `?lang=`.
A **successful** lookup is re-queried in place with `lang` on the Shopify
`transport` path. Idle, empty, and error states are not retried. That
in-place refresh does not enter Searching.... Shipping event text becomes
Translating... with three sequential dots in the same muted color as the label until the request returns.
Dot size and color are inline; opacity uses the Web Animations API so an
Online Store theme cannot hide empty spans or cancel the CSS animation. The
Translate updates and Track Your Order are disabled while that refresh is in flight.
A new Track Your Order submit does show Searching..., and that string
follows the current Runtime locale.

English default chrome is translated **at render time** from the package
dictionary. That includes default headings such as Shipping Details,
Package Contents, and Carrier, plus progress labels, Searching..., empty
states, Reorder, tracking/order labels, and known demo event titles. The
translated string is displayed only. It is never written back into
`PageDocument`, `defaultProps`, or `settings.locale`.

Merchant-edited headings (any stored value other than the English default)
render exactly as saved in every language. Carrier-authored event text,
carrier names, destinations, and product titles also stay as returned.

This locale is not `adminLocale`. Do not pass a static `transport.locale`
snapshot; the runtime reads locale at request time. Custom `query`
callbacks do not receive `locale` on the request object; read `?lang=` or
`bestrack_locale` at call time for explicit choices and use the host's
resolved default for automatic initialization. Prefer `transport` when the
runtime should supply the effective language to carrier-event requests.
Hosts that already inject `transport` or `query` only need to upgrade this
package. See `docs/integration/translate-updates.md`.

## Query provider

Branded and Sales still receive a host-owned `TrackingPageQuery` through `query`.
Ready-to-go storefront pages that keep the original Shopify Track Page backend
should inject `transport` instead of inventing a new request body:

```tsx
<ReadyToGoRuntimeProvider
  transport={{
    post: (url, body) => apiPost(withShopifyAppProxyPrefix(url, APP_PROXY_PREFIX), body)
  }}
>
  <WebRenderer document={document} registry={registry} />
</ReadyToGoRuntimeProvider>
```

That path reuses the original lookup: `POST /track/query?_t=`, snake_case
`{ order_number, email, tracking_number, lang }`, one retry, independent
`POST /products/recommend` with `{ page: 1, page_size: 20 }`, the original Embla
recommendation carousel, and the original
progress / shipping / empty-state mapping. The host only supplies fetch,
the store-configured App Proxy Base Path, and credentials; the package does not
hard-code a prefix such as `/apps/bestrack-test`.

The recommendation response keeps its `{ code, msg, data, trace_id }` envelope.
Despite its name, `data.currencyCode` now contains the shop's display symbol,
such as `$` or `৳`. Cards display that symbol and the product's price string,
falling back to the first variant price when product price is absent. For example,
`currencyCode: "৳"` and `price: "1025.00"` display `৳ 1025.00` unchanged.
No currency lookup, minor-unit conversion, rounding or exchange conversion runs
on this path. Missing symbols or malformed prices hide only the price.
The mapped `displayPrice` is transient and never stored in PageDocument.

Configured product snapshots retain their existing priority over the independent
recommendation response. Product selection, order and price sources are unchanged.
Selected snapshots keep their saved amounts and currency precision while using
the recommendation response's current symbol. The optional `currencySymbol`
Provider prop lets the editor supply its shop symbol and takes precedence over
the response symbol.

Branded and Sales keep the discriminated `query` callback:

```tsx
const query: TrackingPageQuery = async (request) => {
  if (request.mode === "tracking") {
    return serverAuthorizedTrackingLookup(request.trackingNumber);
  }
  return serverAuthorizedOrderLookup(request.orderNumber, request.email);
};

<SalesRuntimeProvider query={query} watermark={{ visible: true }}>
  <WebRenderer document={document} registry={registry} />
</SalesRuntimeProvider>
```

`TrackingPageQueryRequest` is either `{ mode: "tracking", trackingNumber }`
or `{ mode: "order", orderNumber, email }`. Ready-to-go matches the original
Track Page and only requires non-empty trimmed fields. Branded and Sales still
perform local PRD format checks. The host must authorize again on the server.
A host must not submit an order number through the tracking-number mode.

Branded and Sales render a two-tab query card on the Hero’s right edge at
desktop widths and as a single full-width card on narrow screens. Each tab
retains its own input. Loading, error, empty, and replacement results remain
inside the scrollable query card; successful requests scroll the result into
view. The package never stores tokens and never writes a query result into a
`PageDocument`.

## Order item titles and variants

The Shopify query mapper keeps `package_items[].title` as the order item's
`title` and maps `variant_title` to the existing `description` field after
trimming whitespace. Empty, null, or omitted variants and the exact trimmed
value `Default Title` produce no description. Product titles are preserved,
including titles that contain `Default Title`; the filtering applies only to
the variant. The backend field remains `variant_title`.

For example, `{ title: "Snowboard", variant_title: " Black / XL " }` becomes
`{ title: "Snowboard", description: "Black / XL" }`. Hosts using a custom
`query` should return these separate display fields when they want this layout.

Ready-to-go Package Contents renders the title at 14px, followed by the optional
description at 12px in fixed gray `#64748b`, then quantity and Reorder. Module
text colors do not override the description's gray. The variant stays on one
line without wrapping, with an ellipsis when it exceeds the container width and
no hover tooltip or native title hint. This is CSS truncation; the full text
remains in the data. Missing descriptions render no empty row. Branded and Sales
also use the mapped description in their existing layouts. Item images,
quantities, links, and shipment selection retain their existing behavior. These
values remain transient Runtime data and do not require a PageDocument schema
change.

## Watermarks and data safety

The optional `watermark` provider prop is a host override. Ready-to-go uses the
original powered-by hide rule when it is omitted. Branded and Sales only render
`watermark.visible` and its optional label; they do not infer entitlement.
Query results and watermark state are transient.

Document props and bindings must remain JSON-only and must not contain a token,
secret, customer order data, email address, or live query result. Merchant
resources use stable Shopify IDs. Catalog display prices may be stored on
product snapshots as `{ amount, currencyCode }` minor units; formatted price
strings, live availability, tokens, and secrets stay out of PageDocument.
The host product picker must save the correct minor-unit amount and currency.
Configured snapshots keep their own amounts and `price.currencyCode`; the
response symbol affects display only and never rewrites those snapshots.
Production URLs must be public HTTPS URLs. Missing display data and
unsafe resource URLs render controlled fallbacks.
