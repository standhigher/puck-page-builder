/* eslint-disable react-refresh/only-export-components -- Shared visual primitives intentionally export components and token-aware helpers. */
import { useCallback, useEffect, useId, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import Autoplay from "embla-carousel-autoplay";
import useEmblaCarousel from "embla-carousel-react";
import type { ReadyToGoOrderItem, ReadyToGoRecommendation, ReadyToGoTrackingEvent, ReadyToGoTrackingStep } from "./ready-to-go";
import type { TrackingPageAd } from "./tracking-page-runtime";
import { mobileCanvas } from "./mobile-styles";
import { formatRecommendationPrice } from "./tracking-block-model";
// 默认进度算法已归到三模板共用模型；保留这个旧导出路径兼容现有引用。
export { defaultProgress } from "./tracking-block-model";
import { localizeKnownLabel, useTrackingCopy } from "./i18n/storefront-copy";
import { resolveShopifyRecommendHref } from "./shopify/track-query";
import { safeTrackingPageUrl } from "./tracking-page-url";
import { useTrackingRuntime } from "./tracking-runtime";

const translatingColor = "var(--bt-module-text-color, #64748b)";

export const translatingEventStyles = `
@keyframes bt-translating-dot {
  0%, 8% { opacity: 0.12; }
  18%, 72% { opacity: 1; }
  86%, 100% { opacity: 0.12; }
}
span.bt-translating {
  display: inline-flex !important;
  align-items: center !important;
  gap: 8px !important;
  color: ${translatingColor} !important;
  font-weight: 500 !important;
  line-height: 1.5 !important;
  vertical-align: top !important;
}
span.bt-translating .bt-translating__dots {
  display: inline-flex !important;
  align-items: center !important;
  gap: 4px !important;
  flex: none !important;
}
span.bt-translating .bt-translating__dot {
  display: inline-block !important;
  width: 6px !important;
  height: 6px !important;
  min-width: 6px !important;
  min-height: 6px !important;
  margin: 0 !important;
  padding: 0 !important;
  border: 0 !important;
  border-radius: 50% !important;
  background: ${translatingColor} !important;
  background-color: ${translatingColor} !important;
  font-size: 0 !important;
  line-height: 0 !important;
  overflow: hidden !important;
  vertical-align: middle !important;
  flex: none !important;
  box-sizing: border-box !important;
  animation: bt-translating-dot 1.2s ease-in-out infinite !important;
}
span.bt-translating .bt-translating__dot:nth-child(2) { animation-delay: 0.2s !important; }
span.bt-translating .bt-translating__dot:nth-child(3) { animation-delay: 0.4s !important; }
@media (prefers-reduced-motion: reduce) {
  span.bt-translating .bt-translating__dot { animation: none !important; opacity: 0.8 !important; }
}
`;

const translatingLabelBox = {
  display: "inline-flex",
  alignItems: "center",
  gap: 8,
  color: translatingColor,
  font: "inherit",
  fontWeight: 500,
  lineHeight: 1.5,
  verticalAlign: "top"
} satisfies CSSProperties;

const translatingDotsBox = {
  display: "inline-flex",
  alignItems: "center",
  gap: 4,
  flex: "none"
} satisfies CSSProperties;

const translatingDotBox = {
  display: "inline-block",
  width: 6,
  height: 6,
  minWidth: 6,
  minHeight: 6,
  margin: 0,
  padding: 0,
  border: 0,
  borderRadius: "50%",
  background: translatingColor,
  backgroundColor: translatingColor,
  flex: "none",
  fontSize: 0,
  lineHeight: 0,
  overflow: "hidden",
  verticalAlign: "middle",
  boxSizing: "border-box",
  opacity: 0.12
} satisfies CSSProperties;

function TranslatingDot({ delayMs }: { delayMs: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    // 在线商店主题常用 animation: none !important；CSS 关键帧会被盖掉，改由 Web Animations 驱动透明度。
    const reduce = typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduce) {
      node.style.setProperty("opacity", "0.8", "important");
      node.style.setProperty("animation", "none", "important");
      return;
    }
    if (typeof node.animate !== "function") return;
    node.style.setProperty("animation", "none", "important");
    const animation = node.animate(
      [
        { opacity: 0.12 },
        { opacity: 0.12, offset: 0.08 },
        { opacity: 1, offset: 0.18 },
        { opacity: 1, offset: 0.72 },
        { opacity: 0.12, offset: 0.86 },
        { opacity: 0.12 }
      ],
      { duration: 1200, delay: delayMs, iterations: Infinity, easing: "ease-in-out" }
    );
    return () => animation.cancel();
  }, [delayMs]);
  return <span ref={ref} className="bt-translating__dot" aria-hidden="true" style={translatingDotBox}>{"\u00a0"}</span>;
}

