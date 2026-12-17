# Ready-to-go Split 模板

## 背景和动机

模版中心需要新增一套模板。查询区不再用 Tab 切换，而是把 Tracking Number 和 Order Number 同时铺开；进度、配送、推荐和查单逻辑继续复用 Ready-to-go。铺开样式对齐参考图：标题在卡片外，左侧订单+邮箱，中间虚线「or」，右侧运单号。

## 关键挑战和分析

- 两套模板共用 `besttrack.ready-to-go.*` 区块，避免复制业务逻辑。
- 查询区块用 `props.queryLayout: "spread"` 区分布局；原 Ready-to-go 文档不写该字段，保持 Tab。
- 铺开后两侧各自提交，仍走 `useTrackingQueryForm` 的 trim + 非空校验。
- 画布 Split 编辑器不能调用 `useTrackingCopy`（无 RuntimeProvider）。

## 高层任务拆分

1. 注册 `besttrack.ready-to-go-split` 并在模版中心展示。
2. 查询区铺开 Tracking Number / Order Number。
3. 用测试覆盖模板注册、两侧提交和画布预览。
4. 铺开查询区改成参考图的卡片布局。

## 项目状态看板

- [x] Split 模板注册与模版中心入口
- [x] 查询区铺开布局
- [x] 测试与浏览器验证
- [x] 铺开查询区对齐参考图（待用户确认外观）

## 执行者反馈或请求帮助

铺开查询区已改成参考图结构：标题在卡片外，左订单号+邮箱，中虚线 or，右运单号；输入和按钮更紧凑，Powered by 靠右。原 Ready-to-go 仍是 Tab。请打开预览确认后标记完成。

- Split 预览：http://localhost:3000/templates/besttrack.ready-to-go-split/preview
- 原 Ready-to-go：http://localhost:3000/templates/besttrack.ready-to-go/preview
