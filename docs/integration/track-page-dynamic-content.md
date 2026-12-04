# Track Page 动态内容改动说明

本次修改针对 `@standhigher/besttrack-page-extension` 的 Ready-to-go 模板，补齐旧 Shopify Track Page 的广告位显示契约，并增加独立推荐商品加载入口。

本页同时记录三套模板共用的 Shopify 商品规格映射，以及 Ready-to-go 包裹内容的规格展示样式。

## 改动范围

### 1. 新增广告数据类型

`TrackingPageQueryResult` 和 `TrackingPageShipment` 新增可选的 `ad` 字段：

```ts
type TrackingPageAd = {
  imageUrl: string
  href?: string
  alt?: string
}
```

该字段是查询结果中的临时数据，不会写入 `PageDocument` 或区块 props。

### 2. Ready-to-go 广告位

`Delivery` 区块现在会读取 `result.ad`：

- 有合法图片地址时渲染广告图片。广告位与 BestTrack 宿主统一为 16:9，最大宽度 500px，窄屏随容器缩小；图片按 `object-fit: fill` 拉伸铺满。画布、预览、发布页与右侧图片预览使用相同比例。
- 有 `href` 时使用新窗口打开链接。
- 没有广告数据时整个广告位隐藏，和旧页面的 `ad_config?.image_url` 逻辑一致。编辑器同样不显示空占位。

图片和链接都经过包内安全 URL 处理，不把原始接口对象直接交给 DOM。

### 3. 推荐商品独立于查单

推荐商品对齐原 Track Page 首页 `RecommendationsCarousel`：页面挂载即请求，不要求先点查询。有 `transport` 时默认 `POST /products/recommend`；也可以传入 `queryRecommendations`。没有 live loader 时，编辑器画布仍显示静态预览商品，方便摆放区块；Mock 预览不展示这组占位，只有区块里配置了推荐商品才渲染。推荐为空或失败时线上区块隐藏，查单失败也不收起已显示的推荐。

```tsx
<ReadyToGoRuntimeProvider query={query} queryRecommendations={queryRecommendations}>
  <WebRenderer document={document} registry={registry} />
</ReadyToGoRuntimeProvider>
```

```ts
type TrackingPageRecommendationsQuery = () => Promise<TrackingPageRecommendation[]>
```

宿主应提供引用稳定的函数；函数更换时重新加载，并忽略旧请求结果。缓存和网络重试仍由宿主实现。

业务宿主应在受信任的 storefront host 中请求推荐商品，然后将结果转换为：

```ts
{
  id,
  title,
  description,
  imageUrl,
  href,
  price
}
```

编辑器画布继续使用包内 preview fixture。商家选品快照可带 `{ amount, currencyCode }` 展示价，编辑器、预览和已配置的线上页面继续使用这份快照。宿主选品器需保存正确的价格最小货币单位与币种。未配置商品时，线上页面读取独立推荐接口的结果。本次仅适配货币符号，商品来源、顺序和价格优先级保持原有规则。

### 4. 包裹商品标题与规格

`mapShopifyTrackQueryResponse` 通过 `toOrderItems()` 将每个包裹的 `package_items` 转换为 `TrackingPageOrderItem`。后端继续使用 `variant_title`，前端复用现有 `description` 字段承载规格：

```text
package_items[].title         → orderItems[].title（原样保留）
package_items[].variant_title → orderItems[].description（去除首尾空格并过滤默认规格）
```

接口入口先将 `variant_title` 的 `null` 和缺失值归一化为空字符串。映射时对规格执行 `trim()`，结果为空或精确等于 `Default Title` 时，`description` 为 `undefined`。隐藏规则只作用于 `variant_title`，不裁剪或过滤商品 `title`。

| 后端 `title` | 后端 `variant_title` | 前端 `title` | 前端 `description` |
| --- | --- | --- | --- |
| `Snowboard` | `Black / XL` | `Snowboard` | `Black / XL` |
| `Snowboard` | ` Black / XL ` | `Snowboard` | `Black / XL` |
| `Snowboard` | `Default Title` | `Snowboard` | `undefined` |
| `Snowboard` | ` Default Title ` | `Snowboard` | `undefined` |
| `Snowboard` | 空字符串、纯空白、`null` 或字段缺失 | `Snowboard` | `undefined` |
| `Default Title` | `Black` | `Default Title` | `Black` |

Ready-to-go 的 `PackageContents` 继续使用现有组件结构，展示顺序为商品标题、可选规格、数量与 Reorder。标题为 **14px**；规格为 **12px**、固定灰色 **`#64748b`**，不随模块的黑白文本颜色切换。规格保持单行、不换行，超出容器宽度时显示省略号，不提供悬浮提示或原生 `title` 提示；仅通过 CSS 截断显示，完整文本仍保留在数据中。没有规格时不渲染描述段落，也不生成空行。商品标题的截断、悬停提示及图片替代文本只使用商品标题。

三套模板共用这份商品映射，Branded / Sales 沿用各自已有的 `description` 展示布局。图片、数量、商品 ID 和 Reorder 地址的映射保持原有规则；切换包裹时商品标题、规格、图片、数量和链接一起更新，切回时从当前查询结果恢复，无需重新请求。

