import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {webcrypto} from 'node:crypto';
import {JSDOM} from 'jsdom';
import {IDBFactory} from 'fake-indexeddb';
import XLSX from '../vendor/xlsx.full.min.cjs';
import {
  STANDARD_TEMPLATE,
  STANDARD_TEMPLATE_ID,
  DEFAULT_MAINTAINER_UID_HASHES,
  normalizeTemplate,
  validateTemplate,
  diffTemplate,
  serializeTemplatePackage,
  parseTemplateFileText,
  hashMaintainerUid,
  isMaintainerHash,
  mergeTemplateCatalog,
  fetchRemotePresets
} from '../src/templates.mjs';
import {buildPlan,SITES} from '../src/model.mjs';
import {initializePreview,rebuildPreview} from '../src/preview.mjs';
import {creationCandidates,buildCreationPayload,inspectCreatedGroup,executionFingerprint,executionKey} from '../src/execution.mjs';
import {createStorageService} from '../extension/storage-service.mjs';
import {validateBackup,BACKUP_KIND} from '../src/backup.mjs';
import {installMockERP} from './fixtures/userscript-erp.mjs';

async function waitFor(check){for(let n=0;n<120;n++){if(check())return;await new Promise(r=>setTimeout(r,10));}assert.fail('UI did not reach expected state');}

function makeRecord(overrides={}){
  return {
    sheet:'Sheet1',row:2,site:'诚澜-AE',msku:'JTX-AE-01',asin:'B0HSC21TPP',parent:'',
    keywords:['brass acoustic guitar strings'],targets:['B07N1X2K9L','B08P4M6Q2R','B09T7V3W8Y'],
    issues:[],channelIssues:{keywords:[],targets:[]},warnings:[],...overrides
  };
}

test('团队标准模板与现行v0.10.1默认参数完全一致，含自动宽泛/关联0.75与缺价0.85梯度',()=>{
  assert.equal(STANDARD_TEMPLATE.id,STANDARD_TEMPLATE_ID);
  assert.equal(STANDARD_TEMPLATE.locked,true);
  assert.deepEqual(validateTemplate(STANDARD_TEMPLATE),[]);
  assert.equal(STANDARD_TEMPLATE.bidRules.autoCloseSubMult,0.9);
  assert.equal(STANDARD_TEMPLATE.bidRules.autoLooseCompMult,0.75);
  assert.equal(STANDARD_TEMPLATE.bidRules.autoLooseCompFallbackMult,0.85);
  assert.equal(STANDARD_TEMPLATE.bidRules.keywordMult,0.9);
  assert.equal(STANDARD_TEMPLATE.bidRules.targetMult,0.9);
  assert.equal(STANDARD_TEMPLATE.strategy,'legacyForSales');
  assert.deepEqual(STANDARD_TEMPLATE.placements,{top:0,rest:0,product:0});
  assert.equal(STANDARD_TEMPLATE.risk.minEnableStock,10);
  for(const [code,cfg] of Object.entries(SITES)){
    assert.equal(STANDARD_TEMPLATE.sites[code].budget,cfg.budget);
    assert.equal(STANDARD_TEMPLATE.sites[code].maxBid,cfg.maxBid);
    assert.equal(STANDARD_TEMPLATE.sites[code].fallbackDivisor,10);
    assert.equal(STANDARD_TEMPLATE.sites[code].kwFallbackDivisor,10);
  }
});

test('领星账号白名单自动识别：代圆、老宋、魏正和超级管理员放行，普通运营只读且仓库零明文泄露',async()=>{
  const presetsRaw=await fs.readFile(new URL('../../../scripts/lingxing-ads-assistant/presets.json',import.meta.url),'utf8');
  // Ensure no plaintext UIDs or names leak into public presets.json
  for(const sensitive of ['157508','11513293','11513297','11577988','dy888','wz888','slp168','代圆','魏正','宋凌鹏']){
    assert.equal(presetsRaw.includes(sensitive),false,`presets.json must not contain ${sensitive}`);
  }
  const presets=JSON.parse(presetsRaw);
  assert.deepEqual(presets.maintainerUidHashes,[...DEFAULT_MAINTAINER_UID_HASHES]);
  assert.equal(presets.templates.length>=1,true);
  for(const t of presets.templates)assert.deepEqual(validateTemplate(normalizeTemplate(t)),[]);

  for(const allowedUid of ['157508','11513293','11513297','11577988']){
    const h=await hashMaintainerUid(allowedUid,webcrypto);
    assert.equal(isMaintainerHash(h,presets.maintainerUidHashes),true);
  }
  for(const opsUid of ['11591201','11522366','11515969','999999']){
    const h=await hashMaintainerUid(opsUid,webcrypto);
    assert.equal(isMaintainerHash(h,presets.maintainerUidHashes),false);
  }
});

