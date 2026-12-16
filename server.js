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
const SOLO_LEADERBOARD = new Map();
const LOGIC_LEADERBOARD = new Map();
const EXAM_LEADERBOARD = new Map();

function loadLeaderboardFromDisk() {
  try {
    if (fs.existsSync(DATA_FILE)) {
      const raw = JSON.parse(fs.readFileSync(DATA_FILE, "utf8"));
      if (Array.isArray(raw.solo)) raw.solo.forEach((item) => SOLO_LEADERBOARD.set(item.name.toLowerCase(), item));
      if (Array.isArray(raw.logic)) raw.logic.forEach((item) => LOGIC_LEADERBOARD.set(item.name.toLowerCase(), item));
      if (Array.isArray(raw.exam)) raw.exam.forEach((item) => EXAM_LEADERBOARD.set(item.name.toLowerCase(), item));
    }
  } catch (_) {}
}

function saveLeaderboardToDisk() {
  try {
    const payload = {
      solo: Array.from(SOLO_LEADERBOARD.values()),
      logic: Array.from(LOGIC_LEADERBOARD.values()),
      exam: Array.from(EXAM_LEADERBOARD.values())
    };
    fs.writeFileSync(DATA_FILE, JSON.stringify(payload, null, 2), "utf8");
  } catch (_) {}
}

loadLeaderboardFromDisk();

const WAITING_QUEUE = [];
const SOLO_MATCHES = new Map();

// ==================== NGÂN HÀNG ~1000 CÂU HỎI ĐA MÔN CẤP 2 (DỄ -> KHÓ) ====================

const BASE_TOPICS = {
  "Ngữ văn": [
    { diff: 1, q: "Từ láy trong câu 'Trăng sáng vằng vặc trên cao' là từ nào?", kw: ["vằng vặc"], ans: "Từ láy trong câu là 'vằng vặc', gợi hình ảnh ánh trăng sáng trong, rõ nét." },
    { diff: 1, q: "Biện pháp tu từ trong câu 'Mặt trời xuống biển như hòn lửa' là gì?", kw: ["so sánh"], ans: "Câu sử dụng biện pháp so sánh ('Mặt trời' được so sánh với 'hòn lửa') để gợi màu đỏ rực và sức nóng lúc hoàng hôn." },
    { diff: 1, q: "Từ đồng nghĩa với 'siêng năng' là gì?", kw: ["chăm chỉ", "cần cù", "chịu khó"], ans: "Các từ đồng nghĩa với 'siêng năng' gồm: chăm chỉ, cần cù, chịu khó." },
    { diff: 1, q: "Từ trái nghĩa với 'đoàn kết' là gì?", kw: ["chia rẽ", "mâu thuẫn", "lục đục"], ans: "Từ trái nghĩa với 'đoàn kết' là 'chia rẽ'." },
    { diff: 2, q: "Nhân hóa là gì? Nêu tác dụng của biện pháp nhân hóa.", kw: ["nhân hóa", "sinh động", "gợi hình", "gợi cảm", "gần gũi"], ans: "Nhân hóa là gọi hoặc tả sự vật bằng từ dùng cho người, giúp sự vật trở nên sinh động, có hồn và gần gũi." },
    { diff: 2, q: "Câu ghép là câu có cấu tạo như thế nào?", kw: ["hai hoặc nhiều vế", "nhiều vế", "cụm chủ vị"], ans: "Câu ghép do hai hoặc nhiều cụm chủ - vị không bao chứa nhau tạo thành." },
    { diff: 2, q: "Điểm khác nhau cơ bản giữa từ Hán Việt và từ thuần Việt là gì?", kw: ["hán việt", "thuần việt", "gốc hán", "gốc việt"], ans: "Từ thuần Việt có gốc Việt lâu đời; từ Hán Việt cấu tạo từ các yếu tố gốc Hán." },
    { diff: 3, q: "Thể thơ lục bát gồm mấy chữ mỗi dòng và gieo vần ra sao?", kw: ["6", "8", "sáu", "tám", "vần"], ans: "Thơ lục bát gồm dòng 6 chữ xen kẽ dòng 8 chữ; tiếng thứ 6 của dòng 6 vần với tiếng thứ 6 của dòng 8." },
    { diff: 3, q: "Câu chủ đề trong đoạn văn có tác dụng gì?", kw: ["nêu ý chính", "khái quát", "chủ đề"], ans: "Câu chủ đề nêu ý khái quát, định hướng nội dung chính cho cả đoạn văn." },
    { diff: 4, q: "Phân biệt nghĩa gốc và nghĩa chuyển của từ trong tiếng Việt.", kw: ["nghĩa gốc", "nghĩa chuyển", "ban đầu", "phái sinh"], ans: "Nghĩa gốc là nghĩa xuất hiện từ đầu làm nền tảng; nghĩa chuyển là nghĩa hình thành dựa trên nghĩa gốc." },
    { diff: 4, q: "Dấu gạch ngang trong câu thường dùng trong những trường hợp nào?", kw: ["lời nói", "đối thoại", "giải thích", "liệt kê"], ans: "Dấu gạch ngang dùng để đánh dấu lời nói trực tiếp, phần chú thích/giải thích hoặc các ý liệt kê." }
  ],
  "Tiếng Anh": [
    { diff: 1, q: "Chia động từ: 'She usually (go) to school by bike.'", kw: ["goes"], ans: "Đáp án đúng là 'goes' vì câu ở thì hiện tại đơn với chủ ngữ số ít 'She'." },
    { diff: 1, q: "Từ trái nghĩa với 'expensive' trong tiếng Anh là gì?", kw: ["cheap", "inexpensive"], ans: "Từ trái nghĩa với 'expensive' (đắt) là 'cheap' (rẻ)." },
    { diff: 1, q: "So sánh hơn của tính từ 'fast' là gì?", kw: ["faster"], ans: "Dạng so sánh hơn của 'fast' là 'faster'." },
    { diff: 1, q: "Điền mạo từ: 'He is ___ honest boy.'", kw: ["an"], ans: "Đáp án đúng là 'an' vì 'honest' phát âm bắt đầu bằng nguyên âm." },
    { diff: 2, q: "Chia động từ: 'Yesterday, we (visit) the museum.'", kw: ["visited"], ans: "Đáp án đúng là 'visited' vì có dấu hiệu thời gian quá khứ đơn 'Yesterday'." },
    { diff: 2, q: "Điền từ để hỏi: '___ do you play football? - Twice a week.'", kw: ["how often"], ans: "Đáp án đúng là 'How often' để hỏi về tần suất." },
    { diff: 2, q: "Điền giới từ: 'I am interested ___ reading books.'", kw: ["in"], ans: "Đáp án đúng là 'in' theo cấu trúc 'be interested in + V-ing'." },
    { diff: 3, q: "Chuyển sang bị động: 'They plant trees every spring.'", kw: ["trees are planted every spring", "trees are planted"], ans: "Câu bị động đúng là: 'Trees are planted every spring.'" },
    { diff: 3, q: "Dạng quá khứ phân từ (V3) của động từ 'write' là gì?", kw: ["written"], ans: "Quá khứ phân từ (V3) của 'write' là 'written'." },
    { diff: 4, q: "Dịch sang tiếng Anh: 'Đọc sách rất có ích.'", kw: ["reading books is useful", "reading books is very useful", "reading is helpful"], ans: "Có thể dịch là: 'Reading books is very useful.'" }
  ],
  "KHTN": [
    { diff: 1, q: "Công thức hóa học của nước là gì?", kw: ["h2o"], ans: "Công thức hóa học của nước là H2O." },
    { diff: 1, q: "Đơn vị đo cường độ dòng điện trong hệ SI là gì?", kw: ["ampe"], ans: "Đơn vị đo cường độ dòng điện trong hệ SI là Ampe (A)." },
    { diff: 1, q: "Nguyên tố hóa học có ký hiệu 'Fe' là gì?", kw: ["sắt", "iron"], ans: "Ký hiệu 'Fe' là của nguyên tố sắt." },
    { diff: 1, q: "Cơ quan nào của thực vật chủ yếu thực hiện quang hợp?", kw: ["lá", "lá cây"], ans: "Lá cây là cơ quan chủ yếu thực hiện quá trình quang hợp." },
    { diff: 2, q: "Khí nào chiếm tỉ lệ thể tích lớn nhất trong không khí khô?", kw: ["nitơ", "nitrogen", "n2"], ans: "Khí nitơ (N2) chiếm khoảng 78% thể tích không khí khô." },
    { diff: 2, q: "Công thức tính vận tốc trung bình trên quãng đường s trong thời gian t là gì?", kw: ["v = s/t", "v=s/t", "s/t"], ans: "Công thức tính vận tốc trung bình là v = s / t." },
    { diff: 2, q: "Khí nào cần thiết cho hô hấp của sinh vật và duy trì sự cháy?", kw: ["oxi", "oxygen", "o2"], ans: "Khí oxi (O2) cần cho sự hô hấp và duy trì sự cháy." },
    { diff: 3, q: "Ánh sáng trắng khi truyền qua lăng kính bị tách thành dải màu nào?", kw: ["cầu vồng", "đỏ cam vàng lục lam chàm tím", "nhiều màu"], ans: "Ánh sáng trắng qua lăng kính bị tán sắc thành dải màu từ đỏ đến tím." },
    { diff: 3, q: "Trong đoạn mạch nối tiếp, cường độ dòng điện có đặc điểm gì?", kw: ["bằng nhau", "như nhau"], ans: "Trong đoạn mạch nối tiếp, cường độ dòng điện bằng nhau tại mọi điểm." },
    { diff: 4, q: "Bộ phận nào của tế bào thực vật giúp giữ hình dạng cố định và bảo vệ tế bào?", kw: ["thành tế bào", "vách tế bào"], ans: "Thành tế bào giúp bảo vệ và duy trì hình dạng của tế bào thực vật." }
  ],
  "Lịch sử": [
    { diff: 1, q: "Cuộc khởi nghĩa Hai Bà Trưng diễn ra vào năm nào?", kw: ["40"], ans: "Khởi nghĩa Hai Bà Trưng diễn ra vào năm 40 (SCN)." },
    { diff: 1, q: "Chiến thắng Bạch Đằng năm 938 gắn liền với vị anh hùng nào?", kw: ["ngô quyền"], ans: "Chiến thắng Bạch Đằng năm 938 gắn liền với Ngô Quyền." },
    { diff: 2, q: "Thăng Long trở thành kinh đô nước ta dưới triều đại nào vào năm 1010?", kw: ["lý", "nhà lý", "lý công uẩn"], ans: "Năm 1010, vua Lý Thái Tổ (Lý Công Uẩn) dời đô về Thăng Long dưới triều Lý." },
    { diff: 2, q: "Hội nghị Diên Hồng diễn ra dưới triều đại nào để bàn kế đánh giặc Nguyên - Mông?", kw: ["trần", "nhà trần"], ans: "Hội nghị Diên Hồng diễn ra dưới thời nhà Trần." },
    { diff: 3, q: "Chiến thắng lịch sử Điện Biên Phủ diễn ra vào năm nào?", kw: ["1954"], ans: "Chiến thắng Điện Biên Phủ diễn ra vào năm 1954." },
    { diff: 3, q: "Ngày Cách mạng Tháng Tám thành công ở Hà Nội là ngày nào?", kw: ["19/8/1945", "19-8-1945", "19 tháng 8 năm 1945", "19/8"], ans: "Cách mạng Tháng Tám thành công ở Hà Nội ngày 19/8/1945." },
    { diff: 4, q: "Vua Quang Trung đại phá quân Thanh vào mùa xuân năm nào?", kw: ["1789", "kỷ dậu"], ans: "Quang Trung đại phá quân Thanh vào mùa xuân năm Kỷ Dậu (1789)." },
    { diff: 4, q: "Tổ chức Liên Hợp Quốc được thành lập sau sự kiện lịch sử lớn nào?", kw: ["chiến tranh thế giới thứ hai", "thế chiến ii", "thế chiến 2"], ans: "Liên Hợp Quốc thành lập năm 1945 sau Chiến tranh thế giới thứ hai." }
  ],
  "Địa lý": [
    { diff: 1, q: "Đường xích đạo có vĩ độ là bao nhiêu độ?", kw: ["0"], ans: "Đường xích đạo có vĩ độ là 0°." },
    { diff: 1, q: "Châu lục nào có diện tích lớn nhất thế giới?", kw: ["châu á"], ans: "Châu Á là châu lục có diện tích lớn nhất thế giới." },
    { diff: 1, q: "Đại dương nào có diện tích lớn nhất Trái Đất?", kw: ["thái bình dương"], ans: "Thái Bình Dương là đại dương lớn nhất Trái Đất." },
    { diff: 2, q: "Việt Nam thuộc khu vực nào của châu Á?", kw: ["đông nam á"], ans: "Việt Nam nằm ở khu vực Đông Nam Á." },
    { diff: 2, q: "Khí hậu nước ta mang tính chất gì?", kw: ["nhiệt đới ẩm gió mùa"], ans: "Khí hậu Việt Nam mang tính chất nhiệt đới ẩm gió mùa." },
    { diff: 3, q: "Gió mùa mùa hạ ở nước ta thường thổi theo hướng nào là chủ yếu?", kw: ["tây nam", "đông nam"], ans: "Gió mùa mùa hạ ở nước ta thổi chủ yếu theo hướng Tây Nam và Đông Nam." },
    { diff: 3, q: "Dãy núi nào cao và đồ sộ nhất nước ta?", kw: ["hoàng liên sơn"], ans: "Hoàng Liên Sơn là dãy núi cao và đồ sộ nhất Việt Nam." },
    { diff: 4, q: "Hệ thống sông lớn nào bồi đắp phù sa cho Đồng bằng sông Cửu Long?", kw: ["mê công", "mê kông", "tiền", "hậu"], ans: "Hệ thống sông Mê Công bồi đắp nên Đồng bằng sông Cửu Long." }
  ],
  "GDCD": [
    { diff: 1, q: "Khi đi xe đạp điện, xe máy, đội mũ bảo hiểm nhằm mục đích gì?", kw: ["an toàn", "bảo vệ tính mạng", "bảo vệ đầu"], ans: "Đội mũ bảo hiểm giúp bảo vệ an toàn tính mạng và giảm chấn thương vùng đầu." },
    { diff: 2, q: "Sống tự lập là gì?", kw: ["tự làm", "tự lo liệu", "không ỷ lại", "không dựa dẫm"], ans: "Sống tự lập là tự mình làm lấy và lo liệu cuộc sống, học tập mà không ỷ lại." },
    { diff: 2, q: "Hành vi nào thể hiện bảo vệ môi trường ở trường học?", kw: ["phân loại rác", "bỏ rác đúng nơi", "trồng cây", "giữ vệ sinh"], ans: "Bỏ rác đúng nơi quy định, giữ vệ sinh và trồng cây xanh là bảo vệ môi trường." },
    { diff: 3, q: "Quyền và nghĩa vụ học tập của công dân được quy định trong văn bản nào cao nhất?", kw: ["hiến pháp"], ans: "Hiến pháp quy định quyền và nghĩa vụ học tập của công dân." },
    { diff: 3, q: "Tôn trọng pháp luật thể hiện phẩm chất gì của công dân?", kw: ["kỷ cương", "trách nhiệm", "tự giác", "chấp hành"], ans: "Tôn trọng pháp luật thể hiện tính kỷ cương, trách nhiệm và ý thức công dân." },
    { diff: 4, q: "Tinh thần đoàn kết giúp tập thể như thế nào khi gặp khó khăn?", kw: ["hỗ trợ", "cùng nhau", "vượt qua", "sức mạnh"], ans: "Đoàn kết tạo sức mạnh tập thể để hỗ trợ nhau vượt qua khó khăn." }
  ],
  "Tin học": [
    { diff: 1, q: "Thiết bị nào sau đây là thiết bị nhập dữ liệu phổ biến của máy tính?", kw: ["bàn phím", "chuột", "micro"], ans: "Bàn phím, chuột, micro là các thiết bị nhập dữ liệu." },
    { diff: 1, q: "Phím tắt phổ biến để sao chép văn bản là gì?", kw: ["ctrl + c", "ctrl+c"], ans: "Tổ hợp phím Ctrl + C dùng để sao chép." },
    { diff: 2, q: "Phím tắt phổ biến để dán văn bản là gì?", kw: ["ctrl + v", "ctrl+v"], ans: "Tổ hợp phím Ctrl + V dùng để dán." },
    { diff: 2, q: "Thiết bị nào xuất thông tin hình ảnh cho người dùng quan sát?", kw: ["màn hình", "máy chiếu"], ans: "Màn hình hoặc máy chiếu là thiết bị xuất thông tin." },
    { diff: 3, q: "Thư mục (Folder) trong máy tính dùng để làm gì?", kw: ["tổ chức", "sắp xếp", "lưu trữ", "tệp"], ans: "Thư mục giúp tổ chức, sắp xếp và lưu trữ tệp tin gọn gàng." },
    { diff: 4, q: "Mật khẩu mạnh cần có đặc điểm gì để tăng tính bảo mật?", kw: ["dài", "chữ hoa", "chữ thường", "số", "ký tự đặc biệt"], ans: "Mật khẩu nên đủ dài và kết hợp chữ hoa, chữ thường, số và ký tự đặc biệt." }
  ],
  "Công nghệ": [
    { diff: 1, q: "Kim loại nào thường dùng làm lõi dẫn điện phổ biến?", kw: ["đồng", "nhôm"], ans: "Đồng và nhôm là hai kim loại dẫn điện tốt, phổ biến." },
    { diff: 2, q: "Trước khi sửa chữa thiết bị điện gia dụng cần làm gì đầu tiên?", kw: ["ngắt nguồn điện", "cắt cầu dao", "rút phích cắm"], ans: "Cần ngắt nguồn điện (rút phích cắm hoặc ngắt cầu dao) trước khi sửa chữa." },
    { diff: 2, q: "Trồng cây xanh quanh nhà có lợi ích gì?", kw: ["mát mẻ", "lọc không khí", "bóng mát", "cảnh quan"], ans: "Cây xanh tạo bóng mát, lọc không khí và làm đẹp cảnh quan." },
    { diff: 3, q: "Vì sao không nên chạm tay ướt vào công tắc hoặc ổ cắm điện?", kw: ["điện giật", "dẫn điện", "nguy hiểm"], ans: "Tay ướt dễ dẫn điện qua cơ thể, gây nguy hiểm điện giật." },
    { diff: 4, q: "Tiết kiệm điện năng mang lại lợi ích gì cho gia đình và xã hội?", kw: ["giảm chi phí", "môi trường", "tài nguyên", "tiền điện"], ans: "Tiết kiệm điện giúp giảm chi phí, bảo vệ môi trường và tài nguyên năng lượng." }
  ]
};

