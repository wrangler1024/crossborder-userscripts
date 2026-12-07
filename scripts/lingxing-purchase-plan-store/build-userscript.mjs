import { readFileSync, writeFileSync } from "node:fs";

const id = "lingxing-purchase-plan-store";
const repo = "https://github.com/wrangler1024/crossborder-userscripts";
const raw = "https://raw.githubusercontent.com/wrangler1024/crossborder-userscripts/main";
const scriptDir = new URL(".", import.meta.url);
const extensionDir = new URL(`../../extensions/${id}/`, scriptDir);
const manifest = JSON.parse(readFileSync(new URL("manifest.json", extensionDir), "utf8"));
const [script] = manifest.content_scripts;
const [sourceFile] = script.js;
const installUrl = `${raw}/scripts/${id}/${id}`;
const metadata = `// ==UserScript==
// @name         ${manifest.name}
// @namespace    crossborder-userscripts/${id}
// @version      ${manifest.version}
// @description  ${manifest.description}
// @homepageURL  ${repo}/tree/main/extensions/${id}
// @supportURL   ${repo}/issues
${script.matches.map((match) => `// @match        ${match}`).join("\n")}
// @run-at       ${script.run_at.replaceAll("_", "-")}
// @noframes
// @grant        none
// @sandbox      raw
// @updateURL    ${installUrl}.meta.js
// @downloadURL  ${installUrl}.user.js
// ==/UserScript==
`;

const source = readFileSync(new URL(sourceFile, extensionDir), "utf8");
writeFileSync(new URL(`${id}.meta.js`, scriptDir), metadata);
writeFileSync(new URL(`${id}.user.js`, scriptDir), metadata + "\n" + source);
