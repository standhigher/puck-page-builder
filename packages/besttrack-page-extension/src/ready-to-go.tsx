import { mobileCanvas, mobileStyles } from "./mobile-styles";
import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { type BlockEditorProps, type FieldProps } from "@standhigher/puck-page-builder/runtime";
import { scrollToTrackingResult } from "./shopify/track-query";
import { useTrackingRuntime as useReadyToGoRuntime, type TrackingRecentQuery as ReadyToGoRecentQuery } from "./tracking-runtime";
import { useTrackingQueryForm } from "./tracking-query-form";
import { configuredRecommendations, recommendationItems, previewTrackingPageResult as previewReadyToGoTracking, trackingEvents as eventsFrom, trackingSteps, trackingSelection, trackingBlockState } from "./tracking-block-model";
import { progressIdentityGap, shouldStackProgressIdentity } from "./ready-to-go-layout";
// 保留原来的公开名称，实际与 Branded、Sales 指向同一个 Provider 和 Context。
// 宿主只需在页面外包一份 Provider，查询、进度、配送和推荐区块即可订阅同一组状态。
export { TrackingRuntimeProvider as ReadyToGoRuntimeProvider } from "./tracking-runtime";
export type { TrackingRuntimeProviderProps as ReadyToGoRuntimeProviderProps, TrackingRuntimeState as ReadyToGoRuntimeState, TrackingRecentQuery as ReadyToGoRecentQuery } from "./tracking-runtime";
import {
  contentWidth,
  PackageContents,
  pageFont,
  EstimatedDeliveryCard,
  RecommendationCards,
  SectionShell,
  ShippingTimeline,
  text,
  TrackPageOrderBadges,
  TrackPageQueryNumber,
  TrackingPageAdSlot,
  TrackingProgress
} from "./track-page-display";
import { TranslateUpdatesMenu } from "./i18n/translate-updates";
import { localizeKnownLabel, localizedConfiguredText, useTrackingCopy } from "./i18n/storefront-copy";
import { TrackingNotFound } from "./tracking-not-found";
import { TrackingLoading } from "./tracking-loading";
import { READY_TO_GO_DEFAULT_SHADOW_STRENGTH, readyToGoShadowStrength, readyToGoQueryShadow, READY_TO_GO_BUTTON_RADIUS_MAX, READY_TO_GO_INPUT_RADIUS_MAX, READY_TO_GO_DEFAULT_BUTTON_RADIUS, READY_TO_GO_DEFAULT_INPUT_RADIUS, READY_TO_GO_DEFAULT_MODULE_RADIUS, READY_TO_GO_MODULE_STYLE_LIMIT, readyToGoModuleStyle, readyToGoPixelValue, readyToGoPixelValueError, readyToGoRadiusPercent, readyToGoRadiusValue } from "./ready-to-go-module-style";
import type {
  TrackingPageOrderItem,
  TrackingPageQueryResult,
  TrackingPageRecommendation,
  TrackingPageShipment,
  TrackingPageTrackingEvent,
  TrackingPageTrackingStep
} from "./tracking-page-runtime";

/** 保留 Ready-to-go 的类型别名，避免业务逻辑抽到共用层后破坏已有宿主的导入。 */
export type ReadyToGoOrderItem = TrackingPageOrderItem;
export type ReadyToGoRecommendation = TrackingPageRecommendation;
export type ReadyToGoTrackingStep = TrackingPageTrackingStep;
export type ReadyToGoTrackingEvent = TrackingPageTrackingEvent;
export type ReadyToGoShipment = TrackingPageShipment;
export type ReadyToGoTrackingResult = TrackingPageQueryResult;
function SplitWatermarkLink({ children }: { children: ReactNode }) {
  return <a href="https://apps.shopify.com/besttrack" target="_blank" rel="noopener noreferrer" style={{ color: "inherit", textDecoration: "none" }}>{children}</a>;
}
function QueryWatermark({ editor, spread }: { editor: boolean; spread: boolean }) {
  const { storefront, watermark } = useReadyToGoRuntime();
  if (!editor && !watermark?.visible) return null;
  const label = (!editor && watermark?.label) || "Powered by BestTrack";
  return <small className="bt-query-watermark">
    {spread && storefront && !editor ? <SplitWatermarkLink>{label}</SplitWatermarkLink> : label}
  </small>;
}

