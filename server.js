const express = require("express");
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

const app = express();
app.use(express.json());

const GROQ_API_KEY = String(
  process.env.GROQ_API_KEY || process.env.AI_API_KEY || ""
).trim();
const GROQ_MODEL = String(
  process.env.GROQ_MODEL || "llama-3.1-8b-instant"
).trim();
const GROQ_CHAT_URL = "https://api.groq.com/openai/v1/chat/completions";

const DATA_FILE = path.join(__dirname, "leaderboard_data.json");
const SOLO_LB = new Map();
const LOGIC_LB = new Map();
const EXAM_LB = new Map();

function loadLB() {
  try {
    if (!fs.existsSync(DATA_FILE)) return;
    const raw = JSON.parse(fs.readFileSync(DATA_FILE, "utf8"));
    (raw.solo || []).forEach((x) =>
      SOLO_LB.set(String(x.name).toLowerCase(), x)
    );
    (raw.logic || []).forEach((x) =>
      LOGIC_LB.set(String(x.name).toLowerCase(), x)
    );
    (raw.exam || []).forEach((x) =>
      EXAM_LB.set(String(x.name).toLowerCase(), x)
    );
  } catch (_) {}
}

function saveLB() {
  try {
    fs.writeFileSync(
      DATA_FILE,
      JSON.stringify(
        {
          solo: Array.from(SOLO_LB.values()),
          logic: Array.from(LOGIC_LB.values()),
          exam: Array.from(EXAM_LB.values())
        },
        null,
        2
      ),
      "utf8"
    );
  } catch (_) {}
}
loadLB();

const SOLO_MATCHES = new Map();

const SUBJECTS = {
  "Ngữ văn": [
    {
      q: "Từ láy trong câu 'Trăng sáng vằng vặc trên cao' là gì?",
      kw: ["vằng vặc"],
      ans: "vằng vặc"
    },
    {
      q: "Biện pháp tu từ trong 'Mặt trời xuống biển như hòn lửa'?",
      kw: ["so sánh"],
      ans: "So sánh"
    }
  ],
  "Tiếng Anh": [
    { q: "Chia động từ: 'She usually (go) to school.'", kw: ["goes"], ans: "goes" },
    { q: "Trái nghĩa với 'expensive' là gì?", kw: ["cheap"], ans: "cheap" }
  ],
  KHTN: [
    { q: "Công thức hóa học của nước là gì?", kw: ["h2o"], ans: "H2O" },
    { q: "Đơn vị cường độ dòng điện là gì?", kw: ["ampe"], ans: "Ampe (A)" }
  ],
  "Lịch sử": [{ q: "Khởi nghĩa Hai Bà Trưng năm nào?", kw: ["40"], ans: "40" }],
  "Địa lý": [{ q: "Châu lục lớn nhất thế giới?", kw: ["châu á"], ans: "Châu Á" }],
  GDCD: [
    {
      q: "Sống tự lập là gì?",
      kw: ["tự làm", "không ỷ lại"],
      ans: "Tự lo liệu, không ỷ lại"
    }
  ],
  "Tin học": [
    { q: "Phím tắt sao chép?", kw: ["ctrl + c", "ctrl+c"], ans: "Ctrl + C" }
  ],
  "Công nghệ": [
    { q: "Kim loại dẫn điện phổ biến?", kw: ["đồng", "nhôm"], ans: "Đồng, nhôm" }
  ]
};

const BANK_1000 = Array.from({ length: 1000 }, (_, idx) => {
  const id = idx + 1;
  const tier = Math.min(20, Math.floor(idx / 50) + 1);
  if (id % 4 === 0) {
    const a = 2 + (id % 4);
    const x = (id % 9) + 1;
    const b = (id % 7) + 1;
    return {
      id,
      subject: "Toán",
      tier,
      type: "math",
      question: `[Toán • Vòng ${tier}] Tìm x: ${a}x + ${b} = ${a * x + b}`,
      answerValue: x,
      answerDisplay: String(x)
    };
  }
  const names = Object.keys(SUBJECTS);
  const sub = names[id % names.length];
  const item = SUBJECTS[sub][id % SUBJECTS[sub].length];
  return {
    id,
    subject: sub,
    tier,
    type: "text",
    question: `[${sub} • Vòng ${tier}] ${item.q} (#${id})`,
    keywords: item.kw,
    answerDisplay: item.ans
  };
});

const ROUNDS_20 = Array.from({ length: 20 }, (_, i) => ({
  round: i + 1,
  questions: BANK_1000.slice(i * 10, i * 10 + 10)
}));

const LOGIC_BANK = Array.from({ length: 40 }, (_, i) => {
  const step = 2 + (i % 5);
  const n1 = 2 + (i % 10);
  const ans = n1 + step * 4;
  return {
    id: i + 1,
    subject: "Test tư duy",
    type: "math",
    question: `[Tư duy #${i + 1}] ${n1}, ${n1 + step}, ${n1 + step * 2}, ${n1 + step * 3}, ?`,
    answerValue: ans,
    answerDisplay: String(ans)
  };
});

function gradeItem(item, userAnswer) {
  const raw = String(userAnswer || "").trim();
  if (!raw)
    return {
      score: 0,
      isCorrect: false,
      feedback: "Chưa nhập đáp án.",
      correctedAnswer: item.answerDisplay
    };
  if (item.type === "math") {
    const val = Number(raw.replace(",", ".").replace(/[^\d.\-/+]/g, ""));
    const ok = !Number.isNaN(val) && Math.abs(val - item.answerValue) < 0.01;
    return {
      score: ok ? 10 : 0,
      isCorrect: ok,
      feedback: ok ? "Chính xác!" : "Chưa đúng.",
      correctedAnswer: item.answerDisplay
    };
  }
  const low = raw.toLowerCase();
  const ok = (item.keywords || []).some((k) =>
    low.includes(String(k).toLowerCase())
  );
  return {
    score: ok ? 10 : 0,
    isCorrect: ok,
    feedback: ok ? "Đúng ý!" : "Chưa đúng ý.",
    correctedAnswer: item.answerDisplay
  };
}

