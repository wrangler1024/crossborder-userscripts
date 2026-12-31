import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {webcrypto} from 'node:crypto';
import {createRequire} from 'node:module';
import {JSDOM} from 'jsdom';
import {IDBFactory} from 'fake-indexeddb';
import {parseRows,AUTO_TYPES} from '../src/model.mjs';
import {initializePreview} from '../src/preview.mjs';
import {creationCandidates,executionKey,extractCampaignBatchTime,summarizeExecutionScope} from '../src/execution.mjs';
import {executionReportWorkbook,executionReportFilename} from '../src/workbook.mjs';
import {installMockERP} from './fixtures/userscript-erp.mjs';

const XLSX=createRequire(import.meta.url)('../vendor/xlsx.full.min.cjs');
const profile={alias:'絮然-CA-代圆',profile_id:'4432078326959374',country:'CA',real_status:1,type:'seller'};

function makeCandidates(batchTime,rows){
  const parsed=parseRows([['店铺','MSKU','ASIN','KEYWORDS','TARGET_ASIN'],...rows]);
  for(const r of parsed){
    initializePreview(
      r,profile,
      {asin:r.asin,msku:r.msku,stock:20,parent:''},
      {
        auto:AUTO_TYPES.map(()=>({status:'available',lower:.3})),
        keywords:r.keywords.map(()=>({status:'available',lower:.25})),
        targets:r.targets.map(()=>({status:'none'}))
      },
      batchTime
    );
  }
  return creationCandidates(parsed);
}

test('summarizeExecutionScope 按当前批次隔离历史记录，并单独聚合失败/异常 MSKU',()=>{
  const current=makeCandidates('2026-12-30-20:46:00',[
    [profile.alias,'SKU-FAIL-1','B000000001','word one\nword two','B000000011\nB000000012\nB000000013'],
    [profile.alias,'SKU-OK-2','B000000002','word three','B000000014\nB000000015\nB000000016'],
    [profile.alias,'SKU-PRE-3','B000000003','','']
  ]);
  const oldItems=makeCandidates('2026-12-16-16:45:00',[
    [profile.alias,'SKU-OLD-HIST','B000000099','old kw','']
  ]);
  const entries=[
    {key:executionKey(current[0]),item:current[0],status:'complete',message:'创建完成，活动已启用',campaignId:'1001',adGroupId:'2001',creationState:'enabled',startDate:'2026-12-30',startedAt:'2026-12-30T12:46:10.000Z',updatedAt:'2026-12-30T12:47:00.000Z'},
    {key:executionKey(current[1]),item:current[1],status:'failed',message:'领星创建日志包含失败步骤，请打开领星日志核对',startedAt:'2026-12-30T12:46:12.000Z',updatedAt:'2026-12-30T12:47:05.000Z'},
    {key:executionKey(current[2]),item:current[2],status:'complete',message:'创建完成，活动已启用',campaignId:'1003',adGroupId:'2003',creationState:'enabled',startDate:'2026-12-30'},
    {key:executionKey(current[3]),item:current[3],status:'complete',message:'创建完成，活动已启用',campaignId:'1004',creationState:'enabled',startDate:'2026-12-30'},
    {key:executionKey(current[4]),item:current[4],status:'complete',message:'创建完成，活动已启用',campaignId:'1005',creationState:'enabled',startDate:'2026-12-30'},
    {key:executionKey(current[5]),item:current[5],status:'complete',message:'创建完成，活动已启用',campaignId:'1006',creationState:'enabled',startDate:'2026-12-30'},
    {key:executionKey(oldItems[0]),item:oldItems[0],status:'complete',message:'创建完成，活动已启用',campaignId:'9001',creationState:'enabled',startDate:'2026-12-16'},
    {key:executionKey(oldItems[1]),item:oldItems[1],status:'review',message:'配置回读不同',campaignId:'9002',creationState:'enabled',startDate:'2026-12-16'}
  ];
  const checks=[
    {key:executionKey(current[6]),ok:false,message:'同名广告活动已存在，已阻止重复创建'}
  ];

  assert.equal(extractCampaignBatchTime(current[0].campaign.name),'2026-12-30-20:46:00');
  const curReport=summarizeExecutionScope({candidates:current,checks,entries,scope:'current'});
  assert.equal(curReport.scope,'current');
  assert.equal(curReport.counts.total,7);
  assert.equal(curReport.counts.complete,5);
  assert.equal(curReport.counts.issue,2);
  assert.equal(curReport.counts.failed,1);
  assert.equal(curReport.counts.preflightFailed,1);
  assert.deepEqual(curReport.issueRows.map(r=>[r.msku,r.statusKey]),[['SKU-FAIL-1','failed'],['SKU-PRE-3','preflight_failed']]);
  assert.deepEqual(curReport.issueProducts.map(g=>g.msku),['SKU-FAIL-1','SKU-PRE-3']);
  assert.equal(curReport.completedProducts.some(g=>g.msku==='SKU-OLD-HIST'),false);

  const allReport=summarizeExecutionScope({candidates:current,checks,entries,scope:'all'});
  assert.equal(allReport.scope,'all');
  assert.equal(allReport.counts.total,9);
  assert.equal(allReport.counts.issue,3);
  assert.deepEqual(allReport.issueRows.map(r=>[r.msku,r.statusKey]),[['SKU-FAIL-1','failed'],['SKU-OLD-HIST','review'],['SKU-PRE-3','preflight_failed']]);

  const historyOnly=summarizeExecutionScope({candidates:[],checks:[],entries,scope:'current'});
  assert.equal(historyOnly.scope,'all');
  assert.equal(historyOnly.counts.total,8);
});

