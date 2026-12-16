const express = require("express");
const app = express();
app.use(express.json());

const GROQ_API_KEY = String(process.env.GROQ_API_KEY || process.env.AI_API_KEY || "").trim();
const GROQ_MODEL = String(process.env.GROQ_MODEL || "llama-3.1-8b-instant").trim();
const GROQ_CHAT_URL = "https://api.groq.com/openai/v1/chat/completions";

const BANK_CACHE = new Map();
const LEADERBOARD = new Map(); // key: tên thường -> { name, score, subject, playedAt }

const SUBJECT_BANKS = {
  "Ngữ văn": [
    { q: "Từ láy trong câu 'Trăng sáng vằng vặc trên cao' là từ nào?", kw: ["vằng vặc"], ans: "Từ láy trong câu là 'vằng vặc' (láy âm v, có sắc thái gợi tả ánh trăng sáng tỏ, trong trẻo)." },
    { q: "Biện pháp tu từ trong câu 'Mặt trời xuống biển như hòn lửa' là gì?", kw: ["so sánh"], ans: "Tác giả sử dụng biện pháp tu từ so sánh ('Mặt trời' được ví với 'hòn lửa') để làm nổi bật màu đỏ rực và sức nóng của mặt trời lúc hoàng hôn." },
    { q: "Nêu một thành ngữ quen thuộc trong tiếng Việt và ý nghĩa của nó.", kw: ["thành ngữ", "lên thác xuống ghềnh", "ăn quả nhớ kẻ trồng cây", "nước đổ đầu vịt", "chân cứng đá mềm"], ans: "Ví dụ: 'Ăn quả nhớ kẻ trồng cây' — nhắc nhở chúng ta phải biết ơn những người đã tạo nên thành quả cho mình hưởng." },
    { q: "Từ đồng nghĩa với 'siêng năng' là gì?", kw: ["chăm chỉ", "cần cù", "chịu khó"], ans: "Các từ đồng nghĩa gần nghĩa với 'siêng năng' gồm: chăm chỉ, cần cù, chịu khó." },
    { q: "Từ trái nghĩa với 'đoàn kết' là gì?", kw: ["chia rẽ", "mâu thuẫn", "lục đục", "bè phái"], ans: "Từ trái nghĩa với 'đoàn kết' là 'chia rẽ' (hoặc mâu thuẫn, mất đoàn kết)." },
    { q: "Nhân hóa là gì? Nêu tác dụng của biện pháp nhân hóa.", kw: ["nhân hóa", "sinh động", "gợi hình", "gợi cảm", "gần gũi"], ans: "Nhân hóa là gọi hoặc tả sự vật, con vật, cây cối bằng những từ ngữ vốn dùng cho con người, giúp thế giới tự nhiên trở nên sinh động, có hồn và gần gũi hơn." },
    { q: "Câu ghép là câu có cấu tạo như thế nào?", kw: ["hai hoặc nhiều vế", "nhiều vế", "cụm chủ vị"], ans: "Câu ghép là câu do hai hoặc nhiều cụm chủ - vị không bao chứa nhau tạo thành, mỗi vế thường thể hiện một ý." },
    { q: "Điểm khác nhau cơ bản giữa từ Hán Việt và từ thuần Việt là gì?", kw: ["hán việt", "thuần việt", "gốc hán", "gốc việt"], ans: "Từ thuần Việt có gốc Việt lâu đời trong ngôn ngữ hằng ngày, còn từ Hán Việt được cấu tạo từ các yếu tố gốc Hán đọc theo âm Hán Việt." },
    { q: "Thể thơ lục bát gồm mấy chữ mỗi dòng và gieo vần ra sao?", kw: ["6", "8", "sáu", "tám", "vần"], ans: "Thơ lục bát gồm một dòng 6 chữ và một dòng 8 chữ nối tiếp nhau; tiếng thứ 6 của dòng 6 vần với tiếng thứ 6 của dòng 8, và tiếng thứ 8 của dòng 8 vần với tiếng thứ 6 của dòng 6 tiếp theo." },
    { q: "Câu chủ đề trong đoạn văn có tác dụng gì?", kw: ["nêu ý chính", "khái quát", "chủ đề"], ans: "Câu chủ đề nêu ý khái quát nhất, định hướng nội dung chính cho toàn bộ đoạn văn." },
    { q: "Thế nào là nghĩa gốc và nghĩa chuyển của từ?", kw: ["nghĩa gốc", "nghĩa chuyển", "ban đầu", "phái sinh"], ans: "Nghĩa gốc là nghĩa xuất hiện từ đầu làm cơ sở cho các nghĩa khác; nghĩa chuyển là nghĩa hình thành trên cơ sở nghĩa gốc." },
    { q: "Dấu gạch ngang trong câu thường dùng để làm gì?", kw: ["lời nói", "đối thoại", "bộ phận giải thích", "liệt kê"], ans: "Dấu gạch ngang thường dùng để đánh dấu lời nói trực tiếp của nhân vật, chú thích/giải thích thêm hoặc liệt kê các ý." }
  ],
  "Tiếng Anh": [
    { q: "Chia động từ: 'She usually (go) to school by bike.'", kw: ["goes"], ans: "Đáp án đúng là 'goes'. Trạng từ 'usually' báo hiệu thì hiện tại đơn, chủ ngữ 'She' ngôi thứ ba số ít nên động từ thêm '-es'." },
    { q: "Chuyển sang bị động: 'They plant trees every spring.'", kw: ["trees are planted every spring", "trees are planted"], ans: "Đáp án đúng là 'Trees are planted every spring.' (Hiện tại đơn bị động: am/is/are + V3/ed)." },
    { q: "Điền giới từ: 'I am interested ___ reading books.'", kw: ["in"], ans: "Đáp án đúng là 'in' theo cấu trúc 'be interested in + V-ing/danh từ' (thích thú, quan tâm đến)." },
    { q: "Từ trái nghĩa với 'expensive' trong tiếng Anh là gì?", kw: ["cheap", "inexpensive"], ans: "Từ trái nghĩa với 'expensive' (đắt đỏ) là 'cheap' (rẻ)." },
    { q: "Chia động từ: 'Yesterday, we (visit) the museum.'", kw: ["visited"], ans: "Đáp án đúng là 'visited'. Dấu hiệu 'Yesterday' cho biết hành động đã xảy ra và kết thúc trong quá khứ đơn." },
    { q: "Điền từ để hỏi: '___ do you play football? - Twice a week.'", kw: ["how often"], ans: "Đáp án đúng là 'How often' (bao lâu một lần), dùng để hỏi về tần suất." },
    { q: "So sánh hơn của tính từ ngắn 'fast' là gì?", kw: ["faster"], ans: "Dạng so sánh hơn của 'fast' là 'faster' (nhanh hơn)." },
    { q: "Điền mạo từ: 'He is ___ honest boy.'", kw: ["an"], ans: "Đáp án đúng là 'an' vì từ 'honest' phát âm bắt đầu bằng nguyên âm /ɒ/ (chữ 'h' câm)." },
    { q: "Dạng quá khứ phân từ (V3) của động từ 'write' là gì?", kw: ["written"], ans: "Quá khứ phân từ (V3) của 'write' là 'written' (write - wrote - written)." },
    { q: "Dịch sang tiếng Anh: 'Đọc sách rất có ích.'", kw: ["reading books is useful", "reading books is very useful", "reading is helpful", "reading books is helpful"], ans: "Có thể dịch là: 'Reading books is very useful.' hoặc 'Reading books is helpful.'." },
    { q: "Điền giới từ chỉ thời gian: 'We have English ___ Monday.'", kw: ["on"], ans: "Đáp án đúng là 'on' vì 'Monday' là thứ trong tuần." },
    { q: "Tìm từ đồng nghĩa với 'happy' trong tiếng Anh.", kw: ["glad", "joyful", "pleased", "cheerful"], ans: "Các từ đồng nghĩa phổ biến với 'happy' là 'glad', 'joyful', 'cheerful'." }
  ],
  "KHTN": [
    { q: "Công thức hóa học của nước là gì?", kw: ["h2o"], ans: "Công thức hóa học của nước là H2O (gồm 2 nguyên tử hiđrô liên kết với 1 nguyên tử oxi)." },
    { q: "Đơn vị đo cường độ dòng điện trong hệ SI là gì?", kw: ["ampe"], ans: "Đơn vị đo cường độ dòng điện trong hệ SI là Ampe (ký hiệu là A)." },
    { q: "Khí nào chiếm tỉ lệ thể tích lớn nhất trong không khí khô?", kw: ["nitơ", "nitrogen", "n2"], ans: "Khí nitơ (N2) chiếm khoảng 78% thể tích không khí khô, nhiều nhất trong các chất khí." },
    { q: "Cơ quan nào của thực vật chủ yếu thực hiện quá trình quang hợp?", kw: ["lá", "lá cây"], ans: "Lá cây là cơ quan chủ yếu thực hiện quang hợp nhờ các tế bào chứa chất diệp lục." },
    { q: "Công thức tính vận tốc trung bình khi đi quãng đường s trong thời gian t là gì?", kw: ["v = s/t", "v=s/t", "s : t", "s/t"], ans: "Vận tốc trung bình tính theo công thức v = s / t (quãng đường chia cho thời gian)." },
    { q: "Nguyên tố hóa học có ký hiệu 'Fe' là gì?", kw: ["sắt", "iron"], ans: "Ký hiệu hóa học 'Fe' là của nguyên tố sắt (Ferrum)." },
    { q: "Ánh sáng trắng khi truyền qua lăng kính bị tách thành các dải màu nào?", kw: ["cầu vồng", "đỏ cam vàng lục lam chàm tím", "nhiều màu"], ans: "Ánh sáng trắng qua lăng kính bị tán sắc thành dải màu biến thiên liên tục như cầu vồng (từ đỏ đến tím)." },
    { q: "Tế bào là đơn vị cấu tạo cơ bản của mọi cơ thể sống. Nhận định này đúng hay sai?", kw: ["đúng"], ans: "Nhận định này đúng. Mọi cơ thể sinh vật đều được cấu tạo từ tế bào." },
    { q: "Khí nào cần thiết cho sự hô hấp của sinh vật và duy trì sự cháy?", kw: ["oxi", "oxygen", "o2"], ans: "Khí oxi (O2) cần thiết cho quá trình hô hấp và duy trì sự cháy." },
    { q: "Trong đoạn mạch nối tiếp, cường độ dòng điện qua các điện trở có đặc điểm gì?", kw: ["bằng nhau", "như nhau"], ans: "Trong đoạn mạch nối tiếp, cường độ dòng điện có giá trị như nhau tại mọi vị trí (I = I1 = I2 = ...)." },
    { q: "Quá trình chất lỏng chuyển sang thể khí ở mặt thoáng và trong lòng chất lỏng gọi là gì?", kw: ["bay hơi", "sôi"], ans: "Sự chuyển từ thể lỏng sang thể khí gọi là bay hơi (khi xảy ra cả ở mặt thoáng lẫn trong lòng chất lỏng ở nhiệt độ sôi gọi là sôi)." },
    { q: "Bộ phận nào của tế bào thực vật giúp giữ hình dạng cố định và bảo vệ tế bào?", kw: ["thành tế bào", "vách tế bào"], ans: "Thành tế bào (vách tế bào) giúp bảo vệ và duy trì hình dạng đặc trưng của tế bào thực vật." }
  ],
  "Lịch sử": [
    { q: "Cuộc khởi nghĩa Hai Bà Trưng diễn ra vào năm nào?", kw: ["40"], ans: "Khởi nghĩa Hai Bà Trưng bùng nổ vào mùa xuân năm 40 (sau Công nguyên)." },
    { q: "Chiến thắng Bạch Đằng năm 938 gắn liền với vị anh hùng dân tộc nào?", kw: ["ngô quyền"], ans: "Chiến thắng Bạch Đằng năm 938 do Ngô Quyền lãnh đạo, chấm dứt thời kỳ Bắc thuộc." },
    { q: "Thăng Long trở thành kinh đô nước ta dưới triều đại nào vào năm 1010?", kw: ["lý", "nhà lý", "lý công uẩn"], ans: "Năm 1010, vua Lý Thái Tổ (Lý Công Uẩn) ban Chiếu dời đô, đưa kinh đô về Thăng Long dưới triều Lý." },
    { q: "Hội nghị Diên Hồng diễn ra dưới triều đại nào để bàn kế đánh giặc Nguyên - Mông?", kw: ["trần", "nhà trần"], ans: "Hội nghị Diên Hồng diễn ra dưới thời nhà Trần, thể hiện tinh thần đồng lòng đánh giặc của quân và dân ta." },
    { q: "Chiến thắng Điện Biên Phủ diễn ra vào năm nào?", kw: ["1954"], ans: "Chiến thắng lịch sử Điện Biên Phủ diễn ra năm 1954, tạo bước ngoặt kết thúc kháng chiến chống thực dân Pháp." },
    { q: "Ngày Cách mạng Tháng Tám thành công ở Hà Nội là ngày nào?", kw: ["19/8/1945", "19-8-1945", "19 tháng 8 năm 1945", "19/8"], ans: "Nhân dân Hà Nội khởi nghĩa giành chính quyền thắng lợi vào ngày 19/8/1945." },
    { q: "Vua Quang Trung (Nguyễn Huệ) đại phá quân Thanh vào dịp đầu xuân năm nào?", kw: ["1789", "kỷ dậu"], ans: "Quang Trung - Nguyễn Huệ đại phá quân Thanh vào mùa xuân năm Kỷ Dậu (1789)." },
    { q: "Tổ chức Liên Hợp Quốc được thành lập sau sự kiện lịch sử lớn nào?", kw: ["chiến tranh thế giới thứ hai", "thế chiến ii", "thế chiến 2"], ans: "Liên Hợp Quốc ra đời năm 1945 sau Chiến tranh thế giới thứ hai nhằm duy trì hòa bình và an ninh quốc tế." },
    { q: "Ai là người đọc bản Tuyên ngôn Độc lập khai sinh nước Việt Nam Dân chủ Cộng hòa năm 1945?", kw: ["hồ chí minh", "bác hồ"], ans: "Chủ tịch Hồ Chí Minh đã đọc bản Tuyên ngôn Độc lập ngày 2/9/1945 tại quảng trường Ba Đình." },
    { q: "Cuộc kháng chiến chống quân xâm lược Mông - Nguyên lần thứ ba diễn ra vào năm nào?", kw: ["1288"], ans: "Cuộc kháng chiến chống quân Nguyên lần thứ ba kết thúc thắng lợi vào năm 1288 với chiến thắng Bạch Đằng." }
  ],
  "Địa lý": [
    { q: "Việt Nam nằm ở bán cầu Bắc và thuộc khu vực nào của châu Á?", kw: ["đông nam á"], ans: "Việt Nam nằm ở rìa phía đông bán đảo Đông Dương, thuộc khu vực Đông Nam Á." },
    { q: "Đường xích đạo có vĩ độ là bao nhiêu độ?", kw: ["0"], ans: "Đường xích đạo là vĩ tuyến gốc nên có vĩ độ là 0°." },
    { q: "Gió mùa mùa hạ ở nước ta thường thổi theo hướng nào là chủ yếu?", kw: ["tây nam", "đông nam"], ans: "Vào mùa hạ, nước ta chịu ảnh hưởng chủ yếu của gió hướng Tây Nam và Đông Nam thổi từ biển vào." },
    { q: "Hệ thống sông lớn nào bồi đắp nên Đồng bằng sông Cửu Long?", kw: ["mê công", "mê kông", "tiền", "hậu"], ans: "Hệ thống sông Mê Công (với hai nhánh sông Tiền và sông Hậu) bồi đắp phù sa cho Đồng bằng sông Cửu Long." },
    { q: "Châu lục nào có diện tích lớn nhất thế giới?", kw: ["châu á"], ans: "Châu Á là châu lục rộng lớn nhất thế giới cả về diện tích lẫn dân số." },
    { q: "Đại dương nào có diện tích lớn nhất Trái Đất?", kw: ["thái bình dương"], ans: "Thái Bình Dương là đại dương lớn nhất Trái Đất." },
    { q: "Khí hậu nước ta mang tính chất gì?", kw: ["nhiệt đới ẩm gió mùa"], ans: "Khí hậu Việt Nam có tính chất nhiệt đới ẩm gió mùa, nóng ẩm và phân hóa theo mùa cũng như theo độ cao." },
    { q: "Dãy núi nào cao và đồ sộ nhất nước ta?", kw: ["hoàng liên sơn"], ans: "Hoàng Liên Sơn là dãy núi cao và đồ sộ nhất Việt Nam, có đỉnh Phanxipăng." },
    { q: "Đồng bằng nào lớn nhất nước ta?", kw: ["đồng bằng sông cửu long", "sông cửu long", "nam bộ"], ans: "Đồng bằng sông Cửu Long là đồng bằng châu thổ lớn nhất nước ta." },
    { q: "Vùng biển nước ta tiếp giáp với đại dương nào?", kw: ["thái bình dương", "biển đông"], ans: "Vùng biển nước ta là Biển Đông, thông ra Thái Bình Dương." }
  ],
  "GDCD": [
    { q: "Tôn trọng pháp luật thể hiện phẩm chất nào của người công dân?", kw: ["kỷ cương", "trách nhiệm", "tự giác", "chấp hành"], ans: "Tôn trọng pháp luật thể hiện ý thức kỷ cương, trách nhiệm và sự tự giác chấp hành quy định chung." },
    { q: "Quyền và nghĩa vụ học tập của công dân được ghi nhận trong văn bản pháp luật cao nhất nào?", kw: ["hiến pháp"], ans: "Hiến pháp là đạo luật gốc cao nhất quy định quyền và nghĩa vụ cơ bản của công dân, trong đó có học tập." },
    { q: "Thế nào là sống tự lập?", kw: ["tự làm", "tự lo liệu", "không ỷ lại", "không dựa dẫm"], ans: "Sống tự lập là tự mình suy nghĩ, chủ động làm lấy và lo liệu công việc của bản thân mà không ỷ lại vào người khác." },
    { q: "Hành vi nào góp phần bảo vệ môi trường trong trường học?", kw: ["phân loại rác", "bỏ rác đúng nơi", "trồng cây", "tiết kiệm điện", "giữ vệ sinh"], ans: "Bỏ rác đúng nơi quy định, giữ gìn vệ sinh trường lớp, trồng và chăm sóc cây xanh là những việc làm thiết thực bảo vệ môi trường." },
    { q: "Đội mũ bảo hiểm đạt chuẩn khi đi xe đạp điện, xe máy có tác dụng gì?", kw: ["an toàn", "bảo vệ tính mạng", "bảo vệ đầu", "chấn thương"], ans: "Đội mũ bảo hiểm đúng chuẩn giúp giảm thiểu chấn thương vùng đầu, bảo vệ tính mạng và sức khỏe khi xảy ra va chạm." },
    { q: "Tinh thần đoàn kết mang lại lợi ích gì cho tập thể?", kw: ["hỗ trợ", "cùng nhau", "vượt qua", "sức mạnh", "gắn kết"], ans: "Đoàn kết tạo nên sức mạnh chung, giúp mọi người hỗ trợ nhau và vượt qua khó khăn hiệu quả hơn." },
    { q: "Khi gặp người gặp hoạn nạn hoặc khó khăn, thái độ nhân ái thể hiện như thế nào?", kw: ["giúp đỡ", "cảm thông", "chia sẻ", "quan tâm"], ans: "Lòng nhân ái thể hiện qua sự cảm thông, chia sẻ và sẵn sàng giúp đỡ người khác trong khả năng của mình." },
    { q: "Giữ chữ tín trong học tập và cuộc sống có ý nghĩa gì?", kw: ["tin cậy", "uy tín", "lời hứa", "trách nhiệm"], ans: "Giữ chữ tín giúp xây dựng niềm tin, uy tín cá nhân và duy trì các mối quan hệ tốt đẹp." }
  ],
  "Tin học": [
    { q: "Thiết bị nào sau đây là thiết bị nhập dữ liệu phổ biến của máy tính?", kw: ["bàn phím", "chuột", "micro", "máy quét"], ans: "Bàn phím và chuột (cùng micro, máy quét) là các thiết bị nhập giúp đưa dữ liệu và lệnh vào máy tính." },
    { q: "Thiết bị nào xuất thông tin để người dùng quan sát hoặc nghe?", kw: ["màn hình", "loa", "máy chiếu", "máy in"], ans: "Màn hình, máy chiếu, loa hoặc máy in là các thiết bị xuất thông tin từ máy tính ra ngoài." },
    { q: "Tổ hợp phím tắt nào thường dùng để sao chép nội dung?", kw: ["ctrl + c", "ctrl+c"], ans: "Tổ hợp phím Ctrl + C dùng để sao chép (Copy) dữ liệu đã chọn." },
    { q: "Tổ hợp phím tắt nào thường dùng để dán nội dung đã sao chép?", kw: ["ctrl + v", "ctrl+v"], ans: "Tổ hợp phím Ctrl + V dùng để dán (Paste) nội dung vào vị trí mới." },
    { q: "Mật khẩu như thế nào được xem là an toàn hơn?", kw: ["dài", "chữ hoa", "chữ thường", "số", "ký tự đặc biệt", "khó đoán"], ans: "Mật khẩu an toàn nên đủ dài và kết hợp nhiều loại ký tự (chữ hoa, chữ thường, chữ số, ký tự đặc biệt), tránh dùng thông tin cá nhân dễ đoán." },
    { q: "Thư mục (Folder) trong máy tính có tác dụng gì?", kw: ["tổ chức", "sắp xếp", "lưu trữ", "tệp"], ans: "Thư mục dùng để phân loại, sắp xếp và lưu trữ các tệp tin một cách khoa học, dễ tìm kiếm." },
    { q: "Trước khi mở một đường link lạ nhận được qua mạng, bạn nên làm gì để đảm bảo an toàn thông tin?", kw: ["kiểm tra", "cẩn thận", "không mở", "xác minh"], ans: "Cần thận trọng xác minh nguồn gửi và tránh bấm vào liên kết đáng ngờ để phòng tránh lừa đảo hoặc mã độc." },
    { q: "Tổ hợp phím Ctrl + Z thường dùng để làm gì trong soạn thảo văn bản?", kw: ["hoàn tác", "quay lại", "undo"], ans: "Ctrl + Z dùng để hoàn tác (khôi phục lại thao tác ngay trước đó)." }
  ],
  "Công nghệ": [
    { q: "Trước khi kiểm tra hoặc sửa chữa thiết bị điện gia dụng, cần làm gì đầu tiên?", kw: ["ngắt nguồn điện", "cắt cầu dao", "rút phích cắm", "tắt aptomat"], ans: "Cần ngắt hoàn toàn nguồn điện (rút phích cắm hoặc ngắt cầu dao/aptomat) để đảm bảo an toàn, tránh bị điện giật." },
    { q: "Kim loại nào thường được dùng làm lõi dây dẫn điện phổ biến?", kw: ["đồng", "nhôm"], ans: "Đồng và nhôm là hai kim loại có tính dẫn điện tốt nên thường dùng làm lõi dây dẫn điện." },
    { q: "Trồng cây xanh quanh nhà và sân trường mang lại lợi ích gì?", kw: ["mát mẻ", "lọc không khí", "bóng mát", "cảnh quan", "giảm ồn"], ans: "Cây xanh giúp tạo bóng mát, điều hòa không khí, giảm bụi và tiếng ồn, làm đẹp không gian sống." },
    { q: "Khi sử dụng dao, kéo hoặc dụng cụ cầm tay cần lưu ý điều gì?", kw: ["an toàn", "cẩn thận", "đúng cách"], ans: "Cần cầm nắm và thao tác đúng kỹ thuật, tập trung chú ý, không đùa nghịch và cất gọn sau khi sử dụng." },
    { q: "Tiết kiệm điện năng trong gia đình đem lại lợi ích gì?", kw: ["giảm chi phí", "môi trường", "tài nguyên", "tiền điện"], ans: "Tiết kiệm điện giúp giảm chi phí sinh hoạt cho gia đình, giảm phát thải và bảo vệ nguồn tài nguyên năng lượng." },
    { q: "Vì sao không nên chạm tay ướt vào công tắc hoặc ổ cắm điện?", kw: ["điện giật", "dẫn điện", "nguy hiểm"], ans: "Nước làm giảm điện trở và tăng nguy cơ dẫn điện qua cơ thể, dễ gây tai nạn điện giật rất nguy hiểm." }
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
  const mode = index % 5;
  if (mode === 0) {
    const a = 2 + (index % 7);
    const x = ((index * 3) % 19) - 8;
    const b = ((index * 5) % 15) - 7;
    const c = a * x + b;
    const sign = b >= 0 ? `+ ${b}` : `- ${Math.abs(b)}`;
    return {
      subject: "Toán",
      type: "math",
      question: `[Toán] Giải tìm x: ${a}x ${sign} = ${c}`,
      answerValue: x,
      answerDisplay: `${x} — Ta chuyển vế: ${a}x = ${c} - (${b}) = ${c - b}, suy ra x = ${x}.`
    };
  }
  if (mode === 1) {
    const d = 6 + (index % 14);
    const r = 3 + (index % 9);
    const area = d * r;
    return {
      subject: "Toán",
      type: "math",
      question: `[Toán] Hình chữ nhật có chiều dài ${d} cm và chiều rộng ${r} cm. Diện tích hình chữ nhật là bao nhiêu cm²?`,
      answerValue: area,
      answerDisplay: `${area} cm² — Diện tích hình chữ nhật bằng chiều dài nhân chiều rộng: ${d} × ${r} = ${area} (cm²).`
    };
  }
  if (mode === 2) {
    const pct = [10, 15, 20, 25, 50][index % 5];
    const baseNum = [80, 100, 120, 160, 200][index % 5];
    const val = (baseNum * pct) / 100;
    return {
      subject: "Toán",
      type: "math",
      question: `[Toán] Tính ${pct}% của ${baseNum}.`,
      answerValue: val,
      answerDisplay: `${val} — ${pct}% của ${baseNum} bằng ${baseNum} × ${pct} : 100 = ${val}.`
    };
  }
  if (mode === 3) {
    const k = 2 + (index % 11);
    const sq = k * k;
    return {
      subject: "Toán",
      type: "math",
      question: `[Toán] Tính căn bậc hai số học của ${sq}.`,
      answerValue: k,
      answerDisplay: `${k} — Vì ${k}² = ${sq} và ${k} ≥ 0 nên căn bậc hai số học của ${sq} là ${k}.`
    };
  }
  const base = 2 + (index % 5);
  const exp = 2 + (index % 3);
  const add = 3 + (index % 12);
  const ans = Math.pow(base, exp) + add;
  return {
    subject: "Toán",
    type: "math",
    question: `[Toán] Tính giá trị biểu thức: ${base}^${exp} + ${add}.`,
    answerValue: ans,
    answerDisplay: `${ans} — Ta có ${base}^${exp} = ${Math.pow(base, exp)}, cộng thêm ${add} được ${ans}.`
  };
}

function buildBank(topic) {
  const subject = detectSubject(topic);
  const cacheKey = `${subject.toLowerCase()}::${String(topic || "").trim().toLowerCase()}`;
  if (BANK_CACHE.has(cacheKey)) return BANK_CACHE.get(cacheKey);

  const list = [];
  const seenQuestions = new Set();
  const textSubjects = Object.keys(SUBJECT_BANKS);

  function pushUnique(entry) {
    const norm = String(entry.question || "").trim().toLowerCase();
    if (!norm || seenQuestions.has(norm) || list.length >= 100) return false;
    seenQuestions.add(norm);
    list.push({ id: list.length + 1, ...entry });
    return true;
  }

  let step = 1;
  let guard = 0;
  while (list.length < 100 && guard < 2000) {
    guard++;
    if (subject === "Toán") {
      pushUnique(makeMathQuestion(step));
    } else if (subject === "Tổng hợp tất cả các môn") {
      if (step % 5 === 0) {
        pushUnique(makeMathQuestion(step));
      } else {
        const subName = textSubjects[step % textSubjects.length];
        const pool = SUBJECT_BANKS[subName];
        const item = pool[step % pool.length];
        const round = Math.floor(step / (textSubjects.length * pool.length)) + 1;
        const suffix = round > 1 ? ` (Câu hỏi mở rộng số ${round})` : "";
        pushUnique({
          subject: subName,
          type: "text",
          question: `[${subName}] ${item.q}${suffix}`,
          keywords: item.kw,
          answerDisplay: item.ans
        });
      }
    } else {
      const pool = SUBJECT_BANKS[subject];
      const item = pool[step % pool.length];
      const round = Math.floor(step / pool.length) + 1;
      const suffix = round > 1 ? ` (Câu hỏi mở rộng số ${round})` : "";
      pushUnique({
        subject,
        type: "text",
        question: `[${subject}] ${item.q}${suffix}`,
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
    return {
      score: 0,
      isCorrect: false,
      feedback: "Bạn chưa nhập câu trả lời nên câu này chưa được tính điểm.",
      correctedAnswer: item.answerDisplay,
      gradedBy: "Hệ thống"
    };
  }

  if (item.type === "math") {
    const cleaned = raw.replace(",", ".").replace(/[^\d.\-/+]/g, "");
    const num = Number(cleaned);
    if (!Number.isNaN(num) && Math.abs(num - item.answerValue) < 0.01) {
      return {
        score: 10,
        isCorrect: true,
        feedback: "Chính xác! Bạn đã tính đúng kết quả của bài toán.",
        correctedAnswer: item.answerDisplay,
        gradedBy: "Hệ thống"
      };
    }
    return {
      score: 0,
      isCorrect: false,
      feedback: "Kết quả chưa chính xác, bạn xem lại cách tính ở phần đáp án chuẩn nhé.",
      correctedAnswer: item.answerDisplay,
      gradedBy: "Hệ thống"
    };
  }

  const low = raw.toLowerCase();
  const hit = (item.keywords || []).find((k) => low.includes(String(k).toLowerCase()));
  if (hit) {
    return {
      score: 10,
      isCorrect: true,
      feedback: "Đúng rồi! Bạn đã trả lời đúng nội dung trọng tâm của câu hỏi.",
      correctedAnswer: item.answerDisplay,
      gradedBy: "Hệ thống"
    };
  }

  return {
    score: 0,
    isCorrect: false,
    feedback: "Câu trả lời chưa nêu được ý chính của câu hỏi nên chưa đạt điểm.",
    correctedAnswer: item.answerDisplay,
    gradedBy: "Hệ thống"
  };
}

async function gradeWithAI(item, userAnswer) {
  if (!GROQ_API_KEY || typeof fetch !== "function") {
    return null;
  }

  const prompt = [
    "Chấm điểm câu trả lời của học sinh cấp 2 theo thang điểm 0-10.",
    "Quy tắc bắt buộc:",
    "- Nếu trả lời sai hoặc thiếu ý chính: score = 0 và isCorrect = false.",
    "- Chỉ khi trả lời đúng: score = 10 và isCorrect = true.",
    "- Trong phần 'feedback', hãy giải thích tự nhiên như giáo viên cấp 2; TUYỆT ĐỐI KHÔNG nhắc tới từ khóa, khớp từ, hay trùng chữ/ký tự.",
    "Trả về DUY NHẤT JSON hợp lệ:",
    '{"score": <0 hoặc 10>, "isCorrect": <true/false>, "feedback": "<nhận xét tự nhiên tiếng Việt>", "correctedAnswer": "<đáp án chuẩn và giải thích tiếng Việt>"}',
    `Câu hỏi: ${item.question}`,
    `Đáp án tham khảo: ${item.answerDisplay || ""}`,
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
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) CLBAI-Quiz/1.3",
        "Accept": "application/json"
      },
      body: JSON.stringify({
        model: GROQ_MODEL,
        temperature: 0.2,
        response_format: { type: "json_object" },
        messages: [
          {
            role: "system",
            content: "Bạn là giáo viên cấp 2 tận tâm. Nhận xét tự nhiên, không nói kiểu liệt kê khớp từ khóa hay trùng chữ, luôn xuất JSON hợp lệ."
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
    const isCorrect = Boolean(parsed.isCorrect);
    const score = isCorrect ? 10 : 0;

    return {
      score,
      isCorrect,
      feedback: String(parsed.feedback || (isCorrect ? "Đúng rồi! Bạn đã trả lời chính xác." : "Chưa đúng ý của câu hỏi.")),
      correctedAnswer: String(parsed.correctedAnswer || item.answerDisplay || ""),
      gradedBy: `AI (${GROQ_MODEL})`
    };
  } catch (_) {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function getSortedLeaderboard() {
  return Array.from(LEADERBOARD.values())
    .sort((a, b) => b.score - a.score || b.updatedAt - a.updatedAt)
    .slice(0, 15);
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
  <title>Đố Vui Đa Môn Cấp 2</title>
  <style>
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: "Segoe UI", Arial, sans-serif;
      background: radial-gradient(circle at top left, #1e3a8a 0%, #0f172a 50%, #090d16 100%);
      color: #f8fafc;
      min-height: 100vh;
      padding: 24px 16px;
    }
    .shell {
      max-width: 980px;
      margin: 0 auto;
      display: grid;
      grid-template-columns: 1.45fr 1fr;
      gap: 20px;
      align-items: start;
    }
    @media (max-width: 820px) {
      .shell { grid-template-columns: 1fr; }
    }
    .panel {
      background: rgba(30, 41, 59, 0.92);
      border: 1px solid rgba(148, 163, 184, 0.22);
      border-radius: 18px;
      padding: 24px;
      box-shadow: 0 22px 50px rgba(0, 0, 0, 0.4);
      backdrop-filter: blur(8px);
    }
    .hero-tag {
      display: inline-block;
      padding: 4px 12px;
      border-radius: 999px;
      background: rgba(56, 189, 248, 0.16);
      color: #7dd3fc;
      font-size: 12px;
      font-weight: 700;
      margin-bottom: 10px;
    }
    h1 { margin: 0 0 6px; font-size: 24px; letter-spacing: -0.2px; }
    h2 { margin: 0 0 12px; font-size: 19px; }
    .sub { margin: 0 0 18px; color: #94a3b8; font-size: 14px; line-height: 1.45; }
    label { display: block; font-size: 13px; font-weight: 700; margin-bottom: 6px; color: #e2e8f0; }
    .chips { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 14px; }
    .chip {
      padding: 6px 12px;
      border-radius: 999px;
      border: 1px solid #475569;
      background: #0f172a;
      color: #e2e8f0;
      font-size: 12.5px;
      cursor: pointer;
      font-weight: 600;
      transition: 0.15s;
    }
    .chip:hover { border-color: #38bdf8; color: #7dd3fc; transform: translateY(-1px); }
    .chip.active { background: #0284c7; border-color: #38bdf8; color: #fff; }
    input, textarea {
      width: 100%;
      padding: 11px 14px;
      border-radius: 11px;
      border: 1px solid #475569;
      background: #0f172a;
      color: #fff;
      font-size: 14.5px;
      margin-bottom: 12px;
    }
    input:focus, textarea:focus { outline: none; border-color: #38bdf8; box-shadow: 0 0 0 3px rgba(56,189,248,0.15); }
    .btn {
      padding: 11px 18px;
      border: none;
      border-radius: 11px;
      font-weight: 700;
      font-size: 14px;
      cursor: pointer;
      background: linear-gradient(135deg, #0ea5e9, #2563eb);
      color: #fff;
      transition: 0.15s;
    }
    .btn:hover:not(:disabled) { filter: brightness(1.08); transform: translateY(-1px); }
    .btn:disabled { opacity: 0.45; cursor: not-allowed; }
    .btn-next { background: linear-gradient(135deg, #22c55e, #15803d); margin-left: 8px; }
    .btn-ghost { background: #0f172a; border: 1px solid #475569; color: #e2e8f0; padding: 7px 12px; font-size: 12.5px; }
    .hidden { display: none; }
    .bar-wrap { width: 100%; height: 8px; background: #0f172a; border-radius: 999px; overflow: hidden; margin-bottom: 14px; }
    .bar { height: 100%; width: 10%; background: linear-gradient(90deg, #38bdf8, #22c55e); transition: width 0.25s; }
    .top-meta { display: flex; justify-content: space-between; font-size: 14px; color: #cbd5e1; margin-bottom: 10px; font-weight: 600; }
    .q-box { font-size: 17.5px; line-height: 1.5; margin: 12px 0 14px; font-weight: 600; color: #f1f5f9; }
    .result { margin-top: 16px; padding: 15px; border-radius: 12px; background: #0f172a; border-left: 4px solid #38bdf8; }
    .result.ok { border-left-color: #22c55e; }
    .result.bad { border-left-color: #ef4444; }
    .badge { display: inline-block; padding: 4px 10px; border-radius: 999px; font-size: 12.5px; font-weight: 700; margin-bottom: 8px; }
    .badge.ok { background: rgba(34,197,94,0.18); color: #4ade80; }
    .badge.bad { background: rgba(239,68,68,0.18); color: #f87171; }
    .err { color: #f87171; margin-top: 10px; font-size: 13.5px; }
    .lb-head { display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px; }
    .lb-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 8px; }
    .lb-item {
      display: flex;
      justify-content: space-between;
      align-items: center;
      background: #0f172a;
      border: 1px solid rgba(148,163,184,0.14);
      border-radius: 11px;
      padding: 10px 12px;
      font-size: 13.5px;
    }
    .lb-rank { font-weight: 800; color: #38bdf8; width: 28px; }
    .lb-name { font-weight: 700; color: #f8fafc; }
    .lb-sub { font-size: 11.5px; color: #94a3b8; }
    .lb-pts { font-weight: 800; color: #4ade80; }
  </style>
</head>
<body>
  <div class="shell">
    <div class="panel">
      <span class="hero-tag">THCS • KHO 100 CÂU • 10 CÂU MỖI LƯỢT</span>
      <h1>Đố Vui Đa Môn Cấp 2</h1>
      <p class="sub">Toán, Ngữ văn, Tiếng Anh, KHTN, Lịch sử, Địa lý, GDCD, Tin học, Công nghệ. Làm sai không cộng điểm, không lặp câu hỏi.</p>

      <div id="setupView">
        <label for="playerNameInput">Tên tài khoản / người chơi:</label>
        <input id="playerNameInput" type="text" maxlength="24" placeholder="Nhập tên của bạn (ví dụ: Minh Anh, Hoàng Nam)..." />

        <label>Chọn nhanh môn học:</label>
        <div class="chips" id="chipsBox">${chipsHtml}</div>

        <label for="topicInput">Hoặc nhập môn / chủ đề cấp 2:</label>
        <input id="topicInput" type="text" value="Tổng hợp tất cả các môn" placeholder="Ví dụ: Toán, Ngữ văn, Tiếng Anh, KHTN..." />

        <button id="startBtn" class="btn" onclick="startQuiz()">Bắt đầu lượt 10 câu</button>
        <div id="setupErr" class="err"></div>
      </div>

      <div id="playView" class="hidden">
        <div class="bar-wrap"><div id="progressBar" class="bar"></div></div>
        <div class="top-meta">
          <span id="playerBadge">Người chơi: ...</span>
          <span id="qCounter">Câu 1 / 10</span>
          <span id="scoreCounter">Điểm: 0 / 100</span>
        </div>
        <div id="qText" class="q-box"></div>
        <textarea id="ansInput" rows="3" placeholder="Nhập câu trả lời của bạn..."></textarea>
        <div>
          <button id="submitBtn" class="btn" onclick="submitAnswer()">Nộp bài</button>
          <button id="nextBtn" class="btn btn-next hidden" onclick="nextQuestion()">Câu tiếp theo</button>
        </div>
        <div id="playErr" class="err"></div>

        <div id="resultCard" class="result hidden">
          <div id="resultBadge" class="badge"></div>
          <p id="feedbackText" style="margin: 6px 0; line-height: 1.45;"></p>
          <p style="margin: 6px 0; color: #cbd5e1; line-height: 1.45;"><b>Đáp án chuẩn:</b> <span id="correctText"></span></p>
        </div>
      </div>

      <div id="endView" class="hidden">
        <h2>Hoàn thành lượt chơi!</h2>
        <p id="finalSummary" style="font-size: 17px; margin: 10px 0 18px; line-height: 1.5;"></p>
        <button class="btn" onclick="location.reload()">Chơi lượt mới (10 câu khác)</button>
      </div>
    </div>

    <div class="panel">
      <div class="lb-head">
        <h2 style="margin: 0;">Bảng Xếp Hạng Online</h2>
        <button type="button" class="btn btn-ghost" onclick="loadLeaderboard()">Cập nhật</button>
      </div>
      <p class="sub" style="margin-bottom: 12px;">Điểm cao nhất của người chơi được ghi nhận trực tuyến theo từng lượt hoàn thành.</p>
      <ul id="lbList" class="lb-list">
        <li class="lb-item"><span style="color:#94a3b8;">Đang tải bảng xếp hạng...</span></li>
      </ul>
    </div>
  </div>

  <script>
    let questions = [];
    let idx = 0;
    let totalScore = 0;
    let isCurrentAnswered = false;
    let isSubmitting = false;
    let currentPlayer = "";
    let currentSubject = "Tổng hợp tất cả các môn";

    const savedName = localStorage.getItem("clbai_player_name") || "";
    if (savedName) {
      document.getElementById("playerNameInput").value = savedName;
    }

    function selectSubject(name) {
      document.getElementById("topicInput").value = name;
      document.querySelectorAll(".chip").forEach((el) => {
        el.classList.toggle("active", el.textContent === name);
      });
    }

    async function loadLeaderboard() {
      const listEl = document.getElementById("lbList");
      try {
        const res = await fetch("/api/leaderboard");
        const data = await res.json();
        const rows = data.leaderboard || [];
        if (!rows.length) {
          listEl.innerHTML = '<li class="lb-item"><span style="color:#94a3b8;">Chưa có người chơi nào ghi điểm. Hãy là người đầu tiên!</span></li>';
          return;
        }
        listEl.innerHTML = rows.map((r, i) => \`
          <li class="lb-item">
            <div style="display:flex;align-items:center;gap:8px;">
              <span class="lb-rank">#\${i + 1}</span>
              <div>
                <div class="lb-name">\${escapeHtml(r.name)}</div>
                <div class="lb-sub">\${escapeHtml(r.subject || "Tổng hợp")}</div>
              </div>
            </div>
            <span class="lb-pts">\${r.score} điểm</span>
          </li>
        \`).join("");
      } catch (_) {
        listEl.innerHTML = '<li class="lb-item"><span style="color:#f87171;">Không tải được bảng xếp hạng.</span></li>';
      }
    }

    function escapeHtml(str) {
      return String(str || "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");
    }

    async function startQuiz() {
      const err = document.getElementById("setupErr");
      const btn = document.getElementById("startBtn");
      err.textContent = "";

      const name = document.getElementById("playerNameInput").value.trim();
      if (!name) {
        err.textContent = "Vui lòng tạo hoặc nhập tên người chơi trước khi bắt đầu.";
        document.getElementById("playerNameInput").focus();
        return;
      }

      currentPlayer = name;
      localStorage.setItem("clbai_player_name", name);
      currentSubject = document.getElementById("topicInput").value.trim() || "Tổng hợp tất cả các môn";

      btn.disabled = true;
      btn.textContent = "Đang chuẩn bị 10 câu...";
      try {
        const res = await fetch("/api/start", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ topic: currentSubject })
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Không thể bắt đầu lượt chơi.");

        questions = data.questions || [];
        idx = 0;
        totalScore = 0;
        document.getElementById("playerBadge").textContent = "Người chơi: " + currentPlayer;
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
      subBtn.textContent = "Đang chấm bài...";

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

        const pts = data.isCorrect ? (Number(data.score) || 10) : 0;
        totalScore += pts;
        document.getElementById("scoreCounter").textContent = "Điểm: " + totalScore + " / " + (questions.length * 10);

        const card = document.getElementById("resultCard");
        const badge = document.getElementById("resultBadge");
        card.classList.remove("hidden", "ok", "bad");
        badge.classList.remove("ok", "bad");

        if (data.isCorrect) {
          card.classList.add("ok");
          badge.classList.add("ok");
          badge.textContent = "+" + pts + " điểm • Chính xác";
        } else {
          card.classList.add("bad");
          badge.classList.add("bad");
          badge.textContent = "0 điểm • Chưa chính xác";
        }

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

    async function finishAndSaveScore() {
      document.getElementById("playView").classList.add("hidden");
      document.getElementById("endView").classList.remove("hidden");
      document.getElementById("finalSummary").textContent =
        currentPlayer + " đạt " + totalScore + " / " + (questions.length * 10) + " điểm ở chủ đề " + currentSubject + ".";

      try {
        await fetch("/api/leaderboard", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name: currentPlayer,
            score: totalScore,
            subject: currentSubject
          })
        });
        await loadLeaderboard();
      } catch (_) {}
    }

    function nextQuestion() {
      if (!isCurrentAnswered) return;
      idx++;
      if (idx < questions.length) {
        renderQuestion();
      } else {
        finishAndSaveScore();
      }
    }

    loadLeaderboard();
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
  const uniqueTen = [];
  const used = new Set();
  for (const q of copy) {
    const key = String(q.question || "").trim().toLowerCase();
    if (!used.has(key)) {
      used.add(key);
      uniqueTen.push(q);
      if (uniqueTen.length === 10) break;
    }
  }
  res.json({ questions: uniqueTen });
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

app.get("/api/leaderboard", (req, res) => {
  res.json({ leaderboard: getSortedLeaderboard() });
});

app.post("/api/leaderboard", (req, res) => {
  const rawName = String(req.body?.name || "").trim().slice(0, 24);
  const subject = String(req.body?.subject || "Tổng hợp tất cả các môn").trim().slice(0, 40);
  const numericScore = Number(req.body?.score);
  if (!rawName || Number.isNaN(numericScore)) {
    return res.status(400).json({ error: "Thiếu tên hoặc điểm hợp lệ." });
  }
  const clampedScore = Math.max(0, Math.min(100, Math.round(numericScore)));
  const key = rawName.toLowerCase();
  const prev = LEADERBOARD.get(key);

  if (!prev || clampedScore >= prev.score) {
    LEADERBOARD.set(key, {
      name: rawName,
      score: prev ? Math.max(prev.score, clampedScore) : clampedScore,
      subject,
      updatedAt: Date.now()
    });
  }
  res.json({ leaderboard: getSortedLeaderboard() });
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log("Server running on port", PORT);
});