async function askGroqDetailed(system, user) {
  if (!GROQ_API_KEY || typeof fetch !== "function") {
    return { text: null, error: "NO_KEY" };
  }
  try {
    const r = await fetch(GROQ_CHAT_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer " + GROQ_API_KEY
      },
      body: JSON.stringify({
        model: GROQ_MODEL,
        temperature: 0.4,
        messages: [
          { role: "system", content: system },
          { role: "user", content: user }
        ]
      })
    });
    const rawText = await r.text();
    let j = null;
    try {
      j = JSON.parse(rawText);
    } catch (_) {}
    if (!r.ok) {
      const msg = j?.error?.message || rawText.slice(0, 160) || `HTTP ${r.status}`;
      return { text: null, error: `Groq ${r.status}: ${msg}` };
    }
    const text = String(j?.choices?.[0]?.message?.content || "").trim();
    return { text: text || null, error: null };
  } catch (err) {
    return { text: null, error: `Network: ${err.message || err}` };
  }
}

function localChatFallback(msg) {
  const low = msg.toLowerCase().trim();
  if (/^(hi|hello|helo|hey|chao|chào|xin chào)\b/.test(low)) {
    return "Chào bạn! Mình là trợ lý THCS của NEXUS QUIZ AI. Bạn có thể hỏi công thức Toán/Hóa/Lý, cách chơi 20 vòng, thi 100 câu hoặc Solo 1v1.";
  }
  if (low.includes("giúp") || low.includes("làm gì") || low.includes("help")) {
    return "Mình có thể: (1) Giải thích công thức & BTH, (2) Gợi ý làm bài, (3) Hướng dẫn chỉnh nhạc/giao diện. Để trả lời AI đầy đủ, hãy đặt GROQ_API_KEY trong Render Environment.";
  }
  if (low.includes("nhạc") || low.includes("âm lượng")) {
    return "Bấm 'Nhạc nền' ở góc trên phải để chọn bài, bật/tắt nhạc và kéo thanh âm lượng.";
  }
  if (low.includes("hình nền") || low.includes("cài đặt") || low.includes("sáng") || low.includes("tối")) {
    return "Bấm 'Cài đặt' để đổi Sáng/Tối, ngôn ngữ và chọn 1 trong 10 hình nền.";
  }
  if (low.includes("công thức") || low.includes("tuần hoàn") || low.includes("bth")) {
    return "Bấm 'Công thức & BTH' ở góc trên phải, chọn môn hoặc gõ từ khóa vào ô tìm kiếm.";
  }
  return "Hiện chưa có phản hồi từ Groq AI (kiểm tra GROQ_API_KEY trên Render). Bạn vẫn có thể mở 'Công thức & BTH' hoặc làm bài bình thường.";
}

function sortLB(m) {
  return Array.from(m.values())
    .sort((a, b) => b.score - a.score || b.updatedAt - a.updatedAt)
    .slice(0, 20);
}

app.get("/api/health", (req, res) => {
  res.json({
    ok: true,
    hasGroqKey: Boolean(GROQ_API_KEY),
    model: GROQ_MODEL
  });
});

app.get("/api/leaderboard", (req, res) => {
  res.json({
    solo: sortLB(SOLO_LB),
    logic: sortLB(LOGIC_LB),
    exam: sortLB(EXAM_LB)
  });
});

app.post("/api/leaderboard", (req, res) => {
  const name =
    String(req.body?.name || "Người chơi")
      .trim()
      .slice(0, 24) || "Người chơi";
  const cat = String(req.body?.category || "solo");
  const score = Math.max(
    0,
    Math.min(9999, Math.round(Number(req.body?.score) || 0))
  );
  const map =
    cat === "logic" ? LOGIC_LB : cat === "exam" ? EXAM_LB : SOLO_LB;
  const prev = map.get(name.toLowerCase());
  map.set(name.toLowerCase(), {
    name,
    score: prev ? Math.max(prev.score, score) : score,
    updatedAt: Date.now()
  });
  saveLB();
  res.json({ ok: true });
});

app.get("/api/campaign/:round", (req, res) => {
  const found = ROUNDS_20.find((r) => r.round === Number(req.params.round));
  if (!found) return res.status(404).json({ error: "Không tìm thấy vòng" });
  res.json(found);
});

app.get("/api/exam/100", (req, res) => {
  res.json({
    durationSec: 900,
    questions: [...BANK_1000].sort(() => Math.random() - 0.5).slice(0, 100)
  });
});

app.get("/api/logic/questions", (req, res) => {
  res.json({
    questions: [...LOGIC_BANK].sort(() => Math.random() - 0.5).slice(0, 15)
  });
});

app.post("/api/grade", (req, res) => {
  if (!req.body?.item) return res.status(400).json({ error: "Thiếu câu hỏi" });
  res.json(gradeItem(req.body.item, req.body.userAnswer));
});

app.post("/api/ai/hint", async (req, res) => {
  const q = req.body?.item?.question || "";
  const ai = await askGroqDetailed(
    "Bạn là gia sư THCS, gợi ý ngắn gọn, không lộ đáp án.",
    q
  );
  res.json({
    hint: ai.text || "Xác định đại lượng đã cho và công thức liên quan trước."
  });
});

