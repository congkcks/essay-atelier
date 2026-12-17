# IELTS Writing Dataset – data luyện viết tiếng Anh (v1.0.0)

Ngày thu thập: 17/12/2026. **35.335 records thực tế**, trong đó **9.121 core** và **26.214 dictionary reference tùy chọn**. Gồm 14 file JSON dạng array, mã hóa UTF-8. Không phải đề thi IELTS thật, không được IELTS/IDP/British Council/Cambridge chứng nhận. Không gắn nhãn band chính thức.

## 1. Dữ liệu gồm những gì?

| File tương đối trong data/ | Records | Chức năng |
|---|---:|---|
| ielts/writing_task_1.json | 26 | 18 Academic (biểu đồ, bảng, quy trình), 8 General Training (thư) |
| ielts/writing_task_2.json | 158 | Đề luyện viết luận, gồm 36 tự soạn, 2 GitHub, 120 đề LLM từ Hugging Face |
| ielts/sample_essays.json | 1.194 | Bài trả lời tổng hợp, có cả bài yếu/thiếu; điểm theo 4 tiêu chí do LLM đánh giá |
| grammar/grammar_exercises.json | 60 | Trắc nghiệm, đáp án, trình độ gợi ý A2–C1, giải thích tiếng Việt |
| grammar/error_correction.json | 3.005 | Câu sai–câu sửa, phân loại lỗi; tiếng Việt cho bài tự soạn và phần lớn nguồn targeted |
| vocabulary/topic_vocabulary.json | 2.525 | Từ theo chủ đề và CEFR |
| vocabulary/collocations.json | 423 | Cụm từ và ví dụ |
| vocabulary/idioms.json | 255 | Thành ngữ, ngữ vực |
| vocabulary/phrasal_verbs.json | 327 | Cụm động từ, nghĩa và tính phân tách |
| vocabulary/confusing_words.json | 120 | Các từ dễ nhầm |
| vocabulary/verb_forms.json | 1.000 | Dạng động từ |
| vocabulary/dictionary_reference.json | 26.214 | Từ điển mở, **tùy chọn**, không phải danh sách IELTS/CEFR |
| practice/translation_vi_en.json | 16 | Dịch Việt–Anh, đáp án tham khảo |
| practice/paraphrasing.json | 12 | Viết lại câu, đáp án tham khảo |
| **Tổng** | **35.335** | **Không tính metadata, hình ảnh, file schema, script hoặc đề bị loại** |

Bổ sung 167 nội dung tự soạn; không nhân bản cùng nội dung nhằm đạt số lượng. Có 2 ảnh JPEG cho Task 1 lấy từ repository gốc đã kiểm tra trực quan; các biểu đồ tự soạn có dữ liệu số để dựng trên frontend. Các quy trình tự soạn cung cấp danh sách bước, không có hình ảnh riêng. Chưa có đề dạng bản đồ.

## 2. Cấu trúc

```text
ielts-writing-dataset/
  README.md
  manifest.json                # Số lượng, hash SHA-256, tệp và nguồn
  sources.json                 # URL, giấy phép công bố, revision, quyết định nhập/loại
  acquisition.json             # Metadata và SHA-256 file nguồn đã thu thập
  schema.json                  # JSON Schema Draft 2020-12, áp dụng cho từng record
  validation-report.json
  assets/task1/                # Hai biểu đồ JPEG gốc
  data/ielts/
  data/grammar/
  data/vocabulary/
  data/practice/
  licenses/                    # Giấy phép, README nguồn, attribution
  scripts/
    validate.py
    import_sqlite.py
    original_content.py        # Nội dung tự soạn dạng mã nguồn
```

Mọi record có: id, type, source_id, license. source_id tra trong sources.json; giữ cả hai trường khi nhập database. ID là hash nội dung chuẩn hóa, không phụ thuộc thứ tự. Các field chưa đủ căn cứ (band, CEFR, tiếng Việt...) có thể vắng mặt. Không tự suy đoán để lấp trường.

## 3. Quick start

Giải nén và chạy từ thư mục gốc. Python 3.10+; import SQLite không cần dependency ngoài standard library.

```bash
python scripts/validate.py
python scripts/import_sqlite.py --db ielts.sqlite
# Nếu muốn cả từ điển:
python scripts/import_sqlite.py --db ielts.sqlite --include-dictionary
# Kiểm tra JSON schema đầy đủ (tuỳ chọn):
python -m pip install jsonschema
python scripts/validate.py --full-schema
```

