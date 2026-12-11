# PID-00051 — Triển khai trích xuất PDF và chunking

## 1. Điểm vào

`knowledge.chunking.process_pdf(path, source_document_id)` nhận đường dẫn tệp và UUID. Khi cổng từ chối, trả `PdfRejected` gồm `error_code`, lý do và số liệu đã biết. Khi đạt, trả `ProcessedPdf` gồm `page_count`, `extractor_version`, các `PageText` và các `Chunk`. PID-00105 dùng dữ liệu trả về để lưu kết quả indexing.

## 2. Luồng đã triển khai

1. `extraction/gate.py` chạy PDFium trong tiến trình con kiểu `spawn`, giới hạn 180 giây. Đọc magic trong 1 KiB, kiểm kích thước từ descriptor, mở PDF, kiểm số trang, rồi đọc lớp văn bản. Cổng chuẩn hóa NFC trước khi đếm, loại khoảng trắng, U+FFFD và nhóm Unicode Cc, Cf, Cs, Co, Cn. Điều kiện đạt là ít nhất 200 ký tự hợp lệ trên ít nhất 80% số trang. `check_pdf` trả số trang đạt và văn bản thô nếu chỉ gọi cổng.
2. `extract_pdf` tiếp tục trên cùng tài liệu, trang và text page đã nạp. Luồng đọc trong tiến trình cha nhận kết quả qua pipe song song với thời gian chờ của tiến trình con. Tiến trình cha kết thúc worker khi quá hạn. Lỗi tải/trích một trang, worker hết giờ hoặc thoát bất thường cho kết quả `corrupt` nguyên khối.
3. `extraction/layout.py` ghép ký tự với hộp `loose` của PDFium để lấy cụm chữ theo dòng. Khoảng cách ngang tạo dấu cách khi PDF định vị riêng từng từ. Các cụm chữ xoay được loại theo góc ký tự. Căn theo khoảng trống và độ thẳng hàng của các dòng, mỗi dải đọc từ trái sang phải theo từng cột, với dòng bắc qua khe cột kết thúc dải. Kiểm thêm một lần trong vùng cột để tách thanh bên hẹp trên trang có hai cột nội dung.
4. Các dòng lề giống nhau ở cùng độ cao xấp xỉ được bỏ khi lặp trên ít nhất hai trang và chiếm từ 50% số trang. Số trang được nhận theo dạng số, `Page/Trang N` hoặc số kèm tổng trang. Nối từ tại marker U+FFFE hoặc gạch nối giữa chữ và dòng tiếp theo bắt đầu bằng chữ thường. Dấu phân cách khối là hai xuống dòng. Khối mới bắt đầu khi đổi cột, khoảng cách dọc vượt 1,5 lần khoảng cách dòng thông thường, thụt vào trên 0,75 lần chiều cao dòng, hoặc gặp tiêu đề vùng hay mục đánh số. NFC được áp dụng trước khi tính offset.
5. `extraction/regions.py` nhận các tiêu đề đứng riêng References, Bibliography, Literature Cited, Works Cited, Cited Literature, Tài liệu tham khảo, Danh mục tài liệu tham khảo và các biến thể số thứ tự. Nhận Appendix, Appendices, Phụ lục cùng nhãn hoặc tiêu đề kèm dấu phân cách. Khi thiếu tiêu đề References, một khối mở đầu bằng `[1]` có mục `[2]` trong 14 khối tiếp theo là đầu danh mục. Vùng được giữ qua trang cho đến khi gặp tiêu đề vùng mới. Khối trước vùng đầu tiên thuộc `body`.
6. `knowledge.chunking.chunk_pages` duyệt theo trang và nhóm đoạn liên tiếp cùng vùng. Hàm tích lũy khối đến khi thêm khối tiếp theo sẽ vượt 800 token, khi đổi vùng, hoặc khi hết trang. Khối cuối được dùng chồng lấn sau chunk có từ hai khối trở lên nếu vẫn vừa với khối kế tiếp. Chunk ngắn có thể xuất hiện ở cuối vùng/trang hoặc khi các khối nguyên vẹn không vừa cùng nhau.

## 3. Hàm, thuật toán, class ảnh hưởng cao

- **Token và câu.** Mỗi cụm Unicode `\w+` hoặc mỗi ký tự còn lại ngoài khoảng trắng tính một token. Đoạn trên 800 token được gom theo ranh giới `. ! ? …` kèm dấu đóng ngoặc/ngoặc kép khi tiếp sau là khoảng trắng hoặc cuối đoạn. Một câu dài được giữ trọn. Các phần của đoạn dài có offset riêng và không chồng lấn.
- **Vị trí và khóa.** Trang bắt đầu từ 1, đoạn từ 0. Offset là code point của văn bản trang đã làm sạch, theo khoảng nửa mở `[char_start, char_end)`. Khóa SHA-256 dùng 32 byte thô từ chuỗi UTF-8 `{UUID}|{page}|{paragraph}|{char_start}`. Chính văn chunk lấy trực tiếp bằng lát cắt đó.
- **Phụ thuộc.** `pypdfium2==5.15.0` là phụ thuộc chạy, `pdfplumber` nằm trong dev cho spike SPK-05.

---

<!-- SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 -->
SIRes — Copyright © 2026 The eTroy development team · eTroy One platform. Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited. See [LICENSES.md](../../../LICENSES.md).