const heroStyle: CSSProperties = {
  ...pageFont,
  position: "relative",
  display: "grid",
  placeItems: "center",
  overflow: "hidden",
  backgroundColor: "#fff",
  paddingTop: 48,
  paddingInline: "clamp(16px, 4%, 24px)",
  paddingBottom: 48,
  boxSizing: "border-box"
};
const editorHeroStyle: CSSProperties = {
  ...pageFont,
  position: "relative",
  display: "grid",
  placeItems: "center",
  backgroundColor: "#fff",
  padding: "48px clamp(16px, 4%, 24px)",
  boxSizing: "border-box"
};
const formCardStyle: CSSProperties = {
  display: "flex",
  flexDirection: "column",
  width: "min(560px, 100%)",
  maxWidth: 560,
  borderRadius: 16,
  background: "var(--pb-color-surface, #fff)",
  color: "var(--pb-color-text, #0f172a)",
  padding: "28px clamp(20px, 7%, 40px) clamp(32px, 7%, 40px)",
  boxSizing: "border-box"
};
const editorFormCardStyle: CSSProperties = { ...formCardStyle, minHeight: 0 };
const hiddenLabelStyle: CSSProperties = { position: "absolute", width: 1, height: 1, overflow: "hidden", clipPath: "inset(50%)" };
const queryStyles = `.bt-query-card input:not([data-ready-to-go-editor-field]):focus { outline: 2px solid #000; outline-offset: -2px; }
.bt-query-watermark { display: block; box-sizing: border-box; width: 100%; margin: 0; padding: 4px 4px 4.8px 0; text-align: right; font: 400 12px/17px Helvetica, Arial, sans-serif; letter-spacing: .6px; color: #777; }
.bt-query-card > .bt-query-watermark { margin-bottom: -32px; padding: 8px 0 7px; overflow-wrap: anywhere; }
`;
const splitQueryStyles = `
.pb-web-renderer > [data-block-id]:has(.bt-query-split-hero) { margin-inline: calc(0px - var(--pb-page-gutter, 0px)); }
.pb-web-renderer > [data-block-id]:first-child:has(.bt-query-split-hero) { margin-top: calc(0px - var(--pb-page-padding, 0px)); }
.bt-query-split-hero { container: bt-split / inline-size; padding-bottom: 32px; background: #fafaf9; }
.bt-query-split-wrap { width: min(1200px, 100% - 32px); padding-top: 26.8px; min-width: 0; font: 400 16px/1.8 Helvetica, Arial, sans-serif; letter-spacing: .6px; color: var(--bt-module-text-color, rgb(0 0 0 / 75%)); }
.bt-query-split-title { margin: 0 0 26.8px; font: 700 30px/36px Helvetica, Arial, sans-serif; letter-spacing: inherit; color: var(--bt-module-text-color, #000); text-align: left; overflow-wrap: anywhere; }
.bt-query-split-card { padding: 30px 20px; border: 1px solid #e6e6e6; }
.bt-query-split { display: grid; grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr); align-items: start; width: 100%; }
.bt-query-split__pane { min-width: 0; padding: 20px; container-type: inline-size; }
.bt-query-split__form { display: flex; flex-direction: column; gap: 24px; max-width: 264px; margin: 0 auto; align-items: flex-start; }
.bt-query-split__form > [role="alert"] { align-self: center; width: 100%; width: 100cqi; overflow-wrap: anywhere; }
.bt-query-split__field { display: flex; flex-direction: column; width: 100%; min-width: 0; }
.bt-query-split__label { margin: 0; font: inherit; color: inherit; overflow-wrap: anywhere; }
.bt-query-split-wrap input[data-ready-to-go-editor-field] { padding: 0 !important; min-width: 0 !important; vertical-align: top; }
.bt-query-split__submit { width: fit-content; min-width: min(122px, 100%); max-width: 100%; padding: 0 30px; box-sizing: border-box; overflow-wrap: anywhere; }
.bt-query-split__submit input { field-sizing: content; width: auto !important; max-width: 100%; }
.bt-query-split__divider { display: flex; flex-direction: column; align-items: center; padding: 20px 12px 0; }
.bt-query-split__divider::before, .bt-query-split__divider::after { content: ""; height: 45px; border-left: 1px dashed #d1d1d1; }
.bt-query-split__divider span { padding: 6px 0; text-transform: capitalize; }
.bt-query-split-tabs { display: none; }
@container bt-split (max-width: 749px) {
  .bt-query-split-wrap { padding-top: 20.1px; font-size: 15px; }
  .bt-query-split-title { margin-bottom: 20.1px; }
}
@container bt-split (max-width: 632px) {
  .bt-query-split-title { text-align: center; }
  .bt-query-split-card { padding: 0; border: 0; }
  .bt-query-split-tabs { display: flex; }
  .bt-query-split-tabs button { flex: 1; min-width: 0; background: transparent; color: inherit; font: inherit; letter-spacing: inherit; border: 0; border-bottom: 3px solid transparent; padding: 15.5px 0; cursor: pointer; overflow-wrap: anywhere; }
  .bt-query-split-tabs button[aria-pressed=true] { border-color: currentColor; }
  .bt-query-split { display: block; border-top: 1px solid #e6e6e6; padding-top: 20px; }
  .bt-query-split__pane { padding: 0; }
  .bt-query-split__label { display: none; }
  .bt-query-split__divider, .bt-query-split__pane[data-active=false] { display: none; }
  .bt-query-split__form { max-width: none; }
  .bt-query-split__submit { width: 100%; }
}
`;
function isSpreadQueryLayout(props: Record<string, unknown>) {
  return text(props, "queryLayout") === "spread";
}
function queryFormCardStyle(props: Record<string, unknown>, editor = false): CSSProperties {
  const base = editor ? editorFormCardStyle : formCardStyle;
  return isSpreadQueryLayout(props) ? { display: "flex", flexDirection: "column", width: "100%", boxSizing: "border-box", background: "transparent" } : base;
}
function splitQueryHeading(props: Record<string, unknown>) {
  const stored = text(props, "heading");
  return !stored.trim() || stored === "Track your order" ? "Track Your Order" : stored;
}
const tabStyle = (active: boolean): CSSProperties => ({
  appearance: "none",
  flex: 1,
  minWidth: 0,
  minHeight: 53,
  margin: 0,
  padding: "12px 6px",
  font: "inherit",
  fontSize: 15,
  lineHeight: "21px",
  fontWeight: active ? 500 : 400,
  background: "none",
  border: 0,
  borderBottom: active ? "2px solid #0f172a" : "2px solid transparent",
  borderRadius: 0,
  color: active ? "#0f172a" : "#94a3b8",
  cursor: "pointer",
  textAlign: "center",
  overflowWrap: "anywhere"
});
const inputStyle: CSSProperties = {
  width: "100%",
  height: READY_TO_GO_INPUT_RADIUS_MAX * 2,
  borderRadius: "var(--pb-radius, 8px)",
  border: "1px solid #111",
  background: "#fff",
  padding: 12,
  font: "inherit",
  fontSize: 14,
  lineHeight: "20px",
  color: "#334155",
  boxSizing: "border-box"
};
const hexColor = /^#(?:[\da-f]{3}|[\da-f]{4}|[\da-f]{6}|[\da-f]{8})$/i;
const defaultSubmitButtonColor = "var(--pb-color-primary, #111)";

function queryInputStyle(props: Record<string, unknown>): CSSProperties {
  return { ...inputStyle, borderRadius: readyToGoRadiusValue(props.inputRadius, READY_TO_GO_INPUT_RADIUS_MAX) || (isSpreadQueryLayout(props) ? "0px" : readyToGoRadiusValue(READY_TO_GO_DEFAULT_INPUT_RADIUS, READY_TO_GO_INPUT_RADIUS_MAX)) };
}

function splitQueryInputStyle(props: Record<string, unknown>): CSSProperties {
  return { ...queryInputStyle(props), height: 45, padding: "8px 15px", border: "1px solid currentColor", fontFamily: "Arial, sans-serif", fontSize: 16, lineHeight: "24px", letterSpacing: ".4px", background: "transparent", color: "var(--bt-module-text-color, #000)" };
}

function submitButtonBackground(props: Record<string, unknown>, loading = false) {
  if (loading) return "#475569";
  const value = text(props, "submitButtonColor");
  return hexColor.test(value) ? value : defaultSubmitButtonColor;
}

function submitButtonStyle(props: Record<string, unknown>, loading = false): CSSProperties {
  return {
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    textAlign: "center",
    width: "100%",
    minHeight: READY_TO_GO_BUTTON_RADIUS_MAX * 2,
    marginTop: 8,
    borderRadius: readyToGoRadiusValue(props.buttonRadius, READY_TO_GO_BUTTON_RADIUS_MAX) || (isSpreadQueryLayout(props) ? "0px" : readyToGoRadiusValue(READY_TO_GO_DEFAULT_BUTTON_RADIUS, READY_TO_GO_BUTTON_RADIUS_MAX)),
    background: submitButtonBackground(props, loading),
    color: "#fff",
    fontSize: 15,
    fontWeight: 600
  };
}

export function ReadyToGoTextField({ value, onChange }: FieldProps) {
  return <input aria-label="Ready-to-go text" value={typeof value === "string" ? value : ""} onChange={(event) => onChange(event.target.value)} />;
}

