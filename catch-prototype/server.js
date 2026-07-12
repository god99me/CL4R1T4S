#!/usr/bin/env node
// 接住 (Catch) — 可运行原型 · 零依赖(仅需 Node 18+)
// 完整闭环:上传截图/粘贴文本 → Claude 视觉解析成结构化卡片 → 项目卡一键送去 Claude Code
//
// 运行:  node server.js         然后打开 http://localhost:5178
// 真解析:export ANTHROPIC_API_KEY=sk-...   (不设则走内置智能 mock,一样能跑)

const http = require("http");
const fs = require("fs");
const path = require("path");
const { execFile } = require("child_process");

const PORT = process.env.PORT || 5178;
const MODEL = process.env.CATCH_MODEL || "claude-sonnet-5";
const API_KEY = process.env.ANTHROPIC_API_KEY || "";
const API_BASE = (process.env.ANTHROPIC_BASE_URL || "https://api.anthropic.com").replace(/\/$/, "");
const WORKSPACE = path.join(__dirname, "workspace");

const PUBLIC = path.join(__dirname, "public");
const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml", ".json": "application/json" };

// ---------- helpers ----------
function send(res, code, body, type) {
  res.writeHead(code, { "Content-Type": type || "application/json; charset=utf-8" });
  res.end(typeof body === "string" || Buffer.isBuffer(body) ? body : JSON.stringify(body));
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = "";
    req.on("data", (c) => { data += c; if (data.length > 25 * 1024 * 1024) req.destroy(); });
    req.on("end", () => resolve(data));
    req.on("error", reject);
  });
}

// ---------- extraction prompt ----------
const SYSTEM = `你是「接住」的解析引擎。用户会给你一张截图,或一段文字(小红书/X 帖子、会议记录、公众号文章等)。
你的任务:把里面值得"事后处理"的东西,抠成一张张结构化卡片。

规则:
- 认出实体并归类。cat 只能是:tool(软件/工具)、project(开源项目/repo)、idea(点子)、todo(待办)、know(知识/观点)。
- 每张卡:title(名字,简短)、sum(一句话说明,不超过40字)、meta(0-3个补充标签,如 star 数/官网域名/截止日期,字符串数组)。
- 若是开源项目且能推断出 GitHub,填 repo 字段为 "owner/name"(拿不准就省略)。
- 待办尽量填 owner(负责人,如"@小王")和截止(放进 meta)。
- 只输出 JSON,格式:{"cards":[{"cat","label","title","sum","meta":[],"repo?","owner?","action"}]}。
- label 是 cat 的中文:工具/项目/idea/待办/知识。action 是这张卡最该做的动作,如"打开官网""去 GitHub""加入待办""丢进想法池""存入知识库"。
- 不要输出任何 JSON 以外的文字。`;

async function callClaude(content) {
  const resp = await fetch(`${API_BASE}/v1/messages`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-api-key": API_KEY,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model: MODEL,
      max_tokens: 1500,
      system: SYSTEM,
      messages: [{ role: "user", content }],
    }),
  });
  if (!resp.ok) throw new Error(`API ${resp.status}: ${await resp.text()}`);
  const data = await resp.json();
  const text = (data.content || []).map((b) => b.text || "").join("");
  const m = text.match(/\{[\s\S]*\}/);
  return JSON.parse(m ? m[0] : text);
}

