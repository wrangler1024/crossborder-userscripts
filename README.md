# 🛒 crossborder-userscripts

> 跨境电商团队 · 效率油猴脚本集合

为团队统一维护的 Tampermonkey 用户脚本库。团队成员只需安装一次 Tampermonkey，再安装已开放分发的脚本；脚本通过 `@updateURL` 自动同步后续版本。

> 安全约定：迁移脚本在完成当前平台实测前不直接开放给运营。涉及删除、审核、上下架、议价、库存修改等写入操作的脚本，必须先用测试账号和小批量数据验收。

---

## 📋 已开放分发

| 脚本 | 解决的问题 | 一键安装 |
|---|---|---|
| **X 五彩划线临时修复** | x.com 帖子详情页保存了划线，但正文看不到高亮 | [油猴一键安装](https://raw.githubusercontent.com/wrangler1024/crossborder-userscripts/main/scripts/x-wucai-highlight-fix/x-wucai-highlight-fix.user.js) / [使用说明](./scripts/x-wucai-highlight-fix/README.md) |
| **深孚 ERP 可发货预览** | 按库存归属预览现货与可加工套数，自动扣除待处理 FBA 发货计划并带入新建计划 | [油猴一键安装](https://raw.githubusercontent.com/wrangler1024/crossborder-userscripts/main/scripts/lingxing-ship-ready-preview/lingxing-ship-ready-preview.user.js) / [Chrome 扩展包](https://github.com/wrangler1024/crossborder-userscripts/releases/tag/lingxing-ship-ready-preview-v0.1.19) |
| **领星 ERP 禁用双指滑动后退** | 在领星查看宽表格（如「产品表现」）时，左右拖动误触发浏览器后退 | [一键安装](https://raw.githubusercontent.com/wrangler1024/crossborder-userscripts/main/scripts/lingxing-disable-swipe-back/lingxing-disable-swipe-back.user.js) |
| **领星 ERP 列模板一键应用** | 在领星各列表页的列配置面板里一键载入团队列模版、导入 / 导出配置文件（原名「领星产品表现 列模板一键应用」）；载入只改面板草稿，点原生「保存并应用」才生效 | [油猴一键安装](https://raw.githubusercontent.com/wrangler1024/crossborder-userscripts/main/scripts/lingxing-product-column-preset/lingxing-product-column-preset.user.js) / [功能说明](./scripts/lingxing-product-column-preset/README.md) |
| **领星 FBA 售价试算** | 在 Listing 的定价利润试算弹窗计算清货保本价、清货回款价和新品售价 | [油猴一键安装](https://raw.githubusercontent.com/wrangler1024/crossborder-userscripts/main/scripts/lingxing-clearance-price/lingxing-clearance-price.user.js) / [功能说明](./scripts/lingxing-clearance-price/README.md) |

## 🧪 新开发脚本（待验收）

| 脚本 | 主要用途 | 当前状态 | 一键安装 | 说明 |
|---|---|---|---|---|
| **领星 ERP Listing 返单分析助手** | 统计在售商品返单率、次数和间隔，核对组合商品与跨店首批，按站点或店铺分析并导出 CSV | **v0.7.0 只读版** | [油猴一键安装](https://raw.githubusercontent.com/wrangler1024/crossborder-userscripts/main/scripts/lingxing-listing-reorder/lingxing-listing-reorder.user.js) / [Release](https://github.com/wrangler1024/crossborder-userscripts/releases/tag/lingxing-listing-reorder-v0.7.0) | [使用与指标说明](./scripts/lingxing-listing-reorder/README.md) |
| **领星 ERP Listing 测款诊断助手** | 在「销售 → Listing」对比同龄破零率、沉默款/高潜款/断货明细，并按 FIFO（入库分类账 / 云端 OpenAPI 分类账 / FBA 货件接收三路）直接核算首页库龄分段、精确库龄天数与货值占压（点击单品右侧抽屉看剩余批次、货件号及进出流水），支持窗口最大化与双表/四表 Excel/CSV 导出 | **v0.6.2 只读版** | [油猴一键安装](https://raw.githubusercontent.com/wrangler1024/crossborder-userscripts/main/scripts/lingxing-listing-test-diagnosis/lingxing-listing-test-diagnosis.user.js) / [Release](https://github.com/wrangler1024/crossborder-userscripts/releases/tag/lingxing-listing-test-diagnosis-v0.6.2) | [使用与指标说明](./scripts/lingxing-listing-test-diagnosis/README.md) |
| **领星 ERP Listing 开售时间回填助手** | 按「FBA 可售首次 0→正」口径从库存分类账批量提取 Listing 开售时间候选与收货凭证，支持跨页/整店拉取、二次确认后一键直接回填开售时间（只补空值、不改首单与备注），亦支持导出领星 V357 表 | **v0.2.0·小批量直写验收通过** | **[Tampermonkey 一键安装](https://raw.githubusercontent.com/wrangler1024/crossborder-userscripts/main/scripts/lingxing-listing-onsale-backfill/lingxing-listing-onsale-backfill.user.js)** / [Release](https://github.com/wrangler1024/crossborder-userscripts/releases/tag/lingxing-listing-onsale-backfill-v0.2.0) | [功能与权限说明](./scripts/lingxing-listing-onsale-backfill/README.md) |
| **领星采购计划店铺带入** | 组合产品的采购计划转单时，给拆出的单品行带入原计划店铺 | **v0.1.1 试用** | [油猴一键安装](https://raw.githubusercontent.com/wrangler1024/crossborder-userscripts/main/scripts/lingxing-purchase-plan-store/lingxing-purchase-plan-store.user.js) | [功能与构建说明](./extensions/lingxing-purchase-plan-store/README.md) |
| **FBA 包装数据维护助手** | 导入费用预览报告，沿用领星已有 Listing 配对，核对后维护本地商品包装尺寸和单品毛重 | **v0.1.5·试用版** | [油猴一键安装（支持自动更新）](https://raw.githubusercontent.com/wrangler1024/crossborder-userscripts/main/scripts/lingxing-package-data-assistant/lingxing-package-data-assistant.user.js) / [Chrome 扩展包](https://github.com/wrangler1024/crossborder-userscripts/releases/tag/lingxing-package-data-assistant-v0.1.5) | [安装与功能说明](./extensions/lingxing-package-data-assistant/README.md) |
| **领星 Vine 推广标注助手** | 只读检查 Vine 销售订单，人工确认后小批量标记为推广订单并回读核验；Pending、取消和退款订单按固定口径纳入检查 | **v0.1.4·双渠道已验收** | **[Tampermonkey 一键安装](https://raw.githubusercontent.com/wrangler1024/crossborder-userscripts/main/scripts/lingxing-vine-promotion-assistant/lingxing-vine-promotion-assistant.user.js)** / [Chrome 扩展包](https://github.com/wrangler1024/crossborder-userscripts/releases/tag/lingxing-vine-promotion-assistant-v0.1.4) | [安装、开发与操作说明](./extensions/lingxing-vine-promotion-assistant/README.md) |
| **领星广告创建助手** | Excel 导入、团队治理参数模板（按账号白名单自动区分主管/运营）、库存和建议竞价校验、三活动预览、确认后批量创建 | **v0.11.7** | [油猴一键安装](https://ads.samforo.icu/userscripts/lingxing-ads-assistant/lingxing-ads-assistant.user.js) / [Chrome 安装包](https://github.com/wrangler1024/crossborder-userscripts/releases/tag/lingxing-ads-assistant-v0.11.7) | [功能与开发说明](./extensions/lingxing-ads-assistant/README.md) |
| **Shein Global Selector** | 美国站/墨西哥站搜索页、类目页和集合页选品工作台；支持 GlobalShip/QuickShip、销量、价格、优惠券、星级、官方标签筛选，链接复制与 Excel 导出 | **v0.2.0·只读选品** | **[Tampermonkey v0.2.0](https://raw.githubusercontent.com/wrangler1024/crossborder-userscripts/main/scripts/shein-globalship-selector/shein_globalship_selector.user.js)** / **[Chrome + Comet + HubStudio 通用包](https://github.com/wrangler1024/crossborder-userscripts/releases/download/shein-globalship-selector-v0.2.0/xynigo-shein-globalship-selector-v0.2.0.zip)** | [功能说明](./scripts/shein-globalship-selector/README.md) |
| **Xynigo SHEIN 商品型号助手** | 校验型号与页面售价，生成带审单售价和采价时间的采购链接 | **v0.1.22·试运行** | **[Tampermonkey v0.1.22](https://raw.githubusercontent.com/wrangler1024/crossborder-userscripts/main/scripts/shein-product-variant-helper/shein_product_variant_helper.user.js)** / [扩展源码构建](./scripts/shein-product-variant-helper/README.md) | [功能说明](./scripts/shein-product-variant-helper/README.md) |
| **Xynigo SHEIN 采购售价对比** | 在墨西哥、美国商品页核对审单售价与当前售价，提示下架、售罄及暂不可购买 | **v0.1.4·采购试运行** | **[Chrome / Comet 包](https://github.com/wrangler1024/crossborder-userscripts/releases/download/shein-price-compare-v0.1.4/xynigo-shein-price-compare-v0.1.4.zip)** / **[HubStudio 上传包](https://github.com/wrangler1024/crossborder-userscripts/releases/download/shein-price-compare-v0.1.4/xynigo-shein-price-compare-v0.1.4-hubstudio.zip)** | [安装与维护](./extensions/xynigo-shein-price-compare/README.md) |
| **Xynigo 店小秘提单助手** | 录入采购链接并绑定销售来源，支持手工拆购、金额防重和 XYP2 导入协作 | **v0.12.8·内测试用** | **[Tampermonkey 一键安装](https://raw.githubusercontent.com/wrangler1024/crossborder-userscripts/main/scripts/dxm-purchase-assistant/xynigo_dxm_purchase_assistant.user.js)** / **[Chrome + Comet 通用包](https://github.com/wrangler1024/crossborder-userscripts/releases/download/dxm-purchase-assistant-v0.12.8/xynigo-dxm-purchase-assistant-v0.12.8.zip)** | [功能说明](./extensions/xynigo-dxm-purchase-assistant/README.md) |
| **Xynigo 店小秘物流助手** | 输入或按模板导入订单号、物流单号和物流商渠道，精确匹配后执行首次发货或失败单重提 | **v0.1.14·采购物流试运行** | **[Tampermonkey 一键安装](https://raw.githubusercontent.com/wrangler1024/crossborder-userscripts/main/scripts/dxm-logistics-assistant/xynigo_dxm_logistics_assistant.user.js)** / **[Chrome + Comet 通用包](https://github.com/wrangler1024/crossborder-userscripts/releases/download/dxm-logistics-assistant-v0.1.14/xynigo-dxm-logistics-assistant-v0.1.14.zip)** | [安装与功能说明](./extensions/xynigo-dxm-logistics-assistant/README.md) |
| **Xynigo SHEIN 采购助手** | 从本机 Xynigo 主执行器按订单读取收件信息，在 SHEIN 墨西哥结算页填写并回读校验；不自动保存、继续结算或支付 | **v0.5.2·本机协同测试版** | **[Chrome + Comet + HubStudio 通用包](https://github.com/wrangler1024/crossborder-userscripts/releases/download/shein-purchase-assistant-v0.5.2/xynigo-shein-purchase-assistant-v0.5.2.zip)** | [安装与功能说明](./extensions/xynigo-shein-purchase-assistant/README.md) |
| **Xynigo SHEIN 验证码解题助手** | 自动识别 SHEIN 九宫格验证码，按弹窗题目动态选图；提供页面解题状态、统计回放和多视觉模型配置 | **v0.4.0·墨西哥站试运行** | **[Tampermonkey v0.4.0](https://raw.githubusercontent.com/wrangler1024/crossborder-userscripts/main/scripts/shein-captcha-solver/xynigo_shein_captcha_solver.user.js)** / **[Chrome + Comet 通用包](https://github.com/wrangler1024/crossborder-userscripts/releases/download/shein-captcha-solver-v0.4.0/xynigo-shein-captcha-solver-v0.4.0.zip)** | [安装与功能说明](./extensions/xynigo-shein-captcha-solver/INSTALL.md) |
| **Xynigo 店小秘履约时效助手** | 在店小秘物流追踪-已签收面板一键统计备货/揽收/尾程/运输/履约时效，监控“上网早于下单”的发货异常；六维筛选与 CSV 导出，全程只读 | **v0.1.16·功能验收通过** | **[Tampermonkey v0.1.16](https://raw.githubusercontent.com/wrangler1024/crossborder-userscripts/main/scripts/dxm-fulfillment-timing/xynigo_dxm_fulfillment_timing.user.js)** / **[Chrome + Comet 通用包](https://github.com/wrangler1024/crossborder-userscripts/releases/download/dxm-fulfillment-timing-v0.1.16/xynigo-dxm-fulfillment-timing-v0.1.16.zip)** | [安装与功能说明](./extensions/xynigo-dxm-fulfillment-timing/INSTALL.md) |
| **SHEIN 店铺接码助手** | SHEIN 登录首次自动发码或人工获取验证码后，轮询店铺独立接码链接并自动填入验证码，确认登录由运营手动完成 | **v0.1.1·HubStudio 验收可用** | **[Tampermonkey v0.1.1](https://raw.githubusercontent.com/wrangler1024/crossborder-userscripts/main/scripts/shein-store-otp-assistant/xynigo_shein_store_otp_assistant.user.js)** / **[Chrome + HubStudio 通用包](https://github.com/wrangler1024/crossborder-userscripts/releases/download/shein-store-otp-assistant-v0.1.1/xynigo-shein-store-otp-assistant-v0.1.1.zip)** | [功能说明](./extensions/xynigo-shein-store-otp-assistant/README.md) |

## 🧪 前 IT 脚本迁移区（待验收）

以下脚本从原公司业务工具仓库迁移，源码已纳入本仓库并切换自动更新地址。状态为“暂停分发”的脚本不得直接发给运营安装。

| 脚本 | 主要用途 | 当前状态 | 说明 |
|---|---|---|---|
| Amazon 搜索页加载全部商品 | 合并全部搜索分页、清理部分广告位 | 待验收 | [说明](./scripts/amazon-all-products-on-one-page/README.md) |
| Amazon 物流验证 | 批量查询物流号并导出 Excel | 业务口径待确认 | [说明](./scripts/amazon-track/README.md) |
| 店小秘 ASIN 转链接 | 按订单国家生成 Amazon 商品链接 | 待验收 | [说明](./scripts/asin-to-link/README.md) |
| 店小秘删除图片 | 批量删除指定页之后的图片 | **暂停分发·高风险** | [说明](./scripts/dxm-delete-image/README.md) |
| Samforo 工具箱 | 店小秘、Amazon、TikTok、1688、物流综合辅助 | 待拆分验收 | [说明](./scripts/dxm-erp-review-assistant/README.md) |
| 店小秘批量发缺货 | 批量提交 SHEIN 虚拟发货缺货 | **暂停分发·高风险** | [说明](./scripts/dxm-send-out-of-stock/README.md) |
| 店小秘批量填写跟踪号 | 把剪贴板物流号依次填入发货窗口 | 待验收 | [说明](./scripts/dxm-ship-without-order/README.md) |
| 店小秘提取品牌词 | 从 SHEIN 商品标题提取疑似品牌首词 | 待验收 | [说明](./scripts/extract-brand-words/README.md) |
| 妙手 SHEIN 采集箱工具 | 原计划处理指定站点商品 | **暂停分发·代码未完成** | [说明](./scripts/miaoshou-europe-cjx/README.md) |
| 妙手批量采集 | 根据 Amazon 链接提取变体并尝试触发采集 | **暂停分发·依赖待确认** | [说明](./scripts/ms-batch-plugin-collection/README.md) |
| OZON 批量修改库存 | 批量设置当前商品库存 | **暂停分发·高风险** | [说明](./scripts/ozon-modify-inventory/README.md) |
| 店小秘核价审核助手 | 抓取 Amazon 价格并写备注、审核订单 | **暂停分发·旧财务口径** | [说明](./scripts/price-assistant/README.md) |
| SHEIN 批量议价 | 批量接受平台建议价 | **暂停分发·高风险** | [说明](./scripts/shein-agree-to-negotiate-price/README.md) |
| SHEIN 导出议价待确认 | 导出议价数据到 Excel | 待验收 | [说明](./scripts/shein-export-pending-confirmation/README.md) |
| SHEIN 提取活动 SKC | 导出当天零点前上架的 SKC | 待验收 | [说明](./scripts/shein-extract-product-list/README.md) |
| SHEIN 批量上下架 | 按站点和 SKC 批量修改上下架状态 | **v2.0.0·安全改造完成·待测试店验收** | [HubStudio / Chrome 测试包](https://github.com/wrangler1024/crossborder-userscripts/releases/download/shein-batch-shelf-v2.0.0/xynigo-shein-batch-shelf-v2.0.0.zip) / [说明](./scripts/shein-batch-shelf/README.md) |

---

## 🚀 快速开始（团队新人必读）

1. **装 Tampermonkey**（一次性）—— 见 [安装教程](./docs/how-to-install.md)
2. **点“已开放分发”脚本旁的「一键安装」** —— Tampermonkey 自动弹确认框，点安装即可
3. 完事。打开目标网站直接用

详细的图文教程和常见问题：👉 **[docs/how-to-install.md](./docs/how-to-install.md)**

---

## 📁 仓库结构

```
crossborder-userscripts/
├── README.md                # 你现在看的这个
├── docs/
│   └── how-to-install.md    # Tampermonkey 安装图文教程
├── extensions/              # Chrome/HubStudio 通用扩展打包配置
└── scripts/
    └── <脚本名>/
        ├── README.md        # 脚本说明 + 原理 + 已知限制
        └── <脚本名>.user.js # 脚本本体
```

后续新增脚本都按 `scripts/<脚本名>/` 这个结构组织，每个脚本自带独立说明文档。迁移脚本完成实测后，才从“待验收”移动到“已开放分发”。

---

## 🔧 技术约定（给脚本作者）

为了保证脚本能在团队内稳定分发和自动更新，新增脚本时请遵守：

- 文件名以 **`.user.js`** 结尾 —— 浏览器/Tampermonkey 据此识别为用户脚本，点击链接才会触发自动安装框
- **必须有 `@version`**，每次修改递增
- **必须配置 `@downloadURL` 和 `@updateURL`**，指向本仓库的 raw 链接，保证自动更新可用：
  ```
  https://raw.githubusercontent.com/wrangler1024/crossborder-userscripts/main/scripts/<脚本名>/<脚本名>.user.js
  ```
- 用 `@match` 精确限定生效域名，避免影响其他网站
- 推荐加 `@icon`（可用 Google Favicon 服务），方便团队成员在脚本列表辨认
- 每个脚本独立子目录，配 `README.md` 说明用途、原理和已知限制

---

## 🤝 贡献与反馈

- Bug 反馈 / 需求建议：[提交 Issue](https://github.com/wrangler1024/crossborder-userscripts/issues)
- 欢迎团队成员提交 PR 补充新脚本

---

## 📄 License

[MIT](./LICENSE) —— 自由使用、修改、分发。
