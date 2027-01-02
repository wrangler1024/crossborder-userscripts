const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { test } = require("node:test");
const { JSDOM } = require("jsdom");
const path = require("node:path");

const script = readFileSync(path.join(__dirname, "../x-wucai-highlight-fix.user.js"), "utf8");

function runFix(heading, body, page = "/demo/status/123") {
  const dom = new JSDOM(
    `<main><h1 class="sr-only">${heading}</h1><article>
      <div dir="auto" class="whitespace-pre-wrap">${body}</div>
    </article></main>`,
    { url: `https://x.com${page}`, runScripts: "outside-only" },
  );
  const hiddenTitle = dom.window.document.querySelector("h1");
  const post = dom.window.document.querySelector("article div");
  const originalBody = post.innerHTML;
  dom.window.eval(script);
  assert.equal(post.innerHTML, originalBody);
  return hiddenTitle;
}

test("keeps the accessible title when paragraphs and shortened link labels differ", () => {
  const title = "X 上的用户：“第一段。\n\n第二段。 https://t.co/fixture”";
  const titleNode = runFix(
    title,
    '第一段。<br><br>第二段。<a href="https://t.co/fixture">example.org/article/…</a>',
  );

  assert.equal(titleNode.textContent, "");
  assert.equal(titleNode.getAttribute("aria-label"), title);
});

test("does not replace a heading with a different short link", () => {
  const title = "X 上的用户：“正文。 https://t.co/other”";
  const titleNode = runFix(
    title,
    '正文。<a href="https://t.co/fixture">example.org/article/…</a>',
  );

  assert.equal(titleNode.textContent, title);
  assert.equal(titleNode.hasAttribute("aria-label"), false);
});

test("continues to repair plain-text details and leaves the timeline alone", () => {
  const title = "X 上的用户：“正文。”";
  assert.equal(runFix(title, "正文。").getAttribute("aria-label"), title);
  assert.equal(runFix(title, "正文。", "/home").textContent, title);
});