test('自定义模板支持AE/AU 1/8缺价备用与精准放量收割，平台红线拦截非法参数',()=>{
  const trial=normalizeTemplate({
    id:'ae-au-1-8',name:'AE/AU 1/8试投',version:'v1.1',owner:'主管',
    sites:{AE:{budget:10,maxBid:1.6,fallbackMode:'budget_div',fallbackDivisor:10,kwFallbackDivisor:8},AU:{budget:4,maxBid:0.65,fallbackMode:'budget_div',fallbackDivisor:10,kwFallbackDivisor:8}}
  },{source:'imported',locked:true});
  assert.deepEqual(validateTemplate(trial),[]);
  const diffs=diffTemplate(trial,'AE');
  assert.equal(diffs.some(d=>d.label==='AE无建议价兜底(关键词)'&&d.to.includes('1.25')),true);
  assert.deepEqual(diffTemplate(trial,'CA'),[]);

  const rec=makeRecord();
  const profile={alias:'诚澜-AE',profile_id:'1464902124857371',country:'AE',real_status:1};
  const product={asin:rec.asin,msku:rec.msku,title:'Strings',image:'',stock:14,status:'在售',parent:''};
  const suggestions={
    auto:[{status:'none'},{status:'none'},{status:'none'},{status:'none'}],
    keywords:[{status:'none'}],
    targets:[{status:'none'},{status:'none'},{status:'none'}]
  };
  const stdPlan=buildPlan(rec,profile,product,suggestions,'2026-12-28-10:00:00','2026-12-28T02:00:00Z');
  const trialPlan=buildPlan(rec,profile,product,suggestions,'2026-12-28-10:00:00','2026-12-28T02:00:00Z',trial);
  assert.equal(stdPlan.campaigns.find(c=>c.type==='BROAD').groups[0].targets[0].bid,1.0);
  assert.equal(trialPlan.campaigns.find(c=>c.type==='BROAD').groups[0].targets[0].bid,1.25);
  // Auto loose/complements keep 0.85 gradient of budget/10 = 0.85
  assert.equal(trialPlan.campaigns.find(c=>c.type==='AUTO').groups[0].targets.find(t=>t.type==='LOOSE_MATCH').bid,0.85);

  const bad=normalizeTemplate({id:'bad',name:'非法',placements:{top:999,rest:0,product:0},sites:{AE:{budget:1,maxBid:0.01,fallbackMode:'budget_div',fallbackDivisor:10,kwFallbackDivisor:10}}});
  const errs=validateTemplate(bad);
  assert.ok(errs.length>=3);
});