function createMathAt(id, tier) {
  if (tier <= 5) {
    const a = 2 + (id % 5);
    const x = ((id * 3) % 11) + 1;
    const b = (id % 9) + 1;
    const c = a * x + b;
    return {
      id,
      subject: "Toán",
      tier,
      type: "math",
      question: `[Toán • Cấp ${tier}] Giải tìm x: ${a}x + ${b} = ${c}`,
      answerValue: x,
      answerDisplay: `${x} — Ta có ${a}x = ${c} - ${b} = ${c - b}, suy ra x = ${x}.`
    };
  }
  if (tier <= 10) {
    const d = 6 + (id % 12);
    const r = 3 + (id % 7);
    const s = d * r;
    return {
      id,
      subject: "Toán",
      tier,
      type: "math",
      question: `[Toán • Cấp ${tier}] Hình chữ nhật dài ${d} cm, rộng ${r} cm có diện tích bao nhiêu cm²?`,
      answerValue: s,
      answerDisplay: `${s} cm² — Diện tích = ${d} × ${r} = ${s} (cm²).`
    };
  }
  if (tier <= 15) {
    const pct = [10, 15, 20, 25, 40][id % 5];
    const baseNum = [100, 120, 150, 200, 250][id % 5];
    const val = (baseNum * pct) / 100;
    return {
      id,
      subject: "Toán",
      tier,
      type: "math",
      question: `[Toán • Cấp ${tier}] Tính ${pct}% của ${baseNum}.`,
      answerValue: val,
      answerDisplay: `${val} — ${pct}% của ${baseNum} bằng ${baseNum} × ${pct} : 100 = ${val}.`
    };
  }
  const k = 3 + (id % 14);
  const sq = k * k;
  const bonus = tier;
  const ans = k + bonus;
  return {
    id,
    subject: "Toán",
    tier,
    type: "math",
    question: `[Toán • Cấp ${tier}] Tính giá trị biểu thức: √${sq} + ${bonus}.`,
    answerValue: ans,
    answerDisplay: `${ans} — Vì √${sq} = ${k}, cộng thêm ${bonus} được ${ans}.`
  };
}

function build1000Questions() {
  const result = [];
  const seen = new Set();
  const subjects = Object.keys(BASE_TOPICS);

  let counter = 1;
  let guard = 0;

  while (result.length < 1000 && guard < 6000) {
    guard++;
    const tier = Math.min(20, Math.floor(result.length / 50) + 1);
    const diffLabel = tier <= 5 ? "Dễ" : tier <= 12 ? "Trung bình" : tier <= 17 ? "Khá" : "Khó";

    let item = null;
    if (counter % 4 === 0) {
      item = createMathAt(counter, tier);
    } else {
      const subName = subjects[counter % subjects.length];
      const pool = BASE_TOPICS[subName];
      const base = pool[counter % pool.length];
      const variant = Math.floor(counter / (subjects.length * pool.length)) + 1;
      const suffix = variant > 1 ? ` (Mã đề #${variant})` : "";
      item = {
        id: counter,
        subject: subName,
        tier,
        type: "text",
        question: `[${subName} • ${diffLabel} • Vòng ${tier}] ${base.q}${suffix}`,
        keywords: base.kw,
        answerDisplay: base.ans
      };
    }

    const norm = String(item.question || "").trim().toLowerCase();
    if (norm && !seen.has(norm)) {
      seen.add(norm);
      result.push({ ...item, id: result.length + 1 });
    }
    counter++;
  }

  return result;
}

const QUESTION_BANK_1000 = build1000Questions();
const CAMPAIGN_20_ROUNDS = Array.from({ length: 20 }, (_, rIdx) => {
  const start = rIdx * 10;
  return {
    round: rIdx + 1,
    questions: QUESTION_BANK_1000.slice(start, start + 10)
  };
});

// ==================== NGÂN HÀNG TEST TƯ DUY ====================