/** 语言重查尚未返回时，物流节点文案替换为三个与文案同色的点依次出现 + Translating... */
export function TranslatingEventLabel() {
  const copy = useTrackingCopy();
  return <span className="bt-translating" style={translatingLabelBox}>
    <span className="bt-translating__dots" aria-hidden="true" style={translatingDotsBox}>
      <TranslatingDot delayMs={0} />
      <TranslatingDot delayMs={200} />
      <TranslatingDot delayMs={400} />
    </span>
    {copy.translating}
  </span>;
}

export const pageFont = { fontFamily: "var(--pb-font-family, Inter, system-ui, sans-serif)" } satisfies CSSProperties;
export const contentWidth = {
  width: "min(1248px, 100%)",
  margin: "0 auto",
  padding: "48px clamp(16px, 4%, 24px)",
  boxSizing: "border-box" as const
} satisfies CSSProperties;

const trackingProgressStyles = `
.bt-progress-band { container-type: inline-size; }
.bt-edd-card { --bt-progress-icon: 44px; }
.bt-progress { container-type: inline-size; }
.bt-progress__icon { width: 44px; height: 44px; }
.bt-progress__line { top: 19px; }
.bt-progress__fill { display: block; height: 100%; border-radius: inherit; transform-origin: left center; }
@media (prefers-reduced-motion: no-preference) {
  .bt-progress__fill { animation: bt-progress-fill 1s ease both; }
}
@keyframes bt-progress-fill {
  from { transform: scaleX(0); }
  to { transform: scaleX(1); }
}
.bt-progress__copy { margin-top: 16px; width: 100%; padding: 0 2px; text-align: center; }
@container (min-width: 641px) {
  .bt-progress__grid--five {
    --bt-progress-columns: repeat(5, 68px);
    --bt-track-inset: 34px;
    justify-content: space-between;
  }
  .bt-progress__grid--five > .bt-progress__middle .bt-progress__copy {
    width: calc((100cqi - 68px) / 4 - 8px);
  }
  .bt-progress__grid--five .bt-progress__start .bt-progress__copy,
  .bt-progress__grid--five .bt-progress__end .bt-progress__copy {
    width: calc(12.5cqi + 20px);
    padding: 0;
  }
  .bt-progress__grid--five .bt-progress__start .bt-progress__copy { align-self: flex-start; text-align: left; }
  .bt-progress__grid--five .bt-progress__end .bt-progress__copy { align-self: flex-end; text-align: right; }
  .bt-progress__grid--five .bt-progress__start .bt-progress__label { margin-left: 0; }
  .bt-progress__grid--five .bt-progress__end .bt-progress__label { margin-right: 0; }
  .bt-edd-card[data-steps="5"] { --bt-track-inset: 34px; }
}
.bt-progress__label { width: max-content; max-width: 100%; margin: 0 auto; font-size: 16px; line-height: 20px; }
@container (max-width: 640px) {
  .bt-edd-card { --bt-progress-icon: 32px; }
  .bt-progress__icon { width: 32px; height: 32px; }
  .bt-progress__line { top: 13px; }
  .bt-progress__copy { margin-top: 12px; }
  .bt-progress__label { font-size: 11px; line-height: 16px; text-wrap: balance; }
}
`;

// 名称本身必须裁成单行，完整文案只能放在同级弹层里，否则会被 overflow 裁掉。
const packageNameStyles = `
.bt-package-name { position: relative; width: 100%; max-width: 100%; min-width: 0; outline: none; }
.bt-package-name__text { display: block; width: 100%; max-width: 100%; margin: 0; overflow: hidden; font-size: 14px; font-weight: 500; color: var(--bt-module-text-color, #1e293b); text-overflow: ellipsis; white-space: nowrap; }
.bt-package-name__tooltip { position: absolute; bottom: calc(100% + 8px); left: 0; z-index: 30; width: max-content; max-width: min(320px, calc(100vw - 48px)); padding: 8px 10px; border-radius: 6px; background: #0f172a; box-shadow: 0 12px 28px rgba(15, 23, 42, 0.18); color: #fff; font-size: 12px; font-weight: 500; line-height: 1.35; opacity: 0; overflow-wrap: anywhere; pointer-events: none; transform: translateY(2px); transition: opacity 0.15s ease, transform 0.15s ease, visibility 0.15s ease; visibility: hidden; white-space: normal; }
.bt-package-name:hover .bt-package-name__tooltip,
.bt-package-name:focus-within .bt-package-name__tooltip { opacity: 1; transform: translateY(0); visibility: visible; }
.bt-package-reorder { box-sizing: border-box; display: inline-flex; width: fit-content; height: 30px; flex-shrink: 0; align-items: center; justify-content: center; font-size: 13px; font-weight: 500; color: #1e293b; border: 1px solid #cbd5e1; border-radius: 6px; padding: 0 16px; background: #fff; cursor: pointer; text-decoration: none; transition: border-color 0.15s; }
.bt-package-reorder:hover { border-color: #94a3b8; }
`;

