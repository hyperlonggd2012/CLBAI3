const express = require("express");
const app = express();
app.use(express.json());

const GROQ_API_KEY = String(process.env.GROQ_API_KEY || process.env.AI_API_KEY || "").trim();
const GROQ_MODEL = String(process.env.GROQ_MODEL || "llama-3.1-8b-instant").trim();
const GROQ_CHAT_URL = "https://api.groq.com/openai/v1/chat/completions";

const BANK_CACHE = new Map();

const SUBJECT_BANKS = {
  "Ngữ văn": [
    { q: "Từ láy trong câu 'Trăng sáng vằng vặc trên cao' là từ nào?", kw: ["vằng vặc"], ans: "Từ láy là 'vằng vặc'." },
    { q: "Biện pháp tu từ trong câu 'Mặt trời xuống biển như hòn lửa' là gì?", kw: ["so sánh"], ans: "Biện pháp so sánh ('như hòn lửa')." },
    { q: "Nêu một thành ngữ quen thuộc trong tiếng Việt.", kw: ["thành ngữ", "lên thác xuống ghềnh", "ăn quả nhớ kẻ trồng cây", "nước đổ đầu vịt"], ans: "Ví dụ: 'Ăn quả nhớ kẻ trồng cây'." },
    { q: "Từ đồng nghĩa với 'siêng năng' là gì?", kw: ["chăm chỉ", "cần cù", "chịu khó"], ans: "Các từ đồng nghĩa: chăm chỉ, cần cù, chịu khó." },
    { q: "Từ trái nghĩa với 'đoàn kết' là gì?", kw: ["chia rẽ", "mâu thuẫn", "lục đục"], ans: "Từ trái nghĩa với đoàn kết là 'chia rẽ'." },
    { q: "Nhân hóa là gì? Nêu tác dụng của biện pháp nhân hóa.", kw: ["nhân hóa", "sinh động", "gợi hình", "gợi cảm", "gần gũi"], ans: "Nhân hóa là gọi hoặc tả vật bằng từ dùng cho người, giúp sự vật sinh động, gần gũi." },
    { q: "Câu ghép là câu có cấu tạo như thế nào?", kw: ["hai hoặc nhiều vế", "nhiều vế", "cụm chủ vị"], ans: "Câu ghép gồm hai hoặc nhiều cụm chủ - vị không bao chứa nhau." },
    { q: "Điểm khác nhau cơ bản giữa từ Hán Việt và từ thuần Việt là gì?", kw: ["hán việt", "thuần việt", "gốc hán", "gốc việt"], ans: "Từ thuần Việt có gốc Việt lâu đời; từ Hán Việt cấu tạo từ yếu tố gốc Hán." },
    { q: "Thể thơ lục bát gồm mấy chữ mỗi dòng và gieo vần ra sao?", kw: ["6", "8", "sáu", "tám", "vần"], ans: "Câu 6 chữ xen kẽ câu 8 chữ; tiếng thứ 6 của câu 6 vần với tiếng thứ 6 của câu 8." },
    { q: "Câu chủ đề trong đoạn văn có tác dụng gì?", kw: ["nêu ý chính", "khái quát", "chủ đề"], ans: "Câu chủ đề nêu ý khái quát, tập trung chủ đề của đoạn văn." }
  ],
  "Tiếng Anh": [
    { q: "Chia động từ: 'She usually (go) to school by bike.'", kw: ["goes"], ans: "Đáp án đúng: 'goes' (hiện tại đơn, chủ ngữ số ít)." },
    { q: "Chuyển sang bị động: 'They plant trees every spring.'", kw: ["trees are planted every spring", "trees are planted"], ans: "Đáp án đúng: 'Trees are planted every spring.'" },
    { q: "Điền giới từ: 'I am interested ___ reading books.'", kw: ["in"], ans: "Đáp án đúng: 'in' ('be interested in + V-ing')." },
    { q: "Từ trái nghĩa với 'expensive' trong tiếng Anh là gì?", kw: ["cheap", "inexpensive"], ans: "Đáp án đúng: 'cheap' (rẻ)." },
    { q: "Chia động từ: 'Yesterday, we (visit) the museum.'", kw: ["visited"], ans: "Đáp án đúng: 'visited' (quá khứ đơn với 'Yesterday')." },
    { q: "Điền từ để hỏi: '___ do you play football? - Twice a week.'", kw: ["how often"], ans: "Đáp án đúng: 'How often' (hỏi tần suất)." },
    { q: "So sánh hơn của tính từ 'fast' là gì?", kw: ["faster"], ans: "Đáp án đúng: 'faster'." },
    { q: "Điền mạo từ: 'He is ___ honest boy.'", kw: ["an"], ans: "Đáp án đúng: 'an' (âm đầu của 'honest' là nguyên âm)." },
    { q: "Dạng quá khứ phân từ (V3) của 'write' là gì?", kw: ["written"], ans: "Đáp án đúng: 'written'." },
    { q: "Dịch sang tiếng Anh: 'Đọc sách rất có ích.'", kw: ["reading books is useful", "reading books is very useful", "reading is helpful"], ans: "Ví dụ: 'Reading books is very useful.'" }
  ],
  "KHTN": [
    { q: "Công thức hóa học của nước là gì?", kw: ["h2o"], ans: "Công thức hóa học của nước là H2O." },
    { q: "Đơn vị đo cường độ dòng điện trong hệ SI là gì?", kw: ["ampe", "a"], ans: "Đơn vị đo cường độ dòng điện là Ampe (ký hiệu: A)." },
    { q: "Khí nào chiếm tỉ lệ thể tích lớn nhất trong không khí khô?", kw: ["nitơ", "nitrogen", "n2"], ans: "Khí nitơ (N2) chiếm khoảng 78% thể tích không khí." },
    { q: "Cơ quan nào của thực vật chủ yếu thực hiện quá trình quang hợp?", kw: ["lá", "lá cây"], ans: "Lá cây là cơ quan chủ yếu thực hiện quang hợp." },
    { q: "Công thức tính vận tốc trung bình khi đi quãng đường s trong thời gian t là gì?", kw: ["v = s/t", "v=s/t", "s/t"], ans: "Công thức: v = s / t." },
    { q: "Nguyên tố hóa học có ký hiệu 'Fe' là gì?", kw: ["sắt", "iron"], ans: "Fe là ký hiệu hóa học của sắt." },
    { q: "Ánh sáng trắng khi truyền qua lăng kính tách thành dải màu nào?", kw: ["cầu vồng", "đỏ cam vàng lục lam chàm tím", "nhiều màu"], ans: "Ánh sáng trắng tách thành dải màu từ đỏ đến tím." },
    { q: "Tế bào là đơn vị cấu tạo cơ bản của cơ thể sống. Đúng hay sai?", kw: ["đúng"], ans: "Đúng. Mọi cơ thể sống đều cấu tạo từ tế bào." },
    { q: "Khí nào cần cho hô hấp và sự cháy?", kw: ["oxi", "oxygen", "o2"], ans: "Khí oxi (O2) cần cho hô hấp và duy trì sự cháy." },
    { q: "Trong mạch điện nối tiếp, cường độ dòng điện có đặc điểm gì?", kw: ["bằng nhau", "như nhau"], ans: "Trong đoạn mạch nối tiếp, cường độ dòng điện bằng nhau tại mọi điểm." }
  ],
  "Lịch sử": [
    { q: "Cuộc khởi nghĩa Hai Bà Trưng diễn ra vào năm nào?", kw: ["40", "năm 40", "40 sau công nguyên"], ans: "Khởi nghĩa Hai Bà Trưng bùng nổ năm 40 (SCN)." },
    { q: "Chiến thắng Bạch Đằng năm 938 gắn liền với vị anh hùng dân tộc nào?", kw: ["ngô quyền"], ans: "Chiến thắng Bạch Đằng năm 938 gắn liền với Ngô Quyền." },
    { q: "Thăng Long trở thành kinh đô nước ta dưới triều đại nào vào năm 1010?", kw: ["lý", "nhà lý", "lý công uẩn"], ans: "Năm 1010, Lý Công Uẩn (nhà Lý) dời đô ra Thăng Long." },
    { q: "Hội nghị Diên Hồng diễn ra dưới triều đại nào để bàn kế đánh giặc Nguyên - Mông?", kw: ["trần", "nhà trần"], ans: "Hội nghị Diên Hồng diễn ra dưới thời nhà Trần." },
    { q: "Chiến thắng Điện Biên Phủ diễn ra vào năm nào?", kw: ["1954"], ans: "Chiến thắng lịch sử Điện Biên Phủ diễn ra năm 1954." },
    { q: "Ngày Cách mạng Tháng Tám thành công ở Hà Nội là ngày nào?", kw: ["19/8/1945", "19-8-1945", "19 tháng 8 năm 1945", "19/8"], ans: "Cách mạng Tháng Tám thành công tại Hà Nội ngày 19/8/1945." },
    { q: "Vua Quang Trung (Nguyễn Huệ) đại phá quân Thanh vào dịp Tết năm nào?", kw: ["1789", "kỷ dậu"], ans: "Quang Trung đại phá quân Thanh mùa xuân năm Kỷ Dậu (1789)." },
    { q: "Tổ chức Liên Hợp Quốc được thành lập sau sự kiện lịch sử lớn nào?", kw: ["chiến tranh thế giới thứ hai", "thế chiến ii", "thế chiến 2"], ans: "Liên Hợp Quốc thành lập năm 1945 sau Chiến tranh thế giới thứ hai." }
  ],
  "Địa lý": [
    { q: "Việt Nam nằm ở bán cầu Bắc và thuộc khu vực nào của châu Á?", kw: ["đông nam á"], ans: "Việt Nam nằm ở khu vực Đông Nam Á." },
    { q: "Đường xích đạo có vĩ độ là bao nhiêu độ?", kw: ["0", "0 độ"], ans: "Xích đạo có vĩ độ 0°." },
    { q: "Gió mùa mùa hạ ở nước ta thường thổi theo hướng nào là chủ yếu?", kw: ["tây nam", "đông nam"], ans: "Gió mùa mùa hạ thổi hướng Tây Nam và Đông Nam." },
    { q: "Sông nào dài nhất chảy qua khu vực Đồng bằng sông Cửu Long?", kw: ["mê công", "mê kông", "tiền", "hậu"], ans: "Hệ thống sông Mê Công (Mê Kông) bồi đắp Đồng bằng sông Cửu Long." },
    { q: "Châu lục nào có diện tích lớn nhất thế giới?", kw: ["châu á", "á"], ans: "Châu Á là châu lục có diện tích lớn nhất thế giới." },
    { q: "Đại dương nào có diện tích lớn nhất Trái Đất?", kw: ["thái bình dương"], ans: "Thái Bình Dương là đại dương lớn nhất." },
    { q: "Khí hậu nước ta mang tính chất gì?", kw: ["nhiệt đới ẩm gió mùa"], ans: "Khí hậu Việt Nam mang tính chất nhiệt đới ẩm gió mùa." },
    { q: "Vùng núi nào cao và đồ sộ nhất nước ta?", kw: ["hoàng liên sơn"], ans: "Dãy Hoàng Liên Sơn cao và đồ sộ nhất nước ta." }
  ],
  "GDCD": [
    { q: "Tôn trọng pháp luật là biểu hiện của phẩm chất công dân như thế nào?", kw: ["kỷ cương", "trách nhiệm", "tự giác", "chấp hành"], ans: "Tôn trọng pháp luật thể hiện tính kỷ cương, trách nhiệm và ý thức công dân." },
    { q: "Quyền và nghĩa vụ học tập của công dân được quy định trong văn bản pháp luật cao nhất nào?", kw: ["hiến pháp"], ans: "Hiến pháp quy định quyền và nghĩa vụ học tập của công dân." },
    { q: "Thế nào là sống tự lập?", kw: ["tự làm", "tự lo liệu", "không ỷ lại", "không dựa dẫm"], ans: "Sống tự lập là tự mình làm lấy, tự lo liệu cuộc sống và học tập, không ỷ lại." },
    { q: "Hành vi nào thể hiện bảo vệ môi trường trong trường học?", kw: ["phân loại rác", "bỏ rác đúng nơi", "trồng cây", "tiết kiệm điện"], ans: "Bỏ rác đúng nơi quy định, giữ gìn vệ sinh lớp học, trồng và chăm sóc cây xanh." },
    { q: "Khi tham gia giao thông, đội mũ bảo hiểm nhằm mục đích gì?", kw: ["an toàn", "bảo vệ tính mạng", "bảo vệ bản thân"], ans: "Đội mũ bảo hiểm đạt chuẩn giúp bảo vệ an toàn tính mạng và sức khỏe." },
    { q: "Đoàn kết giúp tập thể như thế nào khi gặp khó khăn?", kw: ["hỗ trợ", "cùng nhau", "vượt qua", "sức mạnh"], ans: "Đoàn kết tạo sức mạnh tập thể để hỗ trợ nhau vượt qua khó khăn." }
  ],
  "Tin học": [
    { q: "Thiết bị nào sau đây là thiết bị nhập dữ liệu phổ biến của máy tính?", kw: ["bàn phím", "chuột", "micro", "máy quét"], ans: "Bàn phím, chuột, micro là các thiết bị nhập dữ liệu." },
    { q: "Thiết bị nào xuất thông tin hình ảnh cho người dùng quan sát?", kw: ["màn hình", "máy chiếu"], ans: "Màn hình (hoặc máy chiếu) là thiết bị xuất thông tin." },
    { q: "Phím tắt phổ biến để sao chép văn bản là gì?", kw: ["ctrl + c", "ctrl+c"], ans: "Tổ hợp phím Ctrl + C dùng để sao chép." },
    { q: "Phím tắt phổ biến để dán văn bản là gì?", kw: ["ctrl + v", "ctrl+v"], ans: "Tổ hợp phím Ctrl + V dùng để dán." },
    { q: "Mật khẩu mạnh cần có đặc điểm gì để bảo mật tốt hơn?", kw: ["dài", "chữ hoa", "chữ thường", "số", "ký tự đặc biệt"], ans: "Mật khẩu nên đủ dài và kết hợp chữ hoa, chữ thường, chữ số, ký tự đặc biệt." },
    { q: "Thư mục (Folder) dùng để làm gì trong máy tính?", kw: ["tổ chức", "sắp xếp", "lưu trữ", "tệp"], ans: "Thư mục giúp tổ chức, sắp xếp các tệp tin gọn gàng, dễ tìm." }
  ],
  "Công nghệ": [
    { q: "An toàn điện trong gia đình yêu cầu điều gì trước khi sửa chữa thiết bị điện?", kw: ["ngắt nguồn điện", "cắt cầu dao", "rút phích cắm"], ans: "Cần ngắt nguồn điện (tắt aptomat/cầu dao, rút phích cắm) trước khi sửa chữa." },
    { q: "Vật liệu nào thường dùng làm lõi dẫn điện phổ biến?", kw: ["đồng", "nhôm"], ans: "Đồng và nhôm là hai kim loại dẫn điện tốt, phổ biến." },
    { q: "Trồng cây xanh quanh nhà có tác dụng gì về mặt môi trường và đời sống?", kw: ["mát mẻ", "lọc không khí", "bóng mát", "đẹp cảnh quan"], ans: "Tạo bóng mát, lọc không khí, giảm tiếng ồn và làm đẹp cảnh quan." },
    { q: "Khi sử dụng dao, kéo hoặc dụng cụ cơ khí cần chú ý điều gì?", kw: ["an toàn", "cẩn thận", "đúng cách"], ans: "Cầm và thao tác đúng cách, tập trung, cất gọn sau khi dùng để tránh đứt tay." },
    { q: "Tiết kiệm điện năng giúp ích gì cho gia đình và xã hội?", kw: ["giảm chi phí", "bảo vệ môi trường", "tiết kiệm tài nguyên"], ans: "Giảm hóa đơn tiền điện, giảm phát thải và tiết kiệm tài nguyên năng lượng." }
  ]
};