test('自定义模板文件导出导入、入库自动收敛、执行负载与写后回读及备份哈希全链路一致',async()=>{
  const exactTpl=normalizeTemplate({
    id:'exact-harvest-v1',name:'精准放量模板',version:'v1.0',owner:'主管',
    strategy:'autoForSales',
    placements:{top:25,rest:0,product:10},
    channels:{
      auto:{enabled:false,suffix:'自动'},
      keywords:{enabled:true,matchType:'EXACT',maxCount:8,suffix:'手动-精准词'},
      targets:{enabled:true,matchType:'asinSameAs',minCount:1,maxCount:8,suffix:'手动-精准ASIN'}
    },
    bidRules:{autoCloseSubMult:0.9,autoLooseCompMult:0.75,autoLooseCompFallbackMult:0.85,keywordMult:1.0,targetMult:1.0},
    risk:{defaultState:'paused',minEnableStock:15},
    sites:{AE:{budget:18,maxBid:2.2,fallbackMode:'budget_div',fallbackDivisor:10,kwFallbackDivisor:10}}
  },{source:'draft',locked:false});

  // Export & file import round-trip
  const pkg=serializeTemplatePackage(exactTpl);
  const imported=parseTemplateFileText(JSON.stringify(pkg));
  assert.equal(imported.source,'imported');
  assert.equal(imported.locked,true);
  assert.equal(imported.id,'exact-harvest-v1');
  assert.throws(()=>parseTemplateFileText(JSON.stringify({template:STANDARD_TEMPLATE})),/不能覆盖内置团队标准模板/);

  // Auto-convergence when same template arrives from remote presets.json
  const merged=mergeTemplateCatalog({remoteTemplates:[exactTpl],importedTemplates:[imported],draftTemplates:[],isMaintainer:false});
  assert.equal(merged.templates.filter(t=>t.id==='exact-harvest-v1').length,1);
  assert.equal(merged.templates.find(t=>t.id==='exact-harvest-v1').source,'team');
  assert.equal(merged.cleanedImported.length,0);

  // Full plan -> payload -> readback -> storage compaction -> backup validation
  const rec=makeRecord();
  const profile={alias:'诚澜-AE',profile_id:'1464902124857371',country:'AE',real_status:1};
  const product={asin:rec.asin,msku:rec.msku,title:'Strings',image:'',stock:12,status:'在售',parent:''};
  initializePreview(rec,profile,product,{
    auto:[],
    keywords:[{status:'available',lower:1.5,source:'新广告组建议'}],
    targets:[{status:'available',lower:1.4,source:'新商品精准推荐池'},{status:'none'},{status:'available',lower:1.6,source:'新商品精准推荐池'}]
  },'2026-12-28-10:00:00','2026-12-28T02:00:00Z',imported);
  assert.equal(rec.plan.campaigns.length,2); // auto disabled!
  const cands=creationCandidates([rec]);
  assert.equal(cands.length,2);
  // Stock=12 < minEnableStock=15 -> enabled must throw, paused succeeds
  assert.throws(()=>buildCreationPayload(cands[0],{state:'enabled',startDate:'2026-12-28'}),/不足15/);
  const kwPayload=buildCreationPayload(cands[0],{state:'paused',startDate:'2026-12-28'});
  assert.equal(kwPayload.strategy,'autoForSales');
  assert.equal(kwPayload.budget,'18');
  assert.deepEqual(kwPayload.keyword_match_type_list,['EXACT']);
  assert.equal(kwPayload.adjustments.find(a=>a.predicate==='placementTop').percentage,25);
  const tgtPayload=buildCreationPayload(cands[1],{state:'paused',startDate:'2026-12-28'});
  assert.equal(tgtPayload.groups[0].campaigns[0].ad_groups[0].targets[0].expression[0].type,'asinSameAs');

  // inspectCreatedGroup validates custom strategy & adjustments
  const campPayload=kwPayload.groups[0].campaigns[0],agPayload=campPayload.ad_groups[0];
  const group={
    profile_id:cands[0].profileId,build_status:1,
    skus:[{sku:rec.msku,asin:rec.asin,state:'enabled'}],
    campaigns:[{
      campaign_id:'9001',uuid:'cu-1',custom_name:campPayload.custom_name,start_date:'2026-12-28',
      sponsored_type:'sp',targeting_type:2,budget:18,strategy:'autoForSales',state:'paused',
      adjustments:[{predicate:'placementTop',percentage:25},{predicate:'placementRestOfSearch',percentage:0},{predicate:'placementProductPage',percentage:10}],
      ad_groups:[{ad_group_id:'9002',custom_name:agPayload.custom_name,targeting_type:2,match_type:'EXACT',default_bid:1.8,state:'enabled',keywords:[{keyword_text:rec.keywords[0],match_type:'EXACT',state:'enabled',bid:1.5}]}]
    }]
  };
  const logs=[
    {campaign_uuid:'cu-1',status:1,create_methon:'createProductAds',ad_group:{ad_group_id:'9002'},product_ads:[{sku:rec.msku,asin:rec.asin,ad_id:'9003'}]},
    {campaign_uuid:'cu-1',status:1,create_methon:'createKeywords',ad_group:{ad_group_id:'9002'},keywords:[{keyword_text:rec.keywords[0],match_type:'EXACT',keyword_id:'9004'}]}
  ];
  assert.equal(inspectCreatedGroup(cands[0],kwPayload,group,logs).status,'complete');
  // Drift in placement percentage triggers review!
  group.campaigns[0].adjustments[0].percentage=0;
  assert.equal(inspectCreatedGroup(cands[0],kwPayload,group,logs).status,'review');

  // Storage compaction + backup validation preserve item.template
  const mem=new Map();
  const svc=createStorageService({get:async k=>({[k]:mem.get(k)}),set:async obj=>{for(const [k,v] of Object.entries(obj))mem.set(k,v);}});
  const scope='a'.repeat(64);
  const hash=await executionFingerprint(kwPayload,webcrypto);
  const claim=await svc({action:'execution_claim',scope,key:executionKey(cands[0]),item:cands[0],payload:kwPayload,payloadHash:hash,owner:'test'});
  const sub=await svc({action:'execution_update',scope,key:claim.entry.key,revision:claim.entry.revision,patch:{status:'submitting',message:'ok'}});
  const done=await svc({action:'execution_update',scope,key:sub.key,revision:sub.revision,patch:{status:'complete',message:'done'}});
  assert.equal(done.payload,undefined); // compacted
  assert.equal(done.item.template.id,'exact-harvest-v1');
  const exp=await svc({action:'backup_export',scope});
  const validated=await validateBackup({kind:BACKUP_KIND,schema:1,model:cands[0].model,scope,draft:null,entries:exp.entries,exportedAt:'2026-12-28T00:00:00Z'},scope,webcrypto);
  assert.equal(validated.entries.length,1);
  assert.equal(validated.entries[0].item.template.id,'exact-harvest-v1');
});

