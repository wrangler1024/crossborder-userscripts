import test from 'node:test';
import assert from 'node:assert/strict';
import {IDBFactory} from 'fake-indexeddb';
import {parseRows,AUTO_TYPES,MODEL_VERSION} from '../src/model.mjs';
import {initializePreview} from '../src/preview.mjs';
import {creationCandidates,buildCreationPayload,executionFingerprint,executionKey,completedProductGroups} from '../src/execution.mjs';
import {validateBackup,BACKUP_KIND} from '../src/backup.mjs';
import {createStorageService} from '../extension/storage-service.mjs';
import {createUserscriptTransport,USERSCRIPT_DB} from '../userscript/storage.mjs';

const scope='c'.repeat(64);
const utf8Bytes=value=>new TextEncoder().encode(JSON.stringify(value)).length;

function makeItems(index){
  const msku=`SKU-BULK-${String(index).padStart(4,'0')}`;
  const asin='B0'+String(100000+index).padStart(8,'0');
  const grid=[
    ['店铺','MSKU','ASIN','KEYWORDS','TARGET_ASIN'],
    ['嘉创喜-AU-魏正',msku,asin,'fast charging cable type c braided\nportable usb c charger cord 3 in 1\nmulti charging cable travel essentials\nphone charging cable bracelet gift\ntype c data cable fast charge','B000000002\nB000000003\nB000000004\nB000000005\nB000000006']
  ];
  const row=parseRows(grid,{sheet:'广告导入'})[0];
  const profile={alias:row.site,profile_id:'9876543210',country:'AU',real_status:1};
  initializePreview(
    row,
    profile,
    {asin:row.asin,msku:row.msku,stock:20},
    {auto:AUTO_TYPES.map(()=>({status:'available',lower:.5})),keywords:row.keywords.map(()=>({status:'available',lower:.4})),targets:row.targets.map(()=>({status:'none'}))},
    `2026-12-22-17:26:${String(index%60).padStart(2,'0')}`
  );
  return creationCandidates([row]);
}

async function legacyEntry(item,{status='complete',state='paused',startDate='2026-12-22',revision='rev-1'}={}){
  const payload=buildCreationPayload(item,{state,startDate});
  const payloadHash=await executionFingerprint(payload);
  return {
    key:executionKey(item),
    item,
    payload,
    payloadHash,
    owner:'legacy-owner',
    startedAt:'2026-12-22T09:00:00Z',
    updatedAt:'2026-12-22T09:10:00Z',
    status,
    accepted:true,
    message:status==='complete'?'创建完成，活动已暂停':'领星已受理，等待后台完成；请检查创建结果',
    revision,
    ...(status==='complete'?{campaignId:'111',adGroupId:'222',groupUuid:'g-1',transactionUuid:'t-1',adIds:['333']}:{})
  };
}

function makeMemoryStorage(initial={}){
  const data=structuredClone(initial);
  let rev=0;
  const storage={
    get:async key=>structuredClone({[key]:data[key]}),
    set:async values=>Object.assign(data,structuredClone(values))
  };
  return {data,storage,nextRev:()=>`r-${++rev}`};
}

