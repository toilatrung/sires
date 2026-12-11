# PID-00051 — Báo cáo QC độc lập

**Kết luận mới nhất:** Còn việc — 0 CRITICAL, 0 HIGH, **1 MEDIUM, 1 LOW** (Lần 1, 10/12/2026). Kiểm tự động cục bộ đạt; còn ngoại lệ overlap chưa được đặc tả chấp thuận và mâu thuẫn thứ tự ưu tiên mã lỗi. Chưa kiểm lại corpus SPK-05 trong phiên này.

- **Ticket:** [PID-00051](../../../docs/tickets/issues/PID-00051/index.html)
- **PR:** [#183](https://github.com/toilatrung/sires/pull/183) → `develop`.
- **Kết quả Dev:** [report.md](report.md), [implement.md](implement.md), [self-qc.md](self-qc.md).

## Lần 1 — 10/12/2026 · spec-converge-skill

Người chạy: **congminh1705**. Nhánh `knowledge/pid-00051-pdf-pipeline`, commit **`74ca7e96e2162d1546640d2e647d91f72724fbc0`**. Đã xác minh head/nhánh PR trước và sau QC, PR vẫn mở. Worktree riêng: `D:/sires/.sires/worktrees/pid-00051`; checkout chính giữ nguyên nhánh.

QC chỉ tạo báo cáo này, không sửa nguồn, test, lockfile, docs hoặc báo cáo Dev. Áp dụng `spec-converge-skill`; không dùng kết luận Dev làm bằng chứng thay kiểm tra độc lập.

### Khoảng trống

Đường dẫn nguồn rút gọn dưới `apps/knowledge/src/knowledge/`; hồ sơ dưới `docs/tickets/issues/PID-00051/`.

| Mã | Nguồn | Loại | Mức | Bằng chứng và tác động | Việc cần làm |
| --- | --- | --- | --- | --- | --- |
| G1 | EC19, S03, H7; quy tắc chồng lấn một khối đoạn | partial | MEDIUM | `chunking/__init__.py:95`–`:99` chỉ giữ khối overlap nếu ghép với khối tiếp theo vẫn ≤800 token. Probe độc lập: cùng trang/cùng vùng body, ba đoạn 200/600/600 token → chunk đầu đoạn 0+1 (800), chunk sau chỉ đoạn 2 (600); không lặp đoạn 1 dù chunk trước có hai đoạn. `specs/scope.html:75` và S03 yêu cầu lặp khối cuối, ngoại lệ H7/designs chỉ nêu chunk một khối hoặc phần cắt câu; chưa nêu ngoại lệ `fits`. Không mất văn bản gốc, nhưng mất ngữ cảnh chồng lấn của ca này. | Dev/PO chốt cách dung hòa giới hạn token và overlap. Nếu giữ lựa chọn hiện tại, PO bổ sung ngoại lệ vào nguồn đặc tả; nếu overlap bắt buộc, sửa thuật toán theo quyết định PO và thêm test ca 200/600/600. Không tự chọn cho phép vượt 800 hay cắt giữa khối. |
| G2 | INT-DOC-001-AC01, EC04 so với spec 4.4/S01 | contradicts | LOW | `extraction/gate.py:69`–`:73` kiểm magic trước kích thước. File sparse 52.428.801 byte bắt đầu bằng HTML → `corrupt`, file_size/limit đều None; EC04 (`scope.html:60`) nói kể cả không phải PDF hợp lệ vẫn trả too_large. Ngược lại spec 4.4 và S01 yêu cầu đúng thứ tự magic → size; mã đang tuân theo thứ tự đó. Đây là mâu thuẫn nguồn, không phải lỗ hổng nhận file quá giới hạn. | PO xác định mã lỗi ưu tiên khi đồng thời sai định dạng và quá cỡ, đồng bộ AC/EC04 hoặc S01/spec. Dev bổ sung test đúng tổ hợp lỗi; không đổi code chỉ theo một câu mà bỏ qua câu còn lại. |

Không phát hiện CRITICAL/HIGH. Không kết luận “mọi edge case đạt” vì G1/G2. Đường dẫn Output bắt buộc O1–O8 đều có đúng vị trí.

### AC và mức kiểm

Nguồn đọc: acceptance 6 dòng, scope P1–P8/N1–N13/EC01–EC24, spec O1–O8/B1–B6, các slice và notes H4/H6/H7/H9; kiến trúc 7.1/7.2, yêu cầu PDF/không OCR, enum lỗi AsyncAPI và hình dạng dữ liệu cho PID-00105. Đọc trực tiếp gate/layout/regions/models/chunking, test sinh PDF, test extraction/chunking, README, pyproject và báo cáo Dev.

Mức kiểm là **thư viện cục bộ**: Python 3.12 trong Linux container, PDF sinh tạm, PDFium thật, PostgreSQL Testcontainers cho suite nền. Không có endpoint mới, không ghi kết quả indexing vào DB/object storage, không gọi model, không chạy OCR. Các phần này thuộc PID khác theo phạm vi, không coi là thiếu triển khai.

| AC | Trạng thái | Bằng chứng chạy độc lập |
| --- | --- | --- |
| PID-00051-AC01 | Đạt | Scan 10 trang, scan có dải chữ/bìa; quy tắc 7/10 và 8/10, biên 199/200 ký tự trong `test_extraction.py`. |
| PID-00051-AC02 | Đạt trên fixture sinh; corpus chưa kiểm lại | `test_chunk_text_matches_page_slice`, `test_end_to_end_layouts`: một/hai cột, gạch nối, vùng, offset, không vượt trang, tất định. SPK-05 tự bỏ qua khi thiếu dữ liệu. G1 là yêu cầu overlap bổ sung, không làm sai lát cắt trả về. |
| INT-DOC-001-AC01 | Đạt biên có magic; cần PO chốt tổ hợp lỗi | `test_size_limit`: đúng 52.428.800 không bị từ chối vì dung lượng; trên ngưỡng có magic trả too_large. File trên ngưỡng không magic khác EC04 (G2). |
| INT-DOC-002-AC01 | Đạt | Scan trả no_text_layer; `test_error_codes_in_contract_enum` xác nhận tập mã trong AsyncAPI. |
| EVID-INDEX-001-AC01 | Đạt phần thư viện | `test_chunk_key`, đầu–cuối, deterministic: SHA-256 32 byte, UUID chuẩn hóa, vị trí trang/đoạn/code point, khóa không trùng trong các ca kiểm. Không kiểm ghi vector/Indexed thuộc PID-00077/PID-00105. |
| EVID-INDEX-001-AC04 | Đạt phần thư viện | Scan/quá cỡ trả lý do, pypdfium2 là phụ thuộc chạy, không có OCR trong pipeline. Failed/citation là trách nhiệm PID sau. |

### Kiểm tra trọng tâm và giới hạn

- Cổng dùng spawn worker, timeout 180 giây, kill/join và đọc pipe song song để kết quả lớn không chặn worker. Test timeout/worker chết, 500/501 trang, định dạng/mật khẩu, lỗi trích trang thứ hai trả corrupt nguyên khối đều đạt.
- Layout dùng hộp loose, dựng thứ tự cột, bỏ chữ xoay và dòng lề lặp, nối gạch nối/NFC. Region giữ qua trang, chunk không trộn vùng và không vượt trang. Offset trên code point của văn bản đã làm sạch, văn bản chunk là đúng lát cắt; các test Unicode/khóa ổn định đạt.
- Rà mã không gọi API form/script PDFium, không diễn giải chỉ dẫn trong tài liệu. Không thử khai thác PDF hay đánh giá bảo mật parser ngoài phạm vi ticket.
- EC01–EC13, EC15–EC18, EC20–EC24 có test fixture/mã tương ứng được kiểm; EC19 còn G1. EC04 còn G2. **EC14 tiếng Việt trên hai bài thật chưa được QC tự đọc lại**, vì không có corpus SPK-05 tại các vị trí kiểm. Không suy kết quả tiếng Việt thực tế từ fixture ASCII hay Self-QC.
- Không tải lại corpus hoặc chạy kiểm indexing/retrieval liên service. SPK-05 là bộ mẫu tùy chọn ngoài repo, spec cho phép test tự skip khi thiếu; không coi 60 skipped là 60 pass.

### Lệnh đã chạy

| Lệnh/kiểm tra | Kết quả thực tế |
| --- | --- |
| `uv sync --locked --all-packages` | Thoát 0, môi trường Windows; lockfile không đổi. |
| `uv run --locked ruff check apps/knowledge` | Đạt. |
| `uv run --locked mypy apps/knowledge/src` | Đạt, 12 source file. |
| `uv lock --check` | Đạt. |
| Linux Docker: mount repo ở `/repo`, docker.sock, network host, `UV_PROJECT_ENVIRONMENT=/tmp/qc-venv`, image `ghcr.io/astral-sh/uv:python3.12-bookworm-slim`; tại `/repo/apps/knowledge` chạy `uv run --locked --all-packages pytest` | Thoát 0: **79 passed, 60 skipped**, 58,10 giây. 58 ca corpus của pipeline và một ca corpus spike SPK-05 thiếu dữ liệu; một ca FULL SPK-04 thiếu SPK04_SCALE_DB. Test nền có PostgreSQL thật; parser chạy trên Linux đúng yêu cầu spec. |
| Probe Python `_read_pdf` trực tiếp, file 52.428.801 byte thiếu magic | Thực tế corrupt, reason Missing %PDF-, file_size/limit None (G2). Dùng tempfile, không sửa nguồn. |
| Probe Python `chunk_pages`, một PageText có đoạn 200/600/600 token | Trả `(paragraph=0, token_count=800)`, `(paragraph=2, token_count=600)`, không overlap (G1). Dữ liệu trong bộ nhớ, không sửa source/test. |
| `node agent/skills/dev/spec-execution-skill/scripts/check-pid.mjs PID-00051 --result` | Đủ kết quả, 0 cảnh báo. |
| `node scripts/development/check-tracks.mjs --base origin/develop` | Thoát 0: knowledge, repo. |
| `node scripts/docs/update-index.mjs --check` | Đạt, chỉ mục/taskboard khớp 164 PID. |
| `node scripts/docs/add-license.mjs --check` | Báo **2 file cache** `.mypy_cache/.gitignore`, `.ruff_cache/.gitignore` thiếu header sau lint/typecheck. Đây là file ignored do công cụ sinh; không ghi là license scan toàn workspace sạch. Không có thay đổi tracked ngoài báo cáo QC. |
| `git diff --check` | Đạt. |
| CI head 74ca7e96 | python, typescript, build, tracks, docs, dependencies đều success. [Python](https://github.com/toilatrung/sires/actions/runs/48338216759/job/148425379151), [build](https://github.com/toilatrung/sires/actions/runs/48338216759/job/148430596476). |
| `nx affected -t lint typecheck test build` | Không chạy lại toàn repo cục bộ; chạy trực tiếp lệnh lint/typecheck/test Knowledge, kiểm CI đúng SHA. Không lấy lượt 21 project của Dev ở commit khác làm kết quả tự chạy. Knowledge không khai target build; không bịa kết quả target này. |

Môi trường: Windows Node v24.22.3; uv trên Windows; Python 3.12 qua uv và Linux container; Docker 29.6.1 trong WSL Ubuntu. Log ngoài Git: `D:/sires/.sires/qc-pr183-sync.log`, `D:/sires/.sires/qc-pr183-linux.log`. Probe kích thước và overlap chạy trên Windows Python; bộ pytest PDF chạy trên Linux. Chưa chạy production `uv sync --no-dev` riêng hoặc build lại image sản phẩm trong phiên này; dependency khai báo và CI đã đối chiếu.

### Lệch với Self-QC

- Dev báo 138 pass/1 skip với corpus thật; QC hiện tại là **79 pass/60 skip** do corpus thiếu. Đây là khác môi trường dữ liệu, không phải 59 test hồi quy thất bại.
- Dev ghi EC19 đạt; test hiện có cũng chấp nhận bỏ overlap khi khối kế tiếp không vừa. Probe G1 chỉ ra ngoại lệ `fits` có trong mã/implement.md nhưng chưa có trong nguồn quy tắc H7/S03, nên không khẳng định EC19 hoàn toàn hội tụ.
- Dev ghi EC04 đạt; test chỉ phủ trường hợp file quá cỡ có magic. Probe G2 làm rõ tổ hợp không magic và mâu thuẫn với thứ tự S01.
- Lỗi layout thanh bên và timeout 500 trang trong Self-QC đã có ca hồi quy đạt; không coi các lỗi lịch sử đó còn mở chỉ vì bảng Self-QC ghi HIGH trước sửa.

### Việc còn lại, theo thứ tự phụ thuộc

1. PO chốt ngoại lệ overlap khi không thể ghép nguyên hai khối trong 800 token; Dev sửa mã/test hoặc PO đồng bộ đặc tả theo lựa chọn được duyệt (G1, EC19/S03).
2. PO chốt ưu tiên magic hay dung lượng khi cùng vi phạm; bổ sung test tổ hợp và đồng bộ nguồn trước khi yêu cầu Dev đổi thứ tự (G2, EC04/INT-DOC-001-AC01).
3. Khi có corpus, chạy lại SPK-05 và đọc hai mẫu tiếng Việt để xác nhận EC14 độc lập. Giữ rõ trạng thái chưa kiểm, không thay số skip bằng số pass của Dev.

### Đề xuất cho PO

Không có CRITICAL/HIGH chặn merge theo ngưỡng của skill; **còn 1 MEDIUM về overlap và 1 LOW do mâu thuẫn hồ sơ** cần PO/Dev giải quyết hoặc chấp nhận rõ trước khi tuyên bố mọi edge case đạt. Không tự sửa docs hay mã trong phiên QC. Kết luận chỉ áp dụng SHA nêu trên; chưa phải nghiệm thu indexing toàn hệ thống.

---

<!-- SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 -->
SIRes — Copyright © 2026 The eTroy development team · eTroy One platform. Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited. See [LICENSES.md](../../../LICENSES.md).
