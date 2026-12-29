import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createRequire} from 'node:module';
import {DETAIL_HEADERS,DETAIL_PARAMETERS,detailDefaultRow} from '../src/template-spec.mjs';
import {parseRows,buildPlan,SITES} from '../src/model.mjs';
import {readWorkbook,readSheet,detailedTemplateWorkbook,detailTemplateFilename} from '../src/workbook.mjs';
import {normalizeTemplate,STANDARD_TEMPLATE} from '../src/templates.mjs';
const XLSX=createRequire(import.meta.url)('../vendor/xlsx.full.min.cjs');
const targets='B000000002\nB000000003\nB000000004';
const row=()=>{const r=detailDefaultRow();r.splice(0,5,'测试-CA','SKU-A','B000000001','curtain brackets',targets);return r;};
const record=()=>parseRows([DETAIL_HEADERS,row()])[0];
const quotes=r=>({auto:Array.from({length:4},()=>({status:'available',lower:.8})),keywords:r.keywords.map(()=>({status:'none'})),targets:r.targets.map(()=>({status:'none'}))});
test('新版五个手填表头与旧SITE/TARGET_ASINS均可识别',()=>{
  assert.deepEqual(record().issues,[]);assert.equal(record().targets.length,3);
  const h=DETAIL_HEADERS.map(x=>x==='店铺'?'SITE':x==='TARGET_ASIN'?'TARGET_ASINS':x);
  assert.deepEqual(parseRows([h,row()])[0].issues,[]);
  assert.throws(()=>parseRows([[...DETAIL_HEADERS,'TARGET_ASINS'],[...row(),targets]]),/表头重复/);
});
test('预填默认参数的100个空行不被识别成商品',()=>{
  const r=row();r[3]='';r[4]='';
  assert.equal(parseRows([DETAIL_HEADERS,...Array.from({length:100},detailDefaultRow)]).length,0);
  const actual=parseRows([DETAIL_HEADERS,detailDefaultRow(),r,detailDefaultRow()]);
  assert.equal(actual.length,1);assert.equal(actual[0].row,3);assert.deepEqual(actual[0].issues,[]);
});
test('首轮详细参数缺省与留空都采用四站既定预算和竞价规则',()=>{
  for(const clear of [false,true])for(const [country,config] of Object.entries(SITES)){
    const data=row();if(clear)data.fill('',5);
    const r=parseRows([DETAIL_HEADERS,data])[0];assert.deepEqual(r.issues,[]);
    const plan=buildPlan(r,{alias:r.site,profile_id:'123',country},{msku:r.msku,asin:r.asin,stock:10},quotes(r),'2026-11-10-18:00:00');
    assert.equal(plan.campaigns.length,3);assert.ok(plan.campaigns.every(c=>c.budget===config.budget));
    assert.equal(plan.campaigns[0].groups[0].targets[0].bid,Math.min(.72,config.maxBid));
    assert.equal(plan.campaigns[0].groups[0].targets[0].uncappedBid,.72);
    assert.equal(plan.campaigns[1].groups[0].targets[0].bid,config.budget/10);
    assert.equal(plan.effectiveParameters.state,'仅预览');
  }
});
test('旧手填竞价、策略、启停和自定义后缀冲突时不静默覆盖',()=>{
  for(const [name,value] of [['AUTO_BID',2],['BROAD_BID',0],['ASIN_BID',.4],['STRATEGY','固定竞价'],['AUTO','NO'],['STATUS','启用'],['ASIN_SUFFIX','-asin'],['DAILY_BUDGET',99]]){
    const data=row();data[DETAIL_HEADERS.indexOf(name)]=value;
    const r=parseRows([DETAIL_HEADERS,data])[0];assert.ok(r.issues.some(s=>s.startsWith(name+'=')),name);
    assert.throws(()=>buildPlan(r,{country:'CA'}, {},quotes(r),'t'),/默认模型/);
  }
});
test('原表类目与精准保留列不会产生额外活动',()=>{
  for(const p of DETAIL_PARAMETERS.filter(p=>p.allowed.length===0)){
    const data=row();data[DETAIL_HEADERS.indexOf(p.name)]='old-value';
    assert.ok(parseRows([DETAIL_HEADERS,data])[0].issues.some(s=>s.includes(p.name)&&s.includes('留空')));
  }
});
test('详细参数公式和重复表头被识别，不能读缓存值放行',()=>{
  const col=DETAIL_HEADERS.indexOf('AUTO_BID');
  assert.match(parseRows([DETAIL_HEADERS,row()],{formulaCells:new Set([`1:${col}`])})[0].issues.join(' '),/AUTO_BID含公式/);
  assert.throws(()=>parseRows([[...DETAIL_HEADERS,'AUTO_BID'],[...row(),'自动计算']]),/表头重复/);
});
test('交付的真实Excel可导入，填前五列就生成完整三活动',()=>{
  const bytes=fs.readFileSync(new URL('../assets/广告创建详细参数模板.xlsx',import.meta.url));
  const book=readWorkbook(XLSX,bytes,'template.xlsx');
  assert.deepEqual(book.SheetNames,['广告导入','默认参数']);
  assert.equal(book.Sheets['广告导入'].I2.v,'按当前模板');
  assert.deepEqual(readSheet(XLSX,book,'广告导入'),[]);
  XLSX.utils.sheet_add_aoa(book.Sheets['广告导入'],[row().slice(0,5)],{origin:'A2'});
  const [r]=readSheet(XLSX,book,'广告导入');assert.deepEqual(r.issues,[]);
  const p=buildPlan(r,{alias:r.site,profile_id:'123',country:'CA'},{msku:r.msku,asin:r.asin,stock:20},quotes(r),'t');
  assert.deepEqual(p.campaigns.map(c=>c.type),['AUTO','BROAD','EXPANDED_ASIN']);
});
test('兼容旧版含“预算÷10”历史表格，且自定义模板下动态导出Excel同步展示自定义参数',()=>{
  const legacyRow=['测试-AU','SKU-AU-1','B000000001','test kw',targets,'仅降低','YES','按站点','预算÷10','自动计算','自动计算','自动计算','默认','默认','默认','仅预览','','','','','','',''];
  const auTpl=normalizeTemplate({
    id:'au-1-7-test',name:'澳洲 1/7 放量模板',version:'v1.2',owner:'魏正',
    bidRules:{autoCloseSubMult:0.9,autoLooseCompMult:0.75,autoLooseCompFallbackMult:0.9,keywordMult:0.9,targetMult:0.9},
    sites:{AU:{budget:4,maxBid:0.7,fallbackMode:'budget_div',fallbackDivisor:7,kwFallbackDivisor:7}}
  },{source:'draft',locked:false});
  const [legacyRec]=parseRows([DETAIL_HEADERS,legacyRow],{template:auTpl});
  assert.deepEqual(legacyRec.issues,[]);
  const noQuotes={auto:Array.from({length:4},()=>({status:'none'})),keywords:[{status:'none'}],targets:legacyRec.targets.map(()=>({status:'none'}))};
  const legacyPlan=buildPlan(legacyRec,{alias:'测试-AU',profile_id:'456',country:'AU'},{msku:legacyRec.msku,asin:legacyRec.asin,stock:20},noQuotes,'t','2026-12-29T04:00:00Z',auTpl);
  assert.equal(legacyPlan.campaigns[0].groups[0].defaultBid,0.57);
  assert.equal(legacyPlan.campaigns[0].groups[0].targets.find(t=>t.type==='CLOSE_MATCH').bid,0.57);
  assert.equal(legacyPlan.campaigns[0].groups[0].targets.find(t=>t.type==='LOOSE_MATCH').bid,0.51);

  assert.equal(detailTemplateFilename(STANDARD_TEMPLATE),'广告创建详细参数模板.xlsx');
  assert.equal(detailTemplateFilename(auTpl),'广告创建详细参数模板-澳洲-17-放量模板.xlsx');
  const dynBook=detailedTemplateWorkbook(XLSX,auTpl);
  const dynBytes=XLSX.write(dynBook,{type:'array',bookType:'xlsx',compression:true});
  const parsed=readWorkbook(XLSX,dynBytes,detailTemplateFilename(auTpl));
  assert.deepEqual(parsed.SheetNames,['广告导入','默认参数']);
  assert.equal(parsed.Sheets['广告导入'].I2.v,'按当前模板');
  assert.deepEqual(readSheet(XLSX,parsed,'广告导入',auTpl),[]);
  const paramText=XLSX.utils.sheet_to_json(parsed.Sheets['默认参数'],{header:1}).flat().join(' ');
  assert.match(paramText,/澳洲 1\/7 放量模板/);
  assert.match(paramText,/0\.57（日预算÷7）/);
  assert.match(paramText,/缺建议价梯度 ×90%/);
  XLSX.utils.sheet_add_aoa(parsed.Sheets['广告导入'],[['测试-AU','SKU-AU-2','B000000009','kw1',targets]],{origin:'A2'});
  const [dynRec]=readSheet(XLSX,parsed,'广告导入',auTpl);
  assert.deepEqual(dynRec.issues,[]);
});