test('油猴打包端到端验收：运营只读+文件导入持久化+非标准二次确认；主管自动识别编辑导出且无复制仓库按钮',async()=>{
  const runtime=await fs.readFile(new URL('../../../scripts/lingxing-ads-assistant/lingxing-ads-assistant.runtime.js',import.meta.url),'utf8');
  const user=await fs.readFile(new URL('../../../scripts/lingxing-ads-assistant/lingxing-ads-assistant.user.js',import.meta.url),'utf8');
  const db=new IDBFactory();
  let tail=Promise.resolve();
  const locks={request:(_n,_o,fn)=>{const task=tail.then(fn);tail=task.catch(()=>{});return task;}};

  function launch(uid){
    const dom=new JSDOM('<!doctype html><html><body></body></html>',{url:'https://ads.lingxing.com/amazon/list-sp',runScripts:'outside-only',pretendToBeVisual:true});
    const w=dom.window;
    Object.defineProperty(w,'crypto',{value:webcrypto});
    Object.assign(w,{unsafeWindow:w,TextEncoder,indexedDB:db,structuredClone,GM_registerMenuCommand:()=>{},confirm:()=>true});
    Object.defineProperty(w.navigator,'locks',{value:locks});
    w.HTMLDialogElement.prototype.showModal=function(){this.open=true;};
    w.HTMLDialogElement.prototype.close=function(){this.open=false;};
    installMockERP(w,{stock:20});
    const origFetch=w.fetch;
    w.fetch=async(url,opts={})=>{
      if(String(url).includes('presets.json')){
        const raw=await fs.readFile(new URL('../../../scripts/lingxing-ads-assistant/presets.json',import.meta.url),'utf8');
        return {ok:true,status:200,json:async()=>JSON.parse(raw)};
      }
      const b=opts.body?JSON.parse(opts.body):{};
      if(String(url).includes('/core/api/handle')&&b.params?.targetingExpressions?.[0]?.value==='missing word'){
        return {ok:true,status:200,headers:{get:()=>null},json:async()=>({success:true,code:1,data:{bidRecommendations:[{theme:'CONVERSION_OPPORTUNITIES',bidRecommendationsForTargetingExpressions:[{targetingExpression:b.params.targetingExpressions[0],bidValues:[]}]}]}})};
      }
      return origFetch(url,opts);
    };
    w.eval(runtime);w.eval(user);
    return {
      dom,w,
      login(){
        const x=new w.XMLHttpRequest();x.open('POST','https://gw.lingxingerp.com/pb-newad-web/v2/common/common_list/common_list/get_profile_list');
        x.setRequestHeader('auth-token','tok-'+uid);x.setRequestHeader('x-ak-company-id','company-1');x.setRequestHeader('x-ak-uid',uid);x.setRequestHeader('x-ak-zid','157508');x.send();
      }
    };
  }

  // 1) Operator UID (11591201): read-only + file import + persistence + non-std ack
  const ops=launch('11591201');
  try{
    await waitFor(()=>ops.w.document.getElementById('lingxing-ad-preview-assistant'));
    ops.login();
    const s=ops.w.document.getElementById('lingxing-ad-preview-assistant').shadowRoot;
    await waitFor(()=>!s.querySelector('#backup-import').disabled);
    s.querySelector('.dock-handle').click();
    assert.match(s.querySelector('#tpl-open-mgr').textContent,/查看模板参数/);
    assert.match(s.querySelector('#tpl-lock-badge').textContent,/标准基线锁定/);

    // Import supervisor .json file (CA 1/8 fallback)
    const caTrial=normalizeTemplate({id:'ca-1-8-trial',name:'CA 1/8 试投模板',version:'v1.0',owner:'代圆',sites:{CA:{budget:4,maxBid:0.65,fallbackMode:'budget_div',fallbackDivisor:10,kwFallbackDivisor:8}}});
    const fileText=JSON.stringify(serializeTemplatePackage(caTrial));
    s.querySelector('#tpl-import-btn').click();
    const impDlg=s.querySelector('.tpl-import-dialog');
    assert.ok(impDlg);
    const fInput=impDlg.querySelector('input[type=file]');
    Object.defineProperty(fInput,'files',{value:[{name:'ca-1-8.json',type:'application/json',text:async()=>fileText}]});
    fInput.dispatchEvent(new ops.w.Event('change'));
    await waitFor(()=>Boolean(impDlg.querySelector('.tpl-import-card')));
    assert.match(impDlg.textContent,/CA 1\/8 试投模板/);
    assert.match(impDlg.textContent,/CA无建议价兜底\(关键词\)/);
    // Confirm import
    const btns=[...impDlg.querySelectorAll('button')];
    btns.find(b=>b.textContent.includes('确认导入并选用')).click();
    assert.equal(s.querySelector('#tpl-select').value,'ca-1-8-trial');
    assert.equal(s.querySelector('#tpl-diff-banner').hidden,false);

    // Import Excel & run preview -> verify keyword fallback bid is 0.50 (4/8) instead of 0.40
    s.querySelector('#auto-retry').click();
    const book=XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book,XLSX.utils.aoa_to_sheet([['店铺','MSKU','ASIN','KEYWORDS','TARGET_ASIN'],['测试-CA','SKU-ADAPTER-TEST','B000000001','missing word','']]),'广告导入');
    const bytes=XLSX.write(book,{type:'buffer',bookType:'xlsx'});
    Object.defineProperty(s.querySelector('#file'),'files',{value:[{name:'t.xlsx',size:bytes.length,arrayBuffer:async()=>bytes}]});
    s.querySelector('#file').dispatchEvent(new ops.w.Event('change'));
    await waitFor(()=>!s.querySelector('#run').disabled);
    s.querySelector('#run').click();
    await waitFor(()=>!s.querySelector('#run').disabled&&s.querySelector('#summary').textContent.includes('已生成 2/2活动'));
    assert.match(s.querySelector('.campaign[data-channel=keywords]').textContent,/CAD 0\.50/);

    // Open creation dialog -> must require non-standard acknowledgement checkbox
    s.querySelector('#create-ads').click();
    await waitFor(()=>s.querySelector('#creation-nonstd-ack')&&!s.querySelector('#creation-nonstd-ack').disabled);
    assert.equal(s.querySelector('#confirm-create').disabled,true);
    s.querySelector('#creation-nonstd-ack').click();
    await waitFor(()=>!s.querySelector('#confirm-create').disabled);
    s.querySelector('.execution-dialog button').click(); // close dialog

    // Reload as same operator -> imported template must persist in dropdown!
    const ops2=launch('11591201');
    try{
      await waitFor(()=>ops2.w.document.getElementById('lingxing-ad-preview-assistant'));
      ops2.login();
      const s2=ops2.w.document.getElementById('lingxing-ad-preview-assistant').shadowRoot;
      await waitFor(()=>s2.querySelector('#tpl-select').value==='ca-1-8-trial');
      assert.ok([...s2.querySelectorAll('#tpl-select option')].some(o=>o.value==='ca-1-8-trial'));
    }finally{ops2.dom.window.close();}
  }finally{ops.dom.window.close();}

  // 2) Supervisor UID (11513293 代圆): auto-recognized as maintainer, can clone/export, NO copy-repo button!
  const lead=launch('11513293');
  try{
    await waitFor(()=>lead.w.document.getElementById('lingxing-ad-preview-assistant'));
    lead.login();
    const s=lead.w.document.getElementById('lingxing-ad-preview-assistant').shadowRoot;
    await waitFor(()=>s.querySelector('#tpl-open-mgr').textContent.includes('管理 / 编辑模板'));
    s.querySelector('.dock-handle').click();
    s.querySelector('#tpl-open-mgr').click();
    const dlg=s.querySelector('.tpl-dialog');
    assert.ok(dlg);
    assert.match(dlg.textContent,/自动宽泛\/关联（缺建议价梯度）/);
    assert.match(dlg.textContent,/兜底方式/);
    assert.match(dlg.textContent,/自动\/ASIN兜底/);
    assert.match(dlg.textContent,/关键词兜底/);
    assert.match(dlg.textContent,/日预算 1 \//);
    assert.ok(dlg.querySelector('[data-field="kw-max-count"]'));
    assert.ok(dlg.querySelector('[data-field="target-min-count"]'));
    assert.ok(dlg.querySelector('[data-field="target-max-count"]'));
    assert.equal(dlg.textContent.includes('复制仓库配置'),false);
    assert.match(dlg.textContent,/导出模板文件/);
    assert.match(dlg.textContent,/基于当前复制新建/);
    // Sync remote presets button works without error
    dlg.querySelector('.tpl-head-close').click();
    s.querySelector('#tpl-sync-btn').click();
    await waitFor(()=>s.querySelector('#notice-message').textContent.includes('已同步团队仓库模板'));
  }finally{lead.dom.window.close();}
});