Script dùng INSERT OR REPLACE theo ID, không tạo bản sao khi chạy lại. Lần chạy không có --include-dictionary sẽ không xóa từ điển đã nhập trước đó. Nên dùng database mới nếu muốn đúng số core. Dữ liệu được giữ đầy đủ ở cột payload JSON; các trường tìm kiếm phổ biến được index.

```sql
SELECT id, json_extract(payload, '$.prompt') AS prompt
FROM records WHERE type='writing_prompt' AND task=2 LIMIT 10;

SELECT id, json_extract(payload, '$.question') AS question
FROM records WHERE type='grammar_exercise' AND level='B1';

SELECT id, json_extract(payload, '$.essay') AS essay
FROM records WHERE type='essay' AND reference_candidate=1 LIMIT 10;
```

Ví dụ Next.js: đặt data và assets trong thư mục phù hợp (chẳng hạn public/ielts-data/ nếu không cần giấu đáp án). Giả sử /ielts-data/ trỏ đến gốc bộ data:

```js
const manifest = await fetch('/ielts-data/manifest.json').then(r => r.json());
const questions = await fetch('/ielts-data/data/ielts/writing_task_2.json').then(r => r.json());
const coreFiles = manifest.files.filter(f => !f.optional_reference);
const question = questions.find(q => q.id === requestedId);
```

**Production:** không đặt toàn bộ JSON chứa answer/correct trong public nếu có thi tính điểm. Đưa dữ liệu vào DB, lọc trường secret tại API, trả đáp án sau khi nộp. Không chấm bài tự luận bằng so khớp tuyệt đối. Dùng rubric/AI hỗ trợ và phản hồi giáo viên. Tối ưu dictionary bằng DB search, không tải file lớn về client. Không render dữ liệu dạng HTML raw; escape text.

## 4. Field theo chức năng

- writing_prompt: task, exam_module, prompt, question_type, min_words, time_limit_minutes, topic; Task 1 Academic có figure. figure.image_path tương đối so với gốc; figure.series[].values + labels tạo biểu đồ; với pie, mỗi label là một biểu đồ; process có steps. Những giá trị tự tạo là giả định, không phải số liệu thống kê thật.
- essay: prompt_id liên kết đúng ID trong writing_task_2, prompt, essay, word_count, criterion_scores(TR/CC/LR/GRA), criterion_mean, score_origin, human_verified, split, prompt_group_id, flags, reference_candidate. criterion_mean là trung bình bốn tiêu chí **không làm tròn thành band chính thức**. reference_candidate là lọc sơ bộ (>=250 từ, mọi tiêu chí >=7, không flags), không bảo đảm đúng hay band cao. Không lấy bài thiếu/điểm thấp làm mẫu tốt.
- grammar_exercise: category, level, question (dấu ___), options, answer, explanation_vi.
- error_correction: incorrect, correct, category, level (nếu có), explanation_en/vi (nếu có), error_type hoặc pattern_id (nếu có). grading=context_dependent_reference_only không được dùng chấm đúng/sai cứng; tất cả câu sửa đều có thể có đáp án khác hợp lệ.
- vocabulary: term, meaning, example, level (nếu có); riêng verb_form có third_person, past_simple, past_participle, ing_form. Một số source thiếu nghĩa/trình độ.
- dictionary_entry: term, definition, familiarity_rank/score, usage=reference_only; không gắn CEFR nhân tạo; dấu ngoặc nhọn trong giải thích là markup nội dung nguồn.
- translation/paraphrase: accepted_answers chỉ là một phương án tham khảo, không phải toàn bộ đáp án đúng.

## 5. Nguồn, quyền và attribution

