// 接住 · 前端
const $ = (s) => document.querySelector(s);
const CAT = {
  tool: ["--c-tool", "--c-tool-bg"], project: ["--c-project", "--c-project-bg"],
  idea: ["--c-idea", "--c-idea-bg"], todo: ["--c-todo", "--c-todo-bg"], know: ["--c-know", "--c-know-bg"],
};
const SAMPLES = {
  shot: "3 个提升效率的 Mac 神器 🔥\n① Raycast — 比 Spotlight 强 10 倍的启动器\n② CleanShot X — 截图录屏神器\n③ Arc — 重新发明的浏览器\n#效率工具 #Mac必备",
  meet: "产品周会 07/10 参会:小王/老李/我\n- 小王:下周三前出 v2 设计稿\n- 决定先做 iOS 分享入口,砍掉同步\n- 老李提到可以接入飞书文档\n- idea:做一个每周 digest 邮件",
  wechat: "《2025 年最值得关注的开源 AI 项目》阅读10万+\n文中反复提到 open-webui/open-webui 让自托管大模型变简单,\nlobehub/lobe-chat 界面惊艳,还安利了 Cursor 改变写代码方式。",
};

let mode = "text";
let imageB64 = null, imageType = null;

// tabs
document.querySelectorAll(".tab").forEach((t) =>
  t.addEventListener("click", () => {
    document.querySelectorAll(".tab").forEach((x) => x.classList.remove("on"));
    t.classList.add("on");
    mode = t.dataset.tab;
    $("#paneText").classList.toggle("hidden", mode !== "text");
    $("#paneImage").classList.toggle("hidden", mode !== "image");
  }));

// samples
document.querySelectorAll(".samp").forEach((b) =>
  b.addEventListener("click", () => { $("#text").value = SAMPLES[b.dataset.s]; }));

// image upload
$("#drop").addEventListener("click", () => $("#file").click());
$("#file").addEventListener("change", (e) => loadFile(e.target.files[0]));
["dragover", "dragenter"].forEach((ev) => $("#drop").addEventListener(ev, (e) => { e.preventDefault(); $("#drop").classList.add("over"); }));
["dragleave", "drop"].forEach((ev) => $("#drop").addEventListener(ev, (e) => { e.preventDefault(); $("#drop").classList.remove("over"); }));
$("#drop").addEventListener("drop", (e) => loadFile(e.dataTransfer.files[0]));
function loadFile(f) {
  if (!f || !f.type.startsWith("image/")) return;
  const r = new FileReader();
  r.onload = () => {
    imageB64 = r.result.split(",")[1];
    imageType = f.type;
    $("#previewImg").src = r.result;
    $("#preview").style.display = "block";
  };
  r.readAsDataURL(f);
}

// status
fetch("/api/status").then((r) => r.json()).then((s) => {
  const el = $("#status");
  if (s.hasKey) { el.classList.add("real"); $("#statusText").textContent = "真解析 · " + s.model; }
  else $("#statusText").textContent = "mock 模式 · 未设 API key";
}).catch(() => { $("#statusText").textContent = "离线"; });

// parse
$("#go").addEventListener("click", async () => {
  const go = $("#go");
  const body = mode === "image" && imageB64
    ? { imageBase64: imageB64, mediaType: imageType, text: $("#text").value.trim() }
    : { text: $("#text").value.trim() };
  if (!body.text && !body.imageBase64) { flashWarn("先扔点东西进来 🙂"); return; }

  go.disabled = true; go.innerHTML = '<span class="spin"></span>接住中…';
  try {
    const res = await fetch("/api/parse", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const data = await res.json();
    render(data);
    data.warning ? flashWarn(data.warning) : ($("#warn").classList.remove("show"));
  } catch (e) {
    flashWarn("解析出错:" + e.message);
  } finally {
    go.disabled = false;
    go.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14M13 6l6 6-6 6"/></svg>接住这一坨';
  }
});
function flashWarn(msg) { const w = $("#warn"); w.textContent = msg; w.classList.add("show"); }

function render(data) {
  const box = $("#results");
  box.innerHTML = "";
  const cards = data.cards || [];
  if (!cards.length) { box.innerHTML = '<div class="empty">没接到东西,换段内容试试。</div>'; return; }
  cards.forEach((c, i) => box.appendChild(cardEl(c, i)));
}

function cardEl(c, i) {
  const [col, bg] = CAT[c.cat] || CAT.know;
  const el = document.createElement("div");
  el.className = "card";
  el.style.animationDelay = i * 70 + "ms";
  const owner = c.owner ? `<span class="owner">${esc(c.owner)}</span>` : "";
  const metas = (c.meta || []).map((m) => `<span class="chip">${esc(m)}</span>`).join("");
  const isProj = c.cat === "project" && c.repo;
  const action = isProj
    ? `<button class="act cc" data-repo="${esc(c.repo)}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 9l3 3-3 3M13 15h4"/></svg>送去 Claude Code</button>`
    : `<button class="act ghost">${esc(c.action || "处理")}</button>`;
  el.innerHTML =
    `<div class="card-top"><span class="pill" style="color:var(${col});background:var(${bg})">${esc(c.label || c.cat)}</span>${owner}</div>` +
    `<div class="title">${esc(c.title || "")}</div>` +
    `<div class="sum">${esc(c.sum || "")}</div>` +
    `<div class="meta">${metas}${action}</div>` +
    `<div class="ho"></div>`;
  if (isProj) el.querySelector(".act.cc").addEventListener("click", (e) => doHandoff(e.target.closest(".act"), c.repo, el.querySelector(".ho")));
  return el;
}

async function doHandoff(btn, repo, hoEl) {
  btn.disabled = true; const old = btn.innerHTML; btn.innerHTML = '<span class="spin"></span>clone 中…';
  hoEl.classList.add("show"); hoEl.innerHTML = '<div class="lbl">正在把 ' + esc(repo) + ' 送去 Claude Code…</div>';
  try {
    const res = await fetch("/api/handoff", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ repo }) });
    const d = await res.json();
    let html = `<div class="lbl">生成的 Claude Code 命令</div><div class="cmd">${esc(d.command || "")}</div>`;
    if (d.ok && d.cloned) {
      html += `<div class="ok">✓ 已真实 clone 到 ${esc(d.dest)} · 顶层文件:</div>`;
      html += `<div class="tree">${esc((d.tree || []).join("  "))}</div>`;
      if (d.readme) html += `<div class="lbl" style="margin-top:8px">README 摘要</div><div class="tree">${esc(d.readme)}</div>`;
    } else {
      html += `<div class="bad">⚠ ${esc(d.error || "clone 未完成")}${d.detail ? "\n" + esc(d.detail) : ""}</div>`;
    }
    hoEl.innerHTML = html;
  } catch (e) {
    hoEl.innerHTML = '<div class="bad">出错:' + esc(e.message) + "</div>";
  } finally {
    btn.disabled = false; btn.innerHTML = old;
  }
}

function esc(s) { return String(s == null ? "" : s).replace(/[&<>"]/g, (m) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[m])); }