test('自定义模板可配置关键词上限与定位ASIN数量范围，并与Excel导入及切换模板实时联动',async()=>{
  const {parseRows,evaluateChannelIssues}=await import('../src/model.mjs');
  const wideTpl=normalizeTemplate({
    id:'wide-limits-v1',name:'多词多ASIN模板',version:'v1.0',owner:'代圆',
    channels:{
      auto:{enabled:true,suffix:'自动'},
      keywords:{enabled:true,matchType:'BROAD',maxCount:10,suffix:'手动-关键词'},
      targets:{enabled:true,matchType:'asinExpandedFrom',minCount:1,maxCount:10,suffix:'手动-商品投放'}
    }
  },{source:'imported',locked:true});
  assert.deepEqual(validateTemplate(wideTpl),[]);
  const diffs=diffTemplate(wideTpl);
  assert.equal(diffs.some(d=>d.label==='关键词数量上限'&&d.from==='5个'&&d.to==='10个'),true);
  assert.equal(diffs.some(d=>d.label==='定位ASIN数量范围'&&d.from==='3–5个'&&d.to==='1–10个'),true);

  const kw8=Array.from({length:8},(_,i)=>`keyword ${i+1}`).join('\n');
  const asins8=Array.from({length:8},(_,i)=>`B00000010${i}`).join('\n');
  const matrix=[['店铺','主推MSKU','主推ASIN','广泛关键词','扩展ASIN'],['测试-CA','SKU-WIDE','B000000001',kw8,asins8]];

  // Under standard template (max 5 / 3-5): both channels flagged
  const stdRows=parseRows(matrix);
  assert.equal(stdRows[0].channelIssues.keywords.length,1);
  assert.equal(stdRows[0].channelIssues.targets.length,1);

  // Switch to wideTpl -> dynamically clears count errors without re-importing Excel
  evaluateChannelIssues(stdRows[0],wideTpl);
  assert.equal(stdRows[0].channelIssues.keywords.length,0);
  assert.equal(stdRows[0].channelIssues.targets.length,0);

  // Direct import under wideTpl passes cleanly
  const wideRows=parseRows(matrix,{template:wideTpl});
  assert.equal(wideRows[0].channelIssues.keywords.length,0);
  assert.equal(wideRows[0].channelIssues.targets.length,0);

  // Switch back to standard template -> immediately flags count limit again
  evaluateChannelIssues(wideRows[0],STANDARD_TEMPLATE);
  assert.equal(wideRows[0].channelIssues.keywords.length,1);
  assert.equal(wideRows[0].channelIssues.targets.length,1);
});