app.post("/api/chatbot", async (req, res) => {
  const msg = String(req.body?.message || "").trim();
  if (!msg) return res.json({ reply: "Bạn hãy nhập câu hỏi." });

  const ai = await askGroqDetailed(
    "Bạn là trợ lý học tập THCS Việt Nam (Toán, Lý, Hóa, Sinh, Văn, Anh, Tin). Trả lời ngắn gọn, rõ ràng, thân thiện.",
    msg
  );
  if (ai.text) return res.json({ reply: ai.text });

  const fb = localChatFallback(msg);
  if (ai.error && ai.error !== "NO_KEY") {
    return res.json({ reply: `[${ai.error}] ${fb}` });
  }
  return res.json({ reply: fb });
});

app.post("/api/solo/matchmake", (req, res) => {
  const name =
    String(req.body?.name || "Người chơi")
      .trim()
      .slice(0, 24) || "Người chơi";
  const playerId = crypto.randomUUID();
  const matchId = crypto.randomUUID();
  const match = {
    matchId,
    startedAt: Date.now(),
    durationSec: 90,
    players: {
      [playerId]: { name, score: 0 },
      bot: { name: "Bot THCS", score: 0 }
    },
    questions: [...BANK_1000].sort(() => Math.random() - 0.5).slice(0, 30)
  };
  SOLO_MATCHES.set(matchId, match);
  res.json({ matchId, playerId, match });
});

app.post("/api/solo/submit", (req, res) => {
  const { matchId, playerId, item, userAnswer } = req.body || {};
  const match = SOLO_MATCHES.get(matchId);
  if (!match || !item) return res.status(400).json({ error: "Trận không tồn tại" });
  const elapsed = Math.floor((Date.now() - match.startedAt) / 1000);
  const remainingSec = Math.max(0, match.durationSec - elapsed);
  const graded = gradeItem(item, userAnswer);
  if (match.players[playerId]) match.players[playerId].score += graded.score;
  match.players.bot.score = Math.min(90, Math.floor(elapsed / 7) * 10);
  res.json({ ...graded, remainingSec, expired: remainingSec <= 0, match });
});