test('executionReportWorkbook 生成可统计的 3 表完整报表与 2 表失败清单且文件名无 Windows 非法字符',()=>{
  const current=makeCandidates('2026-12-30-20:46:00',[
    [profile.alias,'ZDT-ZYC-261118-KPQ1','B0HTV3BTWS','kw1\nkw2','B000000011\nB000000012\nB000000013'],
    [profile.alias,'YPJZ-ZYC-261120-2P1','B0HTVHS4WZ','kw3','B000000014\nB000000015\nB000000016']
  ]);
  const entries=[
    {key:executionKey(current[0]),item:current[0],status:'complete',message:'创建完成，活动已启用',campaignId:'181324200375663',adGroupId:'881',creationState:'enabled',startDate:'2026-12-30'},
    {key:executionKey(current[1]),item:current[1],status:'failed',message:'领星创建日志包含失败步骤，请打开领星日志核对',startedAt:'2026-12-30T12:46:00.000Z',updatedAt:'2026-12-30T12:48:00.000Z'},
    {key:executionKey(current[2]),item:current[2],status:'complete',message:'创建完成，活动已启用',campaignId:'146516007198127',adGroupId:'883',creationState:'enabled',startDate:'2026-12-30'},
    {key:executionKey(current[3]),item:current[3],status:'complete',message:'创建完成，活动已启用',campaignId:'53917024992010',creationState:'enabled',startDate:'2026-12-30'},
    {key:executionKey(current[4]),item:current[4],status:'complete',message:'创建完成，活动已启用',campaignId:'242132905011710',creationState:'enabled',startDate:'2026-12-30'},
    {key:executionKey(current[5]),item:current[5],status:'complete',message:'创建完成，活动已启用',campaignId:'239426857131574',creationState:'enabled',startDate:'2026-12-30'}
  ];
  const report=summarizeExecutionScope({candidates:current,entries,scope:'current'});

  const fullName=executionReportFilename({scope:'current',failedOnly:false,now:new Date(2026,11,31,10,55,0)});
  const failName=executionReportFilename({scope:'current',failedOnly:true,now:new Date(2026,11,31,10,55,0)});
  assert.equal(fullName,'广告创建结果-当前批次-20261231-1055.xlsx');
  assert.equal(failName,'广告创建失败MSKU-20261231-1055.xlsx');
  assert.ok(!/[\\/:*?"<>|]/.test(fullName)&&!/[\\/:*?"<>|]/.test(failName));

  const fullBytes=XLSX.write(executionReportWorkbook(XLSX,report,{failedOnly:false}),{type:'array',bookType:'xlsx'});
  const fullParsed=XLSX.read(fullBytes,{type:'array'});
  assert.deepEqual(fullParsed.SheetNames,['失败与待核对MSKU','按MSKU汇总','全部活动明细']);

  const sheet1=XLSX.utils.sheet_to_json(fullParsed.Sheets['失败与待核对MSKU']);
  assert.equal(sheet1.length,1);
  assert.equal(sheet1[0].MSKU,'ZDT-ZYC-261118-KPQ1');
  assert.equal(sheet1[0]['活动类型'],'广泛关键词');
  assert.equal(sheet1[0]['当前状态'],'创建失败');
  assert.equal(sheet1[0]['批次时间'],'2026-12-30-20:46:00');

  const sheet2=XLSX.utils.sheet_to_json(fullParsed.Sheets['按MSKU汇总']);
  assert.equal(sheet2.length,2);
  assert.equal(sheet2[0].MSKU,'ZDT-ZYC-261118-KPQ1');
  assert.equal(sheet2[0]['是否含失败/异常'],'是');
  assert.equal(sheet2[0]['已完成'],2);
  assert.equal(sheet2[0]['失败/异常'],1);
  assert.equal(sheet2[0]['广泛关键词'],'创建失败');
  assert.equal(sheet2[1].MSKU,'YPJZ-ZYC-261120-2P1');
  assert.equal(sheet2[1]['是否含失败/异常'],'否');

  const sheet3=XLSX.utils.sheet_to_json(fullParsed.Sheets['全部活动明细']);
  assert.equal(sheet3.length,6);
  assert.equal(sheet3.find(r=>r['已生成活动ID']==='181324200375663')['启停状态'],'启用');

  const failBytes=XLSX.write(executionReportWorkbook(XLSX,report,{failedOnly:true}),{type:'array',bookType:'xlsx'});
  const failParsed=XLSX.read(failBytes,{type:'array'});
  assert.deepEqual(failParsed.SheetNames,['失败与待核对MSKU','失败MSKU汇总']);
  assert.equal(XLSX.utils.sheet_to_json(failParsed.Sheets['失败MSKU汇总']).length,1);
});

