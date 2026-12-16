/* eslint-disable react-refresh/only-export-components -- Shared runtime intentionally exports its context hook. */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { persistLocale, resolveInitialLocale, syncLocaleToUrl, type Locale } from "./i18n/locales";
import { loadShopifyRecommendations, createShopifyTrackQuery, mergeDisplayValues, shouldHidePoweredBy, type ShopifyTrackPageTransport } from "./shopify/track-query";
import { previewTrackingPageResult } from "./tracking-block-model";
import { isEmptyTrackingPageResult, type TrackingPageAd, type TrackingPageQuery, type TrackingPageQueryRequest, type TrackingPageQueryResult, type TrackingPageRecommendationsQuery, type TrackingPageRecommendationsState, type TrackingPageWatermark } from "./tracking-page-runtime";
import type { ShopifyResourceResolution } from "./shopify-resource-contract";

/** 第一层历史项：保存提交的查询身份和完整结果，恢复时无需再次请求接口。 */
export type TrackingRecentQuery = {
  mode: "tracking" | "order";
  value: string;
  email?: string;
  result: TrackingPageQueryResult;
};
/** empty 由结果显式标记；error 表示查询回调抛错，不能仅凭缺少物流节点判断未找到。 */
export type TrackingRuntimeState = { phase: "idle" | "loading" | "success" | "empty" | "error"; result?: TrackingPageQueryResult; error?: string };
export type TrackingRuntime = TrackingRuntimeState & {
  /** 推荐价格的店铺符号；快照金额精度仍由其 currencyCode 决定。 */
  currencySymbol?: string;
  /** 当前有效查询结束后触发，包括成功、未找到和失败；已失效请求不触发。 */
  query(request: TrackingPageQueryRequest, onComplete?: (isCurrent: () => boolean) => void): Promise<void>;
  reset(): void;
  resourceResolution?: ShopifyResourceResolution;
  recentQueries: TrackingRecentQuery[];
  selectedRecentIndex: number;
  /** 仅显式点击历史记录时递增；与查询完成、包裹切换区分，供表单判断是否回填输入。 */
  selectionRevision: number;
  selectedShipmentIndex: number;
  selectRecentQuery: (index: number) => void;
  selectShipment: (index: number) => void;
  recommendations: TrackingPageRecommendationsState;
  autoQueryFromUrl: boolean;
  /** 仅供宿主明确开启演示自动查询；普通页面默认等待提交或已启用的 URL 深链。 */
  autoQueryDemo: boolean;
  storefront?: boolean;
  watermark?: TrackingPageWatermark;
  /** 编辑态广告预览；正式页面的广告仍来自当前查询结果 result.ad。 */
  adPreview?: TrackingPageAd | null;
  /** 物流节点翻译语言；默认英文，可由 URL `lang` 或 `bestrack_locale` 覆盖。 */
  locale: Locale;
  /** 宿主的异步初始语言已确定；提交可提前进入 loading，实际查单会等待此状态。 */
  localeReady: boolean;
  setLocale: (locale: Locale) => void;
  /** 语言切换触发的原地重查尚未返回；期间 Translate updates 不可再点。 */
  localeRefreshing: boolean;
};

function recentQueryFromRequest(request: TrackingPageQueryRequest, result: TrackingPageQueryResult): TrackingRecentQuery | null {
  // 历史标签优先使用用户实际提交的编号，不能因结果投影到某个包裹而变成该包裹的运单号。
  if (request.mode === "order") {
    const value = request.orderNumber.trim() || result.orderNumber?.trim() || "";
    if (!value) return null;
    return { mode: "order", value, email: request.email.trim() || undefined, result };
  }
  const value = request.trackingNumber.trim() || result.trackingNumber.trim();
  if (!value) return null;
  return { mode: "tracking", value, result };
}