function buildLogicQuestions() {
  const bank = [];
  const seen = new Set();

  const staticLogic = [
    { q: "Tìm số tiếp theo trong dãy số: 2, 4, 8, 16, 32, ?", ansVal: 64, ansDisp: "64 — Mỗi số đứng sau gấp đôi số đứng trước (32 × 2 = 64)." },
    { q: "Tìm số tiếp theo trong dãy số: 1, 3, 6, 10, 15, ?", ansVal: 21, ansDisp: "21 — Khoảng cách tăng dần +2, +3, +4, +5, +6 (15 + 6 = 21)." },
    { q: "Tìm số tiếp theo trong dãy số: 5, 9, 13, 17, ?", ansVal: 21, ansDisp: "21 — Mỗi số tăng thêm 4 đơn vị (17 + 4 = 21)." },
    { q: "Một chiếc áo giá 120.000đ đang giảm 25%. Hỏi giá sau khi giảm là bao nhiêu nghìn đồng?", ansVal: 90, ansDisp: "90 — Giảm 25% tức là giảm 30 nghìn đồng, còn 120 - 30 = 90 nghìn đồng." },
    { q: "Có 5 bạn bắt tay nhau, mỗi bạn bắt tay với tất cả những bạn còn lại đúng 1 lần. Có bao nhiêu cái bắt tay?", ansVal: 10, ansDisp: "10 — Số cái bắt tay là 5 × 4 : 2 = 10 cái." },
    { q: "Nếu hôm nay là thứ Tư, 10 ngày nữa sẽ là thứ mấy? (Nhập số: 2=Thứ 2, 3=Thứ 3, 4=Thứ 4, 5=Thứ 5, 6=Thứ 6, 7=Thứ 7, 8=Chủ nhật)", ansVal: 6, ansDisp: "6 (Thứ Sáu) — 10 ngày = 1 tuần (7 ngày) + 3 ngày; từ Thứ Tư đếm thêm 3 ngày là Thứ Sáu." },
    { q: "Một con ốc sên leo lên cột cao 10m. Ban ngày leo 4m, ban đêm tụt 2m. Hỏi sau mấy ngày nó chạm đỉnh?", ansVal: 4, ansDisp: "4 — Sau 3 ngày đêm nó lên được 3 × 2 = 6m; sang ngày thứ 4 leo thêm 4m là chạm đỉnh 10m." },
    { q: "Tìm số còn thiếu: 81, 27, 9, 3, ?", ansVal: 1, ansDisp: "1 — Mỗi số đứng sau bằng số đứng trước chia cho 3 (3 : 3 = 1)." }
  ];

  for (const item of staticLogic) {
    const key = item.q.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      bank.push({
        id: bank.length + 1,
        subject: "Test tư duy",
        type: "math",
        question: `[Tư duy] ${item.q}`,
        answerValue: item.ansVal,
        answerDisplay: item.ansDisp
      });
    }
  }

  for (let i = 1; i <= 60; i++) {
    const start = 2 + (i % 15);
    const step = 2 + (i % 6);
    const n1 = start;
    const n2 = n1 + step;
    const n3 = n2 + step;
    const n4 = n3 + step;
    const ans = n4 + step;
    const qText = `[Tư duy • Dãy số #${i}] Số tiếp theo của dãy ${n1}, ${n2}, ${n3}, ${n4} là bao nhiêu?`;
    const key = qText.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      bank.push({
        id: bank.length + 1,
        subject: "Test tư duy",
        type: "math",
        question: qText,
        answerValue: ans,
        answerDisplay: `${ans} — Quy luật cộng thêm ${step}: ${n4} + ${step} = ${ans}.`
      });
    }
  }

  for (let j = 1; j <= 40; j++) {
    const base = 2 + (j % 5);
    const a = base;
    const b = base * 2;
    const c = base * 4;
    const ans = base * 8;
    const qText = `[Tư duy • Quy luật nhân #${j}] Tìm số tiếp theo: ${a}, ${b}, ${c}, ?`;
    const key = qText.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      bank.push({
        id: bank.length + 1,
        subject: "Test tư duy",
        type: "math",
        question: qText,
        answerValue: ans,
        answerDisplay: `${ans} — Mỗi số gấp đôi số trước đó: ${c} × 2 = ${ans}.`
      });
    }
  }

  return bank;
}

const LOGIC_BANK = buildLogicQuestions();

// ==================== CHẤM ĐIỂM & GIA SƯ AI ====================

function fallbackGrade(item, userAnswer) {
  const raw = String(userAnswer || "").trim();
  if (!raw) {
    return {
      score: 0,
      isCorrect: false,
      feedback: "Bạn chưa nhập đáp án nên chưa được tính điểm.",
      correctedAnswer: item.answerDisplay
    };
  }

  if (item.type === "math") {
    const cleaned = raw.replace(",", ".").replace(/[^\d.\-/+]/g, "");
    const num = Number(cleaned);
    if (!Number.isNaN(num) && Math.abs(num - item.answerValue) < 0.01) {
      return {
        score: 10,
        isCorrect: true,
        feedback: "Chính xác! Bạn đã suy luận và tính đúng kết quả.",
        correctedAnswer: item.answerDisplay
      };
    }
    return {
      score: 0,
      isCorrect: false,
      feedback: "Kết quả chưa đúng, bạn xem lại cách giải ở phần đáp án chuẩn nhé.",
      correctedAnswer: item.answerDisplay
    };
  }

  const low = raw.toLowerCase();
  const hit = (item.keywords || []).find((k) => low.includes(String(k).toLowerCase()));
  if (hit) {
    return {
      score: 10,
      isCorrect: true,
      feedback: "Đúng rồi! Bạn đã trả lời đúng nội dung trọng tâm của câu hỏi.",
      correctedAnswer: item.answerDisplay
    };
  }

  return {
    score: 0,
    isCorrect: false,
    feedback: "Câu trả lời chưa nêu đúng ý chính nên chưa được cộng điểm.",
    correctedAnswer: item.answerDisplay
  };
}