// ---------- offline mock (no key) ----------
const KNOWN = {
  raycast: { cat: "tool", title: "Raycast", sum: "替代 Spotlight 的快捷启动器,支持插件。", meta: ["⭐ 32k", "raycast.com"], action: "打开官网" },
  cursor: { cat: "tool", title: "Cursor", sum: "AI 优先的代码编辑器。", meta: ["⭐ 27k", "cursor.com"], action: "打开官网" },
  arc: { cat: "tool", title: "Arc", sum: "重新设计交互的浏览器。", meta: ["arc.net"], action: "打开官网" },
  cleanshot: { cat: "tool", title: "CleanShot X", sum: "Mac 截图录屏神器。", meta: ["cleanshot.com"], action: "打开官网" },
  perplexity: { cat: "tool", title: "Perplexity", sum: "带来源引用的对话式搜索。", meta: ["perplexity.ai"], action: "打开官网" },
  obsidian: { cat: "tool", title: "Obsidian", sum: "本地优先的双链笔记。", meta: ["obsidian.md"], action: "打开官网" },
};
function mockParse(text) {
  const cards = [];
  const seen = new Set();
  const lower = (text || "").toLowerCase();

  // github repos:  github.com/owner/name  或裸的 owner/name(两段都需含字母,排除日期)
  const repoRe = /github\.com\/([\w.-]+\/[\w.-]+)|(?:^|\s)([A-Za-z][\w-]{1,}\/[A-Za-z][\w-]{1,})(?=\s|$|[,,。])/gi;
  let m;
  while ((m = repoRe.exec(text || "")) !== null) {
    const repo = (m[1] || m[2] || "").replace(/\.git$/, "");
    const parts = repo.split("/");
    const looksRepo = parts.length === 2 && parts.every((p) => /[A-Za-z]/.test(p));
    if (repo && looksRepo && !seen.has("r:" + repo)) {
      seen.add("r:" + repo);
      cards.push({ cat: "project", label: "项目", title: repo.split("/")[1], repo,
        sum: "截图/文本里出现的开源项目。", meta: ["github.com/" + repo], action: "去 GitHub" });
    }
  }
  // known tools
  for (const key in KNOWN) {
    if (lower.includes(key) && !seen.has("t:" + key)) {
      seen.add("t:" + key);
      const k = KNOWN[key];
      cards.push({ cat: k.cat, label: "工具", title: k.title, sum: k.sum, meta: k.meta, action: k.action });
    }
  }
  // todos:  "- 某人:内容"  或含 截止/deadline/之前
  (text || "").split(/\n/).forEach((line) => {
    const t = line.trim().replace(/^[-·•*]\s*/, "");
    if (!t) return;
    const owner = (t.match(/^(@?[一-龥A-Za-z]{1,6})[:：]/) || [])[1];
    if (owner && /(之前|截止|前出|下周|周[一二三四五六日]|deadline|due)/i.test(t)) {
      const due = (t.match(/(下?周[一二三四五六日])|(\d+\/\d+)|(deadline[^,，]*)/i) || [])[0];
      cards.push({ cat: "todo", label: "待办", title: t.replace(/^@?[^:：]+[:：]/, "").slice(0, 20),
        sum: t.slice(0, 40), owner: owner.startsWith("@") ? owner : "@" + owner,
        meta: due ? ["截止 " + due] : [], action: "加入待办" });
    }
  });
  // ideas
  (text || "").split(/\n/).forEach((line) => {
    if (/idea|点子|可以做|想做/i.test(line)) {
      const t = line.replace(/^[-·•*\s]*(idea|点子)[:：]?/i, "").trim();
      if (t && t.length < 60) cards.push({ cat: "idea", label: "idea", title: t.slice(0, 18),
        sum: t.slice(0, 40), meta: ["待孵化"], action: "丢进想法池" });
    }
  });

  if (!cards.length) {
    cards.push({ cat: "know", label: "知识", title: "已接住这段内容",
      sum: "没抠到明确实体,已整段存为一条笔记(接入 API key 后可深度解析)。",
      meta: ["未解析"], action: "存入知识库" });
  }
  return { cards, mocked: true };
}