function mergeRecentQueries(previous: TrackingRecentQuery[], next: TrackingRecentQuery): TrackingRecentQuery[] {
  // 只在新查询成功时切换历史组：两种查询模式不混存，订单查询也不跨邮箱复用记录。
  // 在同一组内，新编号排在最前；重复编号更新缓存并前移，总数由 mergeDisplayValues 限制为 3。
  if (previous[0] && (previous[0].mode !== next.mode || (next.mode === "order" && previous[0].email !== next.email))) return [next];
  const values = mergeDisplayValues(previous.map((item) => item.value), [next.value]);
  const byValue = new Map(previous.map((item) => [item.value, item]));
  byValue.set(next.value, next);
  return values.flatMap((value) => {
    const item = byValue.get(value);
    return item ? [item] : [];
  });
}

function requestFromRecentQuery(item: TrackingRecentQuery): TrackingPageQueryRequest {
  if (item.mode === "order") return { mode: "order", orderNumber: item.value, email: item.email ?? "" };
  return { mode: "tracking", trackingNumber: item.value };
}

function clampedShipmentIndex(result: TrackingPageQueryResult, index: number) {
  const lastIndex = Math.max(0, (result.shipments?.length ?? 1) - 1);
  return Math.min(Math.max(index, 0), lastIndex);
}

function resultWithShipment(result: TrackingPageQueryResult, index: number): TrackingPageQueryResult {
  const shipment = result.shipments?.[index];
  if (!shipment) return result;
  // 把选中包裹投影到公共展示字段，进度、配送等区块始终读同一份结果。
  // 完整 shipments 与订单级字段仍保留；缺省列表/广告沿用结果级值，显式空数组不在此被替换。
  // 空列表是否生成摘要/默认进度由展示模型决定，不能在投影时混入其他包裹的列表。
  // carrier、destination 等包裹属性直接覆盖，避免切换后残留上一个包裹的信息。
  return {
    ...result,
    trackingNumber: shipment.trackingNumber || result.trackingNumber,
    status: shipment.status || result.status,
    carrier: shipment.carrier,
    latestEvent: shipment.latestEvent,
    updatedAt: shipment.updatedAt,
    destination: shipment.destination,
    estimatedDelivery: shipment.estimatedDelivery,
    progress: shipment.progress ?? result.progress,
    events: shipment.events ?? result.events,
    orderItems: shipment.orderItems ?? result.orderItems,
    ad: shipment.ad ?? result.ad
  };
}

// 未包裹 Provider 时提供稳定的 idle 上下文，查询/切换方法均不执行请求。
// 内置演示查询仅在 Provider 挂载且没有查询来源时使用，不是 Context 的默认行为。
const initialRuntime: TrackingRuntime = {
  phase: "idle",
  recentQueries: [],
  selectedRecentIndex: 0,
  selectionRevision: 0,
  selectedShipmentIndex: 0,
  selectRecentQuery() { return undefined; },
  selectShipment() { return undefined; },
  recommendations: { phase: "idle", items: [] },
  autoQueryFromUrl: false,
  autoQueryDemo: false,
  locale: "EN",
  localeReady: true,
  localeRefreshing: false,
  setLocale() { return undefined; },
  reset() { return undefined; },
  async query() { return undefined; }
};
const TrackingRuntimeContext = createContext<TrackingRuntime>(initialRuntime);
type InitialLocaleLoader = (signal: AbortSignal) => Promise<Locale>;
export type TrackingRuntimeProviderProps = {
  /** 宿主读取默认语言；包只初始化运行时，不将自动结果写入 URL 或本地存储。保持回调引用稳定。 */
  loadInitialLocale?: InitialLocaleLoader;
  /** 管理端可显式传入店铺符号；C 端默认读取推荐接口的 currencyCode 符号。 */
  currencySymbol?: string;
  children: ReactNode;
  /** 宿主已解析的 Shopify 商品/集合资源，直接供 Sales 等区块读取；Provider 不自动解析引用。 */
  resourceResolution?: ShopifyResourceResolution;
  /** 宿主负责鉴权的查询入口；mode 区分运单号查询与订单号加邮箱查询。 */
  query?: TrackingPageQuery;
  /** 页面级推荐独立加载，不共用查单的 loading/error，也不因包裹切换而重新请求。 */
  queryRecommendations?: TrackingPageRecommendationsQuery;
  /**
   * 未注入 query 时，通过该传输层执行原 /track/query 的请求体、防缓存、重试与结果映射。
   * 推荐来源单独选择：未注入 queryRecommendations 时，即使已有 query，也会使用此处的
   * post 在挂载时请求 /products/recommend；鉴权和请求地址前缀由宿主负责。
   */
  transport?: ShopifyTrackPageTransport;
  /** 店铺端默认使用 Shopify transport，自定义查询宿主可显式声明店铺环境。 */
  storefront?: boolean;
  /** 未显式指定时，仅 transport 存在且没有注入 query 的路径默认开启 URL 深链自动查询。 */
  autoQueryFromUrl?: boolean;
  /**
   * 仅演示预览使用：挂载后查询内部固定演示号 BT-2048-DEMO，不读取输入框提示文案。
   * 正式宿主不能依靠演示编号自动查询；真实深链自动查询由 autoQueryFromUrl 单独控制。
   */
  autoQueryDemo?: boolean;
  /** 优先使用宿主决定的水印显隐；未提供时沿用原 powered-by 规则。 */
  watermark?: TrackingPageWatermark;
  /** 编辑态广告预览；正式页面的广告仍来自当前查询结果 result.ad。 */
  adPreview?: TrackingPageAd | null;
};