test('关键词与定位ASIN数量留空（null）表示不限制，导入、加词、创建负载与差异清单全链路生效',async()=>{
  const {parseRows}=await import('../src/model.mjs');
  const {addPreviewKeyword}=await import('../src/preview.mjs');
  const unlimitedTpl=normalizeTemplate({
    id:'unlimited-counts-v1',name:'不限数量放量模板',version:'v1.0',owner:'代圆',
    channels:{
      auto:{enabled:true,suffix:'自动'},
      keywords:{enabled:true,matchType:'BROAD',maxCount:'',suffix:'手动-关键词'},
      targets:{enabled:true,matchType:'asinExpandedFrom',minCount:null,maxCount:'',suffix:'手动-商品投放'}
    }
  },{source:'imported',locked:true});
  assert.equal(unlimitedTpl.channels.keywords.maxCount,null);
  assert.equal(unlimitedTpl.channels.targets.minCount,null);
  assert.equal(unlimitedTpl.channels.targets.maxCount,null);
  assert.deepEqual(validateTemplate(unlimitedTpl),[]);
  const diffs=diffTemplate(unlimitedTpl);
  assert.equal(diffs.some(d=>d.label==='关键词数量上限'&&d.from==='5个'&&d.to==='不限制'),true);
  assert.equal(diffs.some(d=>d.label==='定位ASIN数量范围'&&d.from==='3–5个'&&d.to==='不限制'),true);

  const kw15=Array.from({length:15},(_,i)=>`kw ${i+1}`).join('\n');
  const asins15=Array.from({length:15},(_,i)=>`B0000002${String(i).padStart(2,'0')}`).join('\n');
  const rows=parseRows([['店铺','主推MSKU','主推ASIN','广泛关键词','扩展ASIN'],['测试-CA','SKU-UNLIM','B000000001',kw15,asins15]],{template:unlimitedTpl});
  assert.equal(rows[0].channelIssues.keywords.length,0);
  assert.equal(rows[0].channelIssues.targets.length,0);

  const profile={alias:'测试-CA',profile_id:'123',country:'CA',real_status:1};
  const product={asin:'B000000001',msku:'SKU-UNLIM',title:'Item',image:'',stock:20,status:'在售',parent:''};
  initializePreview(rows[0],profile,product,{
    auto:[{status:'none'},{status:'none'},{status:'none'},{status:'none'}],
    keywords:Array.from({length:15},()=>({status:'none'})),
    targets:Array.from({length:15},()=>({status:'none'}))
  },'2026-12-28-12:00:00','2026-12-28T04:00:00Z',unlimitedTpl);
  assert.equal(rows[0].plan.campaigns.length,3);
  const cands=creationCandidates(rows);
  const kwPayload=buildCreationPayload(cands.find(c=>c.campaign.type==='BROAD'),{state:'paused',startDate:'2026-12-28'});
  const tgtPayload=buildCreationPayload(cands.find(c=>c.campaign.type==='EXPANDED_ASIN'),{state:'paused',startDate:'2026-12-28'});
  assert.equal(kwPayload.groups[0].campaigns[0].ad_groups[0].keywords.length,15);
  assert.equal(tgtPayload.groups[0].campaigns[0].ad_groups[0].targets.length,15);

  // Adding a 16th keyword in preview is also allowed when unlimited
  addPreviewKeyword(rows[0],'kw 16',unlimitedTpl);
  assert.equal(rows[0].keywords.length,16);

  // Single-ASIN target also allowed when minCount is null
  const oneAsinRows=parseRows([['店铺','主推MSKU','主推ASIN','广泛关键词','扩展ASIN'],['测试-CA','SKU-ONE','B000000001','','B000000299']],{template:unlimitedTpl});
  assert.equal(oneAsinRows[0].channelIssues.targets.length,0);
});