宿主通过 `transport` 或 `mapShopifyTrackQueryResponse` 取得上述映射；自定义 `query` 返回展示模型时，应分别提供 `title` 与 `description`。这些字段只保存在 Runtime 查询结果中，无需新增 `variantTitle` 字段或迁移 `PageDocument`。

## 宿主接入要求

物流查询 host 需要将旧接口返回的：

```json
{
  "ad_config": {
    "image_url": "https://cdn.example/promo.png",
    "link_url": "https://shop.example/promo"
  }
}
```

转换为：

```ts
{
  ad: {
    imageUrl: ad_config.image_url,
    href: ad_config.link_url
  }
}
```

推荐商品仍由 host 的 `transport.post` 或 `queryRecommendations` 发请求。Ready-to-go 在传入 `transport` 时按原页面调用 `POST /products/recommend`，请求体 `{ page: 1, page_size: 20 }`，与查单并行，失败时隐藏推荐区块。App Proxy Base Path 仍由宿主按店铺配置添加，例如 `/apps/bestrack-test/products/recommend`，不能在包内写死。也可以自行传入 `queryRecommendations`。

推荐响应在 `data` 顶层沿用字段名 `currencyCode`，其值现为货币符号，例如 `$`、`€`、`৳`；接口外层格式保持不变：

```json
{
  "code": 0,
  "msg": "ok",
  "data": {
    "currencyCode": "€",
    "products": [
      {
        "id": "gid://shopify/Product/9",
        "title": "Travel tote",
        "variants": [{ "price": "12.00" }]
      }
    ]
  },
  "trace_id": "..."
}
```

旧推荐请求不要并入物流查询的 loading/error 状态。没有 `onlineStoreUrl` 时回退到 `/products/:handle`。价格优先取商品价，没有则取第一个变体价。直接拼接 `data.currencyCode` 符号与价格字符串，例如 `€ 12.00`、`৳ 1025.00`；不解析 ISO 币种，不换算最小单位，不添加千分位或改变小数位。

Ready-to-go、Branded、Sales 的推荐卡片共用该显示规则。符号缺失或价格无效时仅隐藏价格、保留商品卡片。接口商品及 `displayPrice` 仅保存在 Runtime，不写入 `PageDocument`。图片和跳转地址应是公开 HTTPS 地址，相对商品路径会在浏览器中解析为当前 origin。

### Ready-to-go 店铺货币符号（0.5.37）

宿主可将店铺信息中的 `currency_symbol` 传给 `ReadyToGoRuntimeProvider` 的可选 `currencySymbol` 属性。推荐快照会随该属性更新显示符号；C 端未显式传入时，使用推荐响应 `data.currencyCode` 的符号。金额仍来自原有快照，按快照币种确定小数位，不改变商品来源和价格优先级。没有有效符号时回退到快照币种的默认显示。

```tsx
<ReadyToGoRuntimeProvider currencySymbol={shopInfo.currency_symbol} queryRecommendations={queryRecommendations}>
  <WebRenderer document={document} registry={registry} />
</ReadyToGoRuntimeProvider>
```

该属性仅覆盖展示符号，金额最小单位与小数位仍由快照 `currencyCode` 决定，不进行汇率转换，不改写选品快照或 `PageDocument`。包不请求店铺信息，鉴权与缓存仍由宿主负责；Ready-to-go、Branded、Sales 共用符号规则。

## 0.4.0 接入历史

本次修改的是包仓库的 `0.4.0` 源码，尚未发布 npm。主项目 `bast Tack` 仍使用 `0.3.0` 和已有查询补丁，因此不能直接使用新增的 `queryRecommendations` 属性。

主项目应对齐原 Shopify Track Page 查询，而不是继续手写一套请求体：

1. Ready-to-go Provider 改用 `transport={{ post }}`，让包发送 `{ order_number, email, tracking_number, lang }` 和 `/track/query?_t=`。
2. `post` 只补 App Proxy 前缀、鉴权和超时；不要把订单号塞进 `trackingNumber`。
3. 需要独立推荐时使用默认 `transport` 推荐请求，或显式传入 `queryRecommendations`。
4. 检查 `destination`、结构化价格和水印覆盖等契约变化，再移除 `0.3.0` 补丁。

本次未修改 Core、区块 ID、模板版本或文档 schema；已有发布文档无需因新增可选广告字段做迁移。广告仅在 Ready-to-go 的 Delivery 中渲染，Branded / Sales 尚未增加广告布局。

## 验证

新增测试覆盖：

- 查询成功后广告图片和跳转地址正确渲染。
- 没有 `ad` 时线上和编辑器广告位都保持隐藏。
- 商品规格独立映射，普通规格、首尾空格、`Default Title`、空字符串、纯空白、`null` 和字段缺失均符合上述规则，商品标题原样保留。
- Ready-to-go 规格在黑白模块背景下均保持灰色 12px，标题为 14px；没有规格时不生成描述行。
- 多包裹切换与恢复时，规格、图片、数量和 Reorder 地址同步变化，且不会重复查询。
