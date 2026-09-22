// フォーム <-> activity の往復を、実物の main.js を読み込んで確認する自己チェック。
//   node src/test_form.mjs
//
// ここがズレると「入力したのに保存されない」が起きるので、その最小の番人。
//
// ponytail: main.js が読み込み時に document を触るので、下の DOM シムが要る。
// 検証したいのは 12 欄の対応付けだけなのにシムの方が長い。jsdom を入れれば
// シムは消えるが、フロントは依存ゼロを維持したいので今はこちら。欄が増えて
// シムの維持が重くなったら devDependencies に jsdom を入れて差し替える。

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// ---- index.html から実際の入力欄を読む（HTML と JS のズレを検出するため） ----
const html = readFileSync(new URL("./index.html", import.meta.url), "utf8");
const formHtml = html.slice(html.indexOf('class="form"'), html.indexOf("</section>"));
const fieldTags = [...formHtml.matchAll(/<input\s+id="(f-[a-z0-9-]*)"([^>]*)>/g)].map(
  ([, id, attrs]) => ({ id, checkbox: attrs.includes('type="checkbox"') })
);

// ---- main.js が触る分だけの DOM ----
const mkEl = (id = "", type = "text") => ({
  id,
  type,
  value: "",
  checked: false,
  style: {},
  dataset: {},
  classList: { toggle() {}, add() {}, remove() {} },
  innerHTML: "",
  appendChild() {},
  replaceChildren() {},
  querySelectorAll: () => [],
  addEventListener() {},
});

// id 付き要素: フォーム欄 + main.js が名前で引く固定の id。
const byId = new Map();
for (const f of fieldTags) byId.set(f.id, mkEl(f.id, f.checkbox ? "checkbox" : "text"));
for (const id of [
  "auto-connect", "status-badge", "connect-btn", "preset-list", "add-preset",
  "delete-preset", "picker-large", "picker-small", "apply-btn", "clear-btn",
  "toast", "pv-large", "pv-small", "pv-details", "pv-state", "pv-elapsed",
  "pv-buttons",
]) byId.set(id, mkEl(id));

const formRoot = mkEl("form-root");
globalThis.document = {
  getElementById: (id) => byId.get(id) ?? null,
  createElement: () => mkEl(),
  querySelector: (sel) => (sel === ".form" ? formRoot : null),
  querySelectorAll(sel) {
    if (sel === "[id]") return [...byId.values()];
    if (sel === '.form [id^="f-"]') return fieldTags.map((f) => byId.get(f.id));
    return [];
  },
  addEventListener() {},
};
globalThis.window = {
  __TAURI__: { core: { invoke: async () => ({}) }, dialog: {} },
  addEventListener() {},
};
globalThis.clearTimeout = () => {};
globalThis.setTimeout = () => 0;

// ---- 実物の main.js を評価して、内部関数を取り出す ----
// main.js はモジュールでなく関数宣言の羅列なので、末尾に export を足して読み込む。
const src = readFileSync(new URL("./main.js", import.meta.url), "utf8");
const mod = await import(
  "data:text/javascript;base64," +
    Buffer.from(
      src + "\nexport { writeForm, readActivity, clearForm, camel };"
    ).toString("base64")
);
const { writeForm, readActivity, clearForm, camel } = mod;

// ---- 1. activity の各キーに対応する欄が実在する ----
// f-elapsed → "elapsed" のようなズレをここで落とす。
const keys = fieldTags.map((f) => camel(f.id.slice(2)));
for (const k of [
  "details", "state", "largeImage", "largeText", "smallImage", "smallText",
  "showElapsed", "btn1Label", "btn1Url", "btn2Label", "btn2Url", "name",
]) {
  assert.ok(keys.includes(k), `${k} に対応する入力欄が無い（ids: ${keys}）`);
}

// ---- 2. writeForm → readActivity の往復で値が保たれる ----
const activity = {
  details: "仕事中",
  state: "集中してます",
  largeImage: "https://example.com/a.png",
  largeText: "Working",
  smallImage: "",
  smallText: "",
  showElapsed: true,
  buttons: [{ label: "GitHub", url: "https://github.com" }],
};
writeForm({
  name: "仕事",
  ...activity,
  btn1Label: activity.buttons[0].label,
  btn1Url: activity.buttons[0].url,
});
assert.deepEqual(readActivity(), activity, "往復で activity が変わった");

// showElapsed は boolean のまま（"true" になると Rust 側の deserialize で落ちる）。
assert.equal(typeof readActivity().showElapsed, "boolean");

// ---- 3. ラベルだけ / URL だけのボタンは送らない ----
writeForm({ btn1Label: "ラベルのみ", btn2Url: "https://example.com" });
assert.deepEqual(readActivity().buttons, [], "片方だけのボタンが混ざった");

// ---- 4. clearForm で全欄が空に戻る ----
clearForm();
const cleared = readActivity();
assert.equal(cleared.details, "");
assert.equal(cleared.largeImage, "");
assert.equal(cleared.showElapsed, false);
assert.deepEqual(cleared.buttons, []);

console.log(`ok — ${fieldTags.length} 欄、往復・ボタン絞り込み・クリアを確認`);