const ALL_SUBJECT_NAMES = [
  "Toán",
  "Ngữ văn",
  "Tiếng Anh",
  "KHTN",
  "Lịch sử",
  "Địa lý",
  "GDCD",
  "Tin học",
  "Công nghệ",
  "Tổng hợp tất cả các môn"
];

function detectSubject(topic) {
  const t = String(topic || "").trim().toLowerCase();
  if (t.includes("toán")) return "Toán";
  if (t.includes("văn") || t.includes("tiếng việt")) return "Ngữ văn";
  if (t.includes("anh") || t.includes("english")) return "Tiếng Anh";
  if (t.includes("khtn") || t.includes("khoa học") || t.includes("lý") || t.includes("hóa") || t.includes("sinh")) return "KHTN";
  if (t.includes("sử") || t.includes("lịch sử")) return "Lịch sử";
  if (t.includes("địa") || t.includes("địa lý")) return "Địa lý";
  if (t.includes("gdcd") || t.includes("công dân") || t.includes("đạo đức")) return "GDCD";
  if (t.includes("tin") || t.includes("tin học")) return "Tin học";
  if (t.includes("công nghệ")) return "Công nghệ";
  return "Tổng hợp tất cả các môn";
}

function makeMathQuestion(index) {
  const mode = index % 4;
  if (mode === 0) {
    const a = 2 + (index % 6);
    const x = ((index * 3) % 17) - 7;
    const b = ((index * 5) % 13) - 6;
    const c = a * x + b;
    const sign = b >= 0 ? `+ ${b}` : `- ${Math.abs(b)}`;
    return {
      id: index,
      subject: "Toán",
      type: "math",
      question: `[Toán] Giải tìm x: ${a}x ${sign} = ${c}`,
      answerValue: x,
      answerDisplay: `${x} — Giải: ${a}x = ${c} - (${b}) = ${c - b} => x = ${x}.`
    };
  }
  if (mode === 1) {
    const d = 5 + (index % 12);
    const r = 2 + (index % 8);
    const area = d * r;
    return {
      id: index,
      subject: "Toán",
      type: "math",
      question: `[Toán] Hình chữ nhật có chiều dài ${d} cm và chiều rộng ${r} cm. Diện tích là bao nhiêu cm²?`,
      answerValue: area,
      answerDisplay: `${area} — Diện tích = ${d} × ${r} = ${area} (cm²).`
    };
  }
  if (mode === 2) {
    const pct = [10, 20, 25, 50][index % 4];
    const baseNum = [80, 100, 120, 160, 200][index % 5];
    const val = (baseNum * pct) / 100;
    return {
      id: index,
      subject: "Toán",
      type: "math",
      question: `[Toán] Tính ${pct}% của ${baseNum}.`,
      answerValue: val,
      answerDisplay: `${val} — ${pct}% của ${baseNum} bằng ${baseNum} × ${pct} : 100 = ${val}.`
    };
  }
  const k = 2 + (index % 10);
  const sq = k * k;
  return {
    id: index,
    subject: "Toán",
    type: "math",
    question: `[Toán] Tính căn bậc hai số học của ${sq}.`,
    answerValue: k,
    answerDisplay: `${k} — Vì ${k}² = ${sq} và ${k} ≥ 0 nên kết quả là ${k}.`
  };
}