// ---------- handoff: 真 clone + 读 README ----------
function run(cmd, args, opts) {
  return new Promise((resolve) => {
    execFile(cmd, args, { timeout: 45000, maxBuffer: 8 * 1024 * 1024, ...opts }, (err, stdout, stderr) =>
      resolve({ err, stdout: (stdout || "").toString(), stderr: (stderr || "").toString() }));
  });
}
async function handoff(repo) {
  const safe = String(repo || "").trim().replace(/^https?:\/\/github\.com\//, "").replace(/\.git$/, "");
  if (!/^[\w.-]+\/[\w.-]+$/.test(safe)) return { ok: false, error: "repo 格式应为 owner/name" };
  const dest = path.join(WORKSPACE, safe.replace("/", "__"));
  const url = `https://github.com/${safe}.git`;
  const command = `git clone --depth 1 ${url} && cd ${safe.split("/")[1]} && claude "读懂这个项目,装好依赖跑起来,再照着它给我搭一个精简版"`;

  fs.rmSync(dest, { recursive: true, force: true });
  const clone = await run("git", ["clone", "--depth", "1", url, dest]);
  if (clone.err) {
    return { ok: false, repo: safe, command, cloned: false,
      error: "clone 失败(容器网络受限也属正常),但命令已生成,可在你自己电脑上跑。",
      detail: clone.stderr.split("\n").slice(0, 4).join("\n") };
  }
  // README
  let readme = "";
  for (const name of ["README.md", "readme.md", "README", "Readme.md"]) {
    const p = path.join(dest, name);
    if (fs.existsSync(p)) { readme = fs.readFileSync(p, "utf8").split("\n").slice(0, 30).join("\n"); break; }
  }
  // 顶层文件树
  const tree = fs.readdirSync(dest, { withFileTypes: true })
    .filter((e) => e.name !== ".git")
    .slice(0, 24)
    .map((e) => (e.isDirectory() ? e.name + "/" : e.name));

  return { ok: true, repo: safe, command, cloned: true, dest: path.relative(__dirname, dest), readme, tree };
}

// ---------- server ----------
const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host}`);

    if (req.method === "POST" && url.pathname === "/api/parse") {
      const body = JSON.parse((await readBody(req)) || "{}");
      let result;
      if (API_KEY) {
        try {
          let content;
          if (body.imageBase64) {
            content = [
              { type: "image", source: { type: "base64", media_type: body.mediaType || "image/png", data: body.imageBase64 } },
              { type: "text", text: body.text ? "附注:" + body.text : "解析这张截图。" },
            ];
          } else {
            content = [{ type: "text", text: body.text || "" }];
          }
          result = await callClaude(content);
          result.mocked = false;
        } catch (e) {
          result = mockParse(body.text || "");
          result.warning = "调用模型失败,已回退 mock:" + e.message;
        }
      } else {
        result = mockParse(body.text || (body.imageBase64 ? "" : ""));
        if (body.imageBase64 && !body.text)
          result.warning = "未设置 ANTHROPIC_API_KEY,截图无法离线 OCR。设置后即可真解析,或改用「粘贴文本」体验完整流程。";
      }
      return send(res, 200, result);
    }

    if (req.method === "POST" && url.pathname === "/api/handoff") {
      const body = JSON.parse((await readBody(req)) || "{}");
      return send(res, 200, await handoff(body.repo));
    }

    if (req.method === "GET" && url.pathname === "/api/status") {
      return send(res, 200, { hasKey: !!API_KEY, model: MODEL });
    }

    // static
    let file = url.pathname === "/" ? "/index.html" : url.pathname;
    const fp = path.join(PUBLIC, path.normalize(file).replace(/^(\.\.[/\\])+/, ""));
    if (fp.startsWith(PUBLIC) && fs.existsSync(fp) && fs.statSync(fp).isFile()) {
      return send(res, 200, fs.readFileSync(fp), MIME[path.extname(fp)] || "application/octet-stream");
    }
    return send(res, 404, { error: "not found" });
  } catch (e) {
    return send(res, 500, { error: String(e && e.message || e) });
  }
});

server.listen(PORT, () => {
  console.log(`\n  接住 (Catch) 原型已启动`);
  console.log(`  → http://localhost:${PORT}`);
  console.log(`  模型: ${MODEL}   视觉解析: ${API_KEY ? "真调用" : "mock(未设 ANTHROPIC_API_KEY)"}\n`);
});