export function text(props: Record<string, unknown>, key: string, fallback = "") {
  return typeof props[key] === "string" ? props[key] : fallback;
}

export function safeHref(value: unknown) {
  return safeTrackingPageUrl(value);
}

function packageReorderHref(href?: string) {
  return safeHref(href) ?? resolveShopifyRecommendHref(href) ?? "/products/";
}

export function safeImageUrl(value: unknown) {
  return safeTrackingPageUrl(value);
}

function StepIcon({ name, done }: { name: ReadyToGoTrackingStep["icon"]; done: boolean }) {
  const fill = done ? "#ffffff" : "currentColor";
  const common = { width: 24, height: 24, viewBox: "0 0 24 24", "aria-hidden": true as const, style: { width: 24, height: 24, display: "block" } };
  if (name === "bag") {
    return <svg {...common}><path fill={fill} d="M9.9 12.9c0-.239.095-.468.264-.636A.9.9 0 0 1 10.8 12h2.4a.9.9 0 1 1 0 1.8h-2.4a.9.9 0 0 1-.9-.9Z" /><path fill={fill} fillRule="evenodd" d="M6.3 4.2a2.1 2.1 0 0 0-2.1 2.1v2.4c0 .714.357 1.344.9 1.723V16.5a3.3 3.3 0 0 0 3.3 3.3h7.2a3.3 3.3 0 0 0 3.3-3.3v-6.077c.543-.379.9-1.009.9-1.723V6.3a2.1 2.1 0 0 0-2.1-2.1H6.3Zm10.8 6.6H6.9V16.5a1.5 1.5 0 0 0 1.5 1.5h7.2a1.5 1.5 0 0 0 1.5-1.5V10.8ZM6 6.3c0-.08.032-.156.088-.212A.3.3 0 0 1 6.3 6h11.4a.3.3 0 0 1 .3.3v2.4a.3.3 0 0 1-.3.3H6.3a.3.3 0 0 1-.3-.3V6.3Z" /></svg>;
  }
  if (name === "truck") {
    return <svg {...common}><path fill={fill} fillRule="evenodd" d="M4.8 6.3c0-.239.095-.468.264-.636A.9.9 0 0 1 5.7 5.4h8.389a3.3 3.3 0 0 1 3.174 2.394l.512 1.793a.6.6 0 0 0 .216.207l2.017.505A2.7 2.7 0 0 1 21.6 12.337V13.8a2.1 2.1 0 0 1-1.238 1.916 3.6 3.6 0 0 1-3.012 3.474 3.6 3.6 0 0 1-4.564-2.29H10.8a3.6 3.6 0 0 1-6.75-.903A3.6 3.6 0 0 1 5.05 15H4.5a.9.9 0 0 1 0-1.8h3a2.7 2.7 0 0 1 2.442 1.5h7.758A3.58 3.58 0 0 1 19.54 14.1a.45.45 0 0 0 .26-.198V12.336a.3.3 0 0 0-.228-.29l-2.018-.504a2.7 2.7 0 0 1-1.56-1.46l-.512-1.793A1.5 1.5 0 0 0 14.09 7.2H5.7a.9.9 0 0 1-.9-.9Zm3 11.1a1.2 1.2 0 1 0 0-2.4 1.2 1.2 0 0 0 0 2.4Zm9.6 0a1.2 1.2 0 1 0 0-2.4 1.2 1.2 0 0 0 0 2.4Z" /><path fill={fill} d="M3.9 9.6a.9.9 0 0 0 0 1.8h6a.9.9 0 0 0 0-1.8h-6Z" /></svg>;
  }
  if (name === "box") {
    return <svg {...common}><path fill={fill} d="M15.995 5.672a1.05 1.05 0 1 0-1.39-1.578l-3.43 4.164-1.126-1.691a1.05 1.05 0 1 0-1.726 1.2l1.576 2.364a1.35 1.35 0 0 0 2.175.096l3.943-4.555Z" /><path fill={fill} fillRule="evenodd" d="M5.832 8.26a1.05 1.05 0 0 1 1.221 1.353L6.187 12H9.168a1.65 1.65 0 0 1 1.422 1.026l.191.569a.3.3 0 0 0 .284.205h1.87a.3.3 0 0 0 .284-.204l.191-.57A1.65 1.65 0 0 1 14.832 12H17.813l-.403-2.718a1.05 1.05 0 0 1 1.78-.837 1.05 1.05 0 0 1 .355 1.152L19.686 12.37c.076.51.114 1.023.114 1.538V15.9a3.9 3.9 0 0 1-3.9 3.9H8.1a3.9 3.9 0 0 1-3.9-3.9v-1.992c0-.516.038-1.029.113-1.54l.497-3.35a1.05 1.05 0 0 1 1.022-.828ZM6 13.908V13.8h2.952l.12.364a2.1 2.1 0 0 0 1.992 1.436h1.872a2.1 2.1 0 0 0 1.992-1.436l.12-.364H18v2.1a1.8 1.8 0 0 1-1.8 1.8H8.1A1.8 1.8 0 0 1 6 15.9v-1.992Z" /></svg>;
  }
  return <svg {...common}><path fill={fill} fillRule="evenodd" d="M18.852 6.187a1.05 1.05 0 0 1 .154 1.264l-8.161 10.63a1.35 1.35 0 0 1-2.177.081L4.99 13.444a1.05 1.05 0 0 1 1.431-1.534l3.188 4.176 7.98-10.187a1.05 1.05 0 0 1 1.263-.712Z" /></svg>;
}

