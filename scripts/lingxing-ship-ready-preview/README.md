# 深孚 ERP 可发货预览油猴版

在已启用 Tampermonkey 的浏览器中打开[一键安装链接](https://raw.githubusercontent.com/wrangler1024/crossborder-userscripts/main/scripts/lingxing-ship-ready-preview/lingxing-ship-ready-preview.user.js)，确认安装后刷新领星库存明细页。已安装原生扩展的浏览器只需启用其中一种。

后续版本按 Tampermonkey 的更新设置检查，也可在管理面板手动检查更新。仓库、店铺和商品范围沿用当前领星账号权限。[使用说明](../../extensions/lingxing-ship-ready-preview/README.md)

原生扩展目录是源码。运行 `python3 scripts/lingxing-ship-ready-preview/build.py` 生成单文件油猴脚本、更新元数据和 Chrome ZIP。运行同一命令加 `--check` 可只读检查油猴文件与源码一致。