function buildBank(topic) {
  const subject = detectSubject(topic);
  const cacheKey = `${subject.toLowerCase()}::${String(topic || "").trim().toLowerCase()}`;
  if (BANK_CACHE.has(cacheKey)) return BANK_CACHE.get(cacheKey);

  const list = [];
  const textSubjects = Object.keys(SUBJECT_BANKS);

  let step = 1;
  while (list.length < 100) {
    if (subject === "Toán") {
      list.push(makeMathQuestion(step));
    } else if (subject === "Tổng hợp tất cả các môn") {
      if (step % 5 === 0) {
        list.push(makeMathQuestion(step));
      } else {
        const subName = textSubjects[step % textSubjects.length];
        const pool = SUBJECT_BANKS[subName];
        const item = pool[step % pool.length];
        const round = Math.floor(step / (textSubjects.length * pool.length)) + 1;
        list.push({
          id: list.length + 1,
          subject: subName,
          type: "text",
          question: `[${subName}] ${item.q}${round > 1 ? ` (Lượt ôn ${round})` : ""}`,
          keywords: item.kw,
          answerDisplay: item.ans
        });
      }
    } else {
      const pool = SUBJECT_BANKS[subject];
      const item = pool[step % pool.length];
      const round = Math.floor(step / pool.length) + 1;
      list.push({
        id: list.length + 1,
        subject,
        type: "text",
        question: `[${subject}] ${item.q}${round > 1 ? ` (Lượt ôn ${round})` : ""}`,
        keywords: item.kw,
        answerDisplay: item.ans
      });
    }
    step++;
  }

  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }

  const finalBank = list.slice(0, 100);
  BANK_CACHE.set(cacheKey, finalBank);
  return finalBank;
}