/** Boolean inspector field for optional delivery presentation settings. */
export function ReadyToGoToggleField({ value, defaultValue, onChange, label, disabled }: FieldProps) {
  const checked = value === undefined ? defaultValue !== false : value !== false;
  return <button type="button" role="switch" aria-label={label} aria-checked={checked} disabled={disabled} onClick={() => onChange(!checked)} style={{ display: "inline-flex", alignItems: "center", justifySelf: "end", width: 32, height: 16, padding: 0, border: 0, background: "transparent", cursor: disabled ? "default" : "pointer", opacity: disabled ? 0.5 : 1 }}>
    <span aria-hidden="true" style={{ display: "block", width: 32, height: 16, borderRadius: 8, background: checked ? "var(--p-color-bg-fill-brand, #303030)" : "var(--p-color-bg-fill-disabled, #b5b5b5)" }}>
      <span style={{ display: "block", width: 12, height: 12, margin: 2, borderRadius: "50%", background: "var(--p-color-bg-surface, #fff)", transform: checked ? "translateX(16px)" : undefined }} />
    </span>
  </button>;
}

/**
 * Empty legacy values display the block default without changing the document.
 * Reset writes that default; fields without an explicit default still inherit the template.
 */
export function ReadyToGoPixelField(props: FieldProps) {
  const defaultValue = props.blockProps?.queryLayout === "spread" ? "0px" : props.defaultValue;
  return <ReadyToGoRangeField {...props} defaultValue={defaultValue} unit="px" />;
}

export function ReadyToGoInputRadiusField(props: FieldProps) {
  return <ReadyToGoRadiusField {...props} maxRadius={READY_TO_GO_INPUT_RADIUS_MAX} />;
}

export function ReadyToGoButtonRadiusField(props: FieldProps) {
  return <ReadyToGoRadiusField {...props} maxRadius={READY_TO_GO_BUTTON_RADIUS_MAX} />;
}

function ReadyToGoRadiusField(props: FieldProps & { maxRadius: number }) {
  const defaultValue = props.blockProps?.queryLayout === "spread" ? "0%" : props.defaultValue;
  const fallback = readyToGoRadiusPercent(defaultValue, props.maxRadius);
  const percent = readyToGoRadiusPercent(props.value, props.maxRadius) ?? fallback;
  const displayValue = (amount: number | undefined) => amount === undefined ? "" : String(Number(amount.toFixed(2)));
  return <ReadyToGoRangeField {...props} unit="%"
    value={displayValue(percent)} defaultValue={displayValue(fallback)}
    onChange={(value) => props.onChange(`${value}%`)}
    onReset={() => props.onChange(defaultValue ?? "0%")}
  />;
}

export function ReadyToGoShadowStrengthField(props: FieldProps) {
  const value = String(readyToGoShadowStrength({ ...props.blockProps, shadowStrength: props.value }));
  return <ReadyToGoRangeField {...props} value={value} defaultValue={READY_TO_GO_DEFAULT_SHADOW_STRENGTH} unit="%" />;
}

function ReadyToGoRangeField({ value, defaultValue, onChange, label, disabled, resetLabel = "Reset to default", unit, step = 1, onReset }: FieldProps & { unit: "px" | "%"; step?: number; onReset?: () => void }) {
  const stringValue = typeof value === "string" ? value.trim() : "";
  const amount = stringValue && !readyToGoPixelValueError(stringValue) ? Number.parseFloat(stringValue) : undefined;
  const fallback = unit === "px" ? readyToGoPixelValue(defaultValue) : String(defaultValue);
  const defaultAmount = fallback ? Number.parseFloat(fallback) : undefined;
  const effectiveAmount = amount ?? defaultAmount;
  const rangeAmount = effectiveAmount === undefined || unit === "px" ? effectiveAmount : Math.round(effectiveAmount);
  const display = rangeAmount === undefined ? "—" : `${rangeAmount}${unit}`;
  const progress = (rangeAmount ?? 0) * 100 / READY_TO_GO_MODULE_STYLE_LIMIT;
  return <div style={{ display: "grid", gap: 6 }}>
    <div style={{ display: "flex", alignItems: "center", gap: 8, minHeight: 24 }}>
      <span style={{ flex: 1, minWidth: 0, color: "#616161", fontSize: 12, fontWeight: 450 }}>{label}</span>
      <span style={{ color: "#616161", fontSize: 12, fontVariantNumeric: "tabular-nums" }}>{display}</span>
      {stringValue && amount !== defaultAmount && !disabled ? <button type="button" className="pb-inspector-field__reset" aria-label={resetLabel} title={resetLabel} onClick={onReset ?? (() => onChange(fallback))}>
        <svg viewBox="0 0 16 16" width={14} height={14} fill="none" stroke="currentColor" strokeWidth={1.4} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M13 8a5 5 0 1 1-1.4-3.45" />
          <path d="M12.2 2.4v2.7h-2.7" />
        </svg>
      </button> : null}
    </div>
    <input
      type="range"
      aria-label={label}
      aria-valuetext={display}
      min={0}
      max={READY_TO_GO_MODULE_STYLE_LIMIT}
      step={step}
      value={rangeAmount ?? 0}
      style={{ "--pb-range-progress": `${progress}%` } as CSSProperties}
      disabled={disabled}
      onChange={(event) => onChange(event.currentTarget.value)}
    />
  </div>;
}

/** Applies the saved module background, radius and spacing around one block in the canvas and on the storefront. */
function ModuleFrame({ style, children }: { style?: CSSProperties; children: ReactNode }) {
  return style ? <div data-module-style="" style={style}>{children}</div> : <>{children}</>;
}

// 区块分隔线只在没有模块样式时保留，商家自定义背景时不再出现浅色底边。
const sectionDivider = (style?: CSSProperties) => style ? undefined : "1px solid #f1f5f9";

type ReadyToGoEditorProps = BlockEditorProps<Record<string, unknown>>;

/** 兼容旧文档字段名，但只作为提示文案使用；旧模板演示号继续隐藏。 */
const LEGACY_READY_TO_GO_DEMO_TRACKING_NUMBER = "BT-2048-DEMO";

function readyToGoTrackingPlaceholder(source: Record<string, unknown>) {
  const value = text(source, "defaultTrackingNumber", "Tracking Number");
  return value === LEGACY_READY_TO_GO_DEMO_TRACKING_NUMBER ? "Tracking Number" : value;
}

function InlineText({ block, name, fallback }: { block: ReadyToGoEditorProps; name: string; fallback: string }) {
  const value = text(block, name, fallback);
  if (!block.selected) return <span data-ready-to-go-editor-field={name}>{value}</span>;
  return <input
    aria-label={"Canvas " + name}
    data-ready-to-go-editor-field={name}
    value={value}
    onMouseDown={(event) => event.stopPropagation()}
    onClick={(event) => event.stopPropagation()}
    onChange={(event) => block.onPropsChange({ [name]: event.currentTarget.value })}
    style={{ display: "inline-block", width: "100%", minWidth: "5ch", boxSizing: "border-box", /* border: "1px dashed currentColor", */ border: "none", borderRadius: 3, padding: "2px 5px", background: "transparent", color: "inherit", font: "inherit", fontWeight: "inherit", lineHeight: "inherit", letterSpacing: "inherit", textAlign: "inherit" }}
  />;
}

