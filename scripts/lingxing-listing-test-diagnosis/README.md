# 领星 ERP Listing 测款诊断助手

[安装或更新油猴脚本](https://raw.githubusercontent.com/wrangler1024/crossborder-userscripts/main/scripts/lingxing-listing-test-diagnosis/lingxing-listing-test-diagnosis.user.js) ｜ [安装 Tampermonkey](../../docs/how-to-install.md)

在[销售 → Listing](https://erp.lingxing.com/erp/listing)查看哪些商品已经出单、哪些商品有货却迟迟没有首单。脚本只读，查询范围取决于当前登录账号的权限。

## 使用方法

1. 在 Listing 页选好店铺及其他筛选条件，点击表格上方的「测款诊断」。默认读取当前筛选的全部页，保留在售 FBA 商品。
2. 需要扩大范围时选择「指定整店」并选店，或选择「全部授权在售店铺」。取消「仅 FBA」或「仅在售」后点「重新诊断」，页面原有筛选仍会限制「当前筛选全部页」。
3. 在总览比较各店铺同龄破零率及样本数。点击一行店铺或一条分型柱，打开单品明细。可按店铺、分型、MSKU、ASIN、品名或负责人继续筛选。
4. Excel 包含整个查询范围的店铺汇总和单品明细。CSV 只含明细。在明细页导出时，明细包含当前筛选命中的所有页。需要保留原始文本时优先选择 Excel。

## 怎样看数据

- 按店铺 ID 和 MSKU 去重。开售日期取自领星「开售时间」，缺失时单独列为待补，排除在破零率分母之外。脚本不会补写日期。
- 开售当天计为在售第 1 天，同日首单耗时记为 0 天。默认 7 天同龄破零率按在售至少 7 天的样本计算，其中首单与开售日期相差不超过 7 天的算作破零。14 天同理。日期按浏览器本地日历计算，首单早于开售的异常记录需复核。
- 沉默款要求当前可售库存大于 0 且没有首单。总览柱按预警、决策、止损分别统计，明细页的 ≥7、≥14、≥21 天是累计筛选，不能相加。阈值可调整。
- 日均销量用近 30 天和近 14 天销量中的较大值除以开售天数，分母最多 30 天。未扣除断货天数。广告花费按商品原币展示，建议结合流量和断货记录核对。
- 仅使用页面已有的店铺和 Listing 查询能力。每次最多查 100 页，每页请求 200 条。若提示读取不完整，请缩小查询范围。导出文件含业务数据，请妥善保管。

## 维护

本目录的 `lingxing-listing-test-diagnosis.user.js` 为独立油猴源码，无需打包。安装链接及自动更新均跟随 main。运行时不需要额外的 API 密钥或本地服务。

在仓库根目录用 Node.js 22 验证，测试使用模拟数据。

```sh
npm ci
node --check scripts/lingxing-listing-test-diagnosis/lingxing-listing-test-diagnosis.user.js
node --test scripts/lingxing-listing-test-diagnosis/tests/userscript.test.js
```