test('超过4MB的890条旧版创建记录在首次状态更新时原地自动压缩，30条后台处理中可全部更新且可继续新提交',async()=>{
  // Build 300 SKUs * 3 channels = 900 items -> 855 complete + 30 submitted + 5 review + 10 new
  const allItems=[];
  for(let i=0;i<300;i++)allItems.push(...makeItems(i));
  const legacyEntries={};
  const submittedEntries=[];
  // Reuse payload template per channel type to build fast while keeping unique keys/items
  for(let i=0;i<890;i++){
    const item=allItems[i];
    const status=i<855?'complete':i<885?'submitted':'review';
    const entry=await legacyEntry(item,{status,state:i===0?'enabled':'paused',revision:`old-${i}`});
    legacyEntries[entry.key]=entry;
    if(status==='submitted')submittedEntries.push(entry);
  }
  const executionKeyName='ads-execution-v1:'+scope;
  const rawLegacySize=utf8Bytes({entries:legacyEntries});
  assert.ok(rawLegacySize>4*1024*1024,`expected legacy 890 entries > 4MB, got ${rawLegacySize}`);

  const mem=makeMemoryStorage({[executionKeyName]:{entries:legacyEntries}});
  const request=createStorageService(mem.storage,{revision:mem.nextRev});

  // 1. Update all 30 submitted entries (what "检查创建结果" does) — must succeed without hitting quota error
  for(const sub of submittedEntries){
    const updated=await request({
      action:'execution_update',
      scope,
      key:sub.key,
      revision:sub.revision,
      patch:{status:'complete',message:'创建完成，活动已暂停',campaignId:'999',adGroupId:'888',groupUuid:'g-new',transactionUuid:'t-new',adIds:['777']}
    });
    assert.equal(updated.status,'complete');
    assert.equal('payload' in updated,false);
    assert.equal(updated.creationState,'paused');
    assert.equal(updated.startDate,'2026-12-22');
  }

  // 2. Verify storage shrank dramatically (< 2 MB vs > 4 MB before)
  const compactedSize=utf8Bytes(mem.data[executionKeyName]);
  assert.ok(compactedSize<rawLegacySize*0.5,`expected compacted size (${compactedSize}) < 50% of legacy (${rawLegacySize})`);

  // 3. Verify completedProductGroups preserves enabled/paused state on compacted entries
  const afterRead=await request({action:'execution_read',scope});
  assert.equal(afterRead.entries.length,890);
  const groups=completedProductGroups(afterRead.entries);
  const firstSkuGroup=groups.find(g=>g.msku==='SKU-BULK-0000');
  assert.equal(firstSkuGroup.campaigns[0].state,'enabled');
  assert.equal(firstSkuGroup.campaigns[1].state,'paused');

  // 4. Verify new execution_claim works right away
  const newItem=allItems[895];
  const newPayload=buildCreationPayload(newItem,{state:'paused',startDate:'2026-12-22'});
  const claim=await request({
    action:'execution_claim',
    scope,
    key:executionKey(newItem),
    item:newItem,
    payload:newPayload,
    payloadHash:await executionFingerprint(newPayload),
    owner:'tester'
  });
  assert.equal(claim.claimed,true);
  assert.equal(claim.entry.status,'checking');
});

test('压缩后的complete记录导出与导入备份往返严格校验payloadHash，篡改字段或非complete缺payload全部拒绝',async()=>{
  const items=makeItems(1);
  const [e0,e1]=await Promise.all([
    legacyEntry(items[0],{status:'complete',state:'enabled',startDate:'2026-12-22'}),
    legacyEntry(items[1],{status:'submitted',state:'paused',startDate:'2026-12-22'})
  ]);
  const mem=makeMemoryStorage({['ads-execution-v1:'+scope]:{entries:{[e0.key]:e0,[e1.key]:e1}}});
  const request=createStorageService(mem.storage,{revision:mem.nextRev});

  // backup_export compacts complete entries while keeping payload on submitted entries
  const exported=await request({action:'backup_export',scope});
  const exportedComplete=exported.entries.find(e=>e.key===e0.key);
  const exportedSubmitted=exported.entries.find(e=>e.key===e1.key);
  assert.equal('payload' in exportedComplete,false);
  assert.equal(exportedComplete.creationState,'enabled');
  assert.equal(exportedComplete.startDate,'2026-12-22');
  assert.ok(exportedSubmitted.payload);

  // validateBackup accepts compacted complete + full submitted and restores into fresh store
  const backupFile={kind:BACKUP_KIND,schema:1,model:MODEL_VERSION,scope,draft:null,entries:exported.entries};
  const validated=await validateBackup(backupFile,scope);
  assert.equal(validated.entries.length,2);
  assert.equal(validated.entries[0].payload.groups[0].campaigns[0].state,'enabled');

  const fresh=makeMemoryStorage();
  const freshRequest=createStorageService(fresh.storage,{revision:fresh.nextRev});
  await freshRequest({action:'backup_import',scope,revision:null,backup:validated});
  // Stored complete entry stays compacted; duplicate claim is still blocked
  assert.equal('payload' in fresh.data['ads-execution-v1:'+scope].entries[e0.key],false);
  const dup=await freshRequest({action:'execution_claim',scope,key:e0.key,item:e0.item,payload:e0.payload,payloadHash:e0.payloadHash,owner:'dup'});
  assert.equal(dup.claimed,false);

  // Tampering with creationState / startDate / budget on compacted complete entry must fail hash check
  for(const mutate of [
    b=>{b.entries[0].creationState='paused';},
    b=>{b.entries[0].startDate='2026-12-23';},
    b=>{b.entries[0].item.campaign.groups[0].targets[0].bid=0.11;},
    b=>{delete b.entries[1].payload;b.entries[1].creationState='paused';b.entries[1].startDate='2026-12-22';}
  ]){
    const bad=structuredClone(backupFile);
    mutate(bad);
    await assert.rejects(validateBackup(bad,scope),/校验失败/);
  }
});