async function waitFor(check){for(let n=0;n<120;n++){if(check())return;await new Promise(r=>setTimeout(r,10));}assert.fail('UI did not reach expected state');}

test('油猴包端到端：批量创建部分失败后，弹窗单独汇总失败MSKU、支持筛选复制并导出3表Excel与失败清单',async()=>{
  const dom=new JSDOM('<!doctype html><html><body></body></html>',{url:'https://ads.lingxing.com/amazon/adapter-test',runScripts:'outside-only',pretendToBeVisual:true});
  try{
    const w=dom.window;
    const downloads=[];let copied='';
    Object.defineProperty(w,'crypto',{value:webcrypto});
    Object.assign(w,{unsafeWindow:w,TextEncoder,Blob,indexedDB:new IDBFactory(),structuredClone,GM_registerMenuCommand:()=>{}});
    Object.defineProperty(w.navigator,'locks',{value:{request:(_n,_o,fn)=>fn()}});
    Object.defineProperty(w.navigator,'clipboard',{value:{writeText:async text=>{copied=text;}}});
    w.HTMLDialogElement.prototype.showModal=function(){this.open=true;};
    w.HTMLDialogElement.prototype.close=function(){this.open=false;};
    const blobs=new Map();let blobId=0;
    w.URL.createObjectURL=blob=>{const id=`blob:test/${++blobId}`;blobs.set(id,blob);return id;};
    w.URL.revokeObjectURL=()=>{};
    w.HTMLAnchorElement.prototype.click=function(){downloads.push({download:this.getAttribute('download'),blob:blobs.get(this.getAttribute('href'))});};

    const products=[
      {sku:'SKU-FAIL-KW',asin:'B000000001',profile_id:'123',sku_status:'1',afn_fulfillable_quantity:20},
      {sku:'SKU-ALL-OK',asin:'B000000002',profile_id:'123',sku_status:'1',afn_fulfillable_quantity:20}
    ];
    installMockERP(w,{products});
    const baseFetch=w.fetch;
    w.fetch=async(url,options={})=>{
      const path=new w.URL(String(url)).pathname;
      const body=options.body?JSON.parse(options.body):{};
      if(path.endsWith('/build/super/create/batch_create')){
        const campaignName=body.groups?.[0]?.campaigns?.[0]?.custom_name||'';
        if(campaignName.includes('SKU-FAIL-KW')&&campaignName.includes('关键词')){
          return {ok:true,status:200,json:async()=>({success:true,code:1,data:[{index:0,code:'FAILED',message:'关键词包含受限词'}]})};
        }
      }
      return baseFetch(url,options);
    };

    for(const kind of ['runtime','user']){
      w.eval(await fs.readFile(new URL(`../../../scripts/lingxing-ads-assistant/lingxing-ads-assistant.${kind}.js`,import.meta.url),'utf8'));
    }
    await waitFor(()=>w.document.getElementById('lingxing-ad-preview-assistant'));
    w.__adapterTest.session();
    const s=w.document.getElementById('lingxing-ad-preview-assistant').shadowRoot;
    await waitFor(()=>!s.querySelector('#backup-import').disabled);
    s.querySelector('.dock-handle').click();
    s.querySelector('#auto-retry').click();

    const book=XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book,XLSX.utils.aoa_to_sheet([
      ['店铺','MSKU','ASIN','KEYWORDS','TARGET_ASIN'],
      ['测试-CA','SKU-FAIL-KW','B000000001','kw alpha\nkw beta','B000000011\nB000000012\nB000000013'],
      ['测试-CA','SKU-ALL-OK','B000000002','kw gamma','B000000014\nB000000015\nB000000016']
    ]),'广告导入');
    const bytes=XLSX.write(book,{type:'buffer',bookType:'xlsx'});
    Object.defineProperty(s.querySelector('#file'),'files',{value:[{name:'batch.xlsx',size:bytes.length,arrayBuffer:async()=>bytes}]});
    s.querySelector('#file').dispatchEvent(new w.Event('change'));
    await waitFor(()=>!s.querySelector('#run').disabled);
    s.querySelector('#run').click();
    await waitFor(()=>s.querySelector('#summary').textContent.includes('已生成 6/6活动'));

    s.querySelector('#create-ads').click();
    await waitFor(()=>s.querySelector('#confirm-create')&&!s.querySelector('#confirm-create').disabled);
    s.querySelector('#confirm-create').click();
    await waitFor(()=>s.querySelector('.creation-message').textContent.includes('已完成 5'));

    // 1. 失败/异常 MSKU 独立卡片渲染且仅包含 SKU-FAIL-KW
    const issueCard=s.querySelector('.creation-issue-summary');
    assert.equal(issueCard.hidden,false);
    assert.match(issueCard.textContent,/共 1 款 \/ 1 个活动/);
    assert.match(issueCard.textContent,/SKU-FAIL-KW/);
    assert.match(issueCard.textContent,/关键词包含受限词/);
    assert.equal(issueCard.textContent.includes('SKU-ALL-OK'),false);

    // 2. 一键复制失败 MSKU
    s.querySelector('#copy-failed-mskus').click();
    await waitFor(()=>copied==='SKU-FAIL-KW');

    // 3. 仅看失败/异常筛选仅展示 1 行并带红色警示类
    s.querySelector('#filter-only-issues').click();
    const filteredRows=s.querySelectorAll('.creation-table tbody tr');
    assert.equal(filteredRows.length,1);
    assert.ok(filteredRows[0].classList.contains('is-issue-row'));
    assert.ok(filteredRows[0].querySelector('b.blocked'));
    assert.match(filteredRows[0].textContent,/创建失败/);

    // 4. 导出完整 3 表 Excel 与 2 表失败清单 Excel，以及次级原始 JSON
    s.querySelector('#export-execution-xlsx').click();
    s.querySelector('#export-failed-xlsx').click();
    s.querySelector('#export-execution-json').click();
    assert.equal(downloads.length,3);
    assert.match(downloads[0].download,/^广告创建结果-当前批次-\d{8}-\d{4}\.xlsx$/);
    assert.match(downloads[1].download,/^广告创建失败MSKU-\d{8}-\d{4}\.xlsx$/);
    assert.equal(downloads[2].download,'广告创建记录.json');

    const fullWb=XLSX.read(new Uint8Array(await downloads[0].blob.arrayBuffer()),{type:'array'});
    assert.deepEqual(fullWb.SheetNames,['失败与待核对MSKU','按MSKU汇总','全部活动明细']);
    assert.equal(XLSX.utils.sheet_to_json(fullWb.Sheets['失败与待核对MSKU']).length,1);
    assert.equal(XLSX.utils.sheet_to_json(fullWb.Sheets['按MSKU汇总']).length,2);
    assert.equal(XLSX.utils.sheet_to_json(fullWb.Sheets['全部活动明细']).length,6);

    const failWb=XLSX.read(new Uint8Array(await downloads[1].blob.arrayBuffer()),{type:'array'});
    assert.deepEqual(failWb.SheetNames,['失败与待核对MSKU','失败MSKU汇总']);
    assert.equal(XLSX.utils.sheet_to_json(failWb.Sheets['失败MSKU汇总'])[0].MSKU,'SKU-FAIL-KW');

    const rawJson=JSON.parse(await downloads[2].blob.text());
    assert.equal(rawJson.version,1);
    assert.equal(rawJson.entries.length,6);
  }finally{dom.window.close();}
});