function CanvasPlaceholderInput({ block, name, value, label, extraStyle }: { block: ReadyToGoEditorProps; name: string; value: string; label: string; extraStyle?: CSSProperties }) {
  const inputRef = useRef<HTMLInputElement>(null);
  // 默认值在读取缺省字段时提供；显式清空后，选中、失焦和切换 Tab 都保留空白。
  useEffect(() => {
    const input = inputRef.current;
    if (block.selected && input && input.ownerDocument.activeElement === input) input.select();
  }, [block.selected]);
  return <input
    ref={inputRef}
    aria-label={label}
    readOnly={!block.selected}
    value={block.selected ? value : ""}
    placeholder={block.selected ? "" : value}
    onFocus={(event) => { if (block.selected) event.currentTarget.select(); }}
    onMouseDown={(event) => block.selected && event.stopPropagation()}
    onClick={(event) => block.selected && event.stopPropagation()}
    onChange={(event) => block.onPropsChange({ [name]: event.currentTarget.value })}
    style={{ ...queryInputStyle(block), color: "#64748b", ...extraStyle }}
  />;
}

const progressIdentityStackRules = `
  .bt-progress-identity {
    display: flex;
    flex-direction: column;
    flex-wrap: nowrap;
    align-items: center;
    gap: 8px;
  }
  .bt-progress-identity__menu { order: -1; margin-right: 0; }
  .bt-progress-identity__label,
  .bt-progress-identity__label * { white-space: normal; overflow-wrap: anywhere; }
`;

const resultContentStyle = {
  ...contentWidth,
  width: "min(1232px, 100%)",
  padding: "48px 16px"
} satisfies CSSProperties;

const progressContentStyle = {
  ...resultContentStyle,
  textAlign: "center",
  padding: `var(--bt-progress-padding, ${resultContentStyle.padding})`
} satisfies CSSProperties;

const progressIdentityStyles = `
.pb-web-renderer > [data-block-id]:has(.bt-progress-result) {
  margin-inline: calc(0px - var(--pb-page-gutter, 0px));
}
@media (min-width: 641px) {
  .bt-delivery-columns:where(:not(${mobileCanvas} *)) > :nth-child(2) { width: 100%; max-width: 500px; justify-self: end; }
  .pb-web-renderer:where(:not(${mobileCanvas} *)) > [data-block-id]:has(.bt-delivery-columns) {
    margin-inline: calc(0px - var(--pb-page-gutter, 0px));
  }
}
.bt-progress-result { container-type: inline-size; width: 100%; }
.bt-progress-identity {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
  align-items: center;
  column-gap: ${progressIdentityGap}px;
  width: 100%;
  min-width: 0;
  --bt-translate-menu-inset: 0px;
}
.bt-progress-identity__label { grid-column: 2; min-width: 0; text-align: center; }
.bt-progress-identity__menu { grid-column: 3; justify-self: end; margin-right: var(--bt-translate-menu-inset); }
.bt-progress-identity--stack {
  display: flex;
  flex-direction: column;
  flex-wrap: nowrap;
  align-items: center;
  gap: 8px;
}
.bt-progress-identity--stack .bt-progress-identity__menu { order: -1; margin-right: 0; }
.bt-progress-identity--stack .bt-progress-identity__label,
.bt-progress-identity--stack .bt-progress-identity__label * { white-space: normal; overflow-wrap: anywhere; }
${mobileStyles(640, `
  .bt-progress-content { --bt-progress-padding: 20px; }
  ${progressIdentityStackRules}
`)}
@container (max-width: 640px) { ${progressIdentityStackRules} }
`;

function lastProgressLabelInset(identity: HTMLElement) {
  const labels = identity.closest(".bt-progress-result")?.querySelectorAll<HTMLElement>(".bt-progress__label");
  const last = labels?.[labels.length - 1];
  if (!last) return 0;
  return Math.max(0, identity.getBoundingClientRect().right - last.getBoundingClientRect().right);
}

function nowrapScrollWidth(el: HTMLElement) {
  const previous = el.style.whiteSpace;
  el.style.whiteSpace = "nowrap";
  const width = el.scrollWidth;
  el.style.whiteSpace = previous;
  return width;
}

/**
 * 结果区有两个独立的选择层级：第一层是最近最多三条成功查询，点击恢复缓存；
 * 第二层是当前查询结果中的包裹，点击只切换该结果内的包裹，不占用历史查询名额。
 * 第二层仅按 shipments 数量判断，订单号和运单号查询只要返回多个包裹都可以切换。
 * 此组件只渲染入口；缓存恢复、选中索引及配送字段联动均由传入的 Runtime 回调完成。
 */
