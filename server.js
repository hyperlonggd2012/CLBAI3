const express = require("express");
const crypto = require("crypto");

const app = express();
app.use(express.json());

const GROQ_API_KEY = String(process.env.GROQ_API_KEY || process.env.AI_API_KEY || "").trim();
const GROQ_MODEL = String(process.env.GROQ_MODEL || "llama-3.1-8b-instant").trim();
const GROQ_CHAT_URL = "https://api.groq.com/openai/v1/chat/completions";

// Lưu tách biệt 2 bảng xếp hạng: solo cao nhất & điểm test tư duy cao nhất
const SOLO_LEADERBOARD = new Map();
const LOGIC_LEADERBOARD = new Map();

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

// ==================== CHẤM ĐIỂM (AI + DỰ PHÒNG, SAI = 0 ĐIỂM) ====================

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

async function gradeWithAI(item, userAnswer) {
  if (!GROQ_API_KEY || typeof fetch !== "function") return null;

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

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);

  try {
    const res = await fetch(GROQ_CHAT_URL, {
      method: "POST",
      signal: controller.signal,
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${GROQ_API_KEY}`,
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) CLBAI-Pixel/2.2",
        "Accept": "application/json"
      },
      body: JSON.stringify({
        model: GROQ_MODEL,
        temperature: 0.2,
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: "Bạn là giáo viên cấp 2 tại Việt Nam. Luôn trả lời tiếng Việt tự nhiên và xuất JSON hợp lệ." },
          { role: "user", content: prompt }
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
    const parsed = JSON.parse(content);
    const isCorrect = Boolean(parsed.isCorrect);
    return {
      score: isCorrect ? 10 : 0,
      isCorrect,
      feedback: String(parsed.feedback || (isCorrect ? "Đúng rồi! Bạn đã trả lời chính xác." : "Chưa đúng nội dung câu hỏi.")),
      correctedAnswer: String(parsed.correctedAnswer || item.answerDisplay || "")
    };
  } catch (_) {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function sortBoard(mapObj) {
  return Array.from(mapObj.values())
    .sort((a, b) => b.score - a.score || b.updatedAt - a.updatedAt)
    .slice(0, 15);
}

// ==================== API ROUTES ====================

app.get("/api/health", (req, res) => {
  res.json({ ok: true, totalQuestions: QUESTION_BANK_1000.length, rounds: 20 });
});

app.get("/api/leaderboard", (req, res) => {
  res.json({
    solo: sortBoard(SOLO_LEADERBOARD),
    logic: sortBoard(LOGIC_LEADERBOARD)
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
  const targetMap = category === "logic" ? LOGIC_LEADERBOARD : SOLO_LEADERBOARD;
  const prev = targetMap.get(key);

  targetMap.set(key, {
    name,
    score: prev ? Math.max(prev.score, cleanScore) : cleanScore,
    updatedAt: Date.now()
  });

  res.json({
    solo: sortBoard(SOLO_LEADERBOARD),
    logic: sortBoard(LOGIC_LEADERBOARD)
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

// Đề thi 100 câu ngẫu nhiên, mức dễ - trung bình (tier <= 12), thời gian 15 phút (900s)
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

// Bộ câu hỏi Test tư duy
app.get("/api/logic/questions", (req, res) => {
  const shuffled = [...LOGIC_BANK].sort(() => Math.random() - 0.5).slice(0, 15);
  res.json({ questions: shuffled });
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

// ==================== GIAO DIỆN PIXEL / RETRO ====================

app.get("/", (req, res) => {
  res.send(`<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>GAME — Đố Vui Cấp 2</title>
  <style>
    * { box-sizing: border-box; image-rendering: pixelated; }
    body {
      margin: 0;
      font-family: "Segoe UI", Tahoma, Geneva, Verdana, sans-serif;
      min-height: 100vh;
      background:
        radial-gradient(circle at 20% 25%, rgba(255,255,255,0.45) 0 4px, transparent 5px),
        radial-gradient(circle at 78% 30%, rgba(255,255,255,0.45) 0 4px, transparent 5px),
        linear-gradient(180deg, #ff9d42 0%, #ffc266 56%, #ffe885 78%, #34b233 78%, #228b22 84%, #6b3e26 84%, #4a2917 100%);
      color: #1f130a;
      overflow-x: hidden;
    }

    .pixel-scene { position: fixed; inset: 0; pointer-events: none; z-index: 0; }
    .cloud {
      position: absolute;
      width: 110px;
      height: 36px;
      background: #fff8e7;
      border: 3px solid #eab366;
      border-radius: 18px;
      box-shadow: 24px -10px 0 -4px #fff8e7, -22px 6px 0 -6px #fff8e7;
    }
    .cloud.c1 { top: 64px; left: 18%; }
    .cloud.c2 { top: 120px; right: 16%; }

    .sunflower { position: fixed; right: 42px; bottom: 112px; width: 28px; height: 92px; z-index: 1; pointer-events: none; }
    .sunflower .stem { position: absolute; left: 11px; top: 26px; width: 6px; height: 66px; background: #15803d; }
    .sunflower .head { position: relative; width: 28px; height: 28px; background: #facc15; border: 3px solid #b45309; }
    .sunflower .core { position: absolute; left: 7px; top: 7px; width: 14px; height: 14px; background: #451a03; }

    .bush {
      position: fixed;
      right: 92px;
      bottom: 112px;
      width: 120px;
      height: 34px;
      background: #166534;
      border: 3px solid #052e16;
      border-radius: 16px 16px 4px 4px;
      box-shadow: inset 12px 6px 0 #22c55e, 18px 8px 0 #14532d;
      z-index: 1;
      pointer-events: none;
    }

    .side-controls {
      position: fixed;
      left: 24px;
      top: 115px;
      display: flex;
      flex-direction: column;
      gap: 20px;
      z-index: 20;
    }
    .icon-btn-wrap { position: relative; display: inline-flex; align-items: center; }
    .pixel-icon-btn {
      width: 64px;
      height: 64px;
      border: 4px solid #3b1e0a;
      border-radius: 10px;
      background: #fff3d1;
      box-shadow: 0 5px 0 #3b1e0a;
      cursor: pointer;
      display: grid;
      place-items: center;
      font-size: 30px;
      transition: transform 0.1s;
    }
    .pixel-icon-btn:hover { transform: translateY(-2px); background: #ffffff; }
    .pixel-icon-btn.vs-btn {
      background: #ef4444;
      color: #fff;
      font-weight: 900;
      font-size: 22px;
      letter-spacing: -1px;
    }
    .tooltip-text {
      visibility: hidden;
      opacity: 0;
      position: absolute;
      left: 76px;
      white-space: nowrap;
      background: #1e1b18;
      color: #fef08a;
      border: 2px solid #f59e0b;
      padding: 6px 12px;
      border-radius: 8px;
      font-size: 13px;
      font-weight: 700;
      transition: opacity 0.15s;
      pointer-events: none;
      box-shadow: 0 6px 16px rgba(0,0,0,0.35);
    }
    .icon-btn-wrap:hover .tooltip-text { visibility: visible; opacity: 1; }

    .home-center {
      position: relative;
      z-index: 10;
      max-width: 660px;
      margin: 0 auto;
      padding-top: 85px;
      text-align: center;
    }
    .game-logo {
      font-size: clamp(52px, 10vw, 88px);
      font-weight: 900;
      letter-spacing: 8px;
      color: #4a1c08;
      text-shadow: 4px 4px 0 #fde68a, 7px 7px 0 rgba(59, 30, 10, 0.35);
      margin: 0 0 12px;
    }
    .name-row {
      display: inline-flex;
      gap: 8px;
      align-items: center;
      background: rgba(255, 251, 235, 0.92);
      border: 3px solid #3b1e0a;
      padding: 8px 12px;
      border-radius: 10px;
      margin-bottom: 16px;
      box-shadow: 0 4px 0 #3b1e0a;
    }
    .name-row input {
      border: 2px solid #92400e;
      border-radius: 6px;
      padding: 6px 10px;
      font-size: 14px;
      font-weight: 700;
      background: #fff;
      color: #1f130a;
      width: 210px;
    }
    .start-btn {
      display: inline-block;
      min-width: 240px;
      padding: 15px 34px;
      font-size: 25px;
      font-weight: 900;
      color: #1f130a;
      background: #f97316;
      border: 4px solid #1f130a;
      box-shadow: inset 0 4px 0 #fdba74, inset 0 -4px 0 #c2410c, 0 6px 0 #1f130a;
      cursor: pointer;
      border-radius: 4px;
      transition: transform 0.08s;
    }
    .start-btn:hover { background: #fb923c; }
    .start-btn:active { transform: translateY(3px); }

    .sub-actions {
      margin-top: 14px;
      display: flex;
      justify-content: center;
      gap: 12px;
      flex-wrap: wrap;
    }
    .mode-pill-btn {
      padding: 10px 18px;
      border: 3px solid #1f130a;
      border-radius: 8px;
      background: #fffbeb;
      color: #1f130a;
      font-weight: 800;
      font-size: 14px;
      cursor: pointer;
      box-shadow: 0 4px 0 #1f130a;
    }
    .mode-pill-btn:hover { background: #fef08a; }

    .game-card {
      position: relative;
      z-index: 15;
      max-width: 820px;
      margin: 28px auto;
      background: rgba(255, 251, 235, 0.96);
      border: 4px solid #3b1e0a;
      border-radius: 14px;
      padding: 24px;
      box-shadow: 0 10px 0 #3b1e0a, 0 22px 45px rgba(0,0,0,0.4);
      color: #1f130a;
    }
    .hidden { display: none !important; }

    .rounds-grid {
      display: grid;
      grid-template-columns: repeat(5, 1fr);
      gap: 10px;
      margin: 16px 0;
    }
    @media (max-width: 560px) { .rounds-grid { grid-template-columns: repeat(4, 1fr); } }
    .round-btn {
      padding: 12px 8px;
      border: 3px solid #1f130a;
      border-radius: 8px;
      font-weight: 800;
      font-size: 14px;
      cursor: pointer;
      box-shadow: 0 4px 0 #1f130a;
    }
    .round-btn.silver { background: #cbd5e1; color: #334155; cursor: not-allowed; opacity: 0.9; }
    .round-btn.yellow { background: #facc15; color: #1f130a; }
    .round-btn.green { background: #22c55e; color: #052e16; }

    textarea.ans-box {
      width: 100%;
      padding: 12px;
      border: 3px solid #3b1e0a;
      border-radius: 8px;
      font-size: 15px;
      background: #fff;
      color: #1f130a;
      margin: 10px 0;
    }
    .act-btn {
      padding: 10px 18px;
      border: 3px solid #1f130a;
      border-radius: 8px;
      font-weight: 800;
      cursor: pointer;
      background: #0284c7;
      color: #fff;
      box-shadow: 0 4px 0 #1f130a;
    }
    .act-btn:disabled { opacity: 0.45; cursor: not-allowed; }
    .act-btn.green { background: #16a34a; }
    .act-btn.gray { background: #e2e8f0; color: #1f130a; }
    .act-btn.exit-round { background: #dc2626; color: #fff; }

    .fb-box {
      margin-top: 14px;
      padding: 14px;
      border-radius: 8px;
      border: 2px solid #3b1e0a;
      background: #fef9c3;
    }
    .fb-box.ok { background: #dcfce7; }
    .fb-box.bad { background: #fee2e2; }

    /* Slide / Modal Bảng xếp hạng 2 tab */
    .modal-backdrop {
      position: fixed;
      inset: 0;
      background: rgba(0, 0, 0, 0.65);
      z-index: 50;
      display: flex;
      align-items: center;
      justify-content: flex-end;
    }
    .slide-panel {
      width: 100%;
      max-width: 470px;
      height: 100vh;
      background: #fffbeb;
      border-left: 4px solid #3b1e0a;
      padding: 22px;
      box-shadow: -10px 0 30px rgba(0,0,0,0.45);
      color: #1f130a;
      overflow-y: auto;
      animation: slideInRight 0.22s ease-out;
    }
    @keyframes slideInRight {
      from { transform: translateX(100%); }
      to { transform: translateX(0); }
    }
    .lb-tabs {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 10px;
      margin: 12px 0 16px;
    }
    .lb-tab-btn {
      padding: 10px 8px;
      border: 3px solid #1f130a;
      border-radius: 8px;
      background: #e2e8f0;
      color: #1f130a;
      font-weight: 800;
      font-size: 13px;
      cursor: pointer;
    }
    .lb-tab-btn.active {
      background: #facc15;
    }
    .lb-row {
      display: flex;
      justify-content: space-between;
      padding: 9px 12px;
      background: #fff;
      border: 2px solid #d6d3d1;
      border-radius: 8px;
      margin-bottom: 8px;
      font-weight: 700;
    }
  </style>
</head>
<body>
  <div class="pixel-scene">
    <div class="cloud c1"></div>
    <div class="cloud c2"></div>
  </div>
  <div class="bush"></div>
  <div class="sunflower">
    <div class="head"><div class="core"></div></div>
    <div class="stem"></div>
  </div>

  <!-- Chỉ hiển thị khi KHÔNG ở trong phiên thi / vòng / solo / test tư duy -->
  <div id="sideControls" class="side-controls">
    <div class="icon-btn-wrap">
      <button type="button" class="pixel-icon-btn" onclick="openLeaderboard()" aria-label="Bảng xếp hạng">🏆</button>
      <span class="tooltip-text">bảng xếp hạng</span>
    </div>
    <div class="icon-btn-wrap">
      <button type="button" class="pixel-icon-btn vs-btn" onclick="startSoloMatch()" aria-label="Ghép trận ngẫu nhiên">VS</button>
      <span class="tooltip-text">ghép trận ngẫu nhiên</span>
    </div>
  </div>

  <!-- Màn hình chính -->
  <div id="homeScreen" class="home-center">
    <h1 class="game-logo">GAME</h1>
    <div class="name-row">
      <span>Tên:</span>
      <input id="playerName" type="text" maxlength="24" placeholder="Nhập tên người chơi..." />
    </div>
    <br />
    <button type="button" class="start-btn" onclick="openCampaignLobby()">Start</button>
    <div class="sub-actions">
      <button type="button" class="mode-pill-btn" onclick="startExam100()">📝 Thi (100 câu • 15 phút)</button>
      <button type="button" class="mode-pill-btn" onclick="startLogicTest()">🧠 test tư duy</button>
    </div>
    <div id="homeMsg" style="margin-top:12px;font-weight:800;color:#4a1c08;"></div>
  </div>

  <!-- Danh sách 20 vòng chơi đơn -->
  <div id="campaignLobby" class="game-card hidden">
    <div style="display:flex;justify-content:space-between;align-items:center;">
      <h2 style="margin:0;">Chơi Đơn — 20 Vòng (Mỗi Vòng 10 Câu, Dễ → Khó)</h2>
      <button type="button" class="act-btn gray" onclick="backToHome()">Trang chủ</button>
    </div>
    <p style="margin:8px 0 4px;font-size:14px;">
      Màu <b>Bạc</b>: Chưa mở • Màu <b>Vàng</b>: Vòng đang làm • Màu <b>Xanh</b>: Đã hoàn thành.
    </p>
    <div id="roundsGrid" class="rounds-grid"></div>
  </div>

  <!-- Màn hình làm bài (Vòng chơi đơn / Thi 100 câu 15 phút / Solo 90s / Test tư duy) -->
  <div id="playScreen" class="game-card hidden">
    <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;">
      <b id="modeHeader">Đang làm bài...</b>
      <span id="timerBadge" class="hidden" style="background:#ef4444;color:#fff;padding:4px 10px;border-radius:6px;font-weight:800;">01:30</span>
      <span id="scoreHeader" style="font-weight:800;">Điểm: 0</span>
      <button id="exitSessionBtn" type="button" class="act-btn exit-round" onclick="exitCurrentSession()">Thoát vòng</button>
    </div>
    <div id="vsScoreBar" class="hidden" style="margin-top:8px;padding:8px 12px;background:#fef3c7;border:2px solid #3b1e0a;border-radius:8px;font-weight:800;"></div>

    <div id="qProgress" style="margin-top:12px;font-size:14px;font-weight:700;color:#57534e;"></div>
    <div id="qContent" style="margin:10px 0 12px;font-size:18px;font-weight:800;line-height:1.45;"></div>

    <textarea id="ansInput" class="ans-box" rows="3" placeholder="Nhập đáp án của bạn..."></textarea>
    <div>
      <button id="submitBtn" type="button" class="act-btn" onclick="submitAnswer()">Nộp bài</button>
      <button id="nextBtn" type="button" class="act-btn green hidden" onclick="nextStep()">Câu tiếp theo</button>
    </div>
    <div id="playErr" style="color:#b91c1c;font-weight:700;margin-top:8px;"></div>

    <div id="feedbackCard" class="fb-box hidden">
      <div id="fbBadge" style="font-weight:900;margin-bottom:4px;"></div>
      <div id="fbText" style="line-height:1.45;"></div>
      <div style="margin-top:6px;"><b>Đáp án chuẩn:</b> <span id="fbCorr"></span></div>
    </div>
  </div>

  <!-- Slide Bảng xếp hạng với 2 nút: solo cao nhất & điểm test tư duy cao nhất -->
  <div id="lbModal" class="modal-backdrop hidden" onclick="handleBackdropClick(event)">
    <div class="slide-panel" onclick="event.stopPropagation()">
      <div style="display:flex;justify-content:space-between;align-items:center;">
        <h3 style="margin:0;">🏆 Bảng Xếp Hạng</h3>
        <button type="button" class="act-btn gray" onclick="closeLeaderboard()">Đóng</button>
      </div>

      <div class="lb-tabs">
        <button id="tabSoloBtn" type="button" class="lb-tab-btn active" onclick="switchLbTab('solo')">solo cao nhất</button>
        <button id="tabLogicBtn" type="button" class="lb-tab-btn" onclick="switchLbTab('logic')">điểm test tư duy cao nhất</button>
      </div>

      <div id="lbContainer">Đang tải...</div>
    </div>
  </div>

  <script>
    const COMPLETED_KEY = "clbai_completed_rounds_v1";
    const NAME_KEY = "clbai_player_name_v1";

    let playerName = localStorage.getItem(NAME_KEY) || "Người chơi";
    document.getElementById("playerName").value = playerName;

    let completedRounds = new Set(JSON.parse(localStorage.getItem(COMPLETED_KEY) || "[]"));
    let isInSession = false;
    let mode = "campaign"; // "campaign" | "solo" | "exam" | "logic"
    let currentRound = 1;
    let questions = [];
    let qIdx = 0;
    let score = 0;
    let answeredCurrent = false;
    let submitting = false;

    let matchId = null;
    let playerId = null;
    let remainingSec = 90;
    let countdownTimer = null;
    let soloPollTimer = null;

    let lbData = { solo: [], logic: [] };
    let activeLbTab = "solo";

    function syncOutsideControlsVisibility() {
      const sideEl = document.getElementById("sideControls");
      if (isInSession) {
        sideEl.classList.add("hidden");
      } else {
        sideEl.classList.remove("hidden");
      }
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
      document.getElementById("homeScreen").classList.remove("hidden");
    }

    function exitCurrentSession() {
      if (!isInSession) return;
      const leavingMode = mode;
      isInSession = false;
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
        document.getElementById("homeScreen").classList.remove("hidden");
      }
    }

    function getHighestUnlockedRound() {
      let highest = 1;
      for (let r = 1; r <= 20; r++) {
        if (completedRounds.has(r)) {
          highest = Math.min(20, r + 1);
        } else {
          break;
        }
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
        btn.className = "round-btn";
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
      getPlayerName();
      clearAllTimers();
      hideAllScreens();
      syncOutsideControlsVisibility();
      renderRoundsGrid();
      document.getElementById("campaignLobby").classList.remove("hidden");
    }

    async function startCampaignRound(r) {
      if (isInSession) return;
      mode = "campaign";
      currentRound = r;
      qIdx = 0;
      score = 0;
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
      document.getElementById("modeHeader").textContent = "Chơi đơn — Vòng " + r + "/20 (" + getPlayerName() + ")";
      renderQuestion();
    }

    async function startExam100() {
      if (isInSession) return;
      getPlayerName();
      clearAllTimers();
      mode = "exam";
      qIdx = 0;
      score = 0;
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
      document.getElementById("modeHeader").textContent = "Thi 100 câu (15 phút) — " + getPlayerName();
      updateTimerText();
      renderQuestion();

      countdownTimer = setInterval(() => {
        remainingSec--;
        updateTimerText();
        if (remainingSec <= 0) {
          finishExamSession();
        }
      }, 1000);
    }

    async function startLogicTest() {
      if (isInSession) return;
      getPlayerName();
      clearAllTimers();
      mode = "logic";
      qIdx = 0;
      score = 0;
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
      document.getElementById("modeHeader").textContent = "test tư duy — " + getPlayerName();
      renderQuestion();
    }

    async function startSoloMatch() {
      if (isInSession) return;
      const name = getPlayerName();
      clearAllTimers();
      document.getElementById("homeMsg").textContent = "Đang ghép trận ngẫu nhiên 1 phút 30 giây...";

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
      qIdx = 0;
      score = 0;
      remainingSec = data.match.durationSec || 90;

      hideAllScreens();
      syncOutsideControlsVisibility();
      document.getElementById("playScreen").classList.remove("hidden");
      document.getElementById("timerBadge").classList.remove("hidden");
      document.getElementById("vsScoreBar").classList.remove("hidden");
      document.getElementById("exitSessionBtn").textContent = "Thoát trận";
      document.getElementById("modeHeader").textContent = "SOLO 1v1 — 1 phút 30 giây";
      updateSoloScoreboard(data.match);
      updateTimerText();
      renderQuestion();

      countdownTimer = setInterval(() => {
        remainingSec--;
        updateTimerText();
        if (remainingSec <= 0) {
          finishSoloMatch();
        }
      }, 1000);

      soloPollTimer = setInterval(async () => {
        if (!isInSession || !matchId) return;
        const stRes = await fetch("/api/solo/status/" + matchId);
        if (stRes.ok) {
          const stData = await stRes.json();
          updateSoloScoreboard(stData.match);
          if (stData.finished) {
            finishSoloMatch(stData.match);
          }
        }
      }, 2500);
    }

    function updateTimerText() {
      const safe = Math.max(0, remainingSec);
      const mm = String(Math.floor(safe / 60)).padStart(2, "0");
      const ss = String(safe % 60).padStart(2, "0");
      document.getElementById("timerBadge").textContent = mm + ":" + ss;
    }

    function updateSoloScoreboard(match) {
      if (!match || !match.players) return;
      const entries = Object.entries(match.players);
      const parts = entries.map(([pid, p]) => (pid === playerId ? "Bạn (" + p.name + "): " + p.score + "đ" : p.name + ": " + p.score + "đ"));
      document.getElementById("vsScoreBar").textContent = "Tỉ số trận đấu: " + parts.join("  |  ");
    }

    function renderQuestion() {
      answeredCurrent = false;
      submitting = false;
      const item = questions[qIdx];
      if (!item) return;

      document.getElementById("playErr").textContent = "";
      document.getElementById("qProgress").textContent = "Câu " + (qIdx + 1) + " / " + questions.length;
      document.getElementById("scoreHeader").textContent = "Điểm: " + score;
      document.getElementById("qContent").textContent = item.question;

      const ansEl = document.getElementById("ansInput");
      ansEl.value = "";
      ansEl.disabled = false;
      ansEl.focus();

      const subBtn = document.getElementById("submitBtn");
      subBtn.disabled = false;
      subBtn.textContent = "Nộp bài";

      document.getElementById("nextBtn").classList.add("hidden");
      document.getElementById("feedbackCard").classList.add("hidden");
    }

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
          const pts = data.isCorrect ? 10 : 0;
          score += pts;
          document.getElementById("scoreHeader").textContent = "Điểm: " + score;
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
          const pts = data.isCorrect ? 10 : 0;
          score += pts;
          document.getElementById("scoreHeader").textContent = "Điểm: " + score;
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
      document.getElementById("fbBadge").textContent = isCorrect ? ("+" + pts + " điểm — Chính xác!") : "0 điểm — Chưa chính xác";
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
        alert("Hoàn thành Vòng " + currentRound + "! Điểm vòng này: " + score + " / " + (questions.length * 10));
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
        alert("Hoàn thành test tư duy! Điểm của bạn: " + score + " / " + (questions.length * 10));
        backToHome();
      } else {
        qIdx = 0;
        renderQuestion();
      }
    }

    async function finishExamSession() {
      if (!isInSession && !countdownTimer) return;
      isInSession = false;
      clearAllTimers();
      alert("Kết thúc bài thi 100 câu! Tổng điểm của bạn: " + score + " / " + (questions.length * 10));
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
      box.innerHTML = rows.map((r, i) =>
        '<div class="lb-row"><span>#' + (i + 1) + ' ' + r.name + '</span><span>' + r.score + ' điểm</span></div>'
      ).join("");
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
      if (e.target && e.target.id === "lbModal") {
        closeLeaderboard();
      }
    }
  </script>
</body>
</html>`);
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log("Server running on port", PORT, "| Bank size:", QUESTION_BANK_1000.length, "| Logic bank:", LOGIC_BANK.length);
});
