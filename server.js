const express = require("express");
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

const app = express();
app.use(express.json());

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

app.get("/api/subject/:name", (req, res) => {
  const sub = decodeURIComponent(req.params.name || "").toLowerCase();
  const pool = BANK_1000.filter((q) => q.subject.toLowerCase() === sub);
  res.json({ questions: (pool.length ? pool : BANK_1000).sort(() => Math.random() - 0.5).slice(0, 15) });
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
  const low = msg.toLowerCase();
  if (low.includes("nhạc") || low.includes("âm lượng")) return res.json({ reply: "Mở 'Nhạc nền' ở góc trên phải để chọn bài và chỉnh âm lượng." });
  if (low.includes("hình nền") || low.includes("cài đặt")) return res.json({ reply: "Mở 'Cài đặt' để đổi Sáng/Tối, ngôn ngữ và chọn 10 hình nền." });
  if (low.includes("công thức") || low.includes("tuần hoàn")) return res.json({ reply: "Mở 'Công thức & BTH' để xem Toán, Hóa, Lý, Sinh, Công nghệ và Bảng tuần hoàn." });
  return res.json({ reply: "Mình đã nhận câu hỏi. Bạn có thể mở Công thức & BTH để tra cứu nhanh." });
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

const PUBLIC_INDEX = path.join(__dirname, "public", "index.html");

const CLIENT_HTML = [
  "<!DOCTYPE html>",
  "<html lang='vi' data-theme='dark'>",
  "<head>",
  "<meta charset='UTF-8'/>",
  "<meta name='viewport' content='width=device-width,initial-scale=1.0'/>",
  "<title>NEXUS QUIZ AI</title>",
  "<style>",
  ":root{--bg:#061826;--card:#0c263b;--card2:#133652;--txt:#f0f9ff;--acc:#10b981;--acc2:#06b6d4}",
  "html[data-theme='light']{--bg:#eef8fb;--card:#fff;--card2:#e6f2f7;--txt:#0f172a;--acc:#0d9488;--acc2:#0284c7}",
  "*{box-sizing:border-box}",
  "body{margin:0;font-family:system-ui,sans-serif;background:var(--bg);color:var(--txt);min-height:100vh}",
  ".hidden{display:none!important}",
  ".top{display:flex;justify-content:space-between;gap:8px;padding:14px 18px;flex-wrap:wrap}",
  ".row{display:flex;gap:8px;flex-wrap:wrap;align-items:center}",
  ".btn{padding:9px 13px;border-radius:10px;border:1px solid rgba(148,163,184,.35);background:var(--card2);color:var(--txt);font-weight:700;cursor:pointer}",
  ".btn-acc{background:linear-gradient(135deg,var(--acc),var(--acc2));color:#03151e;border:none}",
  ".wrap{max-width:900px;margin:12px auto 60px;padding:0 16px}",
  ".card{background:var(--card);border:1px solid rgba(148,163,184,.25);border-radius:18px;padding:22px}",
  ".rounds{display:grid;grid-template-columns:repeat(5,1fr);gap:8px;margin-top:14px}",
  ".modal{position:fixed;inset:0;background:rgba(0,0,0,.65);display:flex;justify-content:flex-end;z-index:50}",
  ".drawer{width:100%;max-width:420px;height:100%;background:var(--card);padding:18px;overflow:auto}",
  ".center-modal{position:fixed;inset:0;background:rgba(0,0,0,.7);display:flex;align-items:center;justify-content:center;padding:14px;z-index:60}",
  ".box{width:100%;max-width:820px;max-height:85vh;overflow:auto;background:var(--card);border-radius:16px;padding:18px}",
  ".grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(210px,1fr));gap:10px}",
  ".pt{display:grid;grid-template-columns:repeat(auto-fill,minmax(74px,1fr));gap:8px}",
  ".chat-fab{position:fixed;right:18px;bottom:18px;z-index:55}",
  ".chat-win{position:fixed;right:18px;bottom:66px;width:320px;max-width:calc(100vw - 24px);height:370px;background:var(--card);border:1px solid rgba(148,163,184,.35);border-radius:14px;display:flex;flex-direction:column;z-index:65}",
  ".chat-msgs{flex:1;padding:10px;overflow:auto;display:flex;flex-direction:column;gap:8px}",
  ".msg{padding:8px 10px;border-radius:10px;font-size:13px;max-width:85%}",
  ".bot{background:var(--card2);align-self:flex-start}",
  ".me{background:var(--acc);color:#03151e;font-weight:700;align-self:flex-end}",
  "</style>",
  "</head>",
  "<body>",
  "<div class='top'><div class='btn'>NEXUS QUIZ AI</div><div class='row'>",
  "<button id='bFormula' class='btn'>Công thức & BTH</button>",
  "<button id='bMusic' class='btn'>Nhạc nền</button>",
  "<button id='bSettings' class='btn'>Cài đặt</button>",
  "<button id='bTheme' class='btn'>Sáng/Tối</button>",
  "</div></div>",
  "<div class='wrap'><div id='sHome' class='card'>",
  "<h1 style='margin:0 0 8px'>ĐẤU TRƯỜNG TRI THỨC</h1>",
  "<div class='row' style='margin-bottom:14px'><input id='pName' class='btn' style='flex:1;text-align:left;cursor:text' placeholder='Nhập tên thí sinh...'/><button id='bLb' class='btn'>BXH</button><button id='bVs' class='btn btn-acc'>Solo 1v1</button></div>",
  "<div class='row'><button id='bStart20' class='btn btn-acc'>20 Vòng</button><button id='bExam' class='btn'>Thi 100 câu</button><button id='bLogic' class='btn'>Test tư duy</button></div>",
  "</div>",
  "<div id='sLobby' class='card hidden'><div class='row' style='justify-content:space-between'><h2 style='margin:0'>20 Vòng</h2><button id='bHome' class='btn'>Trang chủ</button></div><div id='rounds' class='rounds'></div></div>",
  "<div id='sPlay' class='card hidden'><div class='row' style='justify-content:space-between'><b id='pTitle'>Làm bài</b><div class='row'><span id='pTimer' class='btn hidden'>01:30</span><span id='pScore' class='btn'>Điểm: 0</span><button id='bExit' class='btn'>Thoát</button></div></div>",
  "<p id='pQ' style='font-size:18px;font-weight:700'></p>",
  "<textarea id='ans' rows='3' class='btn' style='width:100%;text-align:left;cursor:text' placeholder='Nhập đáp án...'></textarea>",
  "<div class='row' style='margin-top:10px'><button id='bSubmit' class='btn btn-acc'>Nộp bài</button><button id='bHint' class='btn'>Gợi ý AI</button><button id='bNext' class='btn hidden'>Câu tiếp</button></div>",
  "<div id='pFb' style='margin-top:10px;font-weight:700'></div></div></div>",
  "<div id='mMusic' class='modal hidden'><div class='drawer'><div class='row' style='justify-content:space-between'><b>Nhạc nền</b><button class='btn close' data-m='mMusic'>Đóng</button></div>",
  "<p>Âm lượng: <span id='vTxt'>40%</span></p><input id='vSlider' type='range' min='0' max='100' value='40' style='width:100%'/>",
  "<div class='row' style='margin-top:10px'><button id='bBgm' class='btn btn-acc'>Bật</button><button id='bSfx' class='btn'>Phím: Bật</button></div>",
  "<div id='tracks' class='row' style='flex-direction:column;align-items:stretch;margin-top:12px'></div></div></div>",
  "<div id='mSettings' class='modal hidden'><div class='drawer'><div class='row' style='justify-content:space-between'><b>Cài đặt</b><button class='btn close' data-m='mSettings'>Đóng</button></div>",
  "<div class='row' style='margin-top:12px'><button id='bTheme2' class='btn'>Sáng/Tối</button><button id='bLang' class='btn'>VI</button><button id='bOpenMusic' class='btn btn-acc'>Nhạc nền</button></div>",
  "<p style='font-weight:700'>10 Hình nền</p><div id='wps' class='grid'></div></div></div>",
  "<div id='mLb' class='modal hidden'><div class='drawer'><div class='row' style='justify-content:space-between'><b>BXH</b><button class='btn close' data-m='mLb'>Đóng</button></div>",
  "<div class='row' style='margin:10px 0'><button id='tSolo' class='btn btn-acc'>Solo</button><button id='tLogic' class='btn'>Tư duy</button></div><div id='lbRows'></div></div></div>",
  "<div id='mFormula' class='center-modal hidden'><div class='box'><div class='row' style='justify-content:space-between'><b>Công thức & BTH</b><button class='btn close' data-m='mFormula'>Đóng</button></div>",
  "<div class='row' style='margin:10px 0'><button class='btn ftab' data-t='math'>Toán</button><button class='btn ftab' data-t='chem'>Hóa</button><button class='btn ftab' data-t='phy'>Lý</button><button class='btn ftab' data-t='bio'>Sinh</button><button class='btn ftab' data-t='tech'>Công nghệ</button><button class='btn ftab' data-t='pt'>Bảng tuần hoàn</button></div><div id='fBody'></div></div></div>",
  "<button id='chatFab' class='btn btn-acc chat-fab'>Chat AI</button>",
  "<div id='chatWin' class='chat-win hidden'><div class='row' style='justify-content:space-between;padding:8px 10px;border-bottom:1px solid rgba(148,163,184,.25)'><b>Trợ lý AI</b><button id='chatX' class='btn'>X</button></div>",
  "<div id='chatMsgs' class='chat-msgs'><div class='msg bot'>Xin chào! Hỏi mình về công thức, nhạc nền hoặc cách làm bài.</div></div>",
  "<div class='row' style='padding:8px'><input id='chatInp' class='btn' style='flex:1;text-align:left;cursor:text'/><button id='chatSend' class='btn btn-acc'>Gửi</button></div></div>",
  "<script>",
  "var $=function(id){return document.getElementById(id)};",
  "var WPS=['#061826','#062821','#0a1f38','#1c1436','#0c2416','#082f3d','#e6f4f1','#e3f2fd','#f3f4f6','#111827'];",
  "var FORM={math:[['Pythagore','a^2+b^2=c^2'],['Hang dang thuc','(a+b)^2=a^2+2ab+b^2']],chem:[['So mol','n=m/M'],['Nong do mol','CM=n/V']],phy:[['Van toc','v=s/t'],['Dinh luat Om','I=U/R']],bio:[['Quang hop','6CO2+6H2O -> C6H12O6+6O2']],tech:[['An toan dien','Ngat nguon truoc khi thao tac']]};",
  "var PT=[[1,'H','Hidro'],[2,'He','Heli'],[6,'C','Cacbon'],[7,'N','Nito'],[8,'O','Oxi'],[11,'Na','Natri'],[26,'Fe','Sat'],[29,'Cu','Dong']];",
  "var TRACKS=[{name:'Zen',f:[261.6,329.6,392,523.2]},{name:'Teal',f:[220,277.2,329.6,440]},{name:'Night',f:[196,246.9,293.7,392]}];",
  "var done=new Set(JSON.parse(localStorage.getItem('done_r')||'[]')),sfx=true,bgm=false,ti=0,ni=0,vol=40,timer=null,actx=null;",
  "var st={mode:'',r:1,qs:[],i:0,sc:0,mid:null,pid:null,sec:0,ansDone:false},lb={solo:[],logic:[]},lbt='solo';",
  "function show(id){['sHome','sLobby','sPlay'].forEach(function(s){$(s).classList.toggle('hidden',s!==id)})}",
  "function pname(){return ($('pName').value||'Nguoi choi').trim()||'Nguoi choi'}",
  "function beep(f,d){if(!sfx)return;try{actx=actx||new AudioContext();var o=actx.createOscillator(),g=actx.createGain();o.frequency.value=f;g.gain.setValueAtTime(.05,actx.currentTime);g.gain.exponentialRampToValueAtTime(.001,actx.currentTime+d);o.connect(g);g.connect(actx.destination);o.start();o.stop(actx.currentTime+d)}catch(_){}}",
  "setInterval(function(){if(!bgm||vol<=0)return;var t=TRACKS[ti]||TRACKS[0];beep(t.f[ni++%t.f.length],.35)},600);",
  "document.querySelectorAll('.close').forEach(function(b){b.onclick=function(){$(b.dataset.m).classList.add('hidden')}});",
  "$('bMusic').onclick=function(){$('mMusic').classList.remove('hidden')};",
  "$('bOpenMusic').onclick=function(){$('mSettings').classList.add('hidden');$('mMusic').classList.remove('hidden')};",
  "$('bSettings').onclick=function(){$('mSettings').classList.remove('hidden')};",
  "function flipTheme(){document.documentElement.dataset.theme=document.documentElement.dataset.theme==='dark'?'light':'dark'}",
  "$('bTheme').onclick=flipTheme;$('bTheme2').onclick=flipTheme;",
  "$('bLang').onclick=function(){$('bLang').textContent=$('bLang').textContent==='VI'?'EN':'VI'};",
  "$('vSlider').oninput=function(e){vol=+e.target.value;$('vTxt').textContent=vol+'%'};",
  "$('bBgm').onclick=function(){bgm=!bgm;$('bBgm').textContent=bgm?'Tat':'Bat'};",
  "$('bSfx').onclick=function(){sfx=!sfx;$('bSfx').textContent=sfx?'Phim: Bat':'Phim: Tat'};",
  "TRACKS.forEach(function(t,i){var b=document.createElement('button');b.className='btn';b.textContent=t.name;b.onclick=function(){ti=i;bgm=true;$('bBgm').textContent='Tat'};$('tracks').appendChild(b)});",
  "WPS.forEach(function(c,i){var b=document.createElement('button');b.className='btn';b.textContent='Nen '+(i+1);b.onclick=function(){document.body.style.background=c};$('wps').appendChild(b)});",
  "function drawForm(t){if(t==='pt'){$('fBody').innerHTML=\"<div id='ptInfo' style='margin-bottom:8px;font-weight:700'>Chon nguyen to</div><div class='pt'></div>\";PT.forEach(function(e){var b=document.createElement('button');b.className='btn';b.textContent=e[0]+' '+e[1];b.onclick=function(){$('ptInfo').textContent='Z='+e[0]+' - '+e[1]+' ('+e[2]+')'};$('fBody').lastChild.appendChild(b)});return}$('fBody').innerHTML=\"<div class='grid'>\"+(FORM[t]||[]).map(function(x){return \"<div class='btn' style='text-align:left'><b>\"+x[0]+\"</b><div>\"+x[1]+\"</div></div>\"}).join('')+'</div>'}",
  "$('bFormula').onclick=function(){drawForm('math');$('mFormula').classList.remove('hidden')};",
  "document.querySelectorAll('.ftab').forEach(function(b){b.onclick=function(){drawForm(b.dataset.t)}});",
  "function drawLb(){var rows=lb[lbt]||[];$('lbRows').innerHTML=rows.length?rows.map(function(r,i){return \"<div class='btn' style='display:flex;justify-content:space-between;margin-bottom:6px'><span>#\"+(i+1)+' '+r.name+'</span><b>'+r.score+'d</b></div>'}).join(''):'Chua co diem.'}",
  "$('bLb').onclick=async function(){$('mLb').classList.remove('hidden');var r=await fetch('/api/leaderboard');lb=await r.json();drawLb()};",
  "$('tSolo').onclick=function(){lbt='solo';drawLb()};$('tLogic').onclick=function(){lbt='logic';drawLb()};",
  "function drawRounds(){var u=1;for(var r=1;r<=20;r++)if(done.has(r))u=Math.min(20,r+1);else break;$('rounds').innerHTML='';for(var r=1;r<=20;r++){(function(rn){var b=document.createElement('button');b.className='btn';b.textContent='Vong '+rn;b.disabled=!(done.has(rn)||rn===u);if(done.has(rn))b.style.background='#10b981';else if(rn===u)b.style.background='#f59e0b';b.onclick=function(){startSession('campaign','/api/campaign/'+rn,'Vong '+rn,rn)};$('rounds').appendChild(b)})(r)}}",
  "$('bStart20').onclick=function(){drawRounds();show('sLobby')};$('bHome').onclick=function(){show('sHome')};",
  "async function startSession(mode,url,title,r){clearInterval(timer);var res=await fetch(url);var d=await res.json();st={mode:mode,r:r||1,qs:d.questions||[],i:0,sc:0,mid:null,pid:null,sec:d.durationSec||0,ansDone:false};$('pTitle').textContent=title+' - '+pname();$('pTimer').classList.toggle('hidden',!st.sec);show('sPlay');drawQ();if(st.sec)timer=setInterval(function(){st.sec--;$('pTimer').textContent=String(Math.floor(st.sec/60)).padStart(2,'0')+':'+String(st.sec%60).padStart(2,'0');if(st.sec<=0)endSession()},1000)}",
  "function drawQ(){var q=st.qs[st.i];if(!q)return endSession();st.ansDone=false;$('pScore').textContent='Diem: '+st.sc;$('pQ').textContent=(st.i+1)+'/'+st.qs.length+': '+q.question;$('ans').value='';$('pFb').textContent='';$('bSubmit').disabled=false;$('bNext').classList.add('hidden')}",
  "$('bSubmit').onclick=async function(){if(st.ansDone)return;var q=st.qs[st.i];var url=st.mode==='solo'?'/api/solo/submit':'/api/grade';var body=st.mode==='solo'?{matchId:st.mid,playerId:st.pid,item:q,userAnswer:$('ans').value}:{item:q,userAnswer:$('ans').value};var res=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});var d=await res.json();st.ansDone=true;st.sc+=d.score||0;beep(d.isCorrect?660:220,.12);$('pScore').textContent='Diem: '+st.sc;$('pFb').textContent=(d.isCorrect?'OK ':'SAI ')+d.feedback+' | Dap an: '+d.correctedAnswer;$('bSubmit').disabled=true;$('bNext').classList.remove('hidden')};",
  "$('bNext').onclick=function(){st.i++;drawQ()};",
  "$('bHint').onclick=async function(){var res=await fetch('/api/ai/hint',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({item:st.qs[st.i]})});var d=await res.json();$('pFb').textContent='AI: '+d.hint};",
  "$('bExit').onclick=function(){clearInterval(timer);show('sHome')};",
  "$('bExam').onclick=function(){startSession('exam','/api/exam/100','Thi 100 cau')};",
  "$('bLogic').onclick=function(){startSession('logic','/api/logic/questions','Test tu duy')};",
  "$('bVs').onclick=async function(){clearInterval(timer);var res=await fetch('/api/solo/matchmake',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name:pname()})});var d=await res.json();st={mode:'solo',r:1,qs:d.match.questions,i:0,sc:0,mid:d.matchId,pid:d.playerId,sec:90,ansDone:false};$('pTitle').textContent='Solo 1v1 - '+pname();$('pTimer').classList.remove('hidden');show('sPlay');drawQ();timer=setInterval(function(){st.sec--;$('pTimer').textContent='00:'+String(Math.max(0,st.sec)).padStart(2,'0');if(st.sec<=0)endSession()},1000)};",
  "async function endSession(){clearInterval(timer);if(st.mode==='campaign'&&st.sc>=50){done.add(st.r);localStorage.setItem('done_r',JSON.stringify(Array.from(done)))}if(st.mode==='solo'||st.mode==='logic')await fetch('/api/leaderboard',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name:pname(),category:st.mode,score:st.sc})}).catch(function(){});alert('Xong! Diem: '+st.sc);show('sHome')}",
  "$('chatFab').onclick=function(){$('chatWin').classList.toggle('hidden')};$('chatX').onclick=function(){$('chatWin').classList.add('hidden')};",
  "async function sendChat(){var t=$('chatInp').value.trim();if(!t)return;$('chatInp').value='';$('chatMsgs').innerHTML+=\"<div class='msg me'>\"+t.replace(/</g,'&lt;')+'</div>';var res=await fetch('/api/chatbot',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({message:t})});var d=await res.json();$('chatMsgs').innerHTML+=\"<div class='msg bot'>\"+String(d.reply||'').replace(/</g,'&lt;')+'</div>';$('chatMsgs').scrollTop=1e9}",
  "$('chatSend').onclick=sendChat;$('chatInp').onkeydown=function(e){if(e.key==='Enter')sendChat()};",
  "</script></body></html>"
].join("\n");

app.use(express.static(path.join(__dirname, "public")));

app.get("/", (req, res) => {
  if (fs.existsSync(PUBLIC_INDEX)) {
    return res.sendFile(PUBLIC_INDEX);
  }
  res.type("html").send(CLIENT_HTML);
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log("Listening on", PORT));