function ProgressResult({
  result,
  showEstimatedDelivery = true,
  color,
  textColor,
  recentQueries = [],
  selectedRecentIndex = 0,
  onSelectRecent,
  selectedShipmentIndex = 0,
  onSelectShipment
}: {
  result: ReadyToGoTrackingResult;
  showEstimatedDelivery?: boolean;
  color?: string;
  textColor?: string;
  recentQueries?: ReadyToGoRecentQuery[];
  selectedRecentIndex?: number;
  onSelectRecent?: (index: number) => void;
  selectedShipmentIndex?: number;
  onSelectShipment?: (index: number) => void;
}) {
  // 接口有进度节点就完整使用，只有缺失/空数组才由共用模型按状态生成默认节点。
  const copy = useTrackingCopy();
  const steps = trackingSteps(result);
  const { identity, shipmentValues } = trackingSelection(result, recentQueries);
  const identityRef = useRef<HTMLDivElement>(null);
  const [stackIdentity, setStackIdentity] = useState(false);
  // 桌面：运单号整卡居中，语言入口与最后一档进度文案右对齐。单号或语言文案过长、左右留白不够时，换成和移动端一样的上下布局。
  useLayoutEffect(() => {
    const root = identityRef.current;
    if (!root || typeof ResizeObserver === "undefined") return;
    const label = root.querySelector<HTMLElement>(".bt-progress-identity__label");
    const menu = root.querySelector<HTMLElement>(".bt-progress-identity__menu");
    if (!label || !menu) return;
    const update = () => {
      const inset = lastProgressLabelInset(root);
      const stacked = shouldStackProgressIdentity(nowrapScrollWidth(label), nowrapScrollWidth(menu), root.clientWidth, progressIdentityGap, inset);
      setStackIdentity(stacked);
      const nextInset = stacked ? "0px" : `${Math.round(inset)}px`;
      if (root.style.getPropertyValue("--bt-translate-menu-inset") !== nextInset) {
        root.style.setProperty("--bt-translate-menu-inset", nextInset);
      }
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(root);
    observer.observe(label);
    observer.observe(menu);
    root.closest(".bt-progress-result")?.querySelectorAll(".bt-progress__label").forEach((stepLabel) => observer.observe(stepLabel));
    return () => observer.disconnect();
  }, [copy.delivered, copy.translateUpdates, identity.mode, identity.values, result.progress, result.status]);
  const identityLabel = identity.values.length > 1 && onSelectRecent
    ? <TrackPageOrderBadges values={identity.values.slice(0, 3)} selectedIndex={selectedRecentIndex} onSelect={onSelectRecent} />
    : identity.values[0]
      ? <TrackPageQueryNumber mode={identity.mode} value={identity.values[0]} />
      : <span />;
  return <div className="bt-progress-result">
    <style>{progressIdentityStyles}</style>
    <div ref={identityRef} className={stackIdentity ? "bt-progress-identity bt-progress-identity--stack" : "bt-progress-identity"}>
      <div className="bt-progress-identity__label">{identityLabel}</div>
      <div className="bt-progress-identity__menu"><TranslateUpdatesMenu /></div>
    </div>
    {shipmentValues.length > 1 && onSelectShipment
      ? <TrackPageOrderBadges values={shipmentValues} selectedIndex={selectedShipmentIndex} onSelect={onSelectShipment} style={{ marginTop: 8 }} />
      : null}
    <h2 style={{ margin: "clamp(24px, 8%, 48px) 0 0", fontSize: 32, lineHeight: 1.25, fontWeight: 700, color: "var(--bt-module-text-color, #303030)", overflowWrap: "anywhere" }}>{localizeKnownLabel(result.status, copy)}</h2>
    <div className="bt-progress-band">
      {showEstimatedDelivery && result.estimatedDelivery ? <EstimatedDeliveryCard dateText={result.estimatedDelivery} steps={steps.length} /> : null}
      <TrackingProgress key={`${result.trackingNumber}:${selectedShipmentIndex}`} steps={steps} color={color} textColor={textColor} />
    </div>
  </div>;
}

// eventsFrom 是公共 trackingEvents 的本地别名：优先完整事件列表，其次取 latestEvent 摘要。
// 本组件只保留左右栏外观；不自行截断事件，也不按模板生成另一份物流数据。
function ShippingDetailsHeading({ heading }: { heading: ReactNode }) {
  return <h3 style={{ margin: 0, fontSize: 20, lineHeight: 1.2, fontWeight: 700, color: "var(--bt-module-text-color, inherit)" }}>{heading}</h3>;
}

function LocalizedInlineText({ block, name, englishDefault }: { block: ReadyToGoEditorProps; name: string; englishDefault: string }) {
  const runtime = useReadyToGoRuntime();
  const copy = useTrackingCopy();
  const stored = text(block, name, englishDefault);
  const localized = localizedConfiguredText(stored, englishDefault, copy);
  const usesDefault = !stored.trim() || stored === englishDefault;
  // 非英文预览默认标题时不把译本写进文档；商家改过的标题仍可在画布编辑。
  if (block.selected && (!usesDefault || runtime.locale === "EN")) {
    return <InlineText block={block} name={name} fallback={englishDefault} />;
  }
  return <span data-ready-to-go-editor-field={name}>{localized}</span>;
}

const deliveryColumnsStyle: CSSProperties = {
  ...resultContentStyle,
  paddingTop: 18,
  display: "grid",
  gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 280px), 1fr))",
  gap: 40,
  justifyContent: "center",
  alignItems: "start"
};

function DeliveryResult({ heading, contentsHeading, carrierHeading, showCarrier = true, result, editing }: { heading: ReactNode; contentsHeading: ReactNode; carrierHeading: ReactNode; showCarrier?: boolean; result: ReadyToGoTrackingResult; editing?: boolean }) {
  const copy = useTrackingCopy();
  return <div className="bt-delivery-columns" style={deliveryColumnsStyle}>
    <div>
      <ShippingDetailsHeading heading={heading} />
      <ShippingTimeline events={eventsFrom(result)} />
    </div>
    <div style={{ display: "flex", flexDirection: "column", gap: 24 }}>
      <TrackingPageAdSlot ad={result.ad} disableLink={editing} />
      <div>
        <h3 style={{ margin: "0 0 12px", fontSize: 18, fontWeight: 700, color: "var(--bt-module-text-color, inherit)" }}>{contentsHeading}</h3>
        <PackageContents items={result.orderItems ?? []} />
      </div>
      {showCarrier ? <div>
        <h3 style={{ margin: "0 0 12px", fontSize: 18, fontWeight: 700, color: "var(--bt-module-text-color, inherit)" }}>{carrierHeading}</h3>
        <p style={{ margin: 0, fontSize: 14, fontWeight: 600, color: "var(--bt-module-text-color, #1e293b)" }}>{result.carrier ?? copy.notAvailable}</p>
      </div> : null}
    </div>
  </div>;
}

function queryCardShell(block: Record<string, unknown>, editor: boolean, children: ReactNode, heading?: ReactNode, loading = false) {
  const spread = isSpreadQueryLayout(block);
  const moduleStyle = readyToGoModuleStyle({ ...block, moduleRadius: undefined }, false);
  const hero: CSSProperties = spread ? {
    display: "grid", gridTemplateColumns: "minmax(0, 1fr)", justifyItems: "center", boxSizing: "border-box",
    backgroundColor: moduleStyle?.backgroundColor, paddingBottom: loading ? 0 : undefined
  } : editor ? editorHeroStyle : loading ? { ...heroStyle, paddingBottom: 0 } : heroStyle;
  const watermark = <QueryWatermark editor={editor} spread={spread} />;
  const card = <div className={spread ? "bt-query-card bt-query-split-card" : "bt-query-card"} role="region" aria-label="Ready-to-go tracking query" style={{ ...queryFormCardStyle(block, editor), borderRadius: readyToGoPixelValue(block.moduleRadius) || (spread ? "0px" : READY_TO_GO_DEFAULT_MODULE_RADIUS), boxShadow: readyToGoQueryShadow(block) }}>
    {children}
    {!spread && watermark}
  </div>;
  const inner = <>
    {heading ? <h1 className="bt-query-split-title">{heading}</h1> : null}
    {card}
    {spread && watermark}
  </>;
  return <ModuleFrame style={moduleStyle}><section className={spread ? "bt-query-split-hero" : undefined} aria-label={editor ? "Ready-to-go query editor" : undefined} style={!spread && moduleStyle ? { ...hero, backgroundColor: "var(--pb-color-background, #fff)" } : hero}>
    <style>{spread ? queryStyles + splitQueryStyles : queryStyles}</style>
    {spread ? <div className="bt-query-split-wrap">{inner}</div> : inner}
    {loading ? <TrackingLoading marginTop={128} /> : null}
  </section></ModuleFrame>;
}

function SplitQueryDivider({ label }: { label: string }) {
  return <div className="bt-query-split__divider" role="separator" aria-label={label}><span>{label}</span></div>;
}

// 窄屏标签沿用双栏顺序，默认选中第一栏。
const splitQueryTabs = ["tracking", "order"] as const;