export function ProductImage({ src, alt, size = 60 }: { src?: string; alt: string; size?: number | "100%" }) {
  const [failed, setFailed] = useState(false);
  const safeSrc = safeImageUrl(src);
  const box: CSSProperties = {
    width: size,
    height: size,
    flex: "0 0 auto",
    borderRadius: "var(--pb-image-radius, var(--pb-radius, 8px))",
    objectFit: "contain",
    background: "#fff"
  };
  if (!safeSrc || failed) {
    return <span aria-label={alt + " image unavailable"} style={{ ...box, display: "grid", placeItems: "center", color: "#94a3b8", fontSize: 12 }}>{alt.slice(0, 1).toUpperCase()}</span>;
  }
  return <img src={safeSrc} alt={alt} onError={() => setFailed(true)} style={box} />;
}

const hexColor = /^#(?:[\da-f]{3}|[\da-f]{4}|[\da-f]{6}|[\da-f]{8})$/i;
const defaultProgressColor = "#0f172a";

function progressColor(value?: string) {
  return value && hexColor.test(value) ? value : defaultProgressColor;
}

export function TrackingProgress({ steps, color, textColor }: { steps: ReadyToGoTrackingStep[]; color?: string; textColor?: string }) {
  const copy = useTrackingCopy();
  const active = progressColor(color);
  const labelColor = textColor && hexColor.test(textColor) ? textColor : "#334155";
  const cells = Math.max(steps.length, 1);
  const firstUpcoming = steps.findIndex(step => step.state === "upcoming");
  const filledSegments = firstUpcoming < 0 ? cells - 1 : Math.max(0, firstUpcoming - 1);
  return <div className="bt-progress" role="region" aria-label="Delivery progress" style={{ marginTop: 32, width: "100%", maxWidth: 1200, marginLeft: "auto", marginRight: "auto", overflow: "visible" }}>
    <style>{trackingProgressStyles}</style>
    <div className={cells === 5 ? "bt-progress__grid--five" : undefined} style={{ position: "relative", display: "grid", gridTemplateColumns: `var(--bt-progress-columns, repeat(${cells}, minmax(0, 1fr)))`, columnGap: 4, width: "100%", alignItems: "start" }}>
      {cells > 1 ? <div className="bt-progress__line" aria-hidden="true" style={{ position: "absolute", left: `var(--bt-track-inset, calc(50% / ${cells}))`, right: `var(--bt-track-inset, calc(50% / ${cells}))`, height: 6, borderRadius: 999, background: `color-mix(in srgb, ${active} 25%, transparent)`, zIndex: 0, pointerEvents: "none" }}>
        {filledSegments > 0 ? <span key={filledSegments} className="bt-progress__fill" style={{ width: `${100 * filledSegments / (cells - 1)}%`, background: active }} /> : null}
      </div> : null}
      {steps.map((step, index) => {
        const done = step.state === "complete" || step.state === "current";
        const label = localizeKnownLabel(step.label, copy);
        return <div key={step.id} className={index === 0 ? "bt-progress__start" : index === cells - 1 ? "bt-progress__end" : "bt-progress__middle"} style={{ minWidth: 0, display: "flex", flexDirection: "column", alignItems: "center", position: "relative", zIndex: 1 }}>
          <span className="bt-progress__icon" aria-label={label + " " + step.state} style={{ display: "flex", flexShrink: 0, alignItems: "center", justifyContent: "center", borderRadius: 9999, border: `1px solid ${active}`, background: done ? active : "#fff", color: active }}>
            <StepIcon name={step.icon ?? (index === 0 || index === steps.length - 1 ? "check" : index === 1 ? "bag" : index === 2 ? "truck" : "box")} done={done} />
          </span>
          <div className="bt-progress__copy" style={{ boxSizing: "border-box" }}>
            <p className="bt-progress__label" style={{ fontWeight: 500, color: `var(--bt-module-text-color, ${labelColor})`, overflowWrap: "anywhere", wordBreak: "break-word" }}>{label}</p>
            {step.date ? <p style={{ margin: "6px 0 0", fontSize: 12, lineHeight: "16px", color: "var(--bt-module-text-color, #94a3b8)", overflowWrap: "anywhere" }}>{step.date}</p> : null}
          </div>
        </div>;
      })}
    </div>
  </div>;
}