async function callGroqJSON(systemPrompt, userPrompt) {
  if (!GROQ_API_KEY || typeof fetch !== "function") return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
    const res = await fetch(GROQ_CHAT_URL, {
      method: "POST",
      signal: controller.signal,
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${GROQ_API_KEY}`,
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) NexusQuizAI/4.0",
        "Accept": "application/json"
      },
      body: JSON.stringify({
        model: GROQ_MODEL,
        temperature: 0.25,
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userPrompt }
        ]
      })
    });
    if (!res.ok) return null;
    const json = await res.json();
    let content = String(json?.choices?.[0]?.message?.content || "").trim();
    if (!content) return null;
    if (content.startsWith("```")) {
      content = content.split("\n").filter((l) => !l.trim().startsWith("```")).join("\n").trim();
    }
    return JSON.parse(content);
  } catch (_) {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function gradeWithAI(item, userAnswer) {
  const prompt = [
    "Chấm điểm câu trả lời của học sinh cấp 2 theo thang điểm 0 hoặc 10.",
    "Quy tắc:",
    "- Nếu trả lời sai hoặc thiếu ý chính: score = 0 và isCorrect = false.",
    "- Chỉ khi trả lời đúng: score = 10 và isCorrect = true.",
    "- Trong 'feedback', giải thích tự nhiên như giáo viên cấp 2; TUYỆT ĐỐI KHÔNG nhắc tới từ khóa, khớp từ hay trùng chữ.",
    "Trả về DUY NHẤT JSON hợp lệ:",
    '{"score": <0 hoặc 10>, "isCorrect": <true/false>, "feedback": "<nhận xét tự nhiên tiếng Việt>", "correctedAnswer": "<đáp án chuẩn tiếng Việt>"}',
    `Câu hỏi: ${item.question}`,
    `Đáp án tham khảo: ${item.answerDisplay || ""}`,
    `Câu trả lời của học sinh: ${userAnswer}`
  ].join("\n");

  const parsed = await callGroqJSON(
    "Bạn là giáo viên cấp 2 tại Việt Nam. Luôn trả lời tiếng Việt tự nhiên và xuất JSON hợp lệ.",
    prompt
  );
  if (!parsed) return null;
  const isCorrect = Boolean(parsed.isCorrect);
  return {
    score: isCorrect ? 10 : 0,
    isCorrect,
    feedback: String(parsed.feedback || (isCorrect ? "Đúng rồi! Bạn đã trả lời chính xác." : "Chưa đúng nội dung câu hỏi.")),
    correctedAnswer: String(parsed.correctedAnswer || item.answerDisplay || "")
  };
}

function fallbackTutorHint(item, userAnswer) {
  const partial = String(userAnswer || "").trim();
  const baseHint = item.type === "math"
    ? "Hãy xác định ẩn số hoặc đại lượng cần tìm, viết lại biểu thức theo từng bước đơn giản và kiểm tra lại phép tính."
    : "Hãy đọc kỹ yêu cầu trọng tâm của câu hỏi, xác định khái niệm hoặc mốc sự kiện chính liên quan rồi diễn đạt ngắn gọn, rõ ý.";
  return partial
    ? `Gợi ý từ phần bạn đang viết ("${partial.slice(0, 40)}"): ${baseHint}`
    : `Gợi ý gia sư AI: ${baseHint}`;
}

async function askTutorAI(item, userAnswer) {
  const prompt = [
    "Bạn là gia sư AI hỗ trợ học sinh cấp 2.",
    "Hãy đưa ra GỢI Ý phương pháp hoặc cách suy luận ngắn gọn, dễ hiểu bằng tiếng Việt.",
    "TUYỆT ĐỐI KHÔNG đưa thẳng đáp án cuối cùng trước khi học sinh tự làm.",
    "Trả về DUY NHẤT JSON hợp lệ: {\"hint\": \"<gợi ý ngắn gọn tiếng Việt>\"}",
    `Câu hỏi: ${item.question}`,
    `Đáp án tham khảo (chỉ để tham khảo nội bộ, KHÔNG lộ kết quả): ${item.answerDisplay || ""}`,
    `Bài làm hiện tại của học sinh: ${userAnswer || "(chưa nhập)"}`
  ].join("\n");

  const parsed = await callGroqJSON(
    "Bạn là gia sư tận tâm cho học sinh THCS Việt Nam, chỉ gợi ý phương pháp, không lộ đáp án.",
    prompt
  );
  if (parsed && parsed.hint) {
    return String(parsed.hint).trim();
  }
  return fallbackTutorHint(item, userAnswer);
}

function sortBoard(mapObj) {
  return Array.from(mapObj.values())
    .sort((a, b) => b.score - a.score || b.updatedAt - a.updatedAt)
    .slice(0, 20);
}

// ==================== API ROUTES ====================

app.get("/api/health", (req, res) => {
  res.json({ ok: true, totalQuestions: QUESTION_BANK_1000.length, rounds: 20 });
});

app.get("/api/leaderboard", (req, res) => {
  res.json({
    solo: sortBoard(SOLO_LEADERBOARD),
    logic: sortBoard(LOGIC_LEADERBOARD),
    exam: sortBoard(EXAM_LEADERBOARD)
  });
});

app.post("/api/leaderboard", (req, res) => {
  const name = String(req.body?.name || "").trim().slice(0, 24);
  const category = String(req.body?.category || "solo").trim().toLowerCase();
  const score = Number(req.body?.score);
  if (!name || Number.isNaN(score)) {
    return res.status(400).json({ error: "Thiếu tên hoặc điểm." });
  }
  const cleanScore = Math.max(0, Math.min(9999, Math.round(score)));
  const key = name.toLowerCase();
  const targetMap = category === "logic" ? LOGIC_LEADERBOARD : category === "exam" ? EXAM_LEADERBOARD : SOLO_LEADERBOARD;
  const prev = targetMap.get(key);

  targetMap.set(key, {
    name,
    score: prev ? Math.max(prev.score, cleanScore) : cleanScore,
    updatedAt: Date.now()
  });

  saveLeaderboardToDisk();

  res.json({
    solo: sortBoard(SOLO_LEADERBOARD),
    logic: sortBoard(LOGIC_LEADERBOARD),
    exam: sortBoard(EXAM_LEADERBOARD)
  });
});

app.get("/api/campaign/:round", (req, res) => {
  const rNum = Number(req.params.round);
  const found = CAMPAIGN_20_ROUNDS.find((r) => r.round === rNum);
  if (!found) {
    return res.status(404).json({ error: "Không tìm thấy vòng chơi." });
  }
  res.json({ round: found.round, questions: found.questions });
});

app.get("/api/subject/:name", (req, res) => {
  const subName = decodeURIComponent(String(req.params.name || "")).trim();
  const filtered = QUESTION_BANK_1000.filter((q) => String(q.subject || "").toLowerCase() === subName.toLowerCase());
  const pool = filtered.length ? filtered : QUESTION_BANK_1000;
  const picked = [...pool].sort(() => Math.random() - 0.5).slice(0, 15);
  res.json({ subject: subName, questions: picked });
});

app.get("/api/exam/100", (req, res) => {
  const moderatePool = QUESTION_BANK_1000.filter((q) => (q.tier || 1) <= 12);
  const pool = moderatePool.length >= 100 ? moderatePool : QUESTION_BANK_1000;
  const picked = [];
  const used = new Set();
  const shuffled = [...pool].sort(() => Math.random() - 0.5);

  for (const item of shuffled) {
    const k = item.question.trim().toLowerCase();
    if (!used.has(k)) {
      used.add(k);
      picked.push(item);
      if (picked.length === 100) break;
    }
  }

  res.json({
    durationSec: 900,
    questions: picked
  });
});

app.get("/api/logic/questions", (req, res) => {
  const shuffled = [...LOGIC_BANK].sort(() => Math.random() - 0.5).slice(0, 15);
  res.json({ questions: shuffled });
});

app.post("/api/ai/hint", async (req, res) => {
  const item = req.body?.item;
  const userAnswer = req.body?.userAnswer || "";
  if (!item || !item.question) {
    return res.status(400).json({ error: "Thiếu dữ liệu câu hỏi." });
  }
  const hint = await askTutorAI(item, userAnswer);
  res.json({ hint });
});

app.post("/api/solo/matchmake", (req, res) => {
  const playerName = String(req.body?.name || "Người chơi").trim().slice(0, 24) || "Người chơi";
  const playerId = crypto.randomUUID();

  const partnerIdx = WAITING_QUEUE.findIndex((w) => w.playerId !== playerId);
  if (partnerIdx !== -1) {
    const partner = WAITING_QUEUE.splice(partnerIdx, 1)[0];
    const matchId = crypto.randomUUID();
    const shuffled = [...QUESTION_BANK_1000].sort(() => Math.random() - 0.5).slice(0, 30);
    const match = {
      matchId,
      startedAt: Date.now(),
      durationSec: 90,
      isBotMatch: false,
      players: {
        [playerId]: { name: playerName, score: 0, isBot: false },
        [partner.playerId]: { name: partner.name, score: 0, isBot: false }
      },
      questions: shuffled
    };
    SOLO_MATCHES.set(matchId, match);
    return res.json({ status: "matched", matchId, playerId, match });
  }

  const matchId = crypto.randomUUID();
  const shuffled = [...QUESTION_BANK_1000].sort(() => Math.random() - 0.5).slice(0, 30);
  const botNames = ["MinhKhôi_2K", "LanAnh_9A", "QuốcBảo_THCS", "ThảoVy_Pro", "TuấnKiệt_8B"];
  const botName = botNames[Math.floor(Math.random() * botNames.length)];

  const match = {
    matchId,
    startedAt: Date.now(),
    durationSec: 90,
    isBotMatch: true,
    players: {
      [playerId]: { name: playerName, score: 0, isBot: false },
      bot: { name: botName, score: 0, isBot: true }
    },
    questions: shuffled
  };
  SOLO_MATCHES.set(matchId, match);
  WAITING_QUEUE.push({ playerId, name: playerName, matchId });

  res.json({ status: "matched", matchId, playerId, match });
});

app.post("/api/solo/submit", async (req, res) => {
  const { matchId, playerId, item, userAnswer } = req.body || {};
  const match = SOLO_MATCHES.get(matchId);
  if (!match || !item) {
    return res.status(400).json({ error: "Trận đấu không tồn tại hoặc đã kết thúc." });
  }

  const elapsedSec = Math.floor((Date.now() - match.startedAt) / 1000);
  const remainingSec = Math.max(0, match.durationSec - elapsedSec);

  if (remainingSec <= 0) {
    return res.json({ expired: true, remainingSec: 0, match });
  }

  const aiResult = await gradeWithAI(item, userAnswer);
  const graded = aiResult || fallbackGrade(item, userAnswer);
  const gained = graded.isCorrect ? 10 : 0;

  if (match.players[playerId]) {
    match.players[playerId].score += gained;
  }

  if (match.players.bot && match.isBotMatch) {
    const expectedBotScore = Math.min(90, Math.floor(elapsedSec / 6) * 10);
    if (expectedBotScore > match.players.bot.score) {
      match.players.bot.score = expectedBotScore;
    }
  }

  res.json({
    expired: false,
    remainingSec,
    score: gained,
    isCorrect: graded.isCorrect,
    feedback: graded.feedback,
    correctedAnswer: graded.correctedAnswer,
    match
  });
});

app.get("/api/solo/status/:matchId", (req, res) => {
  const match = SOLO_MATCHES.get(req.params.matchId);
  if (!match) {
    return res.status(404).json({ error: "Không tìm thấy trận đấu." });
  }
  const elapsedSec = Math.floor((Date.now() - match.startedAt) / 1000);
  const remainingSec = Math.max(0, match.durationSec - elapsedSec);

  if (match.players.bot && match.isBotMatch && remainingSec > 0) {
    const expectedBotScore = Math.min(90, Math.floor(elapsedSec / 6) * 10);
    if (expectedBotScore > match.players.bot.score) {
      match.players.bot.score = expectedBotScore;
    }
  }

  res.json({
    remainingSec,
    finished: remainingSec <= 0,
    match
  });
});

app.post("/api/grade", async (req, res) => {
  const item = req.body?.item;
  const userAnswer = req.body?.userAnswer;
  if (!item || !item.question) {
    return res.status(400).json({ error: "Thiếu dữ liệu câu hỏi." });
  }
  const aiResult = await gradeWithAI(item, userAnswer);
  if (aiResult) {
    return res.json(aiResult);
  }
  return res.json(fallbackGrade(item, userAnswer));
});

// ==================== GIAO DIỆN XANH TỐI + HIỆU ỨNG NHẤN + SÁNG / TỐI ====================

app.get("/", (req, res) => {
  res.send(`<!DOCTYPE html>
<html lang="vi" data-theme="dark">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>NEXUS QUIZ AI — Đấu Trường Tri Thức Cấp 2</title>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=Be+Vietnam+Pro:wght@400;500;600;700;800;900&display=swap" rel="stylesheet" />
  <style>
    :root {
      --bg-grad: radial-gradient(circle at 12% 14%, #0f4c5c 0%, transparent 45%),
                 radial-gradient(circle at 88% 18%, #0c3559 0%, transparent 46%),
                 linear-gradient(150deg, #040a12 0%, #071424 52%, #051924 100%);
      --card-bg: rgba(10, 24, 42, 0.8);
      --card-solid: #0c1d33;
      --surface-2: rgba(15, 36, 62, 0.88);
      --border: rgba(56, 189, 248, 0.22);
      --border-strong: rgba(45, 212, 191, 0.52);
      --text-main: #f0f9ff;
      --text-muted: #94a3b8;
      --accent: #10b981;
      --accent-2: #06b6d4;
      --accent-glow: rgba(16, 185, 129, 0.36);
      --danger: #f43f5e;
      --shadow: 0 24px 55px rgba(0, 0, 0, 0.58);
      --input-bg: rgba(5, 14, 26, 0.88);
      --ripple-color: rgba(255, 255, 255, 0.35);
    }

    html[data-theme="light"] {
      --bg-grad: radial-gradient(circle at 15% 10%, #ccfbf1 0%, transparent 45%),
                 radial-gradient(circle at 85% 15%, #bae6fd 0%, transparent 45%),
                 linear-gradient(145deg, #f0fdfa 0%, #e0f2fe 52%, #ecfdf5 100%);
      --card-bg: rgba(255, 255, 255, 0.86);
      --card-solid: #ffffff;
      --surface-2: rgba(240, 253, 250, 0.94);
      --border: rgba(13, 148, 136, 0.24);
      --border-strong: rgba(13, 148, 136, 0.52);
      --text-main: #0f172a;
      --text-muted: #475569;
      --accent: #0d9488;
      --accent-2: #0284c7;
      --accent-glow: rgba(13, 148, 136, 0.25);
      --danger: #e11d48;
      --shadow: 0 20px 45px rgba(15, 23, 42, 0.12);
      --input-bg: #ffffff;
      --ripple-color: rgba(13, 148, 136, 0.25);
    }

    * { box-sizing: border-box; }
    body {
      margin: 0;
      min-height: 100vh;
      font-family: "Be Vietnam Pro", system-ui, -apple-system, sans-serif;
      background: var(--bg-grad);
      color: var(--text-main);
      transition: background 0.35s ease, color 0.25s ease;
      overflow-x: hidden;
    }

    .ambient-orb {
      position: fixed;
      border-radius: 50%;
      filter: blur(90px);
      pointer-events: none;
      z-index: 0;
      opacity: 0.42;
      animation: floatOrb 9s ease-in-out infinite alternate;
    }
    .orb-1 { width: 350px; height: 350px; background: #0d9488; top: -90px; left: -70px; }
    .orb-2 { width: 400px; height: 400px; background: #0284c7; bottom: -110px; right: -80px; animation-delay: 2s; }
    @keyframes floatOrb {
      from { transform: translate(0, 0) scale(1); }
      to { transform: translate(22px, -18px) scale(1.08); }
    }

    /* Hiệu ứng nhấn (Press + Shine + Ripple) cho mọi nút */
    .pressable {
      position: relative;
      overflow: hidden;
      transition: transform 0.14s cubic-bezier(0.22, 1, 0.36, 1), box-shadow 0.2s ease, border-color 0.2s ease, background 0.2s ease;
    }
    .pressable::after {
      content: "";
      position: absolute;
      inset: 0;
      background: linear-gradient(120deg, transparent 25%, rgba(255, 255, 255, 0.18) 50%, transparent 75%);
      transform: translateX(-120%);
      transition: transform 0.45s ease;
      pointer-events: none;
    }
    .pressable:hover::after { transform: translateX(120%); }
    .pressable:active { transform: scale(0.95) translateY(1px) !important; }

    .ripple-circle {
      position: absolute;
      border-radius: 50%;
      background: var(--ripple-color);
      transform: scale(0);
      animation: rippleAnim 0.55s ease-out forwards;
      pointer-events: none;
    }
    @keyframes rippleAnim {
      to { transform: scale(3.6); opacity: 0; }
    }

    @keyframes fadeSlideUp {
      from { opacity: 0; transform: translateY(12px); }
      to { opacity: 1; transform: translateY(0); }
    }
    .anim-enter { animation: fadeSlideUp 0.28s cubic-bezier(0.16, 1, 0.3, 1); }

    /* Thanh trên cùng */
    .top-bar {
      position: relative;
      z-index: 25;
      max-width: 1120px;
      margin: 0 auto;
      padding: 18px 20px 0;
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 12px;
      flex-wrap: wrap;
    }
    .brand-chip {
      display: inline-flex;
      align-items: center;
      gap: 10px;
      padding: 8px 15px;
      border-radius: 999px;
      background: var(--card-bg);
      border: 1px solid var(--border);
      backdrop-filter: blur(14px);
      font-weight: 800;
      font-size: 13px;
    }
    .brand-dot {
      width: 10px;
      height: 10px;
      border-radius: 50%;
      background: linear-gradient(135deg, var(--accent), var(--accent-2));
      box-shadow: 0 0 12px var(--accent);
    }
    .top-tools { display: flex; align-items: center; gap: 10px; }
    .tool-pill {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 8px 14px;
      border-radius: 999px;
      border: 1px solid var(--border);
      background: var(--card-bg);
      color: var(--text-main);
      backdrop-filter: blur(14px);
      font-family: inherit;
      font-weight: 700;
      font-size: 13px;
      cursor: pointer;
    }
    .tool-pill:hover { border-color: var(--border-strong); transform: translateY(-1px); }

    /* Nút nổi bên trái (ẩn khi đang làm bài) */
    .side-controls {
      position: fixed;
      left: 22px;
      top: 50%;
      transform: translateY(-50%);
      display: flex;
      flex-direction: column;
      gap: 14px;
      z-index: 30;
    }
    @media (max-width: 820px) {
      .side-controls {
        position: static;
        transform: none;
        flex-direction: row;
        justify-content: center;
        margin: 14px auto 0;
      }
    }
    .icon-btn-wrap { position: relative; display: inline-flex; align-items: center; }
    .float-btn {
      width: 56px;
      height: 56px;
      border-radius: 16px;
      border: 1px solid var(--border-strong);
      background: var(--card-bg);
      backdrop-filter: blur(16px);
      color: var(--text-main);
      box-shadow: var(--shadow);
      cursor: pointer;
      display: grid;
      place-items: center;
      font-size: 24px;
    }
    .float-btn:hover {
      transform: translateY(-3px) scale(1.04);
      border-color: var(--accent);
      box-shadow: 0 10px 25px var(--accent-glow);
    }
    .float-btn.vs-btn {
      background: linear-gradient(135deg, #f43f5e, #e11d48);
      color: #fff;
      border: none;
      font-weight: 900;
      font-size: 18px;
    }
    .tooltip-text {
      visibility: hidden;
      opacity: 0;
      position: absolute;
      left: 68px;
      white-space: nowrap;
      background: var(--card-solid);
      color: var(--text-main);
      border: 1px solid var(--border-strong);
      padding: 6px 12px;
      border-radius: 10px;
      font-size: 12px;
      font-weight: 700;
      box-shadow: var(--shadow);
      transition: opacity 0.15s ease;
      pointer-events: none;
    }
    @media (max-width: 820px) { .tooltip-text { display: none; } }
    .icon-btn-wrap:hover .tooltip-text { visibility: visible; opacity: 1; }

    /* Màn hình chính */
    .home-wrap {
      position: relative;
      z-index: 10;
      max-width: 900px;
      margin: 22px auto 44px;
      padding: 0 18px;
    }
    .hero-card {
      background: var(--card-bg);
      border: 1px solid var(--border);
      border-radius: 28px;
      padding: 34px 26px;
      backdrop-filter: blur(20px);
      box-shadow: var(--shadow);
      text-align: center;
    }
    .hero-badge {
      display: inline-block;
      padding: 6px 14px;
      border-radius: 999px;
      background: rgba(16, 185, 129, 0.15);
      border: 1px solid rgba(16, 185, 129, 0.4);
      color: var(--accent);
      font-size: 12px;
      font-weight: 800;
      letter-spacing: 0.5px;
      margin-bottom: 12px;
    }
    .hero-title {
      margin: 0;
      font-size: clamp(32px, 5.8vw, 54px);
      font-weight: 900;
      letter-spacing: -1px;
      background: linear-gradient(135deg, #34d399 0%, #38bdf8 55%, #818cf8 100%);
      -webkit-background-clip: text;
      -webkit-text-fill-color: transparent;
    }
    html[data-theme="light"] .hero-title {
      background: linear-gradient(135deg, #0d9488 0%, #0284c7 65%, #4f46e5 100%);
      -webkit-background-clip: text;
      -webkit-text-fill-color: transparent;
    }
    .hero-sub {
      margin: 10px auto 20px;
      max-width: 560px;
      color: var(--text-muted);
      font-size: 14.5px;
      line-height: 1.55;
    }

    .profile-strip {
      max-width: 560px;
      margin: 0 auto 22px;
      background: var(--surface-2);
      border: 1px solid var(--border);
      border-radius: 18px;
      padding: 14px 18px;
      text-align: left;
    }
    .name-input-row {
      display: flex;
      align-items: center;
      gap: 10px;
      margin-bottom: 12px;
    }
    .name-input-row label {
      font-size: 13px;
      font-weight: 700;
      color: var(--text-muted);
      white-space: nowrap;
    }
    .name-input-row input {
      flex: 1;
      padding: 10px 14px;
      border-radius: 12px;
      border: 1px solid var(--border);
      background: var(--input-bg);
      color: var(--text-main);
      font-family: inherit;
      font-size: 15px;
      font-weight: 700;
      outline: none;
    }
    .name-input-row input:focus { border-color: var(--accent); }

    .xp-meta {
      display: flex;
      justify-content: space-between;
      font-size: 12px;
      font-weight: 700;
      color: var(--text-muted);
      margin-bottom: 6px;
    }
    .xp-track {
      width: 100%;
      height: 8px;
      border-radius: 999px;
      background: rgba(148, 163, 184, 0.2);
      overflow: hidden;
    }
    .xp-fill {
      height: 100%;
      width: 15%;
      border-radius: 999px;
      background: linear-gradient(90deg, var(--accent), var(--accent-2));
      transition: width 0.35s ease;
    }

    .start-cta {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 10px;
      min-width: 250px;
      padding: 16px 36px;
      border-radius: 18px;
      border: none;
      background: linear-gradient(135deg, #10b981 0%, #06b6d4 100%);
      color: #03151e;
      font-family: inherit;
      font-size: 19px;
      font-weight: 900;
      cursor: pointer;
      box-shadow: 0 12px 30px var(--accent-glow);
    }
    .start-cta:hover {
      transform: translateY(-2px);
      box-shadow: 0 16px 36px rgba(6, 182, 212, 0.45);
    }

    .mode-grid {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 13px;
      margin-top: 22px;
      text-align: left;
    }
    @media (max-width: 700px) { .mode-grid { grid-template-columns: 1fr; } }
    .mode-card-btn {
      padding: 15px;
      border-radius: 18px;
      border: 1px solid var(--border);
      background: var(--surface-2);
      color: var(--text-main);
      font-family: inherit;
      cursor: pointer;
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .mode-card-btn:hover {
      border-color: var(--accent);
      transform: translateY(-3px);
      box-shadow: 0 10px 24px rgba(0, 0, 0, 0.25);
    }
    .mode-card-top {
      display: flex;
      align-items: center;
      justify-content: space-between;
      font-weight: 800;
      font-size: 14.5px;
    }
    .mode-card-desc {
      font-size: 12px;
      color: var(--text-muted);
      line-height: 1.4;
    }

    /* Luyện nhanh theo môn */
    .subject-strip {
      margin-top: 18px;
      padding-top: 16px;
      border-top: 1px solid var(--border);
      text-align: left;
    }
    .subject-title {
      font-size: 12.5px;
      font-weight: 800;
      color: var(--text-muted);
      margin-bottom: 10px;
      text-transform: uppercase;
      letter-spacing: 0.4px;
    }
    .subject-chips {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
    }
    .sub-chip-btn {
      padding: 7px 13px;
      border-radius: 999px;
      border: 1px solid var(--border);
      background: var(--surface-2);
      color: var(--text-main);
      font-family: inherit;
      font-size: 12.5px;
      font-weight: 700;
      cursor: pointer;
    }
    .sub-chip-btn:hover {
      border-color: var(--accent-2);
      color: var(--accent-2);
      transform: translateY(-1px);
    }

    /* Card màn hình chơi & 20 vòng */
    .panel-card {
      position: relative;
      z-index: 15;
      max-width: 880px;
      margin: 22px auto 44px;
      padding: 26px;
      border-radius: 26px;
      background: var(--card-bg);
      border: 1px solid var(--border);
      backdrop-filter: blur(20px);
      box-shadow: var(--shadow);
    }
    .hidden { display: none !important; }

    .rounds-grid {
      display: grid;
      grid-template-columns: repeat(5, 1fr);
      gap: 12px;
      margin-top: 18px;
    }
    @media (max-width: 580px) { .rounds-grid { grid-template-columns: repeat(4, 1fr); } }
    .round-btn {
      padding: 14px 8px;
      border-radius: 14px;
      border: 1px solid var(--border);
      font-family: inherit;
      font-weight: 800;
      font-size: 14px;
      cursor: pointer;
    }
    .round-btn.silver {
      background: rgba(148, 163, 184, 0.14);
      color: var(--text-muted);
      cursor: not-allowed;
      opacity: 0.65;
    }
    .round-btn.yellow {
      background: linear-gradient(135deg, #f59e0b, #fbbf24);
      color: #1c1917;
      border: none;
      box-shadow: 0 6px 18px rgba(245, 158, 11, 0.35);
    }
    .round-btn.green {
      background: linear-gradient(135deg, #10b981, #059669);
      color: #ffffff;
      border: none;
      box-shadow: 0 6px 18px rgba(16, 185, 129, 0.3);
    }

    .session-header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 10px;
      flex-wrap: wrap;
      padding-bottom: 14px;
      border-bottom: 1px solid var(--border);
    }
    .badge-pill {
      padding: 6px 12px;
      border-radius: 10px;
      font-size: 13px;
      font-weight: 800;
      background: var(--surface-2);
      border: 1px solid var(--border);
    }
    .badge-pill.timer {
      background: rgba(244, 63, 94, 0.18);
      border-color: rgba(244, 63, 94, 0.45);
      color: #fb7185;
    }
    .badge-pill.streak {
      background: rgba(245, 158, 11, 0.18);
      border-color: rgba(245, 158, 11, 0.45);
      color: #fbbf24;
    }

    .q-progress-bar {
      width: 100%;
      height: 6px;
      border-radius: 999px;
      background: rgba(148, 163, 184, 0.18);
      margin: 14px 0 8px;
      overflow: hidden;
    }
    .q-progress-fill {
      height: 100%;
      width: 0%;
      background: linear-gradient(90deg, var(--accent), var(--accent-2));
      transition: width 0.25s ease;
    }

    .q-box {
      margin: 12px 0 16px;
      padding: 18px;
      border-radius: 18px;
      background: var(--surface-2);
      border: 1px solid var(--border-strong);
      font-size: 18px;
      font-weight: 700;
      line-height: 1.55;
      box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.06);
    }

    .ai-hint-box {
      margin-bottom: 14px;
      padding: 12px 15px;
      border-radius: 14px;
      background: rgba(6, 182, 212, 0.12);
      border: 1px solid rgba(6, 182, 212, 0.45);
      font-size: 13.5px;
      line-height: 1.5;
    }

    textarea.ans-box {
      width: 100%;
      padding: 14px 16px;
      border-radius: 16px;
      border: 1px solid var(--border-strong);
      background: var(--input-bg);
      color: var(--text-main);
      font-family: inherit;
      font-size: 15px;
      font-weight: 600;
      outline: none;
      resize: vertical;
    }
    textarea.ans-box:focus {
      border-color: var(--accent);
      box-shadow: 0 0 0 3px var(--accent-glow);
    }

    .btn-row {
      display: flex;
      gap: 10px;
      flex-wrap: wrap;
      margin-top: 12px;
    }
    .act-btn {
      padding: 11px 19px;
      border-radius: 12px;
      border: 1px solid var(--border);
      background: linear-gradient(135deg, var(--accent), var(--accent-2));
      color: #04131c;
      font-family: inherit;
      font-weight: 800;
      font-size: 14px;
      cursor: pointer;
    }
    .act-btn:hover { transform: translateY(-1px); }
    .act-btn:disabled { opacity: 0.45; cursor: not-allowed; transform: none; }
    .act-btn.secondary {
      background: var(--surface-2);
      color: var(--text-main);
    }
    .act-btn.ai-btn {
      background: rgba(6, 182, 212, 0.16);
      border-color: rgba(6, 182, 212, 0.5);
      color: var(--accent-2);
    }
    .act-btn.exit-round {
      background: rgba(244, 63, 94, 0.16);
      border-color: rgba(244, 63, 94, 0.5);
      color: #fb7185;
    }
    html[data-theme="light"] .act-btn.exit-round { color: #be123c; }

    .fb-box {
      margin-top: 16px;
      padding: 16px;
      border-radius: 16px;
      border: 1px solid var(--border);
      background: var(--surface-2);
    }
    .fb-box.ok {
      border-color: rgba(16, 185, 129, 0.55);
      background: rgba(16, 185, 129, 0.12);
    }
    .fb-box.bad {
      border-color: rgba(244, 63, 94, 0.55);
      background: rgba(244, 63, 94, 0.12);
    }

    /* Slide Bảng xếp hạng */
    .modal-backdrop {
      position: fixed;
      inset: 0;
      background: rgba(2, 6, 23, 0.72);
      backdrop-filter: blur(6px);
      z-index: 60;
      display: flex;
      justify-content: flex-end;
    }
    .slide-panel {
      width: 100%;
      max-width: 460px;
      height: 100vh;
      background: var(--card-solid);
      border-left: 1px solid var(--border-strong);
      padding: 24px;
      box-shadow: -16px 0 45px rgba(0, 0, 0, 0.55);
      overflow-y: auto;
      animation: slideIn 0.24s cubic-bezier(0.16, 1, 0.3, 1);
    }
    @keyframes slideIn {
      from { transform: translateX(100%); }
      to { transform: translateX(0); }
    }
    .lb-tabs {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 10px;
      margin: 16px 0;
    }
    .lb-tab-btn {
      padding: 11px 10px;
      border-radius: 12px;
      border: 1px solid var(--border);
      background: var(--surface-2);
      color: var(--text-main);
      font-family: inherit;
      font-weight: 800;
      font-size: 13px;
      cursor: pointer;
    }
    .lb-tab-btn.active {
      background: linear-gradient(135deg, var(--accent), var(--accent-2));
      color: #03151e;
      border-color: transparent;
    }
    .lb-row {
      display: flex;
      justify-content: space-between;
      align-items: center;
      padding: 11px 14px;
      border-radius: 14px;
      background: var(--surface-2);
      border: 1px solid var(--border);
      margin-bottom: 9px;
      font-weight: 700;
      font-size: 14px;
    }
  </style>
</head>
<body>
  <div class="ambient-orb orb-1"></div>
  <div class="ambient-orb orb-2"></div>

  <!-- Thanh công cụ trên cùng -->
  <div class="top-bar">
    <div class="brand-chip">
      <span class="brand-dot"></span>
      <span>NEXUS QUIZ AI • THCS</span>
    </div>
    <div class="top-tools">
      <button id="soundToggleBtn" type="button" class="tool-pill pressable" onclick="toggleSound()">🔊 Âm thanh: Bật</button>
      <button id="themeToggleBtn" type="button" class="tool-pill pressable" onclick="toggleTheme()">🌙 Giao diện: Tối</button>
    </div>
  </div>

  <!-- Nút nổi ngoài: Ẩn hoàn toàn khi đang làm bài -->
  <div id="sideControls" class="side-controls">
    <div class="icon-btn-wrap">
      <button type="button" class="float-btn pressable" onclick="openLeaderboard()" aria-label="Bảng xếp hạng">🏆</button>
      <span class="tooltip-text">bảng xếp hạng</span>
    </div>
    <div class="icon-btn-wrap">
      <button type="button" class="float-btn vs-btn pressable" onclick="startSoloMatch()" aria-label="Ghép trận ngẫu nhiên">VS</button>
      <span class="tooltip-text">ghép trận ngẫu nhiên</span>
    </div>
  </div>

  <!-- Màn hình chính -->
  <div id="homeScreen" class="home-wrap anim-enter">
    <div class="hero-card">
      <span class="hero-badge">AI Gia Sư • 1000+ Câu Hỏi • Đấu Trực Tuyến</span>
      <h1 class="hero-title">ĐẤU TRƯỜNG TRI THỨC</h1>
      <p class="hero-sub">
        Chinh phục 20 vòng từ Dễ đến Khó, thi 100 câu trong 15 phút, test tư duy logic, đấu Solo 1v1 và nhận gợi ý trực tiếp từ Gia Sư AI.
      </p>

      <div class="profile-strip">
        <div class="name-input-row">
          <label for="playerName">Tên thí sinh:</label>
          <input id="playerName" type="text" maxlength="24" placeholder="Nhập tên hiển thị..." />
        </div>
        <div class="xp-meta">
          <span id="levelLabel">Cấp 1 • Tân Binh</span>
          <span id="progressSummary">Đã mở: 0/20 vòng • 0 XP</span>
        </div>
        <div class="xp-track">
          <div id="xpFill" class="xp-fill"></div>
        </div>
      </div>

      <button type="button" class="start-cta pressable" onclick="openCampaignLobby()">
        <span>▶</span>
        <span>Start — Vào 20 Vòng</span>
      </button>

      <div class="mode-grid">
        <button type="button" class="mode-card-btn pressable" onclick="startExam100()">
          <div class="mode-card-top">
            <span>📝 Thi 100 Câu</span>
            <span style="color:var(--accent);font-size:12px;">15:00</span>
          </div>
          <div class="mode-card-desc">100 câu ngẫu nhiên mức vừa phải, đếm ngược 15 phút liên tục.</div>
        </button>

        <button type="button" class="mode-card-btn pressable" onclick="startLogicTest()">
          <div class="mode-card-top">
            <span>🧠 test tư duy</span>
            <span style="color:var(--accent-2);font-size:12px;">IQ & Logic</span>
          </div>
          <div class="mode-card-desc">Quy luật dãy số, suy luận toán học và ghi bảng xếp hạng tư duy.</div>
        </button>

        <button type="button" class="mode-card-btn pressable" onclick="startSoloMatch()">
          <div class="mode-card-top">
            <span>⚔️ Solo 1v1</span>
            <span style="color:var(--danger);font-size:12px;">01:30</span>
          </div>
          <div class="mode-card-desc">Ghép trận ngẫu nhiên 1 phút 30 giây, đua điểm trực tiếp.</div>
        </button>
      </div>

      <div class="subject-strip">
        <div class="subject-title">Luyện nhanh theo từng môn (15 câu)</div>
        <div class="subject-chips">
          <button type="button" class="sub-chip-btn pressable" onclick="startSubjectPractice('Toán')">📐 Toán</button>
          <button type="button" class="sub-chip-btn pressable" onclick="startSubjectPractice('Ngữ văn')">📖 Ngữ văn</button>
          <button type="button" class="sub-chip-btn pressable" onclick="startSubjectPractice('Tiếng Anh')">🌐 Tiếng Anh</button>
          <button type="button" class="sub-chip-btn pressable" onclick="startSubjectPractice('KHTN')">🔬 KHTN</button>
          <button type="button" class="sub-chip-btn pressable" onclick="startSubjectPractice('Lịch sử')">🏛️ Lịch sử</button>
          <button type="button" class="sub-chip-btn pressable" onclick="startSubjectPractice('Địa lý')">🗺️ Địa lý</button>
          <button type="button" class="sub-chip-btn pressable" onclick="startSubjectPractice('GDCD')">⚖️ GDCD</button>
          <button type="button" class="sub-chip-btn pressable" onclick="startSubjectPractice('Tin học')">💻 Tin học</button>
          <button type="button" class="sub-chip-btn pressable" onclick="startSubjectPractice('Công nghệ')">⚡ Công nghệ</button>
        </div>
      </div>

      <div id="homeMsg" style="margin-top:14px;font-weight:700;color:var(--accent);"></div>
    </div>
  </div>

  <!-- Danh sách 20 vòng chơi đơn -->
  <div id="campaignLobby" class="panel-card hidden anim-enter">
    <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;">
      <div>
        <h2 style="margin:0;font-size:21px;">Chơi Đơn — Lộ Trình 20 Vòng</h2>
        <p style="margin:6px 0 0;font-size:13.5px;color:var(--text-muted);">
          <b>Bạc:</b> Chưa mở &nbsp;•&nbsp; <b>Vàng:</b> Vòng đang làm &nbsp;•&nbsp; <b>Xanh:</b> Đã hoàn thành
        </p>
      </div>
      <button type="button" class="act-btn secondary pressable" onclick="backToHome()">← Trang chủ</button>
    </div>
    <div id="roundsGrid" class="rounds-grid"></div>
  </div>

  <!-- Màn hình làm bài (Khóa nút ngoài, chỉ giữ duy nhất nút Thoát) -->
  <div id="playScreen" class="panel-card hidden anim-enter">
    <div class="session-header">
      <b id="modeHeader" style="font-size:15px;">Đang làm bài...</b>
      <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
        <span id="streakBadge" class="badge-pill streak hidden">🔥 Chuỗi: 0</span>
        <span id="timerBadge" class="badge-pill timer hidden">01:30</span>
        <span id="scoreHeader" class="badge-pill">Điểm: 0</span>
        <button id="exitSessionBtn" type="button" class="act-btn exit-round pressable" onclick="exitCurrentSession()">Thoát vòng</button>
      </div>
    </div>

    <div id="vsScoreBar" class="hidden" style="margin-top:12px;padding:10px 14px;border-radius:12px;background:var(--surface-2);border:1px solid var(--border-strong);font-weight:800;font-size:14px;"></div>

    <div class="q-progress-bar">
      <div id="qProgressFill" class="q-progress-fill"></div>
    </div>
    <div id="qProgress" style="font-size:13px;font-weight:700;color:var(--text-muted);"></div>

    <div id="qContent" class="q-box"></div>

    <div id="aiHintBox" class="ai-hint-box hidden"></div>

    <textarea id="ansInput" class="ans-box" rows="3" placeholder="Nhập câu trả lời của bạn (nhấn Enter để nộp nhanh)..."></textarea>
    <div class="btn-row">
      <button id="submitBtn" type="button" class="act-btn pressable" onclick="submitAnswer()">Nộp bài</button>
      <button id="aiHintBtn" type="button" class="act-btn ai-btn pressable" onclick="requestAIHint()">🤖 Hỏi Gia Sư AI</button>
      <button id="skipBtn" type="button" class="act-btn secondary pressable" onclick="skipQuestion()">Bỏ qua câu</button>
      <button id="nextBtn" type="button" class="act-btn hidden pressable" onclick="nextStep()">Câu tiếp theo →</button>
    </div>
    <div id="playErr" style="color:var(--danger);font-weight:700;margin-top:10px;font-size:14px;"></div>

    <div id="feedbackCard" class="fb-box hidden anim-enter">
      <div id="fbBadge" style="font-weight:900;margin-bottom:6px;font-size:15px;"></div>
      <div id="fbText" style="line-height:1.5;font-size:14.5px;"></div>
      <div style="margin-top:8px;font-size:14px;"><b>Đáp án chuẩn:</b> <span id="fbCorr"></span></div>
    </div>
  </div>

  <!-- Slide Bảng xếp hạng với 2 nút -->
  <div id="lbModal" class="modal-backdrop hidden" onclick="handleBackdropClick(event)">
    <div class="slide-panel" onclick="event.stopPropagation()">
      <div style="display:flex;justify-content:space-between;align-items:center;">
        <h3 style="margin:0;font-size:20px;">🏆 Bảng Xếp Hạng</h3>
        <button type="button" class="act-btn secondary pressable" onclick="closeLeaderboard()">Đóng</button>
      </div>

      <div class="lb-tabs">
        <button id="tabSoloBtn" type="button" class="lb-tab-btn pressable active" onclick="switchLbTab('solo')">solo cao nhất</button>
        <button id="tabLogicBtn" type="button" class="lb-tab-btn pressable" onclick="switchLbTab('logic')">điểm test tư duy cao nhất</button>
      </div>

      <div id="lbContainer">Đang tải...</div>
    </div>
  </div>

  <script>
    const COMPLETED_KEY = "clbai_completed_rounds_v1";
    const NAME_KEY = "clbai_player_name_v1";
    const XP_KEY = "clbai_player_xp_v1";
    const THEME_KEY = "clbai_theme_v1";
    const SOUND_KEY = "clbai_sound_v1";

    let playerName = localStorage.getItem(NAME_KEY) || "Người chơi";
    document.getElementById("playerName").value = playerName;

    let completedRounds = new Set(JSON.parse(localStorage.getItem(COMPLETED_KEY) || "[]"));
    let totalXP = Number(localStorage.getItem(XP_KEY) || "0");
    let soundEnabled = localStorage.getItem(SOUND_KEY) !== "off";
    let currentTheme = localStorage.getItem(THEME_KEY) || "dark";

    let isInSession = false;
    let mode = "campaign"; // "campaign" | "solo" | "exam" | "logic" | "subject"
    let currentRound = 1;
    let questions = [];
    let qIdx = 0;
    let score = 0;
    let streak = 0;
    let correctCount = 0;
    let wrongCount = 0;
    let answeredCurrent = false;
    let submitting = false;

    let matchId = null;
    let playerId = null;
    let remainingSec = 90;
    let countdownTimer = null;
    let soloPollTimer = null;

    let lbData = { solo: [], logic: [] };
    let activeLbTab = "solo";

    // ==================== RIPPLE CLICK EFFECT ====================
    document.addEventListener("pointerdown", (e) => {
      const target = e.target.closest(".pressable");
      if (!target || target.disabled) return;
      const rect = target.getBoundingClientRect();
      const size = Math.max(rect.width, rect.height);
      const circle = document.createElement("span");
      circle.className = "ripple-circle";
      circle.style.width = size + "px";
      circle.style.height = size + "px";
      circle.style.left = (e.clientX - rect.left - size / 2) + "px";
      circle.style.top = (e.clientY - rect.top - size / 2) + "px";
      target.appendChild(circle);
      setTimeout(() => circle.remove(), 560);
    });

    // ==================== THEME & SOUND ====================
    function applyTheme(theme) {
      currentTheme = theme === "light" ? "light" : "dark";
      document.documentElement.setAttribute("data-theme", currentTheme);
      localStorage.setItem(THEME_KEY, currentTheme);
      document.getElementById("themeToggleBtn").textContent =
        currentTheme === "dark" ? "🌙 Giao diện: Tối" : "☀️ Giao diện: Sáng";
    }

    function toggleTheme() {
      playTone(520, 0.06, "sine");
      applyTheme(currentTheme === "dark" ? "light" : "dark");
    }

    function applySoundState() {
      document.getElementById("soundToggleBtn").textContent =
        soundEnabled ? "🔊 Âm thanh: Bật" : "🔇 Âm thanh: Tắt";
    }

    function toggleSound() {
      soundEnabled = !soundEnabled;
      localStorage.setItem(SOUND_KEY, soundEnabled ? "on" : "off");
      applySoundState();
      if (soundEnabled) playTone(660, 0.08, "triangle");
    }

    let audioCtx = null;
    function playTone(freq, duration, type) {
      if (!soundEnabled) return;
      try {
        if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
        const osc = audioCtx.createOscillator();
        const gain = audioCtx.createGain();
        osc.type = type || "sine";
        osc.frequency.value = freq;
        gain.gain.setValueAtTime(0.08, audioCtx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + duration);
        osc.connect(gain);
        gain.connect(audioCtx.destination);
        osc.start();
        osc.stop(audioCtx.currentTime + duration);
      } catch (_) {}
    }

    function playCorrectFx(combo) {
      const base = 520 + Math.min(combo, 8) * 45;
      playTone(base, 0.1, "triangle");
      setTimeout(() => playTone(base * 1.25, 0.14, "triangle"), 70);
    }

    function playWrongFx() {
      playTone(210, 0.18, "sawtooth");
    }

    applyTheme(currentTheme);
    applySoundState();

    // ==================== PROFILE & XP ====================
    function updateProfileUI() {
      const level = Math.floor(totalXP / 100) + 1;
      const pct = totalXP % 100;
      const titles = ["Tân Binh", "Học Giả", "Tinh Anh", "Cao Thủ", "Kiện Tướng", "Huyền Thoại"];
      const rankTitle = titles[Math.min(titles.length - 1, Math.floor((level - 1) / 2))];
      document.getElementById("levelLabel").textContent = "Cấp " + level + " • " + rankTitle;
      document.getElementById("progressSummary").textContent =
        "Đã mở: " + completedRounds.size + "/20 vòng • " + totalXP + " XP";
      document.getElementById("xpFill").style.width = Math.max(8, pct) + "%";
    }
    updateProfileUI();

    function addXP(pts) {
      if (pts <= 0) return;
      totalXP += pts;
      localStorage.setItem(XP_KEY, String(totalXP));
      updateProfileUI();
    }

    // ==================== ĐIỀU HƯỚNG & KHÓA PHIÊN ====================
    function syncOutsideControlsVisibility() {
      const sideEl = document.getElementById("sideControls");
      if (isInSession) sideEl.classList.add("hidden");
      else sideEl.classList.remove("hidden");
    }

    function getPlayerName() {
      const val = document.getElementById("playerName").value.trim() || "Người chơi";
      playerName = val;
      localStorage.setItem(NAME_KEY, val);
      return val;
    }

    function hideAllScreens() {
      document.getElementById("homeScreen").classList.add("hidden");
      document.getElementById("campaignLobby").classList.add("hidden");
      document.getElementById("playScreen").classList.add("hidden");
    }

    function clearAllTimers() {
      if (countdownTimer) clearInterval(countdownTimer);
      if (soloPollTimer) clearInterval(soloPollTimer);
      countdownTimer = null;
      soloPollTimer = null;
    }

    function backToHome() {
      if (isInSession) return;
      clearAllTimers();
      hideAllScreens();
      syncOutsideControlsVisibility();
      updateProfileUI();
      document.getElementById("homeScreen").classList.remove("hidden");
    }

    function exitCurrentSession() {
      if (!isInSession) return;
      const leavingMode = mode;
      isInSession = false;
      streak = 0;
      clearAllTimers();
      matchId = null;
      playerId = null;
      answeredCurrent = false;
      submitting = false;
      hideAllScreens();
      syncOutsideControlsVisibility();

      if (leavingMode === "campaign") {
        renderRoundsGrid();
        document.getElementById("campaignLobby").classList.remove("hidden");
      } else {
        updateProfileUI();
        document.getElementById("homeScreen").classList.remove("hidden");
      }
    }

    function getHighestUnlockedRound() {
      let highest = 1;
      for (let r = 1; r <= 20; r++) {
        if (completedRounds.has(r)) highest = Math.min(20, r + 1);
        else break;
      }
      return highest;
    }

    function renderRoundsGrid() {
      const grid = document.getElementById("roundsGrid");
      const activeRound = getHighestUnlockedRound();
      grid.innerHTML = "";

      for (let r = 1; r <= 20; r++) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "round-btn pressable";
        btn.textContent = "Vòng " + r;

        if (completedRounds.has(r)) {
          btn.classList.add("green");
          btn.onclick = () => startCampaignRound(r);
        } else if (r === activeRound) {
          btn.classList.add("yellow");
          btn.onclick = () => startCampaignRound(r);
        } else {
          btn.classList.add("silver");
          btn.disabled = true;
        }
        grid.appendChild(btn);
      }
    }

    function openCampaignLobby() {
      if (isInSession) return;
      playTone(580, 0.07, "sine");
      getPlayerName();
      clearAllTimers();
      hideAllScreens();
      syncOutsideControlsVisibility();
      renderRoundsGrid();
      document.getElementById("campaignLobby").classList.remove("hidden");
    }

    function resetSessionStats() {
      qIdx = 0;
      score = 0;
      streak = 0;
      correctCount = 0;
      wrongCount = 0;
    }

    async function startCampaignRound(r) {
      if (isInSession) return;
      mode = "campaign";
      currentRound = r;
      resetSessionStats();
      isInSession = true;

      const res = await fetch("/api/campaign/" + r);
      const data = await res.json();
      questions = data.questions || [];

      hideAllScreens();
      syncOutsideControlsVisibility();
      document.getElementById("playScreen").classList.remove("hidden");
      document.getElementById("timerBadge").classList.add("hidden");
      document.getElementById("vsScoreBar").classList.add("hidden");
      document.getElementById("exitSessionBtn").textContent = "Thoát vòng";
      document.getElementById("modeHeader").textContent = "Chơi đơn • Vòng " + r + "/20 (" + getPlayerName() + ")";
      renderQuestion();
    }

    async function startSubjectPractice(subjectName) {
      if (isInSession) return;
      getPlayerName();
      clearAllTimers();
      mode = "subject";
      resetSessionStats();
      isInSession = true;

      const res = await fetch("/api/subject/" + encodeURIComponent(subjectName));
      const data = await res.json();
      questions = data.questions || [];

      hideAllScreens();
      syncOutsideControlsVisibility();
      document.getElementById("playScreen").classList.remove("hidden");
      document.getElementById("timerBadge").classList.add("hidden");
      document.getElementById("vsScoreBar").classList.add("hidden");
      document.getElementById("exitSessionBtn").textContent = "Thoát luyện";
      document.getElementById("modeHeader").textContent = "Luyện môn: " + subjectName + " • " + getPlayerName();
      renderQuestion();
    }

    async function startExam100() {
      if (isInSession) return;
      getPlayerName();
      clearAllTimers();
      mode = "exam";
      resetSessionStats();
      isInSession = true;

      const res = await fetch("/api/exam/100");
      const data = await res.json();
      questions = data.questions || [];
      remainingSec = data.durationSec || 900;

      hideAllScreens();
      syncOutsideControlsVisibility();
      document.getElementById("playScreen").classList.remove("hidden");
      document.getElementById("timerBadge").classList.remove("hidden");
      document.getElementById("vsScoreBar").classList.add("hidden");
      document.getElementById("exitSessionBtn").textContent = "Thoát thi";
      document.getElementById("modeHeader").textContent = "Thi 100 câu (15 phút) • " + getPlayerName();
      updateTimerText();
      renderQuestion();

      countdownTimer = setInterval(() => {
        remainingSec--;
        updateTimerText();
        if (remainingSec <= 0) finishExamSession();
      }, 1000);
    }

    async function startLogicTest() {
      if (isInSession) return;
      getPlayerName();
      clearAllTimers();
      mode = "logic";
      resetSessionStats();
      isInSession = true;

      const res = await fetch("/api/logic/questions");
      const data = await res.json();
      questions = data.questions || [];

      hideAllScreens();
      syncOutsideControlsVisibility();
      document.getElementById("playScreen").classList.remove("hidden");
      document.getElementById("timerBadge").classList.add("hidden");
      document.getElementById("vsScoreBar").classList.add("hidden");
      document.getElementById("exitSessionBtn").textContent = "Thoát test";
      document.getElementById("modeHeader").textContent = "test tư duy • " + getPlayerName();
      renderQuestion();
    }

    async function startSoloMatch() {
      if (isInSession) return;
      const name = getPlayerName();
      clearAllTimers();
      document.getElementById("homeMsg").textContent = "Đang tìm đối thủ ngẫu nhiên (01:30)...";

      const res = await fetch("/api/solo/matchmake", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name })
      });
      const data = await res.json();
      document.getElementById("homeMsg").textContent = "";

      if (!res.ok) {
        document.getElementById("homeMsg").textContent = data.error || "Không thể ghép trận.";
        return;
      }

      mode = "solo";
      isInSession = true;
      matchId = data.matchId;
      playerId = data.playerId;
      questions = data.match.questions || [];
      resetSessionStats();
      remainingSec = data.match.durationSec || 90;

      hideAllScreens();
      syncOutsideControlsVisibility();
      document.getElementById("playScreen").classList.remove("hidden");
      document.getElementById("timerBadge").classList.remove("hidden");
      document.getElementById("vsScoreBar").classList.remove("hidden");
      document.getElementById("exitSessionBtn").textContent = "Thoát trận";
      document.getElementById("modeHeader").textContent = "SOLO 1v1 • 1 phút 30 giây";
      updateSoloScoreboard(data.match);
      updateTimerText();
      renderQuestion();

      countdownTimer = setInterval(() => {
        remainingSec--;
        updateTimerText();
        if (remainingSec <= 0) finishSoloMatch();
      }, 1000);

      soloPollTimer = setInterval(async () => {
        if (!isInSession || !matchId) return;
        const stRes = await fetch("/api/solo/status/" + matchId);
        if (stRes.ok) {
          const stData = await stRes.json();
          updateSoloScoreboard(stData.match);
          if (stData.finished) finishSoloMatch(stData.match);
        }
      }, 2500);
    }

    function updateTimerText() {
      const safe = Math.max(0, remainingSec);
      const mm = String(Math.floor(safe / 60)).padStart(2, "0");
      const ss = String(safe % 60).padStart(2, "0");
      document.getElementById("timerBadge").textContent = "⏱ " + mm + ":" + ss;
    }

    function updateSoloScoreboard(match) {
      if (!match || !match.players) return;
      const entries = Object.entries(match.players);
      const parts = entries.map(([pid, p]) =>
        pid === playerId ? "Bạn (" + p.name + "): " + p.score + "đ" : p.name + ": " + p.score + "đ"
      );
      document.getElementById("vsScoreBar").textContent = "⚔️ Tỉ số trực tiếp: " + parts.join("   |   ");
    }

    function updateStreakUI() {
      const stEl = document.getElementById("streakBadge");
      if (streak >= 2) {
        stEl.classList.remove("hidden");
        stEl.textContent = "🔥 Chuỗi: " + streak;
      } else {
        stEl.classList.add("hidden");
      }
    }

    function renderQuestion() {
      answeredCurrent = false;
      submitting = false;
      const item = questions[qIdx];
      if (!item) return;

      const pct = Math.round(((qIdx + 1) / questions.length) * 100);
      document.getElementById("qProgressFill").style.width = pct + "%";
      document.getElementById("playErr").textContent = "";
      document.getElementById("qProgress").textContent = "Câu " + (qIdx + 1) + " / " + questions.length;
      document.getElementById("scoreHeader").textContent = "Điểm: " + score;
      document.getElementById("qContent").textContent = item.question;
      updateStreakUI();

      const hintBox = document.getElementById("aiHintBox");
      hintBox.classList.add("hidden");
      hintBox.textContent = "";

      const ansEl = document.getElementById("ansInput");
      ansEl.value = "";
      ansEl.disabled = false;
      ansEl.focus();

      const subBtn = document.getElementById("submitBtn");
      subBtn.disabled = false;
      subBtn.textContent = "Nộp bài";

      const aiBtn = document.getElementById("aiHintBtn");
      aiBtn.disabled = false;

      const skipBtn = document.getElementById("skipBtn");
      skipBtn.disabled = false;

      document.getElementById("nextBtn").classList.add("hidden");
      document.getElementById("feedbackCard").classList.add("hidden");
    }

    async function requestAIHint() {
      if (!isInSession || answeredCurrent) return;
      const item = questions[qIdx];
      if (!item) return;
      const aiBtn = document.getElementById("aiHintBtn");
      const hintBox = document.getElementById("aiHintBox");
      aiBtn.disabled = true;
      hintBox.classList.remove("hidden");
      hintBox.textContent = "🤖 Gia sư AI đang phân tích gợi ý...";

      try {
        const res = await fetch("/api/ai/hint", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            item,
            userAnswer: document.getElementById("ansInput").value.trim()
          })
        });
        const data = await res.json();
        hintBox.textContent = "🤖 " + (data.hint || "Hãy suy nghĩ theo ý chính của đề bài nhé.");
      } catch (_) {
        hintBox.textContent = "🤖 Hãy đọc kỹ câu hỏi và thử phân tích từng ý chính.";
      } finally {
        aiBtn.disabled = false;
      }
    }

    function skipQuestion() {
      if (!isInSession || answeredCurrent) return;
      streak = 0;
      wrongCount++;
      answeredCurrent = true;
      playWrongFx();
      document.getElementById("ansInput").disabled = true;
      document.getElementById("submitBtn").disabled = true;
      document.getElementById("aiHintBtn").disabled = true;
      document.getElementById("skipBtn").disabled = true;
      updateStreakUI();
      showFeedback(false, 0, "Bạn đã bỏ qua câu này (0 điểm).", questions[qIdx]?.answerDisplay || "");
      document.getElementById("nextBtn").classList.remove("hidden");
    }

    document.getElementById("ansInput").addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        if (!answeredCurrent) submitAnswer();
        else nextStep();
      }
    });

    async function submitAnswer() {
      if (!isInSession || answeredCurrent || submitting) return;
      const ansEl = document.getElementById("ansInput");
      const userAnswer = ansEl.value.trim();
      document.getElementById("playErr").textContent = "";

      if (!userAnswer) {
        document.getElementById("playErr").textContent = "Vui lòng nhập đáp án trước khi nộp bài.";
        return;
      }

      submitting = true;
      const subBtn = document.getElementById("submitBtn");
      subBtn.disabled = true;
      subBtn.textContent = "Đang chấm...";

      try {
        if (mode === "solo") {
          const res = await fetch("/api/solo/submit", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ matchId, playerId, item: questions[qIdx], userAnswer })
          });
          const data = await res.json();
          if (data.expired) {
            finishSoloMatch(data.match);
            return;
          }
          answeredCurrent = true;
          ansEl.disabled = true;
          document.getElementById("aiHintBtn").disabled = true;
          document.getElementById("skipBtn").disabled = true;
          const pts = data.isCorrect ? 10 : 0;
          score += pts;
          if (data.isCorrect) {
            correctCount++;
            streak++;
            addXP(pts);
            playCorrectFx(streak);
          } else {
            wrongCount++;
            streak = 0;
            playWrongFx();
          }

          document.getElementById("scoreHeader").textContent = "Điểm: " + score;
          updateStreakUI();
          updateSoloScoreboard(data.match);
          showFeedback(data.isCorrect, pts, data.feedback, data.correctedAnswer);
          document.getElementById("nextBtn").classList.remove("hidden");
        } else {
          const res = await fetch("/api/grade", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ item: questions[qIdx], userAnswer })
          });
          const data = await res.json();
          answeredCurrent = true;
          ansEl.disabled = true;
          document.getElementById("aiHintBtn").disabled = true;
          document.getElementById("skipBtn").disabled = true;
          const pts = data.isCorrect ? 10 : 0;
          score += pts;
          if (data.isCorrect) {
            correctCount++;
            streak++;
            addXP(pts);
            playCorrectFx(streak);
          } else {
            wrongCount++;
            streak = 0;
            playWrongFx();
          }

          document.getElementById("scoreHeader").textContent = "Điểm: " + score;
          updateStreakUI();
          showFeedback(data.isCorrect, pts, data.feedback, data.correctedAnswer);
          document.getElementById("nextBtn").classList.remove("hidden");
        }
      } catch (e) {
        document.getElementById("playErr").textContent = "Lỗi kết nối khi chấm bài.";
        subBtn.disabled = false;
        subBtn.textContent = "Nộp bài";
      } finally {
        submitting = false;
      }
    }

    function showFeedback(isCorrect, pts, fb, corr) {
      const card = document.getElementById("feedbackCard");
      card.classList.remove("hidden", "ok", "bad");
      card.classList.add(isCorrect ? "ok" : "bad");
      document.getElementById("fbBadge").textContent = isCorrect
        ? ("✅ +" + pts + " điểm — Chính xác!" + (streak >= 2 ? " (Combo x" + streak + ")" : ""))
        : "❌ 0 điểm — Chưa chính xác";
      document.getElementById("fbText").textContent = fb || "";
      document.getElementById("fbCorr").textContent = corr || "";
    }

    async function nextStep() {
      if (!isInSession || !answeredCurrent) return;
      qIdx++;
      if (qIdx < questions.length) {
        renderQuestion();
      } else if (mode === "campaign") {
        completedRounds.add(currentRound);
        localStorage.setItem(COMPLETED_KEY, JSON.stringify(Array.from(completedRounds)));
        isInSession = false;
        syncOutsideControlsVisibility();
        alert(
          "Hoàn thành Vòng " + currentRound + "!\n" +
          "Điểm: " + score + " / " + (questions.length * 10) +
          " • Đúng: " + correctCount + " • Sai/Bỏ qua: " + wrongCount
        );
        openCampaignLobby();
      } else if (mode === "exam") {
        finishExamSession();
      } else if (mode === "logic") {
        isInSession = false;
        try {
          await fetch("/api/leaderboard", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ name: getPlayerName(), category: "logic", score })
          });
        } catch (_) {}
        alert(
          "Hoàn thành test tư duy!\n" +
          "Điểm: " + score + " / " + (questions.length * 10) +
          " • Đúng: " + correctCount + " • Sai/Bỏ qua: " + wrongCount
        );
        backToHome();
      } else {
        isInSession = false;
        alert(
          "Hoàn thành lượt luyện tập!\n" +
          "Điểm: " + score + " / " + (questions.length * 10) +
          " • Đúng: " + correctCount + " • Sai/Bỏ qua: " + wrongCount
        );
        backToHome();
      }
    }

    async function finishExamSession() {
      if (!isInSession && !countdownTimer) return;
      isInSession = false;
      clearAllTimers();
      try {
        await fetch("/api/leaderboard", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name: getPlayerName(), category: "exam", score })
        });
      } catch (_) {}
      alert(
        "Kết thúc bài thi 100 câu!\n" +
        "Tổng điểm: " + score + " / " + (questions.length * 10) +
        " • Đúng: " + correctCount + " • Sai/Bỏ qua: " + wrongCount
      );
      backToHome();
    }

    async function finishSoloMatch(finalMatch) {
      if (!isInSession && !countdownTimer && !soloPollTimer) return;
      isInSession = false;
      clearAllTimers();
      let myScore = score;
      let oppName = "Đối thủ";
      let oppScore = 0;

      if (finalMatch && finalMatch.players) {
        for (const [pid, p] of Object.entries(finalMatch.players)) {
          if (pid === playerId) myScore = p.score;
          else {
            oppName = p.name;
            oppScore = p.score;
          }
        }
      }

      let outcome = "Hòa nhau!";
      if (myScore > oppScore) outcome = "Bạn đã THẮNG!";
      else if (myScore < oppScore) outcome = oppName + " đã THẮNG!";

      try {
        await fetch("/api/leaderboard", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name: getPlayerName(), category: "solo", score: myScore })
        });
      } catch (_) {}

      alert("Hết 1 phút 30 giây! " + outcome + " — Bạn: " + myScore + " điểm | " + oppName + ": " + oppScore + " điểm.");
      backToHome();
    }

    function renderLeaderboardList() {
      const box = document.getElementById("lbContainer");
      const rows = activeLbTab === "logic" ? (lbData.logic || []) : (lbData.solo || []);
      if (!rows.length) {
        box.textContent = activeLbTab === "logic"
          ? "Chưa có điểm test tư duy nào được ghi nhận."
          : "Chưa có điểm solo nào được ghi nhận.";
        return;
      }
      box.innerHTML = rows.map((r, i) => {
        const medal = i === 0 ? "🥇" : i === 1 ? "🥈" : i === 2 ? "🥉" : "#" + (i + 1);
        return '<div class="lb-row"><span>' + medal + ' ' + r.name + '</span><span style="color:var(--accent);">' + r.score + ' điểm</span></div>';
      }).join("");
    }

    function switchLbTab(tab) {
      activeLbTab = tab;
      document.getElementById("tabSoloBtn").classList.toggle("active", tab === "solo");
      document.getElementById("tabLogicBtn").classList.toggle("active", tab === "logic");
      renderLeaderboardList();
    }

    async function openLeaderboard() {
      if (isInSession) return;
      document.getElementById("lbModal").classList.remove("hidden");
      document.getElementById("lbContainer").textContent = "Đang tải bảng xếp hạng...";
      try {
        const res = await fetch("/api/leaderboard");
        const data = await res.json();
        lbData = {
          solo: data.solo || [],
          logic: data.logic || []
        };
        renderLeaderboardList();
      } catch (_) {
        document.getElementById("lbContainer").textContent = "Không tải được bảng xếp hạng.";
      }
    }

    function closeLeaderboard() {
      document.getElementById("lbModal").classList.add("hidden");
    }

    function handleBackdropClick(e) {
      if (e.target && e.target.id === "lbModal") closeLeaderboard();
    }
  </script>
</body>
</html>`);
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log("Server running on port", PORT, "| Bank size:", QUESTION_BANK_1000.length, "| Logic bank:", LOGIC_BANK.length);
});