test('超过软上限时execution_update仍允许回写已有记录状态，execution_claim仍拦截新增',async()=>{
  const items=makeItems(2);
  const existing=await legacyEntry(items[0],{status:'submitted',revision:'rev-sub'});
  const mem=makeMemoryStorage({['ads-execution-v1:'+scope]:{entries:{[existing.key]:existing}}});
  // Set maxExecutionBytes smaller than existing stored size
  const request=createStorageService(mem.storage,{revision:mem.nextRev,maxExecutionBytes:512});

  // New claim must be blocked
  const newPayload=buildCreationPayload(items[1],{state:'paused',startDate:'2026-12-22'});
  await assert.rejects(
    request({action:'execution_claim',scope,key:executionKey(items[1]),item:items[1],payload:newPayload,payloadHash:await executionFingerprint(newPayload),owner:'o'}),
    /本地创建记录空间不足/
  );

  // Updating existing submitted entry must still succeed (and shrink when complete)
  const updated=await request({
    action:'execution_update',
    scope,
    key:existing.key,
    revision:existing.revision,
    patch:{status:'submitted',message:'领星后台仍在创建，稍后检查结果',groupUuid:'g-99'}
  });
  assert.equal(updated.groupUuid,'g-99');
  const completed=await request({
    action:'execution_update',
    scope,
    key:existing.key,
    revision:updated.revision,
    patch:{status:'complete',message:'创建完成，活动已暂停',campaignId:'555'}
  });
  assert.equal(completed.status,'complete');
  assert.equal('payload' in completed,false);
});

test('油猴IndexedDB通道支持超过5MB的大容量历史创建记录，自动压缩旧库记录后正常查询与新增',async()=>{
  const db=new IDBFactory();
  let tail=Promise.resolve();
  const locks={request:(_n,_o,fn)=>{const cur=tail.then(fn);tail=cur.catch(()=>{});return cur;}};
  const win={indexedDB:db,navigator:{locks},setTimeout,clearTimeout};

  // Seed IndexedDB directly with a pre-v0.10.1 >4.2MB record containing complete + submitted entries
  const legacyEntries={};
  let targetSub=null;
  for(let i=0;i<295;i++){
    const items=makeItems(i);
    for(const item of items){
      const isSub=!targetSub&&i===294;
      const entry=await legacyEntry(item,{status:isSub?'submitted':'complete',revision:`idb-${i}`});
      legacyEntries[entry.key]=entry;
      if(isSub)targetSub=entry;
    }
  }
  assert.ok(utf8Bytes({entries:legacyEntries})>4*1024*1024);

  await new Promise((resolve,reject)=>{
    const req=db.open(USERSCRIPT_DB,1);
    req.onupgradeneeded=()=>{req.result.createObjectStore('records');};
    req.onsuccess=()=>{
      const tx=req.result.transaction('records','readwrite');
      tx.objectStore('records').put({entries:legacyEntries},'ads-execution-v1:'+scope);
      tx.oncomplete=()=>{req.result.close();resolve();};
      tx.onerror=()=>reject(tx.error);
    };
    req.onerror=()=>reject(req.error);
  });

  const transport=createUserscriptTransport({win});
  const updated=await transport.request({
    action:'execution_update',
    scope,
    key:targetSub.key,
    revision:targetSub.revision,
    patch:{status:'complete',message:'创建完成，活动已暂停',campaignId:'777'}
  });
  assert.equal(updated.status,'complete');
  assert.equal('payload' in updated,false);

  const readBack=await transport.request({action:'execution_read',scope});
  assert.equal(readBack.entries.length,885);
  assert.ok(readBack.entries.every(e=>e.status==='complete'&&!('payload' in e)));
});