export function ShippingTimeline({ events }: { events: ReadyToGoTrackingEvent[] }) {
  const copy = useTrackingCopy();
  const translating = useTrackingRuntime().localeRefreshing;
  if (!events.length) {
    return <p style={{ margin: "16px 0 0", color: "var(--bt-module-text-color, #475569)", fontSize: 14 }}>{copy.shippingEventsEmpty}</p>;
  }
  return <div aria-label={copy.shippingEvents} aria-busy={translating || undefined} aria-live={translating ? "polite" : undefined} style={{ marginTop: 16, display: "flex", flexDirection: "column", gap: 0 }}>
    {translating ? <style>{translatingEventStyles}</style> : null}
    {events.map((event, index) => {
      const latest = event.state === "current" || index === 0;
      return <div key={event.id} style={{ position: "relative", paddingLeft: 28, paddingBottom: index < events.length - 1 ? 10 : 0 }}>
        <span aria-hidden="true" style={{ position: "absolute", left: 0, top: 2, width: 16, height: 16, borderRadius: 9999, background: latest ? "#16a34a" : "#cbd5e1" }} />
        {index < events.length - 1 ? <span aria-hidden="true" style={{ position: "absolute", left: 7, top: 20, bottom: 0, width: 1, background: "#e2e8f0" }} /> : null}
        <p style={{ margin: 0, fontSize: 14, fontWeight: 500, lineHeight: 1.5, color: `var(--bt-module-text-color, ${translating ? "#64748b" : latest ? "#c01400" : "#64748b"})` }}>{translating ? <TranslatingEventLabel /> : <>{localizeKnownLabel(event.title, copy)}{event.detail ? ", " + event.detail : ""}</>}</p>
        {!translating && event.at ? <p style={{ margin: "4px 0 0", fontSize: 12, lineHeight: 1.5, color: `var(--bt-module-text-color, ${latest ? "rgba(192, 20, 0, 0.8)" : "#94a3b8"})` }}>{event.at}</p> : null}
      </div>;
    })}
  </div>;
}

export function PackageContents({ items }: { items: ReadyToGoOrderItem[] }) {
  const copy = useTrackingCopy();
  if (!items.length) return <p style={{ margin: 0, color: "var(--bt-module-text-color, #64748b)", fontSize: 14 }}>{copy.packageContentsUnavailable}</p>;
  return <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
    <style>{packageNameStyles}</style>
    {items.map((item) => {
      const title = item.title;
      return <article key={item.id} style={{ display: "flex", alignItems: "center", gap: 12, padding: "8px 0", overflow: "visible" }}>
        <ProductImage src={item.imageUrl} alt={title} />
        <div style={{ flex: 1, minWidth: 0, overflow: "visible" }}>
          <div className="bt-package-name" tabIndex={0} aria-label={title}>
            <p className="bt-package-name__text">{title}</p>
            <span className="bt-package-name__tooltip" role="tooltip">{title}</span>
          </div>
          {item.description ? <p style={{ margin: "4px 0 0", fontSize: 12, color: "#64748b", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{item.description}</p> : null}
          <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8, marginTop: 4 }}>
            <p style={{ margin: 0, fontSize: 13, color: "var(--bt-module-text-color, #64748b)" }}>x{item.quantity}</p>
            <a href={packageReorderHref(item.href)} className="bt-package-reorder">{copy.reorder}</a>
          </div>
        </div>
      </article>;
    })}
  </div>;
}

// 轮播两端可能只露出部分卡片，按实际可见边界把浮窗移回视口内。
function alignRecommendationTooltip(tooltip: HTMLSpanElement | null) {
  const viewport = tooltip?.closest(".bt-recommendation-carousel");
  if (!tooltip || !viewport) return;
  const bounds = viewport.getBoundingClientRect();
  const rect = tooltip.getBoundingClientRect();
  if (!rect.width) return;
  const offset = Math.max(bounds.left - rect.left, Math.min(0, bounds.right - rect.right));
  if (offset) tooltip.style.translate = `${offset / rect.width * 100}% 0`;
}