const CLIENT_HTML = `<!DOCTYPE html>
<html lang="vi" data-theme="dark">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>NEXUS QUIZ AI — Đấu Trường Tri Thức</title>
  <style>
    :root {
      --bg-grad: radial-gradient(circle at 50% 0%, #0f4c5c 0%, #072233 52%, #03111c 100%);
      --panel: rgba(8, 25, 42, 0.88);
      --panel-2: rgba(14, 39, 64, 0.92);
      --border: rgba(45, 212, 191, 0.25);
      --text: #f0f9ff;
      --muted: #94a3b8;
      --teal: #10b981;
      --cyan: #06b6d4;
      --gold: #f59e0b;
    }
    html[data-theme="light"] {
      --bg-grad: radial-gradient(circle at 50% 0%, #ccfbf1 0%, #e0f2fe 55%, #f0fdfa 100%);
      --panel: rgba(255, 255, 255, 0.92);
      --panel-2: rgba(241, 245, 249, 0.96);
      --border: rgba(13, 148, 136, 0.24);
      --text: #0f172a;
      --muted: #475569;
      --teal: #0d9488;
      --cyan: #0284c7;
      --gold: #d97706;
    }
    * { box-sizing: border-box; }
    body { margin: 0; min-height: 100vh; font-family: "Segoe UI", system-ui, sans-serif; background: var(--bg-grad); color: var(--text); }
    sup, sub { font-size: 0.72em; line-height: 0; }
    .hidden { display: none !important; }
    .topbar { max-width: 1220px; margin: 0 auto; padding: 16px 24px; display: flex; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
    .brand-pill { display: inline-flex; align-items: center; gap: 8px; padding: 8px 16px; border-radius: 999px; background: var(--panel); border: 1px solid var(--border); font-weight: 700; font-size: 13px; }
    .dot { width: 8px; height: 8px; border-radius: 50%; background: var(--teal); box-shadow: 0 0 10px var(--teal); }
    .top-actions { display: flex; gap: 10px; flex-wrap: wrap; }
    .pill-btn { padding: 9px 16px; border-radius: 999px; border: 1px solid var(--border); background: var(--panel); color: var(--text); font-weight: 600; font-size: 13px; cursor: pointer; }
    .dock { position: fixed; left: 22px; top: 46%; transform: translateY(-50%); display: flex; flex-direction: column; gap: 12px; z-index: 25; }
    .dock-btn { width: 48px; height: 48px; border-radius: 16px; border: 1px solid var(--border); background: var(--panel); color: var(--text); font-weight: 800; cursor: pointer; display: grid; place-items: center; }
    .dock-btn.vs { background: linear-gradient(135deg, #f43f5e, #e11d48); border: none; color: #fff; }
    @media (max-width: 900px) { .dock { position: static; transform: none; flex-direction: row; justify-content: center; margin-bottom: 10px; } }
    .stage { max-width: 900px; margin: 14px auto 76px; padding: 0 18px; }
    .hero-card { background: var(--panel); border: 1px solid var(--border); border-radius: 28px; padding: 36px 32px 30px; box-shadow: 0 28px 70px rgba(0, 0, 0, 0.42); }
    .badge { display: inline-block; padding: 5px 14px; border-radius: 999px; font-size: 12px; font-weight: 700; color: #5eead4; background: rgba(16, 185, 129, 0.14); border: 1px solid rgba(45, 212, 191, 0.3); }
    .hero-title { margin: 10px 0 0; text-align: center; font-size: clamp(30px, 5vw, 48px); font-weight: 900; }
    .hero-desc { max-width: 650px; margin: 12px auto 24px; text-align: center; color: var(--muted); font-size: 14px; }
    .profile-box { max-width: 560px; margin: 0 auto 24px; padding: 16px 18px; border-radius: 18px; background: var(--panel-2); border: 1px solid var(--border); }
    .profile-row { display: flex; align-items: center; gap: 12px; }
    .profile-row input { flex: 1; padding: 10px 14px; border-radius: 12px; border: 1px solid var(--border); background: rgba(2, 12, 22, 0.55); color: var(--text); }
    html[data-theme="light"] .profile-row input { background: #fff; }
    .profile-meta { margin-top: 10px; display: flex; justify-content: space-between; font-size: 12px; color: var(--muted); }
    .xp-bar { margin-top: 8px; height: 6px; border-radius: 999px; background: rgba(148, 163, 184, 0.22); overflow: hidden; }
    .xp-fill { width: 8%; height: 100%; background: linear-gradient(90deg, var(--teal), var(--cyan)); }
    .cta-wrap { text-align: center; margin-bottom: 24px; }
    .cta-btn { padding: 15px 34px; border-radius: 16px; border: none; background: linear-gradient(135deg, var(--teal), var(--cyan)); color: #031620; font-weight: 900; font-size: 16px; cursor: pointer; }
    .mode-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 14px; }
    @media (max-width: 700px) { .mode-grid { grid-template-columns: 1fr; } }
    .mode-tile { padding: 16px; border-radius: 18px; border: 1px solid var(--border); background: var(--panel-2); color: var(--text); text-align: left; cursor: pointer; }
    .mode-head { display: flex; justify-content: space-between; font-weight: 800; font-size: 14px; margin-bottom: 6px; }
    .mode-sub { font-size: 12px; color: var(--muted); }
    .head-bar { display: flex; justify-content: space-between; align-items: center; gap: 10px; flex-wrap: wrap; }
    .rounds-grid { display: grid; grid-template-columns: repeat(5, 1fr); gap: 10px; margin-top: 18px; }
    .round-btn { padding: 13px; border-radius: 14px; border: 1px solid var(--border); font-weight: 800; cursor: pointer; }
    .round-btn.lock { opacity: 0.45; cursor: not-allowed; }
    .round-btn.cur { background: var(--gold); color: #111827; border: none; }
    .round-btn.done { background: var(--teal); color: #03151e; border: none; }
    .q-box { margin-top: 14px; padding: 18px; border-radius: 18px; background: var(--panel-2); border: 1px solid var(--border); font-size: 18px; font-weight: 700; }
    textarea.ans-box { width: 100%; margin-top: 12px; padding: 14px; border-radius: 14px; border: 1px solid var(--border); background: var(--panel-2); color: var(--text); }
    .btn-sm { padding: 9px 15px; border-radius: 12px; border: 1px solid var(--border); background: var(--panel-2); color: var(--text); font-weight: 700; cursor: pointer; }
    .btn-sm.pri { background: linear-gradient(135deg, var(--teal), var(--cyan)); color: #031620; border: none; }
    .overlay { position: fixed; inset: 0; background: rgba(0, 0, 0, 0.65); z-index: 60; display: flex; justify-content: flex-end; }
    .overlay.center { justify-content: center; align-items: center; padding: 16px; }
    .drawer { width: 100%; max-width: 430px; height: 100%; background: var(--panel); border-left: 1px solid var(--border); padding: 22px; overflow-y: auto; }
    .modal-box { width: 100%; max-width: 920px; max-height: 86vh; overflow-y: auto; background: var(--panel); border: 1px solid var(--border); border-radius: 22px; padding: 22px; }
    .f-search { width: 100%; padding: 10px 14px; border-radius: 12px; border: 1px solid var(--border); background: var(--panel-2); color: var(--text); margin-bottom: 12px; }
    .f-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(240px, 1fr)); gap: 10px; }
    .f-card { padding: 12px 14px; border-radius: 14px; background: var(--panel-2); border: 1px solid var(--border); }
    .f-expr { margin-top: 6px; font-weight: 700; color: #5eead4; }
    html[data-theme="light"] .f-expr { color: #0f766e; }
    .pt-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(84px, 1fr)); gap: 8px; }
    .wp-grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 8px; margin-top: 10px; }
    .chat-fab { position: fixed; right: 20px; bottom: 20px; z-index: 50; padding: 11px 18px; border-radius: 14px; border: none; background: var(--teal); color: #031620; font-weight: 800; cursor: pointer; }
    .chat-panel { position: fixed; right: 20px; bottom: 72px; width: 340px; max-width: calc(100vw - 24px); height: 420px; z-index: 70; background: var(--panel); border: 1px solid var(--border); border-radius: 18px; display: flex; flex-direction: column; overflow: hidden; }
    .chat-body { flex: 1; padding: 12px; overflow-y: auto; display: flex; flex-direction: column; gap: 8px; }
    .bubble { padding: 9px 12px; border-radius: 12px; font-size: 13px; max-width: 85%; white-space: pre-wrap; }
    .bubble.ai { background: var(--panel-2); align-self: flex-start; }
    .bubble.me { background: var(--teal); color: #031620; font-weight: 700; align-self: flex-end; }
    .chat-foot { display: flex; gap: 8px; padding: 10px; border-top: 1px solid var(--border); }
    .chat-foot input { flex: 1; padding: 8px 10px; border-radius: 10px; border: 1px solid var(--border); background: var(--panel-2); color: var(--text); }
  </style>
</head>
<body>
  <header class="topbar">
    <div class="brand-pill"><span class="dot"></span> NEXUS QUIZ AI • THCS</div>
    <div class="top-actions">
      <button id="bFormula" class="pill-btn">Công thức &amp; BTH</button>
      <button id="bMusic" class="pill-btn">Nhạc nền</button>
      <button id="bSettings" class="pill-btn">Cài đặt</button>
      <button id="bTheme" class="pill-btn">🌙 Tối</button>
    </div>
  </header>

  <aside id="dock" class="dock">
    <button id="bLb" class="dock-btn" title="Bảng xếp hạng">🏆</button>
    <button id="bVs" class="dock-btn vs" title="Đấu Solo 1v1">VS</button>
  </aside>

  <main class="stage">
    <section id="sHome" class="hero-card">
      <div style="text-align:center"><span class="badge">AI Gia Sư • Công Thức &amp; BTH • 1000+ Câu Hỏi</span></div>
      <h1 class="hero-title">ĐẤU TRƯỜNG TRI THỨC</h1>
      <p class="hero-desc">Chinh phục 20 vòng từ Dễ đến Khó, thi 100 câu trong 15 phút, test tư duy logic, đấu Solo 1v1 và tra cứu công thức / bảng tuần hoàn mọi lúc.</p>
      <div class="profile-box">
        <div class="profile-row">
          <label for="pName">Tên thí sinh:</label>
          <input id="pName" type="text" maxlength="24" placeholder="Nhập tên hiển thị..." />
        </div>
        <div class="profile-meta">
          <span>Cấp 1 • Tân Binh</span>
          <span id="progMeta">Đã mở: 0/20 vòng • 0 XP</span>
        </div>
        <div class="xp-bar"><div id="xpFill" class="xp-fill"></div></div>
      </div>
      <div class="cta-wrap"><button id="bStart20" class="cta-btn">▶ Start — Vào 20 Vòng</button></div>
      <div class="mode-grid">
        <button id="bExam" class="mode-tile"><div class="mode-head"><span>📝 Thi 100 Câu</span><span style="color:#5eead4">15:00</span></div><div class="mode-sub">100 câu ngẫu nhiên, đếm ngược 15 phút.</div></button>
        <button id="bLogic" class="mode-tile"><div class="mode-head"><span>🧠 test tư duy</span><span style="color:#38bdf8">IQ &amp; Logic</span></div><div class="mode-sub">Quy luật dãy số &amp; ghi BXH tư duy.</div></button>
        <button id="bSoloCard" class="mode-tile"><div class="mode-head"><span>⚔️ Solo 1v1</span><span style="color:#fb7185">01:30</span></div><div class="mode-sub">Ghép trận 1 phút 30 giây, đua điểm.</div></button>
      </div>
    </section>

    <section id="sLobby" class="hero-card hidden">
      <div class="head-bar"><h2 style="margin:0">Lộ trình 20 vòng</h2><button id="bHome" class="btn-sm">← Trang chủ</button></div>
      <div id="rounds" class="rounds-grid"></div>
    </section>

    <section id="sPlay" class="hero-card hidden">
      <div class="head-bar">
        <b id="pTitle">Đang làm bài</b>
        <div class="top-actions"><span id="pTimer" class="pill-btn hidden">01:30</span><span id="pScore" class="pill-btn">Điểm: 0</span><button id="bExit" class="btn-sm">Thoát</button></div>
      </div>
      <div id="pQ" class="q-box"></div>
      <textarea id="ans" class="ans-box" rows="3" placeholder="Nhập đáp án..."></textarea>
      <div class="top-actions" style="margin-top:12px">
        <button id="bSubmit" class="btn-sm pri">Nộp bài</button>
        <button id="bHint" class="btn-sm">Gợi ý AI</button>
        <button id="bNext" class="btn-sm hidden">Câu tiếp →</button>
      </div>
      <div id="pFb" style="margin-top:12px;font-weight:700"></div>
    </section>
  </main>

  <div id="mMusic" class="overlay hidden"><div class="drawer">
    <div class="head-bar"><b>🎵 Nhạc nền</b><button class="btn-sm close" data-m="mMusic">Đóng</button></div>
    <p>Âm lượng: <b id="vTxt">40%</b></p>
    <input id="vSlider" type="range" min="0" max="100" value="40" style="width:100%" />
    <div class="top-actions" style="margin-top:12px"><button id="bBgm" class="btn-sm pri">▶ Bật nhạc</button><button id="bSfx" class="btn-sm">🔊 Phím: Bật</button></div>
    <div id="tracks" style="display:flex;flex-direction:column;gap:8px;margin-top:14px"></div>
  </div></div>

  <div id="mSettings" class="overlay hidden"><div class="drawer">
    <div class="head-bar"><b>⚙️ Cài đặt</b><button class="btn-sm close" data-m="mSettings">Đóng</button></div>
    <div class="top-actions" style="margin-top:14px"><button id="bTheme2" class="btn-sm">Sáng/Tối</button><button id="bLang" class="btn-sm">VI</button><button id="bOpenMusic" class="btn-sm pri">Nhạc nền</button></div>
    <p style="font-weight:700;margin-top:16px">10 Hình nền</p>
    <div id="wps" class="wp-grid"></div>
  </div></div>

  <div id="mLb" class="overlay hidden"><div class="drawer">
    <div class="head-bar"><b>🏆 Bảng xếp hạng</b><button class="btn-sm close" data-m="mLb">Đóng</button></div>
    <div class="top-actions" style="margin:12px 0"><button id="tSolo" class="btn-sm pri">Solo</button><button id="tLogic" class="btn-sm">Test tư duy</button></div>
    <div id="lbRows"></div>
  </div></div>

  <div id="mFormula" class="overlay center hidden"><div class="modal-box">
    <div class="head-bar"><b>📚 Công thức THCS &amp; Bảng tuần hoàn</b><button class="btn-sm close" data-m="mFormula">Đóng</button></div>
    <div class="top-actions" style="margin:12px 0">
      <button class="btn-sm ftab" data-t="math">Toán</button>
      <button class="btn-sm ftab" data-t="chem">Hóa</button>
      <button class="btn-sm ftab" data-t="phy">Lý</button>
      <button class="btn-sm ftab" data-t="bio">Sinh</button>
      <button class="btn-sm ftab" data-t="tech">Công nghệ</button>
      <button class="btn-sm ftab" data-t="pt">Bảng tuần hoàn</button>
    </div>
    <input id="fSearch" class="f-search" type="text" placeholder="Tìm công thức (vd: pythagore, mol, ôm, vận tốc)..." />
    <div id="fBody"></div>
  </div></div>

  <button id="chatFab" class="chat-fab">💬 Chat AI</button>
  <div id="chatWin" class="chat-panel hidden">
    <div class="head-bar" style="padding:10px 12px;border-bottom:1px solid var(--border)">
      <div><b>Trợ lý AI</b> <small id="aiStatus" style="color:var(--muted)"></small></div>
      <button id="chatX" class="btn-sm">✕</button>
    </div>
    <div id="chatMsgs" class="chat-body"><div class="bubble ai">Xin chào! Bạn cần hỗ trợ gì?</div></div>
    <div class="chat-foot"><input id="chatInp" placeholder="Nhập câu hỏi..." /><button id="chatSend" class="btn-sm pri">Gửi</button></div>
  </div>

  <script>
    (function () {
      const $ = (id) => document.getElementById(id);
      const WPS = [
        "radial-gradient(circle at 50% 0%,#0f4c5c 0%,#072233 52%,#03111c 100%)",
        "radial-gradient(circle at 50% 0%,#065f46 0%,#042f2e 55%,#021318 100%)",
        "radial-gradient(circle at 50% 0%,#1d4ed8 0%,#0f172a 60%,#040914 100%)",
        "radial-gradient(circle at 50% 0%,#6d28d9 0%,#1e1b4b 58%,#090817 100%)",
        "radial-gradient(circle at 50% 0%,#0e7490 0%,#164e63 55%,#04131c 100%)",
        "radial-gradient(circle at 50% 0%,#15803d 0%,#052e16 60%,#021109 100%)",
        "radial-gradient(circle at 50% 0%,#ccfbf1 0%,#e0f2fe 55%,#f0fdfa 100%)",
        "radial-gradient(circle at 50% 0%,#bae6fd 0%,#f0f9ff 60%,#e2e8f0 100%)",
        "radial-gradient(circle at 50% 0%,#fef08a 0%,#ecfdf5 55%,#e0f2fe 100%)",
        "radial-gradient(circle at 50% 0%,#334155 0%,#0f172a 60%,#020617 100%)"
      ];
      const FORM = {
        math: [
          ["Pythagore", "a<sup>2</sup> + b<sup>2</sup> = c<sup>2</sup>"],
          ["Bình phương tổng", "(a + b)<sup>2</sup> = a<sup>2</sup> + 2ab + b<sup>2</sup>"],
          ["Bình phương hiệu", "(a - b)<sup>2</sup> = a<sup>2</sup> - 2ab + b<sup>2</sup>"],
          ["Hiệu hai bình phương", "a<sup>2</sup> - b<sup>2</sup> = (a - b)(a + b)"],
          ["Lập phương tổng", "(a + b)<sup>3</sup> = a<sup>3</sup> + 3a<sup>2</sup>b + 3ab<sup>2</sup> + b<sup>3</sup>"],
          ["Diện tích hình tròn", "S = &pi;R<sup>2</sup> ; C = 2&pi;R"],
          ["Thể tích hình trụ", "V = &pi;R<sup>2</sup>h"],
          ["Thể tích hình cầu", "V = (4/3)&pi;R<sup>3</sup>"]
        ],
        chem: [
          ["Số mol", "n = m / M = V / 24,79"],
          ["Nồng độ mol", "C<sub>M</sub> = n / V"],
          ["Nồng độ %", "C% = (m<sub>ct</sub> / m<sub>dd</sub>) &times; 100%"],
          ["Khối lượng mol", "M = m / n"]
        ],
        phy: [
          ["Vận tốc", "v = s / t"],
          ["Định luật Ôm", "I = U / R"],
          ["Công suất điện", "P = U &times; I = I<sup>2</sup>R"],
          ["Nhiệt lượng tỏa ra", "Q = I<sup>2</sup>Rt"],
          ["Áp suất", "p = F / S"],
          ["Công cơ học", "A = F &times; s"]
        ],
        bio: [
          ["Quang hợp", "6CO<sub>2</sub> + 6H<sub>2</sub>O &rarr; C<sub>6</sub>H<sub>12</sub>O<sub>6</sub> + 6O<sub>2</sub>"],
          ["Hô hấp tế bào", "C<sub>6</sub>H<sub>12</sub>O<sub>6</sub> + 6O<sub>2</sub> &rarr; 6CO<sub>2</sub> + 6H<sub>2</sub>O + ATP"],
          ["Nguyên tắc bổ sung ADN", "A = T ; G = X"]
        ],
        tech: [
          ["An toàn điện", "Ngắt nguồn trước khi sửa chữa"],
          ["Tỉ lệ bản vẽ", "Tỉ lệ = Kích thước vẽ / Kích thước thật"]
        ]
      };
      const PT = [
        [1,"H","Hiđro"],[2,"He","Heli"],[3,"Li","Liti"],[4,"Be","Berili"],[5,"B","Bo"],
        [6,"C","Cacbon"],[7,"N","Nitơ"],[8,"O","Oxi"],[9,"F","Flo"],[10,"Ne","Neon"],
        [11,"Na","Natri"],[12,"Mg","Magie"],[13,"Al","Nhôm"],[14,"Si","Silic"],[15,"P","Photpho"],
        [16,"S","Lưu huỳnh"],[17,"Cl","Clo"],[18,"Ar","Argon"],[19,"K","Kali"],[20,"Ca","Canxi"]
      ];
      const TRACKS = [{name:"Zen Focus",f:[261.6,329.6,392,523.2]},{name:"Cyber Teal",f:[220,277.2,329.6,440]},{name:"Night Study",f:[196,246.9,293.7,392]}];

      let done = new Set(JSON.parse(localStorage.getItem("done_r") || "[]"));
      let sfx = true, bgm = false, ti = 0, ni = 0, vol = 40, timer = null, actx = null;
      let st = { mode: "", r: 1, qs: [], i: 0, sc: 0, mid: null, pid: null, sec: 0, ansDone: false };
      let lb = { solo: [], logic: [] }, lbt = "solo", curTab = "math";

      function updateMeta() {
        $("progMeta").textContent = "Đã mở: " + done.size + "/20 vòng • " + (done.size * 120) + " XP";
        $("xpFill").style.width = Math.min(100, Math.max(8, done.size * 5)) + "%";
      }
      updateMeta();

      fetch("/api/health").then((r) => r.json()).then((h) => {
        $("aiStatus").textContent = h.hasGroqKey ? "• Groq ON" : "• Offline/No Key";
      }).catch(() => {});

      const show = (id) => {
        ["sHome", "sLobby", "sPlay"].forEach((s) => $(s).classList.toggle("hidden", s !== id));
        $("dock").classList.toggle("hidden", id === "sPlay");
      };
      const pname = () => ($("pName").value || "Người chơi").trim() || "Người chơi";

      function beep(f, d) {
        if (!sfx) return;
        try {
          actx = actx || new AudioContext();
          const o = actx.createOscillator(), g = actx.createGain();
          o.frequency.value = f; g.gain.setValueAtTime(0.05, actx.currentTime);
          g.gain.exponentialRampToValueAtTime(0.001, actx.currentTime + d);
          o.connect(g); g.connect(actx.destination); o.start(); o.stop(actx.currentTime + d);
        } catch (_) {}
      }
      setInterval(() => { if (!bgm || vol <= 0) return; const t = TRACKS[ti] || TRACKS[0]; beep(t.f[ni++ % t.f.length], 0.35); }, 600);

      document.querySelectorAll(".close").forEach((b) => b.onclick = () => $(b.dataset.m).classList.add("hidden"));
      $("bMusic").onclick = () => $("mMusic").classList.remove("hidden");
      $("bOpenMusic").onclick = () => { $("mSettings").classList.add("hidden"); $("mMusic").classList.remove("hidden"); };
      $("bSettings").onclick = () => $("mSettings").classList.remove("hidden");
      const flipTheme = () => {
        const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
        document.documentElement.dataset.theme = next;
        $("bTheme").textContent = next === "dark" ? "🌙 Tối" : "☀️ Sáng";
      };
      $("bTheme").onclick = flipTheme; $("bTheme2").onclick = flipTheme;
      $("bLang").onclick = () => $("bLang").textContent = $("bLang").textContent === "VI" ? "EN" : "VI";
      $("vSlider").oninput = (e) => { vol = +e.target.value; $("vTxt").textContent = vol + "%"; };
      $("bBgm").onclick = () => { bgm = !bgm; $("bBgm").textContent = bgm ? "⏸ Tắt nhạc" : "▶ Bật nhạc"; };
      $("bSfx").onclick = () => { sfx = !sfx; $("bSfx").textContent = sfx ? "🔊 Phím: Bật" : "🔇 Phím: Tắt"; };
      TRACKS.forEach((t, i) => { const b = document.createElement("button"); b.className = "btn-sm"; b.textContent = "🎶 " + t.name; b.onclick = () => { ti = i; bgm = true; $("bBgm").textContent = "⏸ Tắt nhạc"; }; $("tracks").appendChild(b); });
      WPS.forEach((bg, i) => { const b = document.createElement("button"); b.className = "btn-sm"; b.textContent = "Hình nền " + (i + 1); b.onclick = () => document.body.style.background = bg; $("wps").appendChild(b); });

      function drawForm(tab) {
        curTab = tab;
        const q = ($("fSearch").value || "").trim().toLowerCase();
        if (tab === "pt") {
          $("fBody").innerHTML = "<div id='ptInfo' style='margin-bottom:10px;font-weight:700'>Chọn nguyên tố</div><div class='pt-grid'></div>";
          PT.filter((e) => !q || String(e[0]).includes(q) || e[1].toLowerCase().includes(q) || e[2].toLowerCase().includes(q))
            .forEach((e) => {
              const b = document.createElement("button"); b.className = "btn-sm"; b.innerHTML = e[0] + "<br><b>" + e[1] + "</b>";
              b.onclick = () => $("ptInfo").textContent = "Z=" + e[0] + " • " + e[1] + " (" + e[2] + ")";
              $("fBody").lastChild.appendChild(b);
            });
          return;
        }
        const items = (FORM[tab] || []).filter((x) => !q || x[0].toLowerCase().includes(q) || x[1].toLowerCase().includes(q));
        $("fBody").innerHTML = "<div class='f-grid'>" + items.map((x) => "<div class='f-card'><b>" + x[0] + "</b><div class='f-expr'>" + x[1] + "</div></div>").join("") + "</div>";
      }
      $("bFormula").onclick = () => { $("fSearch").value = ""; drawForm("math"); $("mFormula").classList.remove("hidden"); };
      document.querySelectorAll(".ftab").forEach((b) => b.onclick = () => drawForm(b.dataset.t));
      $("fSearch").oninput = () => drawForm(curTab);

      function drawLb() {
        const rows = lb[lbt] || [];
        $("lbRows").innerHTML = rows.length ? rows.map((r, i) => "<div class='f-card' style='display:flex;justify-content:space-between;margin-bottom:8px'><span>#" + (i + 1) + " " + r.name + "</span><b>" + r.score + "đ</b></div>").join("") : "Chưa có điểm.";
      }
      $("bLb").onclick = async () => { $("mLb").classList.remove("hidden"); lb = await (await fetch("/api/leaderboard")).json(); drawLb(); };
      $("tSolo").onclick = () => { lbt = "solo"; drawLb(); }; $("tLogic").onclick = () => { lbt = "logic"; drawLb(); };

      function drawRounds() {
        let u = 1; for (let r = 1; r <= 20; r++) if (done.has(r)) u = Math.min(20, r + 1); else break;
        $("rounds").innerHTML = "";
        for (let r = 1; r <= 20; r++) {
          const b = document.createElement("button");
          const cls = done.has(r) ? "done" : r === u ? "cur" : "lock";
          b.className = "round-btn " + cls; b.textContent = "Vòng " + r; b.disabled = cls === "lock";
          b.onclick = () => startSession("campaign", "/api/campaign/" + r, "Vòng " + r, r);
          $("rounds").appendChild(b);
        }
      }
      $("bStart20").onclick = () => { drawRounds(); show("sLobby"); }; $("bHome").onclick = () => show("sHome");

      async function startSession(mode, url, title, r) {
        clearInterval(timer); const d = await (await fetch(url)).json();
        st = { mode, r: r || 1, qs: d.questions || [], i: 0, sc: 0, mid: null, pid: null, sec: d.durationSec || 0, ansDone: false };
        $("pTitle").textContent = title + " • " + pname(); $("pTimer").classList.toggle("hidden", !st.sec); show("sPlay"); drawQ();
        if (st.sec) timer = setInterval(() => { st.sec--; $("pTimer").textContent = String(Math.floor(st.sec / 60)).padStart(2, "0") + ":" + String(st.sec % 60).padStart(2, "0"); if (st.sec <= 0) endSession(); }, 1000);
      }
      function drawQ() { const q = st.qs[st.i]; if (!q) return endSession(); st.ansDone = false; $("pScore").textContent = "Điểm: " + st.sc; $("pQ").textContent = (st.i + 1) + "/" + st.qs.length + ": " + q.question; $("ans").value = ""; $("pFb").textContent = ""; $("bSubmit").disabled = false; $("bNext").classList.add("hidden"); }
      $("bSubmit").onclick = async () => {
        if (st.ansDone) return; const q = st.qs[st.i];
        const url = st.mode === "solo" ? "/api/solo/submit" : "/api/grade";
        const body = st.mode === "solo" ? { matchId: st.mid, playerId: st.pid, item: q, userAnswer: $("ans").value } : { item: q, userAnswer: $("ans").value };
        const d = await (await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })).json();
        st.ansDone = true; st.sc += d.score || 0; beep(d.isCorrect ? 660 : 220, 0.12);
        $("pScore").textContent = "Điểm: " + st.sc; $("pFb").textContent = (d.isCorrect ? "✅ " : "❌ ") + d.feedback + " | Đáp án: " + d.correctedAnswer;
        $("bSubmit").disabled = true; $("bNext").classList.remove("hidden");
      };
      $("bNext").onclick = () => { st.i++; drawQ(); };
      $("bHint").onclick = async () => { const d = await (await fetch("/api/ai/hint", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ item: st.qs[st.i] }) })).json(); $("pFb").textContent = "🤖 " + d.hint; };
      $("bExit").onclick = () => { clearInterval(timer); show("sHome"); };
      $("bExam").onclick = () => startSession("exam", "/api/exam/100", "Thi 100 câu");
      $("bLogic").onclick = () => startSession("logic", "/api/logic/questions", "Test tư duy");
      const joinSolo = async () => {
        clearInterval(timer);
        const d = await (await fetch("/api/solo/matchmake", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: pname() }) })).json();
        st = { mode: "solo", r: 1, qs: d.match.questions, i: 0, sc: 0, mid: d.matchId, pid: d.playerId, sec: 90, ansDone: false };
        $("pTitle").textContent = "Solo 1v1 • " + pname(); $("pTimer").classList.remove("hidden"); show("sPlay"); drawQ();
        timer = setInterval(() => { st.sec--; $("pTimer").textContent = "00:" + String(Math.max(0, st.sec)).padStart(2, "0"); if (st.sec <= 0) endSession(); }, 1000);
      };
      $("bVs").onclick = joinSolo; $("bSoloCard").onclick = joinSolo;
      async function endSession() {
        clearInterval(timer);
        if (st.mode === "campaign" && st.sc >= 50) { done.add(st.r); localStorage.setItem("done_r", JSON.stringify([...done])); updateMeta(); }
        if (st.mode === "solo" || st.mode === "logic") await fetch("/api/leaderboard", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: pname(), category: st.mode, score: st.sc }) }).catch(() => {});
        alert("Xong! Điểm: " + st.sc); show("sHome");
      }

      $("chatFab").onclick = () => $("chatWin").classList.toggle("hidden"); $("chatX").onclick = () => $("chatWin").classList.add("hidden");
      async function sendChat() {
        const t = $("chatInp").value.trim(); if (!t) return; $("chatInp").value = "";
        $("chatMsgs").innerHTML += "<div class='bubble me'>" + t.replace(/</g, "&lt;") + "</div>";
        const d = await (await fetch("/api/chatbot", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ message: t }) })).json();
        $("chatMsgs").innerHTML += "<div class='bubble ai'>" + String(d.reply || "").replace(/</g, "&lt;") + "</div>";
        $("chatMsgs").scrollTop = 1e9;
      }
      $("chatSend").onclick = sendChat; $("chatInp").onkeydown = (e) => { if (e.key === "Enter") sendChat(); };
    })();
  </script>
</body>
</html>`;

app.get("*", (req, res) => {
  res.type("html").send(CLIENT_HTML);
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log("Listening on", PORT));