function SplitQueryTabs({ mode, setMode, block }: { mode: "order" | "tracking"; setMode: (mode: "order" | "tracking") => void; block: Record<string, unknown> }) {
  return <div className="bt-query-split-tabs" role="group" aria-label="Tracking method">
    {splitQueryTabs.map(tab => <button key={tab} type="button" aria-pressed={mode === tab} onClick={() => setMode(tab)}>
      {tab === "tracking" ? text(block, "trackingTabLabel", "Tracking Number") : text(block, "orderTabLabel", "Order Number")}
    </button>)}
  </div>;
}

function splitSubmitStyle(props: Record<string, unknown>, disabled = false): CSSProperties {
  return {
    ...submitButtonStyle(props, disabled), width: undefined, minHeight: 47, marginTop: 0, border: 0,
    fontFamily: "Helvetica, Arial, sans-serif", fontWeight: 400, fontSize: 15, lineHeight: "18px", letterSpacing: "1px",
    cursor: disabled ? "wait" : "pointer", opacity: disabled ? 0.7 : 1
  };
}

function ReadyToGoSplitQueryEditor(block: ReadyToGoEditorProps) {
  const heading = splitQueryHeading(block);
  const [mode, setMode] = useState<"order" | "tracking">(splitQueryTabs[0]);
  const inputStyleOverride = splitQueryInputStyle(block);
  return queryCardShell(block, true, <>
    <SplitQueryTabs mode={mode} setMode={setMode} block={block} />
    <div className="bt-query-split">
      <div className="bt-query-split__pane" data-active={mode === "tracking"}>
        <div className="bt-query-split__form">
          <div className="bt-query-split__field">
            <div className="bt-query-split__label"><InlineText block={block} name="trackingTabLabel" fallback="Tracking Number" /></div>
            <CanvasPlaceholderInput block={block} name="defaultTrackingNumber" value={readyToGoTrackingPlaceholder(block)} label="Canvas tracking number placeholder" extraStyle={inputStyleOverride} />
          </div>
          <div className="bt-query-split__submit" style={splitSubmitStyle(block)}><InlineText block={block} name="submitLabel" fallback="Track Your Order" /></div>
        </div>
      </div>
      <SplitQueryDivider label="or" />
      <div className="bt-query-split__pane" data-active={mode === "order"}>
        <div className="bt-query-split__form">
          <div className="bt-query-split__field">
            <div className="bt-query-split__label"><InlineText block={block} name="orderTabLabel" fallback="Order Number" /></div>
            <CanvasPlaceholderInput block={block} name="defaultOrderNumber" value={text(block, "defaultOrderNumber", "Order Number")} label="Canvas order number placeholder" extraStyle={inputStyleOverride} />
          </div>
          <div className="bt-query-split__field">
            <div className="bt-query-split__label">{text(block, "emailPlaceholder", "Email") || "Email"}</div>
            <CanvasPlaceholderInput block={block} name="emailPlaceholder" value={text(block, "emailPlaceholder", "Email")} label="Canvas email placeholder" extraStyle={inputStyleOverride} />
          </div>
          <div className="bt-query-split__submit" style={splitSubmitStyle(block)}><span>{text(block, "submitLabel", "Track Your Order")}</span></div>
        </div>
      </div>
    </div>
  </>, heading ? <InlineText block={{ ...block, heading }} name="heading" fallback="Track Your Order" /> : null);
}

export function ReadyToGoQueryEditor(block: ReadyToGoEditorProps) {
  return isSpreadQueryLayout(block) ? <ReadyToGoSplitQueryEditor {...block} /> : <ReadyToGoTabQueryEditor {...block} />;
}

function ReadyToGoTabQueryEditor(block: ReadyToGoEditorProps) {
  // 画布切换仅用于编辑预览，不修改默认查询模式，也不接入查单 Runtime。
  const [mode, setMode] = useState<"tracking" | "order">(text(block, "defaultQueryMode") === "order" ? "order" : "tracking");
  const tabId = useId();
  const tabRefs = useRef<Partial<Record<typeof mode, HTMLButtonElement | null>>>({});
  const placeholder = mode === "tracking" ? readyToGoTrackingPlaceholder(block) : text(block, "defaultOrderNumber", "Order Number");
  const placeholderField = mode === "tracking" ? "defaultTrackingNumber" : "defaultOrderNumber";
  const emailPlaceholder = text(block, "emailPlaceholder", "Email");
  return queryCardShell(block, true, <>
    <div role="tablist" aria-label="Canvas tracking method" style={{ display: "flex", width: "100%", borderBottom: "1px solid #cbd5e1" }}>
      {([
        { mode: "tracking", name: "trackingTabLabel", fallback: "Tracking Number" },
        { mode: "order", name: "orderTabLabel", fallback: "Order Number" }
      ] as const).map((tab) => {
        const active = mode === tab.mode;
        const editingLabel = block.selected && active;
        return <div key={tab.mode} style={{ position: "relative", display: "flex", flex: 1, minWidth: 0 }}>
          <button
            ref={(element) => { tabRefs.current[tab.mode] = element; }}
            id={`${tabId}-${tab.mode}`}
            type="button"
            role="tab"
            aria-label={text(block, tab.name, tab.fallback)}
            aria-selected={active}
            aria-controls={`${tabId}-panel`}
            tabIndex={active ? 0 : -1}
            onMouseDown={(event) => event.stopPropagation()}
            onClick={(event) => { event.stopPropagation(); setMode(tab.mode); }}
            onKeyDown={(event) => {
              const next = event.key === "Home" ? "tracking" : event.key === "End" ? "order"
                : event.key === "ArrowLeft" || event.key === "ArrowRight" ? (mode === "tracking" ? "order" : "tracking") : undefined;
              if (!next) return;
              event.preventDefault();
              event.stopPropagation();
              setMode(next);
              tabRefs.current[next]?.focus();
            }}
            style={tabStyle(active)}
          ><span style={{ visibility: editingLabel ? "hidden" : undefined }}>{text(block, tab.name, tab.fallback)}</span></button>
          {editingLabel ? <div style={{ ...tabStyle(active), position: "absolute", inset: 0, boxSizing: "border-box", display: "flex", alignItems: "center", borderBottom: 0, pointerEvents: "none" }}>
            <span style={{ width: "100%", pointerEvents: "auto" }}><InlineText block={block} name={tab.name} fallback={tab.fallback} /></span>
          </div> : null}
        </div>;
      })}
    </div>
    <div id={`${tabId}-panel`} role="tabpanel" aria-labelledby={`${tabId}-${mode}`} style={{ marginTop: 24, display: "flex", flexDirection: "column", gap: 16, flex: 1 }}>
      <CanvasPlaceholderInput
        key={placeholderField}
        block={block}
        name={placeholderField}
        value={placeholder}
        label={`Canvas ${mode === "tracking" ? "tracking" : "order"} number placeholder`}
      />
      {mode === "order" ? <CanvasPlaceholderInput
        block={block}
        name="emailPlaceholder"
        value={emailPlaceholder}
        label="Canvas email placeholder"
      /> : null}
      <div style={submitButtonStyle(block)}>
        <InlineText block={block} name="submitLabel" fallback="Track Your Order" />
      </div>
    </div>
  </>);
}