function RecommendationCard({ item }: { item: ReadyToGoRecommendation }) {
  const { currencySymbol } = useTrackingRuntime();
  const href = safeHref(item.href);
  const displayPrice = item.displayPrice ?? formatRecommendationPrice(item.price, currencySymbol);
  const titleRef = useRef<HTMLParagraphElement>(null);
  const tooltipId = useId();
  const [truncated, setTruncated] = useState(false);
  const [showTitle, setShowTitle] = useState(false);

  useEffect(() => {
    const title = titleRef.current;
    if (!title) return;
    const measure = () => setTruncated(title.scrollHeight > title.clientHeight);
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(title);
    return () => observer.disconnect();
  }, [item.title]);

  const open = truncated && showTitle;
  useEffect(() => {
    const doc = titleRef.current?.ownerDocument;
    if (!open || !doc) return;
    const dismiss = (event: KeyboardEvent) => {
      if (event.key === "Escape") setShowTitle(false);
    };
    doc.addEventListener("keydown", dismiss);
    return () => doc.removeEventListener("keydown", dismiss);
  }, [open]);

  const focusProps = {
    onFocus: () => setShowTitle(true),
    onBlur: () => setShowTitle(false),
    "aria-describedby": open ? tooltipId : undefined
  };
  const card = <>
    <div style={{ width: "100%", aspectRatio: "1", boxSizing: "border-box", borderRadius: "var(--pb-image-radius, 8px)", border: "1px solid #E3E3E3", overflow: "hidden", background: "#fff" }}>
      <ProductImage src={item.imageUrl} alt={item.title} size="100%" />
    </div>
    <div style={{ padding: "6px 8px 12px", textAlign: "center", fontSize: 14, containerType: "inline-size" }}>
      <div style={{ position: "relative", paddingTop: 6 }} onMouseEnter={() => setShowTitle(true)} onMouseLeave={() => setShowTitle(false)}>
        <p ref={titleRef} {...(!href && truncated ? { ...focusProps, tabIndex: 0 } : {})}
          style={{ margin: 0, color: "var(--bt-module-text-color, #334155)", display: "-webkit-box", WebkitBoxOrient: "vertical", WebkitLineClamp: 2, overflow: "hidden", overflowWrap: "anywhere" }}>
          {item.title}
        </p>
        {/* 浮窗覆盖上方的方形商品图，限制高度以免被轮播视口裁掉。 */}
        {open && <span ref={alignRecommendationTooltip} id={tooltipId} role="tooltip" style={{
          position: "absolute", bottom: "100%", left: "50%", transform: "translateX(-50%)", zIndex: 30,
          width: "max-content", maxWidth: "100%", maxHeight: "100cqw", boxSizing: "border-box", overflowY: "auto",
          padding: "8px 10px", borderRadius: 6, background: "#0f172a", color: "#fff", boxShadow: "0 12px 28px rgba(15, 23, 42, 0.18)",
          fontSize: 12, fontWeight: 500, lineHeight: 1.35, whiteSpace: "normal", overflowWrap: "anywhere"
        }}>{item.title}</span>}
      </div>
      {displayPrice ? <p style={{ margin: "4px 0 0", fontWeight: 600, color: "var(--bt-module-text-color, #0f172a)" }}>{displayPrice}</p> : null}
      {item.description ? <p style={{ margin: "4px 0 0", color: "var(--bt-module-text-color, #64748b)", fontSize: 13 }}>{item.description}</p> : null}
    </div>
  </>;
  return href ? <a href={href} {...focusProps} style={{ display: "block", width: "100%", textDecoration: "none", color: "inherit" }}>{card}</a> : <div>{card}</div>;
}

const recommendationGridStyles = `
.bt-recommendation-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 24px;
  overflow-wrap: anywhere;
}
@media (max-width: 1024px) {
  .bt-recommendation-grid { grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 20px; }
}
@media (max-width: 640px) {
  .bt-recommendation-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px 12px; }
}
.pb-canvas-frame[data-device=desktop] .bt-recommendation-grid { grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 24px; }
.pb-canvas-frame[data-device=tablet] .bt-recommendation-grid { grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 20px; }
.pb-canvas-frame[data-device=mobile] .bt-recommendation-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px 12px; }
`;

export function RecommendationCards({ items, grid = false }: { items: ReadyToGoRecommendation[]; grid?: boolean }) {
  if (!items.length) return null;
  if (!grid) return <RecommendationCarousel items={items} />;
  return <>
    <style>{recommendationGridStyles}</style>
    <div className="bt-recommendation-grid" aria-label="Recommended products grid">
      {items.map((item) => <RecommendationCard key={item.id} item={item} />)}
    </div>
  </>;
}

// 轨道补回末张卡片的右内边距，使两张卡片之间只留一个间隔。
const mobileCarouselStyles = (scope: string) => `
${scope} .bt-recommendation-carousel { margin-inline: 0; }
${scope} .bt-recommendation-track { margin-right: -12px; }
${scope} .bt-recommendation-slide { flex-basis: 50%; padding-right: 12px; }
`;

const recommendationCarouselStyles = `
.bt-recommendation-carousel { position: relative; margin-inline: min(48px, 4%); }
.bt-recommendation-track { display: flex; flex-wrap: nowrap; }
.bt-recommendation-slide {
  flex: 0 0 286px;
  min-width: 0;
  padding-right: 24px;
  box-sizing: border-box;
  overflow-wrap: anywhere;
}
${mobileCanvas} .bt-recommendation-arrow { display: none !important; }
@media (max-width: 640px) { ${mobileCarouselStyles("")} }
${mobileCarouselStyles(mobileCanvas)}
`;

