// ==UserScript==
// @name         X 五彩划线临时修复
// @namespace    local.ego.wucai
// @version      1.0.2
// @description  保留 X 帖子隐藏标题的无障碍名称，避免五彩把正文划线匹配到标题副本。
// @match        https://x.com/*
// @run-at       document-start
// @noframes
// @grant        none
// @downloadURL  https://raw.githubusercontent.com/wrangler1024/crossborder-userscripts/main/scripts/x-wucai-highlight-fix/x-wucai-highlight-fix.user.js
// @updateURL    https://raw.githubusercontent.com/wrangler1024/crossborder-userscripts/main/scripts/x-wucai-highlight-fix/x-wucai-highlight-fix.user.js
// @supportURL   https://github.com/wrangler1024/crossborder-userscripts/issues
// ==/UserScript==

(() => {
  "use strict";

  const statusPath = /^\/[^/]+\/status\/\d+\/?$/;
  const normalize = (text) => text.replace(/\s+/g, "");

  function removeDuplicateHeadingText() {
    if (location.hostname !== "x.com" || !statusPath.test(location.pathname)) return;

    const heading = document.querySelector("main h1.sr-only");
    const originalName = heading?.textContent.trim();
    if (!originalName) return;

    const post = document.querySelector(
      'main article [dir="auto"][class*="whitespace-pre-wrap"]',
    );
    const body = normalize(post?.textContent ?? "");
    if (!body) return;

    const normalizedHeading = normalize(originalName);
    if (!normalizedHeading.includes(body)) {
      // X may show a shortened external address while its title keeps the t.co URL.
      const postWithShortLinks = post.cloneNode(true);
      for (const link of postWithShortLinks.querySelectorAll('a[href^="https://t.co/"]')) {
        link.textContent = link.getAttribute("href");
      }
      if (!normalizedHeading.includes(normalize(postWithShortLinks.textContent))) return;
    }

    // Preserve the accessibility name and the text node objects managed by X.
    heading.setAttribute("aria-label", originalName);
    const textNodes = document.createTreeWalker(heading, NodeFilter.SHOW_TEXT);
    for (let node = textNodes.nextNode(); node; node = textNodes.nextNode()) {
      if (node.data) node.data = "";
    }
  }

  new MutationObserver(removeDuplicateHeadingText).observe(document, {
    childList: true,
    characterData: true,
    subtree: true,
  });
  removeDuplicateHeadingText();
})();