async function queryMockTracking(request: TrackingPageQueryRequest): Promise<TrackingPageQueryResult> {
  return previewTrackingPageResult(request.mode === "tracking" ? request.trackingNumber : request.orderNumber);
}

/**
 * 三套模板共用的页面状态；历史与订单结果仅保存在本 Provider 内存中。
 * 店铺、访客授权或 Mock/Live 上下文改变时，宿主需重新挂载或更换 key；替换 query 本身不清历史。
 */
export function TrackingRuntimeProvider({ children, loadInitialLocale, query: injectedQuery, queryRecommendations, transport, storefront = Boolean(transport && !injectedQuery), autoQueryFromUrl, autoQueryDemo = false, watermark, adPreview, resourceResolution, currencySymbol }: TrackingRuntimeProviderProps) {
  const [state, setState] = useState<TrackingRuntimeState>({ phase: "idle" });
  const [recentQueries, setRecentQueries] = useState<TrackingRecentQuery[]>([]);
  const [selectedRecentIndex, setSelectedRecentIndex] = useState(0);
  const [selectionRevision, setSelectionRevision] = useState(0);
  const [selectedShipmentIndex, setSelectedShipmentIndex] = useState(0);
  const [locale, setLocaleState] = useState<Locale>(() => resolveInitialLocale());
  const [localeRefreshing, setLocaleRefreshing] = useState(false);
  const [completedLocaleLoad, setCompletedLocaleLoad] = useState<{ source: InitialLocaleLoader } | null>(null);
  const localeReady = !loadInitialLocale || completedLocaleLoad?.source === loadInitialLocale;
  // 离开已完成的来源即弃用其就绪标记，切回同一回调也需等待本轮初始化。
  if (completedLocaleLoad && completedLocaleLoad.source !== loadInitialLocale) setCompletedLocaleLoad(null);
  // 单调递增的版本号只使旧响应失效，不取消网络请求；成功与异常分支都必须核对版本。
  const requestId = useRef(0);
  const localeRef = useRef(locale);
  const manualLocaleRevision = useRef(0);
  const localeLoadRef = useRef<{
    source: InitialLocaleLoader;
    controller: AbortController;
    promise: Promise<boolean>;
    queryRequestId?: number;
  } | null>(null);
  const stateRef = useRef(state);
  const recentQueriesRef = useRef(recentQueries);
  const selectedRecentIndexRef = useRef(selectedRecentIndex);
  const selectedShipmentIndexRef = useRef(selectedShipmentIndex);
  const lastQueryRef = useRef<TrackingPageQueryRequest | null>(null);
  const initializeLocale = useCallback(() => {
    if (!loadInitialLocale) return Promise.resolve(true);
    const pending = localeLoadRef.current;
    if (pending?.source === loadInitialLocale && !pending.controller.signal.aborted) return pending.promise;
    pending?.controller.abort();
    const controller = new AbortController();
    const revision = manualLocaleRevision.current;
    const apply = (next: Locale) => {
      if (controller.signal.aborted) return false;
      // 异步默认值不能覆盖等待期间访客已经作出的手动选择。
      if (revision === manualLocaleRevision.current) {
        localeRef.current = next;
        setLocaleState(next);
      }
      setCompletedLocaleLoad({ source: loadInitialLocale });
      return true;
    };
    const promise = Promise.resolve()
      .then(() => controller.signal.aborted ? undefined : loadInitialLocale(controller.signal))
      .then((next) => next ? apply(next) : false, () => apply(resolveInitialLocale()));
    localeLoadRef.current = { source: loadInitialLocale, controller, promise };
    return promise;
  }, [loadInitialLocale]);

  useEffect(() => {
    if (!loadInitialLocale) return;
    // query 也可先于父 effect 调用此入口，共用同一次初始化。
    void initializeLocale();
    const pending = localeLoadRef.current;
    return () => {
      pending?.controller.abort();
      // 只取消由本轮语言初始化承接的当前查询，不能使新来源已启动的查询失效。
      if (pending?.queryRequestId !== requestId.current) return;
      const canceledRequestId = ++requestId.current;
      setLocaleRefreshing(false);
      setState((previous) => requestId.current === canceledRequestId && previous.phase === "loading"
        ? { phase: "idle" }
        : previous);
    };
  }, [initializeLocale, loadInitialLocale]);
  const resolvedQuery = useMemo(() => {
    if (injectedQuery) return injectedQuery;
    // 语言入口接管 lang：查询时读当前 Runtime locale，而不是宿主传入的快照值。
    if (transport) {
      // Keep the query identity stable while reading the latest locale only when a request starts.
      return (request: TrackingPageQueryRequest) => createShopifyTrackQuery({
        ...transport,
        locale: () => localeRef.current
      })(request);
    }
    return undefined;
  }, [injectedQuery, transport]);
  const resolvedRecommendations = useMemo(() => {
    if (queryRecommendations) return async () => ({ items: await queryRecommendations(), currencySymbol: undefined });
    if (transport) return () => loadShopifyRecommendations(transport.post);
    return undefined;
  }, [queryRecommendations, transport]);
  // 这里表示存在宿主查询来源（宿主也可显式注入 Mock）；仅完全没有来源时使用内置演示结果。
  // 已有来源的请求失败会进入 empty/error 规则，不能自动改走内置 Mock。
  const live = Boolean(injectedQuery || transport);
  const [recommendationLoad, setRecommendationLoad] = useState<{
    source: typeof resolvedRecommendations;
    state: TrackingPageRecommendationsState;
    currencySymbol?: string;
  }>(() => ({ source: resolvedRecommendations, state: { phase: resolvedRecommendations ? "loading" : "idle", items: [] } }));
  const recommendations = useMemo<TrackingPageRecommendationsState>(() => recommendationLoad.source === resolvedRecommendations
    ? recommendationLoad.state
    : { phase: resolvedRecommendations ? "loading" : "idle", items: [] }, [recommendationLoad, resolvedRecommendations]);
  const recommendationCurrencySymbol = recommendationLoad.source === resolvedRecommendations ? recommendationLoad.currencySymbol : undefined;
  // 回调身份变化或被移除时，当前渲染立即弃用旧来源商品，不等待 effect 才清空。
  // 例如预览从 Mock 切到 Live 时，不应短暂展示先前的演示推荐。
  if (recommendationLoad.source !== resolvedRecommendations) {
    setRecommendationLoad({ source: resolvedRecommendations, state: recommendations });
  }

  useEffect(() => {
    if (!resolvedRecommendations) return;
    // 推荐有自己的生命周期；来源变化或卸载后，旧请求的成功/失败均不能回写新来源状态。
    // effect 依赖加载函数身份，宿主应保持 queryRecommendations/transport 稳定，避免无意中重复加载。
    let active = true;
    void Promise.resolve().then(resolvedRecommendations).then(({ items, currencySymbol }) => {
      if (!active) return;
      setRecommendationLoad({ source: resolvedRecommendations, state: { phase: items.length ? "success" : "empty", items }, currencySymbol });
    }).catch(() => {
      if (!active) return;
      setRecommendationLoad({ source: resolvedRecommendations, state: { phase: "error", items: [] } });
    });
    return () => { active = false; };
  }, [resolvedRecommendations]);

  const query = useCallback(async (request: TrackingPageQueryRequest, onComplete?: (isCurrent: () => boolean) => void, options?: { preserveResult?: boolean }) => {
    const currentRequestId = ++requestId.current;
    const preserveResult = options?.preserveResult === true;
    lastQueryRef.current = request;
    // 普通查询进入 loading 以隐藏旧结果；语言切换保留当前物流节点，避免时间线闪没。
    if (!preserveResult) {
      setLocaleRefreshing(false);
      setState({ phase: "loading" });
    }
    try {
      if (loadInitialLocale) {
        const initialization = initializeLocale();
        if (localeLoadRef.current) localeLoadRef.current.queryRequestId = currentRequestId;
        if (!await initialization) return;
      }
      if (currentRequestId !== requestId.current) return;
      const result = live ? await resolvedQuery!(request) : await queryMockTracking(request);
      if (currentRequestId !== requestId.current) return;
      if (isEmptyTrackingPageResult(result)) {
        // 未找到仅更新本次展示状态，不加入最近查询，也不丢弃已有成功查询缓存。
        setState({ phase: "empty", result });
      } else {
        const recent = recentQueryFromRequest(request, result);
        if (preserveResult) {
          if (recent) {
            const selectedIndex = selectedRecentIndexRef.current;
            setRecentQueries((previous) => previous.map((item, index) => index === selectedIndex ? recent : item));
          }
          const shipmentIndex = clampedShipmentIndex(result, selectedShipmentIndexRef.current);
          setState({ phase: "success", result: resultWithShipment(result, shipmentIndex) });
        } else {
          if (recent) {
            setRecentQueries((previous) => mergeRecentQueries(previous, recent));
            setSelectedRecentIndex(0);
            setSelectedShipmentIndex(0);
          }
          // 每笔成功结果默认展示首个包裹；是否有第二层切换入口由实际 shipments 数量决定。
          setState({ phase: "success", result: resultWithShipment(result, 0) });
        }
      }
    } catch {
      if (currentRequestId !== requestId.current) return;
      setState({ phase: "error", error: "We couldn’t retrieve this order right now. Please try again later." });
    }
    if (currentRequestId === requestId.current && preserveResult) setLocaleRefreshing(false);
    // 展示层的滚动等副作用不属于请求失败，不能让回调异常覆盖查询状态。
    onComplete?.(() => currentRequestId === requestId.current);
  }, [initializeLocale, live, loadInitialLocale, resolvedQuery]);
  const queryRef = useRef(query);
  useEffect(() => {
    localeRef.current = locale;
    stateRef.current = state;
    recentQueriesRef.current = recentQueries;
    selectedRecentIndexRef.current = selectedRecentIndex;
    selectedShipmentIndexRef.current = selectedShipmentIndex;
    queryRef.current = query;
  }, [locale, query, recentQueries, selectedRecentIndex, selectedShipmentIndex, state]);
  const setLocale = useCallback((next: Locale) => {
    manualLocaleRevision.current += 1;
    if (next === localeRef.current) return;
    persistLocale(next);
    syncLocaleToUrl(next);
    localeRef.current = next;
    setLocaleState(next);
    // 只重查当前成功结果，并原地更新缓存；未找到或失败不自动换语言再试。
    if (stateRef.current.phase !== "success") return;
    const selected = recentQueriesRef.current[selectedRecentIndexRef.current];
    const last = selected ? requestFromRecentQuery(selected) : lastQueryRef.current;
    if (!last) return;
    setLocaleRefreshing(true);
    void queryRef.current(last, undefined, { preserveResult: true });
  }, []);
  const selectRecentQuery = useCallback((index: number) => {
    const item = recentQueries[index];
    if (!item) return;
    // 直接恢复完整缓存并使在途查询失效，不重发请求，也不调整历史排序。
    requestId.current += 1;
    setLocaleRefreshing(false);
    lastQueryRef.current = requestFromRecentQuery(item);
    // 即使点击的还是同一索引，也表示要求表单恢复该历史项，因此不能只依赖索引变化。
    setSelectionRevision((revision) => revision + 1);
    setSelectedRecentIndex(index);
    setSelectedShipmentIndex(0);
    setState({ phase: "success", result: resultWithShipment(item.result, 0) });
  }, [recentQueries]);
  const selectShipment = useCallback((index: number) => {
    // 第二层属于当前查询结果，不新增第一层历史项；任一查询模式返回多个包裹都可切换。
    // 优先从未投影的历史结果取包裹，避免反复切换时把上一包裹的字段当作结果级回退值。
    const full = recentQueries[selectedRecentIndex]?.result ?? state.result;
    if (!full?.shipments?.[index]) return;
    requestId.current += 1;
    setLocaleRefreshing(false);
    setSelectedShipmentIndex(index);
    setState({ phase: "success", result: resultWithShipment(full, index) });
  }, [recentQueries, selectedRecentIndex, state.result]);
  const reset = useCallback(() => {
    // 重置查单也使旧响应失效；表单输入由各表单管理，不随此处重置。
    // 推荐是页面级独立状态，不在此清空或重新加载。
    requestId.current += 1;
    setLocaleRefreshing(false);
    lastQueryRef.current = null;
    setState({ phase: "idle" });
    setRecentQueries([]);
    setSelectedRecentIndex(0);
    setSelectedShipmentIndex(0);
  }, []);
  const resolveAutoQuery = autoQueryFromUrl ?? Boolean(transport && !injectedQuery);
  const resolvedWatermark = useMemo(
    () => watermark ?? { visible: !shouldHidePoweredBy() },
    [watermark]
  );
  const value = useMemo<TrackingRuntime>(() => ({
    ...state,
    currencySymbol: currencySymbol ?? recommendationCurrencySymbol,
    adPreview,
    resourceResolution,
    reset,
    query,
    recentQueries,
    selectedRecentIndex,
    selectionRevision,
    selectedShipmentIndex,
    selectRecentQuery,
    selectShipment,
    recommendations,
    autoQueryFromUrl: resolveAutoQuery,
    autoQueryDemo,
    storefront,
    watermark: resolvedWatermark,
    locale,
    localeReady,
    localeRefreshing,
    setLocale
  }), [currencySymbol, recommendationCurrencySymbol, adPreview, resourceResolution, reset, autoQueryDemo, storefront, locale, localeReady, localeRefreshing, query, recentQueries, recommendations, resolveAutoQuery, resolvedWatermark, selectRecentQuery, selectShipment, selectedRecentIndex, selectionRevision, selectedShipmentIndex, setLocale, state]);
  return <TrackingRuntimeContext.Provider value={value}>{children}</TrackingRuntimeContext.Provider>;
}

export function useTrackingRuntime() { return useContext(TrackingRuntimeContext); }