function RecommendationCarousel({ items }: { items: ReadyToGoRecommendation[] }) {
  // 保留 Ready-to-go 的轮播规则：每 3 秒前进一项，悬停暂停；拖动或点击不会永久关闭自动播放。
  // 插件实例在挂载期间保持稳定，避免商品或查询状态重渲染时重建计时器。
  const autoplay = useMemo(() => Autoplay({ delay: 3000, stopOnInteraction: false, stopOnMouseEnter: true }), []);
  const [emblaRef, emblaApi] = useEmblaCarousel({ loop: true, align: "start", slidesToScroll: 1 }, [autoplay]);
  const [canScrollPrev, setCanScrollPrev] = useState(false);
  const [canScrollNext, setCanScrollNext] = useState(false);
  const [hideButtons, setHideButtons] = useState(false);

  const onSelect = useCallback(() => {
    if (!emblaApi) return;
    setCanScrollPrev(emblaApi.canScrollPrev());
    setCanScrollNext(emblaApi.canScrollNext());
  }, [emblaApi]);

  useEffect(() => {
    if (!emblaApi) return;
    // 商品数量/容器尺寸可能触发重算，不能只在点击箭头时更新可滚动状态。
    // 首帧及 select/reInit 都向 Embla 取实际能力；商品不足以滚动时不显示无效箭头。
    const frame = window.requestAnimationFrame(onSelect);
    emblaApi.on("select", onSelect);
    emblaApi.on("reInit", onSelect);
    return () => {
      window.cancelAnimationFrame(frame);
      emblaApi.off("select", onSelect);
      emblaApi.off("reInit", onSelect);
    };
  }, [emblaApi, onSelect]);

  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    // 窄屏只隐藏两侧箭头，轮播拖动及自动播放仍保留；窗口跨过断点时同步更新。
    const media = window.matchMedia("(max-width: 768px)");
    const update = () => setHideButtons(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);

  const arrow = (points: string) => (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <polyline points={points} />
    </svg>
  );
  const buttonStyle: CSSProperties = {
    position: "absolute",
    top: 115,
    zIndex: 2,
    width: 32,
    height: 32,
    borderRadius: 99,
    border: 0,
    background: "#fff",
    boxShadow: "0 0 0.5px rgba(0, 0, 0, 0.12)",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    cursor: "pointer",
    color: "#333",
    padding: 0
  };

  return <div className="bt-recommendation-carousel" aria-label="Recommended products carousel">
    <style>{recommendationCarouselStyles}</style>
    {!hideButtons && canScrollPrev ? <button className="bt-recommendation-arrow" type="button" aria-label="Previous" onClick={() => emblaApi?.scrollPrev()} style={{ ...buttonStyle, left: -40 }}>{arrow("15 18 9 12 15 6")}</button> : null}
    <div ref={emblaRef} style={{ overflow: "hidden" }}>
      <div className="bt-recommendation-track">
        {items.map((item) => <div key={item.id} className="bt-recommendation-slide">
          <RecommendationCard item={item} />
        </div>)}
      </div>
    </div>
    {!hideButtons && canScrollNext ? <button className="bt-recommendation-arrow" type="button" aria-label="Next" onClick={() => emblaApi?.scrollNext()} style={{ ...buttonStyle, right: -40 }}>{arrow("9 18 15 12 9 6")}</button> : null}
  </div>;
}

/**
 * Matches the BestTrack host: the slot is 16:9 and at most 500px wide.
 * The image stays out of flow and stretches to fill the box (`object-fit: fill`).
 */
const trackingPageAdSlotStyle: CSSProperties = {
  position: "relative",
  display: "block",
  width: "100%",
  maxWidth: 500,
  aspectRatio: "16 / 9",
  borderRadius: "var(--pb-image-radius, 8px)",
  overflow: "hidden",
  textDecoration: "none"
};
const trackingPageAdImageStyle: CSSProperties = {
  position: "absolute",
  inset: 0,
  display: "block",
  width: "100%",
  height: "100%",
  objectFit: "fill",
  objectPosition: "center"
};

export function TrackingPageAdSlot({ ad, disableLink = false }: { ad?: TrackingPageAd; disableLink?: boolean }) {
  const [failedUrl, setFailedUrl] = useState<string>();
  const imageUrl = safeImageUrl(ad?.imageUrl);
  if (!imageUrl || failedUrl === imageUrl) return null;

  const content = (
    <img src={imageUrl} alt={ad?.alt ?? "Promotion"} loading="lazy" onError={() => setFailedUrl(imageUrl)} style={trackingPageAdImageStyle} />
  );

  const href = safeHref(ad?.href);
  if (!href || disableLink) return <div data-tracking-page-ad style={trackingPageAdSlotStyle}>{content}</div>;
  return <a data-tracking-page-ad href={href} target="_blank" rel="noopener noreferrer" style={trackingPageAdSlotStyle}>{content}</a>;
}