| Nguồn | Đưa vào | Giấy phép công bố |
|---|---:|---|
| [LuchoBazz/ielts-ai-dataset](https://github.com/LuchoBazz/ielts-ai-dataset) | 4 | CC BY 4.0 |
| [Elispeak Common English Mistakes](https://github.com/elispeak/elispeak-common-english-mistakes) | 40 | MIT |
| [EnglishCue datasets](https://englishcue.app/datasets) | 5.669 | CC BY 4.0 |
| [martinsr/gec-targeted-corrections-esl](https://huggingface.co/datasets/martinsr/gec-targeted-corrections-esl) | 1.927 | MIT (dataset card) |
| [saugataroy/ielts-task2-synthetic-v1](https://huggingface.co/datasets/saugataroy/ielts-task2-synthetic-v1) | 1.314 (120 đề, 1.194 bài) | CC BY 4.0 |
| [IDEA.org/Linguabase](https://huggingface.co/datasets/linguabase/linguabase) | 26.214 | CC0 1.0 |
| Nội dung dự án tự soạn | 167 | original-project-content (không trích nguồn bên thứ ba) |

Các nguồn CC BY/MIT/CC0 công bố điều khoản cho phép thương mại; việc áp dụng giấy phép phụ thuộc phạm vi quyền của tác giả, không phải bảo đảm pháp lý. Không cấp một giấy phép chung ghi đè lên quyền nguồn. Giữ MIT notice đầy đủ, ghi nguồn CC BY + link giấy phép + mô tả đã chỉnh sửa. Source cards và license gốc đã được giữ trong licenses/ khi có. Mục README của targeted có MIT metadata nhưng không có file LICENSE riêng ở revision tải; xác minh lại nếu cần văn bản xác nhận thương mại. Không dùng logo hoặc thương hiệu IELTS theo cách gây hiểu lầm.

**Credit hiển thị đề xuất:** xem licenses/ATTRIBUTION.md.

## 6. Nguồn bị loại khỏi gói chính

- chillies/ielts-writing-task2-essays: báo cáo 8.049 bài, CC BY 4.0 ở card nhưng thu thập bài của người học trên Writing9, không xác minh được quyền của tác giả gốc.
- ndtran0101/writing9-ielts-essays: license unknown; loại.
- chillies/IELTS-writing-task-2-evaluation: tác giả yêu cầu permission khi dùng thương mại ([thảo luận](https://huggingface.co/datasets/chillies/IELTS-writing-task-2-evaluation/discussions/5)).
- AbhinavPullat/english-practical-grammar: CC BY-NC 4.0; loại.
- JFLEG: CC BY-NC-SA 4.0; loại.
- Grammarly CoEdIT: thực tế tải được 70.783 dòng ở train/validation; Apache 2.0 ở card nhưng dữ liệu gốc tổng hợp từ nhiều corpus (Lang-8, NUCLE, BEA, DiscoFuse, ...), còn thiếu trace quyền từng dòng. Không tái phân phối hoặc tính vào 35.335.
- EuroGEC-7: MIT theo card nhưng không tải được (401); không có record.
- multilingual-gec: Apache 2.0 theo card nhưng nguồn câu gốc tổng hợp như Tatoeba, chưa đủ metadata để truy nguồn/attribution từng dòng.

Không đưa nguồn NC hoặc không rõ quyền vào gói chính. Mục tiêu 100.000 chưa đạt; chủ động ưu tiên dữ liệu hợp lệ và phù hợp, không lấy thêm hàng hiếm chỉ để đạt KPI.

## 7. Làm sạch, kiểm thử và giới hạn

- NFKC + casefold + thu gọn whitespace để so khóa; ID SHA-256 rút gọn 20 ký tự hex; dedup theo loại + khóa nội dung. Không xóa khác biệt có ý nghĩa hoặc hợp nhất các nghĩa khác nhau. Chưa đánh giá trùng lặp ngữ nghĩa.
- EnglishCue: 5.683 hàng đầu vào -> 5.669 mục (14 trùng). Targeted: 2.037 -> 1.927 cặp sửa (110 không đổi sau chuẩn hóa bị loại). Synthetic IELTS: 6 bài quarantine không nhập; giữ nguyên split theo nguồn, không gộp lại hoặc shuffle train/test. 120 đề distinct được tách từ 1.194 bài. Bảng từ điển chỉ chọn những mục nằm trong top 30.000 familiarity rank, 1–3 từ, dạng chữ Latin thường, có định nghĩa, loại từ đã xuất hiện ở EnglishCue.
- Đã kiểm tra schema, toàn bộ ID, số lượng, hash, đường dẫn ảnh, dữ liệu biểu đồ, đáp án MCQ, quan hệ 1.194 bài luận–đề và phân chia split.
- Giải thích tiếng Việt tự soạn theo nhóm lỗi, không phải bản dịch từng hàng. Dữ liệu nguồn còn có thể chứa câu sửa phụ thuộc ngữ cảnh, diễn đạt không tự nhiên, thiên kiến hoặc từ nhạy cảm. Chưa có kiểm duyệt thủ công từng record; cần giáo viên xem lại và lọc từ điển trước khi hiển thị cho học sinh. Không phải dữ liệu điểm người thật hay ngân hàng đề chính thức.