function fallbackGrade(item, userAnswer) {
  const raw = String(userAnswer || "").trim();
  if (!raw) {
    return { score: 0, isCorrect: false, feedback: "Bạn chưa nhập câu trả lời.", correctedAnswer: item.answerDisplay, gradedBy: "Hệ thống" };
  }

  if (item.type === "math") {
    const cleaned = raw.replace(",", ".").replace(/[^\d.\-/+]/g, "");
    const num = Number(cleaned);
    if (!Number.isNaN(num) && Math.abs(num - item.answerValue) < 0.01) {
      return { score: 10, isCorrect: true, feedback: "Chính xác! Bạn đã tính đúng.", correctedAnswer: item.answerDisplay, gradedBy: "Hệ thống" };
    }
    return { score: 0, isCorrect: false, feedback: `Chưa đúng. Đáp án chuẩn là ${item.answerValue}.`, correctedAnswer: item.answerDisplay, gradedBy: "Hệ thống" };
  }

  const low = raw.toLowerCase();
  const hit = (item.keywords || []).find((k) => low.includes(String(k).toLowerCase()));
  if (hit) {
    return { score: 10, isCorrect: true, feedback: `Đúng trọng tâm (khớp ý: "${hit}").`, correctedAnswer: item.answerDisplay, gradedBy: "Hệ thống" };
  }

  if (raw.split(/\s+/).filter(Boolean).length >= 5) {
    return { score: 6, isCorrect: true, feedback: "Có cố gắng diễn đạt nhưng chưa chạm sát từ khóa gợi ý.", correctedAnswer: item.answerDisplay, gradedBy: "Hệ thống" };
  }

  return { score: 0, isCorrect: false, feedback: "Câu trả lời chưa nêu được ý chính.", correctedAnswer: item.answerDisplay, gradedBy: "Hệ thống" };
}

