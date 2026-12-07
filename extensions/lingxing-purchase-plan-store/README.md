# 领星采购计划店铺带入

安装 Tampermonkey 后，点击 [油猴一键安装](https://raw.githubusercontent.com/wrangler1024/crossborder-userscripts/main/scripts/lingxing-purchase-plan-store/lingxing-purchase-plan-store.user.js)。确认安装后刷新领星页面。油猴通过脚本内的更新地址检查后续版本。

也可在 Chrome 或 Ego 的扩展管理页面选择「加载未打包的扩展程序」，加载本目录。

在领星「采购 → 采购计划」勾选计划，选择「生成单据 → 生成采购单」。当采购模式为「单品采购」时，插件把组合产品原采购计划的店铺填入对应的单品行。直接进入时已经选中「单品采购」也会自动带入。

已有店铺保留。原计划店铺为空、单品关联不到唯一的原计划店铺、店铺不在当前账号可选范围时，该行留给采购人员选择。采购可以修改或清空已带入的店铺，并使用领星「预览」核对后按原流程提交。

## 构建与测试

修改 `autofill.js` 后更新 `manifest.json` 中的版本，再从仓库根目录生成油猴脚本与更新文件。

```sh
node scripts/lingxing-purchase-plan-store/build-userscript.mjs
node --test extensions/lingxing-purchase-plan-store/autofill.test.js
```
