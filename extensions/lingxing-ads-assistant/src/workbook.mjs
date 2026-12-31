import {parseRows,HEADERS,MODEL_VERSION} from './model.mjs';
import {DETAIL_HEADERS,DETAIL_PARAMETERS,DETAIL_TEMPLATE_FILENAME,detailDefaultRow} from './template-spec.mjs';
import {STANDARD_TEMPLATE,STANDARD_TEMPLATE_ID,TEMPLATE_SITE_ORDER,TEMPLATE_CURRENCIES,TEMPLATE_STRATEGY_LABELS,TEMPLATE_KW_MATCH_LABELS,TEMPLATE_TARGET_MATCH_LABELS,normalizeTemplate,computeTemplateFallbackBase,formatTemplateTargetRange} from './templates.mjs';
import {finalPreviewPlans} from './preview.mjs';
export const MAX_FILE_BYTES=5*1024*1024;
export function readWorkbook(XLSX,bytes,name='input.xlsx') {
  if(!/\.xlsx$/i.test(name))throw new Error('请使用.xlsx文件；其他格式请在Excel中另存为.xlsx');
  if(bytes.byteLength>MAX_FILE_BYTES)throw new Error('文件超过5MB，请拆分后导入');
  const book=XLSX.read(bytes,{type:'array',cellFormula:true,sheetRows:505,dense:false});
  if(!book.SheetNames.length)throw new Error('没有可读取的工作表');
  return book;
}
export function readSheet(XLSX,book,sheetName,template=null) {
  const sheet=book.Sheets[sheetName];if(!sheet)throw new Error('工作表不存在');
  const declared=sheet['!fullref']||sheet['!ref'];
  if(declared&&XLSX.utils.decode_range(declared).e.r>=505)throw new Error('工作表超过500款，请分批或清理多余格式行');
  const formulas=new Set();
  for(const [address,cell] of Object.entries(sheet))if(!address.startsWith('!')&&cell.f){const p=XLSX.utils.decode_cell(address);formulas.add(`${p.r}:${p.c}`)}
  const matrix=XLSX.utils.sheet_to_json(sheet,{header:1,raw:false,defval:'',blankrows:true});
  return parseRows(matrix,{sheet:sheetName,formulaCells:formulas,template});
}
export function templateWorkbook(XLSX) {
  const book=XLSX.utils.book_new();const sheet=XLSX.utils.aoa_to_sheet([HEADERS]);
  sheet['!cols']=[{wch:24},{wch:28},{wch:16},{wch:42},{wch:26}];
  XLSX.utils.book_append_sheet(book,sheet,'待校验商品');return book;
}
export function detailTemplateFilename(template=null){
  const tpl=template?normalizeTemplate(template):STANDARD_TEMPLATE;
  if(tpl.id===STANDARD_TEMPLATE_ID)return DETAIL_TEMPLATE_FILENAME;
  const safe=String(tpl.name||'').replace(/[\\/:*?"<>|\r\n]+/g,'').replace(/\s+/g,'-').replace(/^-+|-+$/g,'').slice(0,32);
  return safe?`广告创建详细参数模板-${safe}.xlsx`:DETAIL_TEMPLATE_FILENAME;
}
export function detailedTemplateWorkbook(XLSX,template=null){
  const tpl=template?normalizeTemplate(template):STANDARD_TEMPLATE;
  const round2=v=>(Math.floor(Number(v)*100+1e-8)/100).toFixed(2);
  const pct=v=>Math.round(Number(v)*100);
  const book=XLSX.utils.book_new();
  const importRows=[DETAIL_HEADERS,...Array.from({length:75},()=>detailDefaultRow())];
  const importSheet=XLSX.utils.aoa_to_sheet(importRows);
  importSheet['!cols']=[{wch:22},{wch:26},{wch:16},{wch:34},{wch:22},...DETAIL_PARAMETERS.map(()=>({wch:15}))];
  XLSX.utils.book_append_sheet(book,importSheet,'广告导入');
  const strategyLabel=TEMPLATE_STRATEGY_LABELS[tpl.strategy]||'动态竞价-只降低';
  const kwMatchLabel=TEMPLATE_KW_MATCH_LABELS[tpl.channels.keywords.matchType]||'广泛匹配';
  const tgtMatchLabel=TEMPLATE_TARGET_MATCH_LABELS[tpl.channels.targets.matchType]||'扩展定位';
  const kwLimit=tpl.channels.keywords.maxCount===null?'不限制':`1–${tpl.channels.keywords.maxCount}个`;
  const tgtLimit=formatTemplateTargetRange(tpl.channels.targets.minCount??null,tpl.channels.targets.maxCount??null);
  const siteRows=TEMPLATE_SITE_ORDER.map(code=>{
    const s=tpl.sites[code],cur=TEMPLATE_CURRENCIES[code];
    const fbAuto=computeTemplateFallbackBase(tpl,code,'auto');
    const fbKw=computeTemplateFallbackBase(tpl,code,'keywords');
    return [code,cur,Number(s.budget),`${round2(fbAuto.base)}（${fbAuto.label}）`,`${round2(fbKw.base)}（${fbKw.label}）`,Number(s.maxBid)];
  });
  const paramRows=[
    ['广告创建详细参数模板（已同步当前插件模板）'],
    [`当前参数模板：${tpl.name} (${tpl.version}) · 维护人：${tpl.owner||'团队标准基线'} · 竞价策略：${strategyLabel}`],
    ['只填写“广告导入”前五列（店铺/MSKU/ASIN/KEYWORDS/TARGET_ASIN），右侧参数列保留“按当前模板”或留空即可；上传后一律按插件顶部当前选中的参数模板生效，请勿手改右侧参数列。'],
    [],
    ['站点','币种','单活动日预算','自动/ASIN兜底价','关键词兜底价','安全竞价上限'],
    ...siteRows,
    [],
    ['竞价倍率与梯度',`自动紧密/同类 ×${pct(tpl.bidRules.autoCloseSubMult)}%｜自动宽泛/关联 ×${pct(tpl.bidRules.autoLooseCompMult)}%（缺建议价梯度 ×${pct(tpl.bidRules.autoLooseCompFallbackMult)}%）｜关键词 ×${pct(tpl.bidRules.keywordMult)}%｜商品定位 ×${pct(tpl.bidRules.targetMult)}%`],
    ['广告位加价与库存',`顶部 ${tpl.placements.top}% / 其余搜索 ${tpl.placements.rest}% / 商品页 ${tpl.placements.product}%｜允许直接启用的最低可售库存 ${tpl.risk.minEnableStock} 件`],
    ['渠道与数量规则',`自动：${tpl.channels.auto.enabled?'开启':'关闭'}（后缀 ${tpl.channels.auto.suffix}）｜关键词：${tpl.channels.keywords.enabled?'开启':'关闭'}（${kwMatchLabel}，${kwLimit}，后缀 ${tpl.channels.keywords.suffix}）｜商品定位：${tpl.channels.targets.enabled?'开启':'关闭'}（${tgtMatchLabel}，${tgtLimit}，后缀 ${tpl.channels.targets.suffix}）`],
    [],
    ['手填区与占位参数列说明'],
    ['字段','默认值／填写要求','处理规则'],
    ['店铺','必填','领星广告页面的完整店铺名，兼容旧表头SITE'],
    ['MSKU','必填','主推子体MSKU；一个父产品只选一个主推子体'],
    ['ASIN','必填','与MSKU对应的10位子ASIN，无变体填自身'],
    ['KEYWORDS','选填',`填写时${kwLimit}（${kwMatchLabel}），单元格内换行；留空跳过关键词活动`],
    ['TARGET_ASIN','选填',`填写时${tgtLimit}（${tgtMatchLabel}），单元格内换行；兼容TARGET_ASINS；留空跳过商品定位活动`],
    ...DETAIL_PARAMETERS.map(p=>[p.name,p.value||'留空',p.note])
  ];
  const paramSheet=XLSX.utils.aoa_to_sheet(paramRows);
  paramSheet['!cols']=[{wch:18},{wch:22},{wch:18},{wch:22},{wch:22},{wch:16}];
  XLSX.utils.book_append_sheet(book,paramSheet,'默认参数');
  return book;
}
export function csvCell(v){let value=String(v??'');if(/^[=+\-@\t\r]/.test(value))value="'"+value;return '"'+value.replaceAll('"','""')+'"'}
export function previewCsv(plans){
  const rows=[['店铺','站点','MSKU','ASIN','可售库存','活动名','广告组名','币种','活动日预算','组默认价','投放类型','目标','建议下限','原始计算值','预览竞价','计价依据','来源说明','读取时间']];
  for(const p of plans)for(const c of p.campaigns)for(const g of c.groups)for(const t of g.targets)rows.push([p.shop,p.country,p.product.msku,p.product.asin,p.product.stock,c.name,g.name,c.currency,c.budget,g.defaultBid,t.type,t.value||t.label,t.lower,t.raw,t.bid,t.rule,t.note||t.source,t.quotedAt||p.fetchedAt]);
  return '\uFEFF'+rows.map(r=>r.map(csvCell).join(',')).join('\r\n');
}
export function previewDocument(records){
  return {previewOnly:true,selectionSource:'current-preview',model:MODEL_VERSION,plans:finalPreviewPlans(records),excluded:records.filter(r=>r.status==='skipped').map(r=>({row:r.row,msku:r.msku,reason:'当前预览未选择任何投放渠道'})),issues:records.filter(r=>!['ready','skipped'].includes(r.status)).map(r=>({row:r.row,sheet:r.sheet,msku:r.msku,status:r.status,issues:[...(r.issues||[]),r.error].filter(Boolean),channels:r.plan?.channels?.filter(c=>c.status==='blocked')||Object.entries(r.channelIssues||{}).filter(([,issues])=>issues.length).map(([key,issues])=>({key,status:'blocked',reason:issues.join('；')}))}))};
}
function formatWorkbookTimestamp(value){
  if(!value)return '';
  const d=value instanceof Date?value:new Date(value);
  if(!Number.isFinite(d.getTime()))return String(value);
  const pad=n=>String(n).padStart(2,'0');
  return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}
export function executionReportFilename({scope='current',failedOnly=false,now=new Date()}={}){
  const d=now instanceof Date?now:new Date(now);
  const pad=n=>String(n).padStart(2,'0');
  const stamp=Number.isFinite(d.getTime())?`${d.getFullYear()}${pad(d.getMonth()+1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}`:'export';
  if(failedOnly)return `广告创建失败MSKU-${stamp}.xlsx`;
  return `广告创建结果-${scope==='current'?'当前批次':'全部记录'}-${stamp}.xlsx`;
}
export function executionReportWorkbook(XLSX,report,{failedOnly=false}={}){
  const book=XLSX.utils.book_new();
  const issueRows=Array.isArray(report?.issueRows)?report.issueRows:[];
  const mskuSummaries=Array.isArray(report?.mskuSummaries)?report.mskuSummaries:[];
  const issueProducts=Array.isArray(report?.issueProducts)?report.issueProducts:[];
  const allRows=Array.isArray(report?.rows)?report.rows:[];
  const issueHeaders=['店铺','站点','MSKU','ASIN','活动类型','活动名称','当前状态','失败/异常原因','目标数','已生成活动ID','批次时间','最后更新时间'];
  const issueSheet=XLSX.utils.aoa_to_sheet([
    issueHeaders,
    ...issueRows.map(r=>[
      String(r.shop||''),String(r.country||''),String(r.msku||''),String(r.asin||''),
      String(r.channelLabel||''),String(r.campaignName||''),String(r.statusLabel||''),
      String(r.message||''),Number.isFinite(r.targetCount)?r.targetCount:0,
      String(r.campaignId||''),String(r.batchTime||''),formatWorkbookTimestamp(r.updatedAt||r.startedAt)
    ])
  ]);
  issueSheet['!cols']=[{wch:22},{wch:8},{wch:24},{wch:14},{wch:12},{wch:44},{wch:12},{wch:38},{wch:8},{wch:20},{wch:20},{wch:20}];
  XLSX.utils.book_append_sheet(book,issueSheet,'失败与待核对MSKU');

  const summaryHeaders=['店铺','站点','MSKU','ASIN','是否含失败/异常','总活动数','已完成','失败/异常','进行中','待提交','自动广告','广泛关键词','扩展ASIN','失败渠道与原因'];
  const summaryList=failedOnly?issueProducts:mskuSummaries;
  const summarySheet=XLSX.utils.aoa_to_sheet([
    summaryHeaders,
    ...summaryList.map(g=>[
      String(g.shop||''),String(g.country||''),String(g.msku||''),String(g.asin||''),
      g.issueCount>0?'是':'否',g.totalCount,g.completeCount,g.issueCount,g.pendingCount,g.readyCount,
      String(g.channels?.AUTO||'—'),String(g.channels?.BROAD||'—'),String(g.channels?.EXPANDED_ASIN||'—'),
      String(g.issueDetail||'')
    ])
  ]);
  summarySheet['!cols']=[{wch:22},{wch:8},{wch:24},{wch:14},{wch:14},{wch:10},{wch:8},{wch:10},{wch:8},{wch:8},{wch:12},{wch:12},{wch:12},{wch:46}];
  XLSX.utils.book_append_sheet(book,summarySheet,failedOnly?'失败MSKU汇总':'按MSKU汇总');

  if(!failedOnly){
    const detailHeaders=['店铺','站点','MSKU','ASIN','活动类型','活动名称','目标数','币种','日预算','启停状态','开始日期','当前状态','已生成活动ID','广告组ID','结果说明','批次时间','提交时间','最后更新时间'];
    const detailSheet=XLSX.utils.aoa_to_sheet([
      detailHeaders,
      ...allRows.map(r=>[
        String(r.shop||''),String(r.country||''),String(r.msku||''),String(r.asin||''),
        String(r.channelLabel||''),String(r.campaignName||''),Number.isFinite(r.targetCount)?r.targetCount:0,
        String(r.currency||''),Number.isFinite(Number(r.budget))?Number(r.budget):'',
        r.creationState==='enabled'?'启用':r.creationState==='paused'?'暂停':'',
        String(r.startDate||''),String(r.statusLabel||''),String(r.campaignId||''),String(r.adGroupId||''),
        String(r.message||''),String(r.batchTime||''),formatWorkbookTimestamp(r.startedAt),formatWorkbookTimestamp(r.updatedAt)
      ])
    ]);
    detailSheet['!cols']=[{wch:22},{wch:8},{wch:24},{wch:14},{wch:12},{wch:44},{wch:8},{wch:8},{wch:10},{wch:10},{wch:12},{wch:12},{wch:20},{wch:20},{wch:38},{wch:20},{wch:20},{wch:20}];
    XLSX.utils.book_append_sheet(book,detailSheet,'全部活动明细');
  }
  return book;
}
