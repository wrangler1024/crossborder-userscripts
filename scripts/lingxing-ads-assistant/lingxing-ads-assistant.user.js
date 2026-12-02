// ==UserScript==
// @name         领星广告创建助手
// @namespace    https://github.com/wrangler1024/crossborder-userscripts/lingxing-ads-assistant
// @version      0.10.0
// @description  Excel导入、库存与建议价校验、三活动预览，确认后批量创建；本地保存与备份。
// @author       Samforo
// @homepageURL  https://github.com/wrangler1024/crossborder-userscripts/tree/main/extensions/lingxing-ads-assistant
// @supportURL   https://github.com/wrangler1024/crossborder-userscripts/issues
// @match        https://ads.lingxing.com/amazon/*
// @match        https://ads.lingxing.com/ad_report/*
// @run-at       document-start
// @sandbox      raw
// @noframes
// @grant        unsafeWindow
// @grant        GM_registerMenuCommand
// @require      https://raw.githubusercontent.com/wrangler1024/crossborder-userscripts/lingxing-ads-assistant-v0.10.0/scripts/lingxing-ads-assistant/lingxing-ads-assistant.runtime.js#sha256=f43adabcb6c75d13681e0c0fd718d5fd50f0a89634aff62a890c237ad0d611cd
// @updateURL    https://raw.githubusercontent.com/wrangler1024/crossborder-userscripts/main/scripts/lingxing-ads-assistant/lingxing-ads-assistant.meta.js
// @downloadURL  https://raw.githubusercontent.com/wrangler1024/crossborder-userscripts/main/scripts/lingxing-ads-assistant/lingxing-ads-assistant.user.js
// ==/UserScript==

// Small installation entry. The versioned runtime above is integrity-checked and cached by Tampermonkey.
(function(){'use strict';
if(typeof startLingxingAdsAssistant!=='function'){
  console.error('广告助手程序未加载，请检查网络并在油猴中检查更新，然后刷新领星页面。');
  return;
}
startLingxingAdsAssistant();
})();