test('主窗口与模板治理弹窗均支持最大化/还原，并记忆主窗口最大化偏好',async()=>{
  const runtime=await fs.readFile(new URL('../../../scripts/lingxing-ads-assistant/lingxing-ads-assistant.runtime.js',import.meta.url),'utf8');
  const user=await fs.readFile(new URL('../../../scripts/lingxing-ads-assistant/lingxing-ads-assistant.user.js',import.meta.url),'utf8');
  const db=new IDBFactory();
  const sharedStorage=new Map();
  let tail=Promise.resolve();
  const locks={request:(_n,_o,fn)=>{const task=tail.then(fn);tail=task.catch(()=>{});return task;}};

  function openWindow(){
    const dom=new JSDOM('<!doctype html><html><body></body></html>',{url:'https://ads.lingxing.com/amazon/list-sp',runScripts:'outside-only',pretendToBeVisual:true});
    const w=dom.window;
    Object.defineProperty(w,'crypto',{value:webcrypto});
    Object.defineProperty(w,'localStorage',{value:{getItem:k=>sharedStorage.has(k)?sharedStorage.get(k):null,setItem:(k,v)=>sharedStorage.set(k,String(v))}});
    Object.assign(w,{unsafeWindow:w,TextEncoder,indexedDB:db,structuredClone,GM_registerMenuCommand:()=>{}});
    Object.defineProperty(w.navigator,'locks',{value:locks});
    w.HTMLDialogElement.prototype.showModal=function(){this.open=true;};
    w.HTMLDialogElement.prototype.close=function(){this.open=false;};
    installMockERP(w,{stock:20});
    w.eval(runtime);w.eval(user);
    return {dom,w};
  }

  const first=openWindow();
  try{
    await waitFor(()=>first.w.document.getElementById('lingxing-ad-preview-assistant'));
    const s=first.w.document.getElementById('lingxing-ad-preview-assistant').shadowRoot;
    s.querySelector('.dock-handle').click();
    const panel=s.querySelector('.panel');
    const maxBtn=s.querySelector('#toggle-maximize');
    assert.ok(maxBtn);
    assert.equal(panel.classList.contains('is-maximized'),false);
    assert.equal(maxBtn.getAttribute('aria-pressed'),'false');
    assert.equal(maxBtn.title,'最大化窗口');

    // Maximize main panel
    maxBtn.click();
    assert.equal(panel.classList.contains('is-maximized'),true);
    assert.equal(maxBtn.getAttribute('aria-pressed'),'true');
    assert.equal(maxBtn.title,'还原窗口');
    assert.equal(sharedStorage.get('lx_ads_assistant_maximized'),'1');

    // Open template manager dialog and toggle its maximize button
    s.querySelector('#tpl-open-mgr').click();
    const dlg=s.querySelector('.tpl-dialog');
    const dlgMax=dlg.querySelector('[data-act="tpl-toggle-max"]');
    assert.ok(dlgMax);
    assert.equal(dlg.classList.contains('is-maximized'),false);
    dlgMax.click();
    assert.equal(dlg.classList.contains('is-maximized'),true);
    assert.equal(dlgMax.getAttribute('aria-pressed'),'true');
    assert.equal(dlgMax.title,'还原窗口');
    dlgMax.click();
    assert.equal(dlg.classList.contains('is-maximized'),false);
    dlg.querySelector('.tpl-head-close').click();
  }finally{first.dom.window.close();}

  // Reopen window -> remembers maximized state
  const second=openWindow();
  try{
    await waitFor(()=>second.w.document.getElementById('lingxing-ad-preview-assistant'));
    const s2=second.w.document.getElementById('lingxing-ad-preview-assistant').shadowRoot;
    assert.equal(s2.querySelector('.panel').classList.contains('is-maximized'),true);
    assert.equal(s2.querySelector('#toggle-maximize').getAttribute('aria-pressed'),'true');
    // Restore and persist '0'
    s2.querySelector('#toggle-maximize').click();
    assert.equal(s2.querySelector('.panel').classList.contains('is-maximized'),false);
    assert.equal(sharedStorage.get('lx_ads_assistant_maximized'),'0');
  }finally{second.dom.window.close();}
});

