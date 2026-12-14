// Reuse exactly the same UI and mount logic as the local userscript.
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
const target = process.argv[2];
if (!target) throw Error('Pass the local output directory as an argument.');
import {bundle} from './build.mjs';
const script = await bundle(true);
const html = `<!doctype html>
<html lang="zh-CN" data-reorder-demo="1"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'">
<title>Listing 返单分析助手 | 交互原型</title>
<style>
  *{box-sizing:border-box}body{margin:0;color:#31384c;background:#eff1f6;font:14px/1.6 -apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",sans-serif}
  nav{color:#fff;background:#222938;display:flex;gap:26px;padding:0 22px;align-items:center;height:45px}
  nav b{background:white;color:#293149;align-self:end;padding:9px 28px 8px;border-radius:7px 7px 0 0}
  nav small{margin-left:auto;color:#d3d8e7}
  .sub{background:white;padding:12px 20px;color:#70778d}main{padding:18px 22px}
  .ak-operate-section{display:flex;align-items:center;flex-wrap:wrap;row-gap:6px;margin-bottom:15px}
  .el-button{font:inherit;font-size:13px;display:inline-flex;align-items:center;justify-content:center;padding:6px 12px;height:32px;background:#fff;color:#6c7281;border:1px solid #dbdfe9;border-radius:5px;margin-right:6px}
  #lx-test-diag-btn{color:white;background:linear-gradient(115deg,#4d61db,#7050d8 65%,#8650cc);border-color:transparent;margin:0}
  #lx-reorder-btn{cursor:pointer}#lx-reorder-btn:hover{filter:brightness(1.1)}
  .paper{background:white;border:1px solid #e4e7ee;border-radius:9px;padding:22px;min-height:68vh}
  .paper p{margin:0;color:#666e83}
  .stub{background:linear-gradient(90deg,#dfe5f4 5%,transparent 5% 8%,#edf0f7 8% 23%,transparent 23% 28%,#eeeefa 28% 36%,transparent 36% 43%,#f0f2f7 43% 63%,transparent 63% 71%,#f1f2f9 71% 91%,transparent 91%);height:20px;border-radius:5px;margin:35px 0}
  @media(max-width:800px){.context{display:none}nav{gap:12px}main{padding:12px}}
</style>
</head><body>
<nav><span>销售</span><b>Listing</b><small>返单分析 · 离线演示</small></nav>
<div class="sub">子体　 /　 在售商品　　　全部店铺</div>
<main>
  <div class="ak-operate-section">
    ${['添加商品','配对','自动配对','分配负责人','调价','打印 FNSKU 条码','导入','操作记录','同步','复制','更多','开售时间回填'].map(x=>'<span class="el-button context">'+x+'</span>').join('')}
    <span class="el-button" id="lx-test-diag-btn">测款诊断</span>
  </div>
  <section class="paper"><h3>点击「返单分析」再次打开窗口</h3>
  <p>这是 Listing 工具栏位置示意。只有「返单分析」可操作，全部示例均为模拟数据。</p>
  ${'<div class="stub"></div>'.repeat(9)}</section>
</main>
<script>${script.replace(/<\/script/gi,'<\\/script')}</script></body></html>`;
await mkdir(target,{recursive:true});
await writeFile(resolve(target,'返单分析助手 交互原型.html'),html);