async function gradeWithAI(item, userAnswer) {
  if (!GROQ_API_KEY || typeof fetch !== "function") {
    return null;
  }

  const prompt = [
    "Chấm điểm câu trả lời của học sinh cấp 2 theo thang điểm 0-10.",
    "Trả về DUY NHẤT một đối tượng JSON hợp lệ với đúng các khóa:",
    '{"score": <số nguyên 0-10>, "isCorrect": <true/false>, "feedback": "<nhận xét ngắn gọn bằng tiếng Việt có dấu>", "correctedAnswer": "<đáp án chuẩn và giải thích ngắn bằng tiếng Việt có dấu>"}',
    `Câu hỏi: ${item.question}`,
    `Đáp án gợi ý/chuẩn: ${item.answerDisplay || ""}`,
    `Câu trả lời của học sinh: ${userAnswer}`
  ].join("\n");

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);

  try {
    const res = await fetch(GROQ_CHAT_URL, {
      method: "POST",
      signal: controller.signal,
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${GROQ_API_KEY}`,
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) CLBAI-Quiz/1.2",
        "Accept": "application/json"
      },
      body: JSON.stringify({
        model: GROQ_MODEL,
        temperature: 0.2,
        response_format: { type: "json_object" },
        messages: [
          {
            role: "system",
            content: "Bạn là giáo viên cấp 2 tại Việt Nam. Chấm bài công bằng, rõ ràng, 100% tiếng Việt có dấu và luôn xuất JSON hợp lệ."
          },
          { role: "user", content: prompt }
        ]
      })
    });

    if (!res.ok) return null;
    const json = await res.json();
    let content = String(json?.choices?.[0]?.message?.content || "").trim();
    if (!content) return null;

    if (content.startsWith("```")) {
      content = content.split("\n").filter((line) => !line.trim().startsWith("```")).join("\n").trim();
    }

    const parsed = JSON.parse(content);
    let score = Math.round(Number(parsed.score));
    if (Number.isNaN(score)) score = 0;
    score = Math.max(0, Math.min(10, score));

    const isCorrect = Boolean(parsed.isCorrect ?? score >= 5);
    return {
      score,
      isCorrect,
      feedback: String(parsed.feedback || (isCorrect ? "Câu trả lời đạt yêu cầu." : "Câu trả lời chưa chính xác.")),
      correctedAnswer: String(parsed.correctedAnswer || item.answerDisplay || ""),
      gradedBy: `AI (${GROQ_MODEL})`
    };
  } catch (_) {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

app.get("/", (req, res) => {
  const chipsHtml = ALL_SUBJECT_NAMES.map(
    (name) => `<button type="button" class="chip" onclick="selectSubject('${name.replace(/'/g, "\\'")}')">${name}</button>`
  ).join("");

  res.send(`<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Đố Vui Đa Môn Cấp 2 — AI Chấm Bài</title>
  <style>
    * { box-sizing: border-box; }
    body { margin: 0; font-family: "Segoe UI", Arial, sans-serif; background: linear-gradient(135deg, #0f172a, #1e293b); color: #f8fafc; min-height: 100vh; display: flex; align-items: center; justify-content: center; padding: 20px; }
    .container { width: 100%; max-width: 740px; background: #1e293b; border: 1px solid #334155; border-radius: 16px; padding: 28px; box-shadow: 0 20px 45px rgba(0,0,0,0.35); }
    h1 { margin: 0 0 6px; font-size: 24px; }
    .sub { margin: 0 0 18px; color: #94a3b8; font-size: 14px; }
    label { display: block; font-size: 14px; font-weight: 600; margin-bottom: 8px; color: #e2e8f0; }
    .chips { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 14px; }
    .chip { padding: 7px 12px; border-radius: 999px; border: 1px solid #475569; background: #0f172a; color: #e2e8f0; font-size: 13px; cursor: pointer; font-weight: 600; transition: 0.15s; }
    .chip:hover { border-color: #38bdf8; color: #38bdf8; }
    .chip.active { background: #0284c7; border-color: #0284c7; color: #fff; }
    input, textarea { width: 100%; padding: 12px 14px; border-radius: 10px; border: 1px solid #475569; background: #0f172a; color: #fff; font-size: 15px; }
    input:focus, textarea:focus { outline: none; border-color: #38bdf8; }
    .btn { margin-top: 14px; padding: 11px 18px; border: none; border-radius: 10px; font-weight: 700; font-size: 14px; cursor: pointer; background: #0284c7; color: #fff; transition: 0.15s; }
    .btn:hover:not(:disabled) { background: #0369a1; }
    .btn:disabled { opacity: 0.45; cursor: not-allowed; }
    .btn-next { background: #16a34a; margin-left: 8px; }
    .btn-next:hover:not(:disabled) { background: #15803d; }
    .hidden { display: none; }
    .bar-wrap { width: 100%; height: 8px; background: #0f172a; border-radius: 999px; overflow: hidden; margin-bottom: 14px; }
    .bar { height: 100%; width: 10%; background: #38bdf8; transition: width 0.25s; }
    .top-meta { display: flex; justify-content: space-between; font-size: 14px; color: #cbd5e1; margin-bottom: 10px; }
    .q-box { font-size: 18px; line-height: 1.5; margin: 12px 0 16px; font-weight: 600; }
    .result { margin-top: 18px; padding: 16px; border-radius: 12px; background: #0f172a; border-left: 4px solid #38bdf8; }
    .result.ok { border-left-color: #22c55e; }
    .result.bad { border-left-color: #ef4444; }
    .badge { display: inline-block; padding: 4px 10px; border-radius: 999px; font-size: 13px; font-weight: 700; margin-bottom: 8px; }
    .badge.ok { background: rgba(34,197,94,0.18); color: #4ade80; }
    .badge.bad { background: rgba(239,68,68,0.18); color: #f87171; }
    .err { color: #f87171; margin-top: 10px; font-size: 14px; }
  </style>
</head>
<body>
  <div class="container">
    <h1>Đố Vui Đa Môn Cấp 2</h1>
    <p class="sub">Toán, Ngữ văn, Tiếng Anh, KHTN, Lịch sử, Địa lý, GDCD, Tin học, Công nghệ • Kho 100 câu • Mỗi lượt 10 câu ngẫu nhiên</p>

    <div id="setupView">
      <label>Chọn nhanh môn học:</label>
      <div class="chips" id="chipsBox">${chipsHtml}</div>

      <label for="topicInput">Hoặc nhập môn / chủ đề cấp 2:</label>
      <input id="topicInput" type="text" value="Tổng hợp tất cả các môn" placeholder="Ví dụ: Toán, Ngữ văn, Tiếng Anh, KHTN, Lịch sử, Địa lý, GDCD, Tin học, Công nghệ..." />
      <button id="startBtn" class="btn" onclick="startQuiz()">Bắt đầu lượt 10 câu</button>
      <div id="setupErr" class="err"></div>
    </div>

    <div id="playView" class="hidden">
      <div class="bar-wrap"><div id="progressBar" class="bar"></div></div>
      <div class="top-meta">
        <span id="qCounter">Câu 1 / 10</span>
        <span id="scoreCounter">Điểm: 0 / 100</span>
      </div>
      <div id="qText" class="q-box"></div>
      <textarea id="ansInput" rows="3" placeholder="Nhập đáp án của bạn..."></textarea>
      <div>
        <button id="submitBtn" class="btn" onclick="submitAnswer()">Nộp bài</button>
        <button id="nextBtn" class="btn btn-next hidden" onclick="nextQuestion()">Câu tiếp theo</button>
      </div>
      <div id="playErr" class="err"></div>

      <div id="resultCard" class="result hidden">
        <div id="resultBadge" class="badge"></div>
        <div id="graderTag" style="font-size: 12px; color: #94a3b8; margin-bottom: 6px;"></div>
        <p id="feedbackText" style="margin: 6px 0;"></p>
        <p style="margin: 6px 0; color: #cbd5e1;"><b>Đáp án chuẩn:</b> <span id="correctText"></span></p>
      </div>
    </div>

    <div id="endView" class="hidden">
      <h2>Hoàn thành lượt chơi!</h2>
      <p id="finalSummary" style="font-size: 18px; margin: 12px 0 18px;"></p>
      <button class="btn" onclick="location.reload()">Chơi lượt mới (10 câu khác)</button>
    </div>
  </div>

  <script>
    let questions = [];
    let idx = 0;
    let totalScore = 0;
    let isCurrentAnswered = false;
    let isSubmitting = false;

    function selectSubject(name) {
      document.getElementById("topicInput").value = name;
      document.querySelectorAll(".chip").forEach((el) => {
        el.classList.toggle("active", el.textContent === name);
      });
    }

    async function startQuiz() {
      const err = document.getElementById("setupErr");
      const btn = document.getElementById("startBtn");
      err.textContent = "";
      btn.disabled = true;
      btn.textContent = "Đang tải 10 câu...";
      try {
        const topic = document.getElementById("topicInput").value.trim() || "Tổng hợp tất cả các môn";
        const res = await fetch("/api/start", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ topic })
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Không thể bắt đầu lượt chơi.");

        questions = data.questions || [];
        idx = 0;
        totalScore = 0;
        document.getElementById("setupView").classList.add("hidden");
        document.getElementById("playView").classList.remove("hidden");
        renderQuestion();
      } catch (e) {
        err.textContent = e.message;
      } finally {
        btn.disabled = false;
        btn.textContent = "Bắt đầu lượt 10 câu";
      }
    }

    function renderQuestion() {
      isCurrentAnswered = false;
      isSubmitting = false;
      const item = questions[idx];
      document.getElementById("playErr").textContent = "";
      document.getElementById("qCounter").textContent = "Câu " + (idx + 1) + " / " + questions.length;
      document.getElementById("scoreCounter").textContent = "Điểm: " + totalScore + " / " + (questions.length * 10);
      document.getElementById("progressBar").style.width = (((idx + 1) / questions.length) * 100) + "%";
      document.getElementById("qText").textContent = item.question;

      const ansEl = document.getElementById("ansInput");
      ansEl.value = "";
      ansEl.disabled = false;
      ansEl.focus();

      const subBtn = document.getElementById("submitBtn");
      subBtn.disabled = false;
      subBtn.textContent = "Nộp bài";

      document.getElementById("nextBtn").classList.add("hidden");
      document.getElementById("resultCard").classList.add("hidden");
    }

    async function submitAnswer() {
      if (isCurrentAnswered || isSubmitting) return;
      const err = document.getElementById("playErr");
      err.textContent = "";

      const ansEl = document.getElementById("ansInput");
      const userAnswer = ansEl.value.trim();
      if (!userAnswer) {
        err.textContent = "Vui lòng nhập đáp án trước khi nộp bài.";
        return;
      }

      isSubmitting = true;
      const subBtn = document.getElementById("submitBtn");
      subBtn.disabled = true;
      subBtn.textContent = "AI đang chấm...";

      try {
        const res = await fetch("/api/grade", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ item: questions[idx], userAnswer })
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Lỗi chấm điểm.");

        isCurrentAnswered = true;
        ansEl.disabled = true;

        const pts = Number(data.score) || 0;
        totalScore += pts;
        document.getElementById("scoreCounter").textContent = "Điểm: " + totalScore + " / " + (questions.length * 10);

        const card = document.getElementById("resultCard");
        const badge = document.getElementById("resultBadge");
        card.classList.remove("hidden", "ok", "bad");
        badge.classList.remove("ok", "bad");

        if (data.isCorrect) {
          card.classList.add("ok");
          badge.classList.add("ok");
          badge.textContent = "+" + pts + " điểm • Đạt";
        } else {
          card.classList.add("bad");
          badge.classList.add("bad");
          badge.textContent = "+" + pts + " điểm • Chưa đạt";
        }

        document.getElementById("graderTag").textContent = data.gradedBy ? ("Người chấm: " + data.gradedBy) : "";
        document.getElementById("feedbackText").textContent = data.feedback || "";
        document.getElementById("correctText").textContent = data.correctedAnswer || "";
        document.getElementById("nextBtn").classList.remove("hidden");
      } catch (e) {
        err.textContent = e.message;
        subBtn.disabled = false;
        subBtn.textContent = "Nộp bài";
      } finally {
        isSubmitting = false;
      }
    }

    function nextQuestion() {
      if (!isCurrentAnswered) return;
      idx++;
      if (idx < questions.length) {
        renderQuestion();
      } else {
        document.getElementById("playView").classList.add("hidden");
        document.getElementById("endView").classList.remove("hidden");
        document.getElementById("finalSummary").textContent =
          "Tổng điểm của bạn: " + totalScore + " / " + (questions.length * 10) + " điểm.";
      }
    }
  </script>
</body>
</html>`);
});

app.post("/api/start", (req, res) => {
  const topic = String(req.body?.topic || "Tổng hợp tất cả các môn").trim();
  const bank = buildBank(topic);
  const copy = [...bank];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  res.json({ questions: copy.slice(0, 10) });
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

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log("Server running on port", PORT);
});