export function ReadyToGoProgressEditor(block: ReadyToGoEditorProps) {
  // 画布使用公共演示结果预览进度外观，但明确隐藏演示送达日期，避免把占位日期当商家配置。
  const moduleStyle = readyToGoModuleStyle(block, false);
  return <ModuleFrame style={moduleStyle}><section aria-label="Ready-to-go progress editor" style={{ ...pageFont, background: "var(--pb-color-background, #fff)", color: "var(--bt-module-text-color, var(--pb-color-text, #0f172a))", borderBottom: sectionDivider(moduleStyle) }}>
    <div className="bt-progress-content" style={progressContentStyle}>
      <ProgressResult result={previewReadyToGoTracking()} showEstimatedDelivery={false} color={text(block, "progressColor")} textColor={text(block, "textColor")} />
    </div>
  </section></ModuleFrame>;
}

export function ReadyToGoDeliveryEditor(block: ReadyToGoEditorProps) {
  // 管理端广告预览只在画布覆盖演示结果，editing 禁止预览跳转；Web 继续使用查询结果的广告。
  const { adPreview } = useReadyToGoRuntime();
  const moduleStyle = readyToGoModuleStyle(block, true);
  return <ModuleFrame style={moduleStyle}><section aria-label="Ready-to-go delivery editor" style={{ ...pageFont, background: "var(--pb-color-background, #fff)", color: "var(--bt-module-text-color, var(--pb-color-text, #0f172a))", borderBottom: sectionDivider(moduleStyle) }}>
    <DeliveryResult
      heading={<LocalizedInlineText block={block} name="heading" englishDefault="Shipping Details" />}
      contentsHeading={<LocalizedInlineText block={block} name="contentsHeading" englishDefault="Package Contents" />}
      carrierHeading={<LocalizedInlineText block={block} name="carrierHeading" englishDefault="Carrier" />}
      showCarrier={block.showCarrier !== false}
      editing
      result={{ ...previewReadyToGoTracking(), ad: adPreview ?? undefined }}
    />
  </section></ModuleFrame>;
}

export function ReadyToGoRecommendationsEditor(block: ReadyToGoEditorProps) {
  // 画布用演示商品展示未配置时的轮播外观；这不是 Web 查询失败时的推荐兜底。
  const selected = configuredRecommendations(block.products);
  const items = selected.length ? selected : previewReadyToGoTracking().recommendations ?? [];
  return <ModuleFrame style={readyToGoModuleStyle(block, true)}><section aria-label="Ready-to-go recommendations editor" style={{ ...pageFont, background: "var(--pb-color-background, #fff)", color: "var(--bt-module-text-color, var(--pb-color-text, #0f172a))" }}>
    <div style={contentWidth}>
      <h3 style={{ margin: 0, textAlign: "center", fontSize: 20, lineHeight: "20px", fontWeight: 700, color: "var(--bt-module-text-color, inherit)" }}><InlineText block={block} name="heading" fallback="You may also like..." /></h3>
      <div style={{ marginTop: 24 }}><RecommendationCards items={items} /></div>
    </div>
  </section></ModuleFrame>;
}


function scrollToCurrentTrackingResult(isCurrent: () => boolean) {
  scrollToTrackingResult(undefined, undefined, isCurrent);
}

function querySubmitStyle(props: Record<string, unknown>, submitDisabled: boolean): CSSProperties {
  return {
    ...submitButtonStyle(props, submitDisabled),
    border: 0,
    font: "inherit",
    fontSize: 15,
    fontWeight: 600,
    cursor: submitDisabled ? "wait" : "pointer",
    opacity: submitDisabled ? 0.7 : 1
  };
}

function queryFieldError(message: string) {
  return <p role="alert" style={{ margin: 0, textAlign: "center", fontSize: 12, color: "#f43f5e" }}>{message}</p>;
}

export function ReadyToGoQueryBlock(props: Record<string, unknown>) {
  const runtime = useReadyToGoRuntime();
  const copy = useTrackingCopy();
  const spread = isSpreadQueryLayout(props);
  // 三套模板共用输入保留、trim 后非空校验、URL 同步和历史回填规则。
  // Ready-to-go 仅指定有效查询结束后的页面滚动目标，表单布局和配色仍留在本组件。
  const { mode, setMode, trackingNumber, setTrackingNumber, orderNumber, setOrderNumber, email, setEmail, localError, firstInvalidField, loading, submitDisabled, submit, submitMode } = useTrackingQueryForm({
    // 配置项仅作为 placeholder；实际查询值只来自用户输入、已启用的 URL 深链或历史回填。
    initialTrackingNumber: "",
    initialOrderNumber: "",
    initialMode: spread ? splitQueryTabs[0] : text(props, "defaultQueryMode") === "order" ? "order" : "tracking",
    onComplete: scrollToCurrentTrackingResult
  });
  const submitLabel = text(props, "submitLabel", "Track Your Order");
  const trackingTabLabel = text(props, "trackingTabLabel", "Tracking Number");
  const orderTabLabel = text(props, "orderTabLabel", "Order Number");
  const emailLabel = text(props, "emailPlaceholder", "Email") || "Email";
  const trackingError = firstInvalidField === "tracking" ? localError : "";
  const orderError = firstInvalidField === "order" || firstInvalidField === "email" ? localError : "";
  const heading = spread && localizedConfiguredText(splitQueryHeading(props), "Track Your Order", copy);
  const orLabel = copy.queryOr;
  const splitInput = splitQueryInputStyle(props);
  const body = spread ? <>
    <SplitQueryTabs mode={mode} setMode={setMode} block={props} />
    <div className="bt-query-split">
      <div className="bt-query-split__pane" data-active={mode === "tracking"}>
        <form className="bt-query-split__form" aria-label="Tracking number query" onSubmit={submitMode("tracking")}>
          <div className="bt-query-split__field">
            <label htmlFor="ready-to-go-tracking-number" className="bt-query-split__label">{trackingTabLabel}</label>
            <input id="ready-to-go-tracking-number" aria-label="Tracking number" value={trackingNumber} onChange={(event) => setTrackingNumber(event.target.value)} placeholder={readyToGoTrackingPlaceholder(props)} style={splitInput} />
          </div>
          {trackingError ? queryFieldError(trackingError) : null}
          <button type="submit" disabled={submitDisabled} className="bt-query-split__submit" style={splitSubmitStyle(props, submitDisabled)}>{submitLabel}</button>
        </form>
      </div>
      <SplitQueryDivider label={orLabel} />
      <div className="bt-query-split__pane" data-active={mode === "order"}>
        <form className="bt-query-split__form" aria-label="Order number query" onSubmit={submitMode("order")}>
          <div className="bt-query-split__field">
            <label htmlFor="ready-to-go-order-number" className="bt-query-split__label">{orderTabLabel}</label>
            <input id="ready-to-go-order-number" aria-label="Order number" value={orderNumber} onChange={(event) => setOrderNumber(event.target.value)} placeholder={text(props, "defaultOrderNumber", "Order Number")} style={splitInput} />
          </div>
          <div className="bt-query-split__field">
            <label htmlFor="ready-to-go-email" className="bt-query-split__label">{emailLabel}</label>
            <input id="ready-to-go-email" aria-label="Email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder={text(props, "emailPlaceholder", "Email")} style={splitInput} />
          </div>
          {orderError ? queryFieldError(orderError) : null}
          <button type="submit" disabled={submitDisabled} className="bt-query-split__submit" style={splitSubmitStyle(props, submitDisabled)}>{submitLabel}</button>
        </form>
      </div>
    </div>
    {runtime.phase === "error" ? queryFieldError(String(runtime.error ?? "")) : null}
  </> : <>
    <div role="tablist" aria-label="Tracking method" style={{ display: "flex", width: "100%", borderBottom: "1px solid #cbd5e1" }}>
      <button type="button" role="tab" aria-selected={mode === "tracking"} onClick={() => setMode("tracking")} style={tabStyle(mode === "tracking")}>{trackingTabLabel}</button>
      <button type="button" role="tab" aria-selected={mode === "order"} onClick={() => setMode("order")} style={tabStyle(mode === "order")}>{orderTabLabel}</button>
    </div>
    <form onSubmit={submit} style={{ marginTop: 24, display: "flex", flexDirection: "column", gap: 16, flex: 1 }}>
      {mode === "order" ? <>
        <label htmlFor="ready-to-go-order-number" style={hiddenLabelStyle}>Order number</label>
        <input id="ready-to-go-order-number" aria-label="Order number" value={orderNumber} onChange={(event) => setOrderNumber(event.target.value)} placeholder={text(props, "defaultOrderNumber", "Order Number")} style={queryInputStyle(props)} />
        <label htmlFor="ready-to-go-email" style={hiddenLabelStyle}>Email</label>
        <input id="ready-to-go-email" aria-label="Email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder={text(props, "emailPlaceholder", "Email")} style={queryInputStyle(props)} />
      </> : <>
        <label htmlFor="ready-to-go-tracking-number" style={hiddenLabelStyle}>Tracking number</label>
        <input id="ready-to-go-tracking-number" aria-label="Tracking number" value={trackingNumber} onChange={(event) => setTrackingNumber(event.target.value)} placeholder={readyToGoTrackingPlaceholder(props)} style={queryInputStyle(props)} />
      </>}
      {localError ? queryFieldError(localError) : null}
      <button type="submit" disabled={submitDisabled} style={querySubmitStyle(props, submitDisabled)}>{submitLabel}</button>
      {runtime.phase === "error" ? queryFieldError(String(runtime.error ?? "")) : null}
    </form>
  </>;
  return queryCardShell(props, false, body, spread ? heading : undefined, loading);
}