/** Original Track Page `bst-edd-card`. Width matches the progress icons, from the outer edge of the first step to the outer edge of the last. */
export function EstimatedDeliveryCard({ dateText, steps = 5 }: { dateText: string; steps?: number }) {
  const copy = useTrackingCopy();
  const trackInset = `max(0px, calc(var(--bt-track-inset, 50% / ${Math.max(steps, 1)}) - var(--bt-progress-icon, 44px) / 2))`;
  return <div aria-label={copy.estDelivery} className="bt-edd-card" data-steps={steps} style={{ margin: `16px ${trackInset} 0`, width: "auto", boxSizing: "border-box", border: "1px solid transparent", borderRadius: 10, backgroundColor: "#eaf4ff", padding: "20px 22px 18px", textAlign: "left" }}>
    <p style={{ margin: 0, color: "#202124", fontSize: 13, fontWeight: 700, lineHeight: 1.3 }}>{copy.estDelivery}</p>
    <p style={{ margin: "6px 0 0", color: "#202124", fontSize: 22, fontWeight: 700, lineHeight: 1.15, letterSpacing: 0, overflowWrap: "anywhere", wordBreak: "break-word" }}>{dateText}</p>
    <p style={{ margin: "6px 0 0", color: "#5f6368", fontSize: 13, fontWeight: 400, lineHeight: 1.35 }}>{copy.estDeliveryHint}</p>
  </div>;
}

/** 沿用原 Track Page 的 `.bst-order-badges` / `.bst-order-badge` 外观。 */
const orderBadgeRowStyle: CSSProperties = {
  display: "flex",
  flexWrap: "wrap",
  alignItems: "center",
  justifyContent: "center",
  gap: 12,
  margin: "0 auto"
};
const orderBadgeStyle = (active: boolean): CSSProperties => ({
  appearance: "none",
  height: 36,
  minWidth: 128,
  borderRadius: 8,
  border: `1px solid ${active ? "var(--bt-module-text-color, #c01400)" : "#cbd5e1"}`,
  padding: "0 16px",
  font: "inherit",
  fontSize: 14,
  fontWeight: 600,
  color: `var(--bt-module-text-color, ${active ? "#c01400" : "#64748b"})`,
  background: "transparent",
  cursor: "pointer"
});

/**
 * 两层选择共用的纯展示按钮组：只报告点击索引，不发请求，也不持有选中状态。
 * 调用方分别传入历史恢复或包裹切换回调；三条上限属于历史层，不能在这里截断包裹列表。
 */
export function TrackPageOrderBadges({
  values,
  selectedIndex,
  onSelect,
  style
}: {
  values: string[];
  selectedIndex: number;
  onSelect: (index: number) => void;
  style?: CSSProperties;
}) {
  if (values.length === 0) return null;
  return <div style={{ ...orderBadgeRowStyle, ...style }}>
    {values.map((value, index) => {
      const active = selectedIndex === index;
      return <button
        key={`${value}-${index}`}
        type="button"
        aria-pressed={active}
        onClick={() => onSelect(index)}
        style={orderBadgeStyle(active)}
      >{value}</button>;
    })}
  </div>;
}

/** 第一层只有一个查询标识时显示文本；mode 用于区分订单号/运单号文案，不控制包裹拆分。 */
export function TrackPageQueryNumber({ mode, value }: { mode: "tracking" | "order"; value: string }) {
  const copy = useTrackingCopy();
  return <p style={{ margin: 0, fontSize: 20, fontWeight: 400, lineHeight: 1.4, color: "var(--bt-module-text-color, #000)", overflowWrap: "anywhere" }}>
    {mode === "order" ? copy.orderLabel : copy.trackingLabel}: {value}
  </p>;
}

export function SectionShell({ title, children, bordered = true, resultAnchor = false }: { title: string; children: ReactNode; bordered?: boolean; resultAnchor?: boolean }) {
  return <section aria-label={title} data-tracking-result={resultAnchor ? "" : undefined} style={{ ...pageFont, background: "var(--pb-color-background, #fff)", color: "var(--bt-module-text-color, var(--pb-color-text, #0f172a))", borderBottom: bordered ? "1px solid #f1f5f9" : "0" }}>{children}</section>;
}

export function IdleMessage({ children }: { children: ReactNode }) {
  return <p style={{ margin: 0, textAlign: "center", color: "var(--bt-module-text-color, var(--pb-color-muted, #64748b))" }}>{children}</p>;
}

export function SkeletonRow() {
  return <div className="bt-progress" aria-hidden="true" style={{ position: "relative", display: "grid", gridTemplateColumns: "repeat(5, minmax(0, 1fr))", columnGap: 4, width: "100%", maxWidth: 1200, margin: "32px auto 0" }}>
    <style>{trackingProgressStyles}</style>
    <span className="bt-progress__line" style={{ position: "absolute", left: "10%", right: "10%", height: 6, borderRadius: 999, background: "#e2e8f0" }} />
    {Array.from({ length: 5 }, (_, index) => <span key={index} className="bt-progress__icon" style={{ display: "block", justifySelf: "center", borderRadius: 9999, background: "#e2e8f0" }} />)}
  </div>;
}
