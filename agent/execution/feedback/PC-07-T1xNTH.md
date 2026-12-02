# Góp ý PC-07 của T1xNTH (02/12/2026)

Trả lời yêu cầu của PO: “Tập trung xem các vấn đề còn lại của PH-02 mà chưa có đề xuất trong PC mới có được link trong docs/overview/bao-cao-ui-truoc-ph02.html”.

- Lọc từ mục “Còn chờ PO” của PC-06, đọc trên `main` `0bf61d9`, được 9 điểm chạm PID hoặc cổng PH-02 mà chưa có phương án.
- Đến `main` `5650d3b` (#165), cả 9 điểm đã có trong [PC-07](../../../docs/tickets/sign-offs/PC-07-consolidated.html). Hợp đồng, DDL và thiết kế chưa đổi cho các điểm này.
- File này ghi ý kiến của T1xNTH cho từng mục PC-07 tương ứng, để PO tham khảo khi chốt. Đây không phải quyết định; PO chốt ở phiếu.

## 1. Đồng ý đề xuất của phiếu, kèm chi tiết để làm nhanh

| Mục PC-07 | Vấn đề | Ý kiến |
| --- | --- | --- |
| **E1** Hợp đồng nội bộ hạn mức Google Scholar | `internal/library.yaml` (`searchSourcesTool`) chưa có trường hạn mức của lần chạy, kết quả không trả số lượt đã dùng; DDL chưa có chỗ đếm hạn mức tháng | Đồng ý phương án 1: library đếm, vì chỉ library thấy lượt gọi SerpApi thật (có cache, có lần lỗi). Chi tiết đề xuất:<br>• request thêm `scholarLimit` (số lượt còn được dùng, orchestration tính từ `Workflow.scholarSearch.limit − used`);<br>• response thêm `scholarUsed`, `limitReached` (`run_limit` hoặc `monthly_limit`, kèm phần chưa tìm);<br>• bảng đếm ở library, ví dụ `scholar_usage(account_id, month, used)`, tăng trong cùng giao dịch với mỗi lượt gọi, từ chối gọi khi chạm `monthlyQuota.limit` |
| **D1** Mở DBQ cho các trường mới | Hợp đồng có trường mà DDL chưa có cột | Đồng ý phương án 1 (ba DBQ theo nhóm). Gợi ý dạng cột:<br>• identity: `google_scholar_discovery_enabled boolean NOT NULL DEFAULT false`, `google_scholar_search_limit smallint NOT NULL DEFAULT 5 CHECK (0..20)` (cùng kiểu các Preferences khác của `app.account`);<br>• orchestration: `scholar_search jsonb` với `CHECK (type = 'discovery' OR scholar_search IS NULL)`; `subject jsonb` dạng `{type, id}`, kiểm bằng hàm helper như `is_actor_ref` (đối chiếu schema `Workflow.subject` khi viết DBQ);<br>• library: `discovered_result.import_state`, `search_workflow_id`, `reference.deleted_at` |
| **D2** DBQ-13 thay, xóa key (PID-00042) | `_app` không xóa được `provider_secret` theo `connection_id` (42501), không có UPDATE | Đồng ý phương án 1: hai hàm SECURITY DEFINER thay và xóa theo `connection_id`; `_app` chỉ có EXECUTE, không đọc được bản mã; thay key nguyên tử trong một hàm |
| **B6** Key OpenAlex | Truy cập ẩn danh dùng chung ngân sách theo IP | Đồng ý phương án 1: cấp trước khi PID-00050 chạy trên staging |
| **C3** Nguồn revision `manual_submission` | PRD 12.10 có, PRD 18.1, DDL, hợp đồng không có | Đồng ý phương án 1: bỏ khỏi MS-REVISION-001; sửa bản thảo khi làm Task Manual là `direct_edit` kèm `taskId` |
| **C8** Chọn hồ sơ tác giả (PID-00098 H11) | `/discovery/author-searches` chưa mô tả bước chọn khi nhiều tác giả trùng tên | Đồng ý phương án 1: trả ứng viên qua prompt choice (workflow `Waiting for User`), dùng cơ chế prompt sẵn có; mô tả vào hợp đồng khi làm rõ PID-00050 |

## 2. Đồng ý nhưng đề nghị sửa đề xuất

| Mục PC-07 | Vấn đề | Ý kiến |
| --- | --- | --- |
| **C1** Trùng DOI | PRD 10 và PRD 18.5 nói khác nhau | Chọn theo PRD 10, **chặt hơn phương án 1**: DOI là mã định danh vĩnh viễn của bài đã công bố, nên trùng DOI thì **lọc, không tạo reference mới**. **Bỏ vế “Researcher vẫn chọn được Tạo reference riêng”**, hợp đồng không cần thêm thao tác. DOI của nguồn sai thì Researcher sửa metadata của reference. Đề nghị thêm chốt ở DDL: đổi `reference_doi_idx` thành unique `(account_id, doi)` cho reference có DOI và chưa gộp (`merged_into_id IS NULL`). Sửa PRD 18.5 cho khớp |
| **B4**, **B5** Tài khoản và hạn mức tháng SerpApi | B5 giữ 250 lượt/tháng **mỗi tài khoản** | Đồng ý B4 phương án 1 (gói miễn phí ngay). B5 chưa khớp: theo PC-05 GS-A2, gói Free có **250 lượt/tháng cho cả hệ thống** (50 lượt/giờ), nên một tài khoản đã dùng hết gói. Khi dùng gói Free, đặt hạn mức mỗi tài khoản nhỏ hơn (ví dụ 50, đổi bằng cấu hình); chốt số cho production khi mua gói |

## 3. Chọn phương án khác hoặc dời

| Mục PC-07 | Ý kiến |
| --- | --- |
| **F5** Đính kèm file khi gửi kết quả Task Manual (PID-00082) | Phương án 1: lượt này gửi bằng chữ, ẩn khung file; làm đính kèm file sau khi backend (upload, lưu object) hoàn thành |
| **F6** Màn Ready của Task Manual | **Phương án 2**: màn Ready chỉ là nút “Bắt đầu thực hiện” và dialog xác nhận (APR-02) trong panel Task có sẵn; Dev dựng theo dialog mẫu ở design.md §4, QC UI kiểm bằng `sires-ui-review`, không chờ màn tham chiếu |

## 4. Nguồn đã đối chiếu (`main` `5650d3b`)

- `docs/api-design/components/schemas/{orchestration,library,account}.yaml`, `docs/api-design/internal/library.yaml`, `docs/api-design/paths/10-academic-discovery-and-trusted-library.yaml`
- `docs/database/ddl/{identity,orchestration,library,manuscript}.sql`
- `docs/ui-design/source/Plan.dc.html` (mới có biến thể In Progress `Plan--task-manual-submit`, chưa có Ready)
- `docs/tickets/issues/PID-{00050,00053,00082,00098}/`

---

<!-- SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 -->
SIRes — Copyright © 2026 The eTroy development team · eTroy One platform. Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited. See [LICENSES.md](../../../LICENSES.md).