export function ReadyToGoProgressBlock(props: Record<string, unknown>) {
  const runtime = useReadyToGoRuntime();
  const copy = useTrackingCopy();
  // 必需区块可以暂时不输出内容：idle/loading 隐藏，empty 显示未找到，error 显示不可用。
  // 显隐与演示预览隐藏预计送达日期的规则由共用模型决定，不在模板中另设业务分支。
  const visibility = trackingBlockState(runtime);
  const result = runtime.result;
  if (!visibility.showProgress) return null;
  const moduleStyle = readyToGoModuleStyle(props, false);
  if (visibility.showNotFound) return <ModuleFrame style={moduleStyle}><TrackingNotFound resultAnchor /></ModuleFrame>;
  return <ModuleFrame style={moduleStyle}><SectionShell title={copy.shipmentProgress} resultAnchor bordered={!moduleStyle}>
    <div className="bt-progress-content" style={progressContentStyle}>
      {visibility.showUnavailable ? <p style={{ margin: 0, color: "var(--bt-module-text-color, #b42318)" }}>{copy.shipmentProgressUnavailable}</p> : null}
      {visibility.showResult && result ? <ProgressResult
        result={result}
        showEstimatedDelivery={visibility.showEstimatedDelivery}
        color={text(props, "progressColor")}
        textColor={text(props, "textColor")}
        recentQueries={runtime.recentQueries}
        selectedRecentIndex={runtime.selectedRecentIndex}
        onSelectRecent={runtime.selectRecentQuery}
        selectedShipmentIndex={runtime.selectedShipmentIndex}
        onSelectShipment={runtime.selectShipment}
      /> : null}
    </div>
  </SectionShell></ModuleFrame>;
}

export function ReadyToGoDeliveryBlock(props: Record<string, unknown>) {
  const runtime = useReadyToGoRuntime();
  const copy = useTrackingCopy();
  const visibility = trackingBlockState(runtime);
  if (!visibility.showDelivery) return null;
  const heading = localizedConfiguredText(text(props, "heading", "Shipping Details"), "Shipping Details", copy);
  const contentsHeading = localizedConfiguredText(text(props, "contentsHeading", "Package Contents"), "Package Contents", copy);
  const carrierHeading = localizedConfiguredText(text(props, "carrierHeading", "Carrier"), "Carrier", copy);
  const showCarrier = props.showCarrier !== false;
  // Runtime 已将选中包裹投影到 result；与进度区读取同一份结果，避免切换后各区块不同步。
  const result = runtime.result;
  const moduleStyle = readyToGoModuleStyle(props, true);
  return <ModuleFrame style={moduleStyle}><SectionShell title={heading} bordered={!moduleStyle}>
    {visibility.showResult && result ? <DeliveryResult heading={heading} contentsHeading={contentsHeading} carrierHeading={carrierHeading} showCarrier={showCarrier} result={result} /> : <div className="bt-delivery-columns" style={deliveryColumnsStyle}>
      <div>
        <ShippingDetailsHeading heading={heading} />
        {visibility.showUnavailable ? <p style={{ margin: "16px 0 0", color: "var(--bt-module-text-color, #b42318)" }}>{copy.deliveryUnavailable}</p> : null}
      </div>
    </div>}
  </SectionShell></ModuleFrame>;
}

export function ReadyToGoRecommendationsBlock(props: Record<string, unknown>) {
  const runtime = useReadyToGoRuntime();
  const heading = text(props, "heading", "You may also like...");
  // 商家选品优先，其次取独立推荐请求的成功结果，不从查单结果里读取 recommendations。
  // 没有商品只隐藏渲染内容；推荐区块本身仍受模板的必需区块策略保护。
  const items = recommendationItems(props.products, runtime);
  if (!items.length) return null;
  return <ModuleFrame style={readyToGoModuleStyle(props, true)}><SectionShell title={heading} bordered={false}>
    <div style={contentWidth}>
      <h3 style={{ margin: 0, textAlign: "center", fontSize: 20, lineHeight: "20px", fontWeight: 700, color: "var(--bt-module-text-color, inherit)" }}>{heading}</h3>
      <div style={{ marginTop: 24 }}><RecommendationCards items={items} /></div>
    </div>
  </SectionShell></ModuleFrame>;
}