test('远端模板清单默认走广州Nginx并在主源异常时依次回退jsDelivr与raw.githubusercontent.com',async()=>{
  const calls=[];
  const res=await fetchRemotePresets({
    fetcher:async url=>{
      calls.push(url);
      if(!url.includes('raw.githubusercontent.com'))return {ok:false,status:503,json:async()=>({})};
      return {ok:true,status:200,json:async()=>({maintainerUidHashes:[...DEFAULT_MAINTAINER_UID_HASHES],templates:[STANDARD_TEMPLATE]})};
    }
  });
  assert.equal(calls.length,3);
  assert.match(calls[0],/^https:\/\/ads\.samforo\.icu\/userscripts\/lingxing-ads-assistant\/presets\.json$/);
  assert.match(calls[1],/^https:\/\/cdn\.jsdelivr\.net\/gh\/wrangler1024\/crossborder-userscripts@main\//);
  assert.match(calls[2],/^https:\/\/raw\.githubusercontent\.com\/wrangler1024\/crossborder-userscripts\/main\//);
  assert.equal(res.sourceUrl,calls[2]);
  assert.equal(res.templates.length,1);
});

test('空状态四站概览表与“下载详细模板”实时跟随当前自定义模板，不再硬编码十分之一',async()=>{
  const runtime=await fs.readFile(new URL('../../../scripts/lingxing-ads-assistant/lingxing-ads-assistant.runtime.js',import.meta.url),'utf8');
  const user=await fs.readFile(new URL('../../../scripts/lingxing-ads-assistant/lingxing-ads-assistant.user.js',import.meta.url),'utf8');
  const dom=new JSDOM('<!doctype html><html><body></body></html>',{url:'https://ads.lingxing.com/amazon/list-sp',runScripts:'outside-only',pretendToBeVisual:true});
  try{
    const w=dom.window;
    Object.defineProperty(w,'crypto',{value:webcrypto});
    Object.assign(w,{unsafeWindow:w,TextEncoder,Blob,indexedDB:new IDBFactory(),structuredClone,GM_registerMenuCommand:()=>{}});
    Object.defineProperty(w.navigator,'locks',{value:{request:(_n,_o,fn)=>fn()}});
    w.HTMLDialogElement.prototype.showModal=function(){this.open=true;};
    w.HTMLDialogElement.prototype.close=function(){this.open=false;};
    const downloads=[];
    w.URL.createObjectURL=blob=>{downloads.push({blob});return 'blob:mock-'+downloads.length;};
    w.URL.revokeObjectURL=()=>{};
    const origClick=w.HTMLAnchorElement.prototype.click;
    w.HTMLAnchorElement.prototype.click=function(){if(downloads.length)downloads[downloads.length-1].filename=this.download;return origClick.call(this);};
    installMockERP(w,{stock:20});
    w.eval(runtime);w.eval(user);
    await waitFor(()=>w.document.getElementById('lingxing-ad-preview-assistant'));
    const x=new w.XMLHttpRequest();x.open('POST','https://gw.lingxingerp.com/pb-newad-web/v2/common/common_list/common_list/get_profile_list');
    x.setRequestHeader('auth-token','tok-wz');x.setRequestHeader('x-ak-company-id','company-1');x.setRequestHeader('x-ak-uid','11513297');x.setRequestHeader('x-ak-zid','157508');x.send();
    const s=w.document.getElementById('lingxing-ad-preview-assistant').shadowRoot;
    await waitFor(()=>!s.querySelector('#backup-import').disabled);
    s.querySelector('.dock-handle').click();

    // Standard template empty state
    assert.match(s.querySelector('#detail .empty').textContent,/AUD 0\.40（日预算÷10）/);
    // Import AU 1/7 custom template
    const auTpl=normalizeTemplate({
      id:'au-wz-1-7',name:'澳洲1-7模板',version:'v1.0',owner:'魏正',
      channels:{auto:{enabled:true,suffix:'自动'},keywords:{enabled:true,matchType:'BROAD',maxCount:null,suffix:'手动-关键词'},targets:{enabled:true,matchType:'asinExpandedFrom',minCount:null,maxCount:null,suffix:'手动-商品投放'}},
      bidRules:{autoCloseSubMult:0.9,autoLooseCompMult:0.75,autoLooseCompFallbackMult:0.9,keywordMult:0.9,targetMult:0.9},
      sites:{AU:{budget:4,maxBid:0.7,fallbackMode:'budget_div',fallbackDivisor:7,kwFallbackDivisor:7}}
    });
    const fileText=JSON.stringify(serializeTemplatePackage(auTpl));
    s.querySelector('#tpl-import-btn').click();
    const impDlg=s.querySelector('.tpl-import-dialog');
    const fInput=impDlg.querySelector('input[type=file]');
    Object.defineProperty(fInput,'files',{value:[{name:'au-wz.json',type:'application/json',text:async()=>fileText}]});
    fInput.dispatchEvent(new w.Event('change'));
    await waitFor(()=>Boolean(impDlg.querySelector('.tpl-import-card')));
    [...impDlg.querySelectorAll('button')].find(b=>b.textContent.includes('确认导入并选用')).click();

    // Empty state table immediately updates to AU 0.57 (budget/7), maxBid 0.70, 90% fallback gradient, unlimited counts
    const emptyText=s.querySelector('#detail .empty').textContent;
    assert.match(emptyText,/澳洲1-7模板/);
    assert.match(emptyText,/AUD 0\.57（日预算÷7）/);
    assert.match(emptyText,/AUD 0\.70/);
    assert.match(emptyText,/缺建议价梯度×90%/);
    assert.match(emptyText,/不限制数量/);

    // Click download template -> dynamically generated xlsx synced to AU 1/7 template
    s.querySelector('#download-template').click();
    assert.equal(downloads.length,1);
    assert.equal(downloads[0].filename,'广告创建详细参数模板-澳洲1-7模板.xlsx');
    const buf=new Uint8Array(await downloads[0].blob.arrayBuffer());
    const book=XLSX.read(buf,{type:'array'});
    assert.deepEqual(book.SheetNames,['广告导入','默认参数']);
    assert.equal(book.Sheets['广告导入'].I2.v,'按当前模板');
    const sheet2Text=XLSX.utils.sheet_to_json(book.Sheets['默认参数'],{header:1}).flat().join(' ');
    assert.match(sheet2Text,/澳洲1-7模板/);
    assert.match(sheet2Text,/0\.57（日预算÷7）/);

    // Switch back to standard template -> empty state & static download both reflect standard template without "预算÷10"
    s.querySelector('#tpl-back-std').click();
    assert.match(s.querySelector('#detail .empty').textContent,/AUD 0\.40（日预算÷10）/);
    s.querySelector('#download-template').click();
    assert.equal(downloads.length,2);
    assert.equal(downloads[1].filename,'广告创建详细参数模板.xlsx');
    const stdBuf=new Uint8Array(await downloads[1].blob.arrayBuffer());
    const stdBook=XLSX.read(stdBuf,{type:'array'});
    assert.equal(stdBook.Sheets['广告导入'].I2.v,'按当前模板');
  }finally{dom.window.close();}
});
