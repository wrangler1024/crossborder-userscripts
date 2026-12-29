// ==UserScript==
// @name         领星广告创建助手
// @namespace    https://github.com/wrangler1024/crossborder-userscripts/lingxing-ads-assistant
// @version      0.11.6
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
// @require      https://cdn.jsdelivr.net/gh/wrangler1024/crossborder-userscripts@lingxing-ads-assistant-v0.11.6/scripts/lingxing-ads-assistant/lingxing-ads-assistant.runtime.js#sha256=d5234d0c61123585930dffef77fab20c20b5caa6780721ead2b9c65e47e4fed7
// @updateURL    https://ads.samforo.icu/userscripts/lingxing-ads-assistant/lingxing-ads-assistant.meta.js
// @downloadURL  https://ads.samforo.icu/userscripts/lingxing-ads-assistant/lingxing-ads-assistant.user.js
// ==/UserScript==

// Small installation entry. The versioned runtime above is integrity-checked and cached by Tampermonkey.
(function(){'use strict';
if(typeof startLingxingAdsAssistant!=='function'){
  console.error('广告助手程序未加载，请检查网络并在油猴中检查更新，然后刷新领星页面。');
  return;
}
startLingxingAdsAssistant();
})();
