const express = require("express");
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname, "public")));

const GROQ_API_KEY = String(process.env.GROQ_API_KEY || process.env.AI_API_KEY || "").trim();
const GROQ_MODEL = String(process.env.GROQ_MODEL || "llama-3.1-8b-instant").trim();
const GROQ_CHAT_URL = "https://api.groq.com/openai/v1/chat/completions";

const DATA_FILE = path.join(__dirname, "leaderboard_data.json");
const SOLO_LB = new Map();
const LOGIC_LB = new Map();
const EXAM_LB = new Map();

function loadLB() {
  try {
    if (!fs.existsSync(DATA_FILE)) return;
    const raw = JSON.parse(fs.readFileSync(DATA_FILE, "utf8"));
    (raw.solo || []).forEach((x) => SOLO_LB.set(String(x.name).toLowerCase(), x));
    (raw.logic || []).forEach((x) => LOGIC_LB.set(String(x.name).toLowerCase(), x));
    (raw.exam || []).forEach((x) => EXAM_LB.set(String(x.name).toLowerCase(), x));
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
    { q: "Từ láy trong câu 'Trăng sáng vằng vặc trên cao' là gì?", kw: ["vằng vặc"], ans: "vằng vặc" },
    { q: "Biện pháp tu từ trong 'Mặt trời xuống biển như hòn lửa'?", kw: ["so sánh"], ans: "So sánh" }
  ],
  "Tiếng Anh": [
    { q: "Chia động từ: 'She usually (go) to school.'", kw: ["goes"], ans: "goes" },
    { q: "Trái nghĩa với 'expensive' là gì?", kw: ["cheap"], ans: "cheap" }
  ],
  "KHTN": [
    { q: "Công thức hóa học của nước là gì?", kw: ["h2o"], ans: "H2O" },
    { q: "Đơn vị cường độ dòng điện là gì?", kw: ["ampe"], ans: "Ampe (A)" }
  ],
  "Lịch sử": [{ q: "Khởi nghĩa Hai Bà Trưng năm nào?", kw: ["40"], ans: "40" }],
  "Địa lý": [{ q: "Châu lục lớn nhất thế giới?", kw: ["châu á"], ans: "Châu Á" }],
  "GDCD": [{ q: "Sống tự lập là gì?", kw: ["tự làm", "không ỷ lại"], ans: "Tự lo liệu, không ỷ lại" }],
  "Tin học": [{ q: "Phím tắt sao chép?", kw: ["ctrl + c", "ctrl+c"], ans: "Ctrl + C" }],
  "Công nghệ": [{ q: "Kim loại dẫn điện phổ biến?", kw: ["đồng", "nhôm"], ans: "Đồng, nhôm" }]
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
  if (!raw) return { score: 0, isCorrect: false, feedback: "Chưa nhập đáp án.", correctedAnswer: item.answerDisplay };
  if (item.type === "math") {
    const val = Number(raw.replace(",", ".").replace(/[^\d.\-/+]/g, ""));
    const ok = !Number.isNaN(val) && Math.abs(val - item.answerValue) < 0.01;
    return { score: ok ? 10 : 0, isCorrect: ok, feedback: ok ? "Chính xác!" : "Chưa đúng.", correctedAnswer: item.answerDisplay };
  }
  const low = raw.toLowerCase();
  const ok = (item.keywords || []).some((k) => low.includes(String(k).toLowerCase()));
  return { score: ok ? 10 : 0, isCorrect: ok, feedback: ok ? "Đúng ý!" : "Chưa đúng ý.", correctedAnswer: item.answerDisplay };
}

async function askGroq(system, user) {
  if (!GROQ_API_KEY || typeof fetch !== "function") return null;
  try {
    const r = await fetch(GROQ_CHAT_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + GROQ_API_KEY },
      body: JSON.stringify({
        model: GROQ_MODEL,
        temperature: 0.3,
        messages: [
          { role: "system", content: system },
          { role: "user", content: user }
        ]
      })
    });
    if (!r.ok) return null;
    const j = await r.json();
    return String(j?.choices?.[0]?.message?.content || "").trim() || null;
  } catch (_) {
    return null;
  }
}

function sortLB(m) {
  return Array.from(m.values()).sort((a, b) => b.score - a.score || b.updatedAt - a.updatedAt).slice(0, 20);
}

app.get("/api/leaderboard", (req, res) => {
  res.json({ solo: sortLB(SOLO_LB), logic: sortLB(LOGIC_LB), exam: sortLB(EXAM_LB) });
});

app.post("/api/leaderboard", (req, res) => {
  const name = String(req.body?.name || "Người chơi").trim().slice(0, 24) || "Người chơi";
  const cat = String(req.body?.category || "solo");
  const score = Math.max(0, Math.min(9999, Math.round(Number(req.body?.score) || 0)));
  const map = cat === "logic" ? LOGIC_LB : cat === "exam" ? EXAM_LB : SOLO_LB;
  const prev = map.get(name.toLowerCase());
  map.set(name.toLowerCase(), { name, score: prev ? Math.max(prev.score, score) : score, updatedAt: Date.now() });
  saveLB();
  res.json({ ok: true });
});

app.get("/api/campaign/:round", (req, res) => {
  const found = ROUNDS_20.find((r) => r.round === Number(req.params.round));
  if (!found) return res.status(404).json({ error: "Không tìm thấy vòng" });
  res.json(found);
});

app.get("/api/exam/100", (req, res) => {
  res.json({ durationSec: 900, questions: [...BANK_1000].sort(() => Math.random() - 0.5).slice(0, 100) });
});

app.get("/api/logic/questions", (req, res) => {
  res.json({ questions: [...LOGIC_BANK].sort(() => Math.random() - 0.5).slice(0, 15) });
});

app.post("/api/grade", (req, res) => {
  if (!req.body?.item) return res.status(400).json({ error: "Thiếu câu hỏi" });
  res.json(gradeItem(req.body.item, req.body.userAnswer));
});

app.post("/api/ai/hint", async (req, res) => {
  const q = req.body?.item?.question || "";
  const ai = await askGroq("Gia sư THCS, gợi ý ngắn gọn, không lộ đáp án.", q);
  res.json({ hint: ai || "Xác định đại lượng cần tìm rồi giải từng bước." });
});

app.post("/api/chatbot", async (req, res) => {
  const msg = String(req.body?.message || "").trim();
  if (!msg) return res.json({ reply: "Bạn hãy nhập câu hỏi." });
  const ai = await askGroq("Trợ lý học tập THCS Việt Nam, trả lời ngắn gọn.", msg);
  if (ai) return res.json({ reply: ai });
  res.json({ reply: "Mình đã nhận câu hỏi. Bạn có thể mở Công thức & BTH để tra cứu nhanh." });
});

app.post("/api/solo/matchmake", (req, res) => {
  const name = String(req.body?.name || "Người chơi").trim().slice(0, 24) || "Người chơi";
  const playerId = crypto.randomUUID();
  const matchId = crypto.randomUUID();
  const match = {
    matchId,
    startedAt: Date.now(),
    durationSec: 90,
    players: { [playerId]: { name, score: 0 }, bot: { name: "Bot THCS", score: 0 } },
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

app.get("*", (req, res) => {
  res.sendFile(path.join(__dirname, "public", "index.html"));
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log("Listening on", PORT));
