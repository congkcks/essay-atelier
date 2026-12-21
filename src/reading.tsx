import type { Page } from "./seo";
type Lesson = Page & {
  steps: string[];
  example: string;
  question: string;
  answer: string;
  href: string;
  cta: string;
};
export function lessons(count: number[]): Record<string, Lesson> {
  return {
    "/cham-ielts-writing": {
      title: "Chấm IELTS Writing bằng AI",
      description:
        "Đọc điểm ước lượng theo từng tiêu chí và chọn một đoạn cần viết lại trước khi nộp bản tiếp theo.",
      steps: [
        "Chọn đề, viết bài và đăng nhập để gửi chấm trong hạn mức. Giữ lại bản đầu để so sánh.",
        "Đọc nhận xét về mức độ trả lời đề trước khi sửa câu. Với đề hỏi tác động lên sinh viên, câu nói chung về công nghệ chưa chỉ ra ai được lợi.",
        "Thêm cơ chế cụ thể như trong ví dụ. Sau đó kiểm tra liên kết giữa các ý, độ chính xác của từ và cấu trúc ngữ pháp.",
      ],
      example:
        "Online classes are useful. → Recorded lectures let students who work evening shifts review difficult material at their own pace.",
      question: "Điểm này dùng để nộp hồ sơ được không?",
      answer:
        "Điểm AI chỉ giúp tự luyện. Hãy kiểm tra từng gợi ý với đề và ý định của bạn. Bạn có thể xem đề và viết thử miễn phí, số lượt chấm có giới hạn.",
      href: "/write",
      cta: "Mở phòng luyện viết",
    },
    "/task-1-academic": {
      title: "IELTS Writing Task 1 Academic",
      description:
        "Luyện đọc biểu đồ, viết Overview và chọn số liệu so sánh từ " +
        count[0] +
        " đề Academic trong thư viện.",
      steps: [
        "Dành một phút xác định đơn vị, nhóm và mốc thời gian. Thử với bảng giả định về tỷ lệ đi xe đạp năm 2010 và 2020. Thành phố A tăng từ 20% lên 40%, B giảm từ 35% xuống 30%.",
        "Viết một câu tổng quan về hai hướng biến động và sự thay đổi thứ hạng. Dành số liệu cụ thể cho thân bài.",
        "Trong bài ít nhất 150 từ, đối chiếu hai thành phố ở đầu và cuối kỳ. Kiểm tra lại 20 điểm phần trăm khác với tăng 20%.",
      ],
      example:
        "Overall, cycling became more common in A but less common in B, with A overtaking B by the end of the period.",
      question: "Có cần giải thích tại sao A tăng?",
      answer:
        "Nếu biểu đồ chỉ mô tả tỷ lệ, hãy dừng ở xu hướng quan sát được. Không suy đoán về chính sách giao thông.",
      href: "/topics?task=%221%22&examModule=academic",
      cta: "Chọn biểu đồ Academic",
    },
    "/task-1-general": {
      title: "IELTS Writing Task 1 General Training",
      description:
        "Luyện viết thư trang trọng và thân mật với " +
        count[1] +
        " đề. Chọn giọng văn theo quan hệ với người nhận.",
      steps: [
        "Giả sử bạn cần xin đổi ca làm. Gạch dưới ba việc cần làm trong thư cho quản lý gồm nêu ca hiện tại, lý do và phương án thay thế.",
        "Mở đầu bằng yêu cầu rõ ràng. Dùng một đoạn cho lý do và một đoạn cho lịch mới. Đề xuất cách bàn giao để người đọc dễ quyết định.",
        "Viết ít nhất 150 từ. Đọc lại lời chào và câu kết để chắc rằng chúng cùng mức độ trang trọng.",
      ],
      example:
        "I am writing to ask whether I could swap my Friday evening shift for the Saturday morning shift. I have arranged cover with Linh.",
      question: "Nếu viết cho bạn thân thì sao?",
      answer:
        "Bạn có thể mở đầu bằng một lời hỏi thăm và dùng câu hỏi trực tiếp hơn. Vẫn cần ghi rõ ngày và giờ để tránh hiểu nhầm.",
      href: "/topics?task=%221%22&examModule=general",
      cta: "Luyện viết thư",
    },
    "/task-2": {
      title: "Luyện IELTS Writing Task 2",
      description:
        "Thực hành lập dàn ý, trả lời đúng trọng tâm và viết bài luận từ 250 từ với " +
        count[2] +
        " đề Task 2.",
      steps: [
        "Với đề hỏi có nên miễn phí xe buýt cho sinh viên, xác định phạm vi là sinh viên và đối chiếu lợi ích với chi phí.",
        "Viết lập trường trong mở bài. Dành một đoạn cho cơ hội đi học của sinh viên ở xa và một đoạn cho nguồn kinh phí.",
        "Đọc lại câu đầu của từng đoạn. Nếu cả hai chỉ nói về giảm chi phí đi lại, hãy đổi đoạn sau thành phản biện về ngân sách.",
      ],
      example:
        "I support free bus passes for students provided that universities share the cost with local authorities.",
      question: "Có cần dùng ví dụ có số liệu?",
      answer:
        "Một tình huống hợp lý có thể minh họa rõ lập luận. Tránh tự đặt số liệu rồi gán cho nghiên cứu.",
      href: "/topics?task=%222%22",
      cta: "Chọn đề Task 2",
    },
    "/general-english": {
      title: "Luyện viết tiếng Anh hằng ngày",
      description:
        "Tập viết nhật ký, email và đoạn mô tả ngắn từ " +
        count[3] +
        " đề General English Writing.",
      steps: [
        "Chọn một việc vừa làm, chẳng hạn bỏ lỡ chuyến xe. Viết ba câu kể hoàn cảnh, sự việc và kết quả.",
        "Đổi một động từ chung chung thành hành động cụ thể. Thêm mốc thời gian khi chuyển từ chuyện hôm qua sang kế hoạch ngày mai.",
        "Đọc to bản sửa. Ngày hôm sau thử kể lại cùng sự việc dưới dạng tin nhắn cho bạn.",
      ],
      example:
        "I missed the bus yesterday because I left my keys upstairs. Tomorrow I’ll put them next to my bag.",
      question: "Mới bắt đầu nên viết bao nhiêu từ?",
      answer:
        "Thử 60 đến 80 từ trong mười phút. Khi có thể kể trọn sự việc, thêm chi tiết về cảm xúc hoặc quyết định của bạn.",
      href: "/topics?task=%220%22",
      cta: "Tìm đề viết đời thường",
    },
    "/kiem-tra-ngu-phap": {
      title: "Kiểm tra ngữ pháp tiếng Anh",
      description:
        "Phát hiện lỗi hòa hợp chủ ngữ và động từ, kiểm tra giới từ và đọc lại nghĩa của câu sau khi sửa.",
      steps: [
        "Dán một đoạn ngắn vào công cụ. Đọc từng câu trước khi xem gợi ý để tự dự đoán vị trí lỗi.",
        "Ở ví dụ dưới, danh từ chính là group. Dùng động từ số ít khi nói về cả nhóm như một đơn vị. Sau discuss, đặt trực tiếp chủ đề thảo luận.",
        "Viết thêm một câu với chủ ngữ số nhiều để kiểm tra xem bạn hiểu quy tắc chưa.",
      ],
      example:
        "A group of students discuss about the plan. → A group of students discusses the plan. → The students discuss the plan.",
      question: "Có nên chấp nhận mọi gợi ý?",
      answer:
        "Hãy kiểm tra ai thực hiện hành động và thời điểm xảy ra. Một câu đúng cấu trúc vẫn có thể thay đổi nghĩa ban đầu.",
      href: "/grammar-checker",
      cta: "Kiểm tra đoạn văn",
    },
    "/tinh-band-ielts": {
      title: "Cách tính IELTS Band Score",
      description:
        "Ước tính điểm Overall từ bốn kỹ năng và thử thay đổi từng điểm để lập kế hoạch ôn tập.",
      steps: [
        "Nhập lần lượt điểm Listening, Reading, Writing và Speaking. Cộng bốn điểm rồi chia cho bốn.",
        "Ví dụ dưới đây có tổng 26. Trung bình là 6.5. Thử tăng Writing từ 6 lên 6.5 và quan sát kết quả sau khi làm tròn.",
        "Ghi cả điểm từng kỹ năng khi đặt mục tiêu. Hai hồ sơ có cùng Overall vẫn có thể cần kế hoạch luyện viết khác nhau.",
      ],
      example: "Listening 7.0 + Reading 7.0 + Writing 6.0 + Speaking 6.0 = 26.0. Overall: 6.5.",
      question: "Có thể suy ra Overall chỉ từ Writing?",
      answer: "Cần đủ bốn kỹ năng. Hãy xem điểm nhập thử như một kịch bản ôn tập.",
      href: "/score-calculator",
      cta: "Mở máy tính điểm",
    },
    "/hoc-writing/phat-trien-luan-diem": {
      article: true,
      title: "Cách phát triển luận điểm trong Writing Task 2",
      description:
        "Biến nhận định chung về việc làm thêm thành một đoạn văn có lý do, ví dụ và giới hạn rõ ràng.",
      steps: [
        "Bắt đầu với nhận định sinh viên làm thêm sẽ biết quản lý thời gian. Hỏi điều gì trong công việc khiến họ thay đổi hành vi. Một ca cố định buộc họ lên lịch học trước.",
        "Viết một ví dụ có mốc thời gian. Chọn một sinh viên làm ca tối và phải nộp bài vào sáng hôm sau. Chi tiết hữu ích là lúc bạn ấy bắt đầu làm bài.",
        "Thử đảo điều kiện. Nếu lịch đổi liên tục, công việc có thể làm gián đoạn việc học. Thêm điều kiện này để thu hẹp kết luận và tránh khẳng định cho mọi sinh viên.",
      ],
      example:
        "A predictable work schedule can teach students to plan ahead. For instance, a student working on Thursday evenings may draft a Friday assignment on Wednesday. This benefit is less likely when shifts change at short notice.",
      question: "Đoạn của tôi vẫn giống danh sách, sửa thế nào?",
      answer:
        "Che các từ nối rồi đọc hai câu liền nhau. Nếu câu sau chỉ giới thiệu lợi ích khác, hãy thay bằng một hành động cho thấy lợi ích đầu tiên xuất hiện như thế nào.",
      href: "/task-2",
      cta: "Áp dụng vào bài luận Task 2",
    },
    "/hoc-writing/tu-noi": {
      article: true,
      title: "Chọn từ nối theo quan hệ giữa hai câu",
      description:
        "Phân biệt nguyên nhân, kết quả và tương phản bằng cách viết lại một đoạn về giờ mở cửa thư viện.",
      steps: [
        "Viết hai dữ kiện riêng. Thư viện đóng cửa lúc năm giờ. Sinh viên học ca tối khó mượn sách. Dữ kiện thứ hai là hệ quả nên có thể dùng as a result.",
        "Bây giờ thay câu sau bằng việc sinh viên vẫn tải được sách điện tử. Kết quả đi ngược dự đoán, vì vậy however phù hợp hơn.",
        "Đọc bản dưới và thử bỏ từ nối thứ hai. Cụm this service đã trỏ về dịch vụ vừa nêu nên người đọc vẫn theo được ý.",
      ],
      example:
        "The library closes at five. However, students can borrow digital books at any time. This service is especially useful for evening classes.",
      question: "Mỗi câu có cần một từ nối?",
      answer:
        "Không. Thử gạch dưới các từ cùng chỉ một đối tượng. Nếu không rõ this đề cập đến ý nào, thêm danh từ cụ thể ngay sau nó.",
      href: "/grammar-checker",
      cta: "Rà soát câu và dấu câu",
    },
    "/hoc-writing/tu-luyen": {
      article: true,
      title: "Tự luyện viết tại nhà trong ba buổi",
      description:
        "Lập lịch ngắn để viết bản nháp, sửa lỗi lặp lại và kiểm tra khả năng áp dụng vào đề mới.",
      steps: [
        "Buổi đầu, đặt đồng hồ 15 phút. Viết một đoạn về thói quen học buổi sáng. Lưu bản đầu cùng ngày viết và đánh dấu câu bạn ít tự tin nhất.",
        "Buổi hai, đọc phản hồi và chỉ chọn một lỗi lặp lại. Ví dụ, khi kể thói quen của một người bạn, kiểm tra từng động từ ở hiện tại đơn. Tự viết lại trước khi xem câu sửa.",
        "Buổi ba, đổi chủ đề sang hoạt động cuối tuần. Viết năm câu có cùng cấu trúc mà không nhìn bản cũ. So sánh số câu dùng đúng với tổng số lần sử dụng cấu trúc đó.",
      ],
      example:
        "My brother study before breakfast. → My brother studies before breakfast. → On Sundays, he washes his bike after lunch.",
      question: "Nếu vẫn mắc cùng lỗi thì sao?",
      answer:
        "Rút ngắn câu và đổi lần lượt chủ ngữ từ I sang she. Khi làm đúng ba cặp câu liên tiếp, quay lại đoạn văn dài.",
      href: "/english-practice",
      cta: "Bắt đầu buổi viết",
    },
  };
}
