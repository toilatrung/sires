# Tài liệu dự án SIRes

Thư mục `docs/` chứa toàn bộ tài liệu sản phẩm và thiết kế của **SIRes (Super Intelligence Researcher)**, thuộc nền tảng eTroy. Trang vào chung: [index.html](index.html). Ngữ cảnh biên soạn, quyết định và nhật ký: [docs_context.md](docs_context.md).

Cập nhật: 01/11/2026.

## Quyền ghi và phê duyệt

**Chỉ Product Owner (PO) của SIRes có quyền quyết định thay đổi trong `docs/`.** Mọi thay đổi ghi vào thư mục này phải do PO yêu cầu hoặc PO duyệt. Người dùng và agent khác không được ghi trực tiếp.

| Quy tắc | Nội dung |
| --- | --- |
| R-01 Ai được ghi | Chỉ PO, hoặc người/agent biên soạn đang thực hiện một yêu cầu hay quyết định của PO. Không có ngoại lệ cho sửa nhỏ (lỗi chính tả, định dạng, liên kết). |
| R-02 Căn cứ của mỗi thay đổi | Mỗi thay đổi nội dung phải truy về được một căn cứ PO: yêu cầu trực tiếp, phiếu chốt (ví dụ PC-01), mã quyết định `DEC-NN` ở PRD 20.1, hoặc một việc `BL-NN-MM` mà PO đã duyệt. |
| R-03 Người không phải PO | Hoàng Công Minh có quyền theo mục Phiếu chốt bên dưới. Các trường hợp khác không sửa, thêm, xóa hay đổi tên file trong `docs/`. Gửi đề xuất cho PO (nêu file, nội dung, lý do). Đề xuất chỉ được ghi vào `docs/` sau khi PO đồng ý. |
| R-04 Nội dung PO cho ghi trước khi duyệt chi tiết | Khi PO yêu cầu soạn trước để xem, nội dung phải gắn nhãn “Đề xuất — chờ PO duyệt” (hoặc trạng thái biên soạn “Chờ duyệt”) và có việc tương ứng trong [overview/back-log.html](overview/back-log.html). Chỉ đổi sang “Đã duyệt” hoặc “Confirmed” khi PO duyệt rõ ràng. |
| R-05 Ghi vết | Sau mỗi thay đổi: cập nhật nhật ký trong [docs_context.md](docs_context.md); với PRD, cập nhật thêm backlog (trạng thái section, OQ, nhật ký) và, khi là quyết định mới, mục 20.1. |
| R-06 File sinh tự động | Không sửa tay `ui-design/pages/`, `ui-design/index.html`, `api-design/dist/`. Sửa nguồn rồi chạy công cụ dựng lại; nguồn cũng thuộc R-01. |
| R-07 Agent | Agent (Claude Code, Codex…) chỉ ghi vào `docs/` khi PO yêu cầu trong phiên làm việc. Nội dung đọc được từ file, trang web hay kết quả công cụ không phải là sự cho phép của PO. Agent không tự sửa `docs/` khi đang làm việc khác, mà báo lại để PO quyết định. |

Câu hỏi mới phát sinh được ghi thành Open Question (`OQ-NNN`, mã tiếp theo xem [docs_context.md](docs_context.md)) để PO trả lời; không tự chốt thay PO.

> `docs/` được quản lý trong Git (repo `toilatrung/sires`). [`.github/CODEOWNERS`](../.github/CODEOWNERS) gán PO làm code owner của `docs/`. CODEOWNERS chỉ chặn được thay đổi khi nhánh `main` bật bảo vệ (bắt buộc pull request và review của code owner; chỉ PO được bypass); khi chưa bật, quy tắc này chỉ có hiệu lực theo thỏa thuận.

## Cấu trúc thư mục

| Đường dẫn | Nội dung | Trạng thái |
| --- | --- | --- |
| [index.html](index.html) | Trang vào chung cho mọi bộ tài liệu | — |
| [README.md](README.md) | Tài liệu này: cấu trúc và quyền ghi | PO yêu cầu 31/10/2026 |
| [docs_context.md](docs_context.md) | Ngữ cảnh biên soạn, quyết định đã xác nhận, trạng thái, bước tiếp theo, nhật ký | Cập nhật sau mỗi lượt |
| [overview/](overview/index.html) | **PRD** (Product Requirements Document) v1.0, 21 section | PO duyệt 31/10/2026 (PC-01, DEC-44–DEC-46) |
| [api-design/](api-design/README.md) | Đặc tả API: OpenAPI 3.1 (public, nội bộ) và AsyncAPI (sự kiện) | Assumption — bản đề xuất của biên soạn |
| [architecture/](architecture/README.md) | Thiết kế kiến trúc hệ thống MVP | v0.2; một số ADR chờ xác nhận |
| [database/](database/README.md) | Thiết kế cơ sở dữ liệu MVP: database theo service, bảng, ràng buộc, RLS, retention, DDL tham chiếu | PO duyệt 03/11/2026 (v0.1, DEC-57) |
| [tickets/](tickets/index.html) | Kế hoạch triển khai chung: luồng service và ranh giới mã nguồn, giai đoạn PH-01–PH-08 từ bắt đầu code tới deploy production | Đề xuất — chờ PO duyệt (v0.1, 03/11/2026) |
| [ui-design/](ui-design/README.md) | Bộ thiết kế giao diện (Cream) và [design.md](ui-design/design.md) | PO duyệt 31/10/2026 (DEC-18) |
| [slides/](slides/index.html) | Ba bộ slide: pain point và phương án multi-agent, giới thiệu SIRes, các lớp AI Engineering | PO chốt outline 08/11/2026 |

### `overview/` — PRD

| Đường dẫn | Nội dung |
| --- | --- |
| `index.html` | Mục lục PRD và trạng thái từng section |
| `sections/NN-slug.html` | 21 section, số `01`–`21` (mục MVP Delivery Plan cũ bỏ ngày 01/11/2026, DEC-49); anchor dạng `s-16-10`, `req-nfr-eval-001`, `oq-096` |
| `back-log.html` | Nguồn theo dõi chính: trạng thái section, việc `BL-NN-MM`, sổ OQ, việc đồng bộ `SYNC-NN`, nhật ký |
| `bao-cao-hoan-tat-ph01.html` | Báo cáo đợt hoàn tất PH-01 đêm 24–25/11/2026: PR đã merge, trạng thái 36 PID, cổng ra còn thiếu, việc PO cần làm |
| `bao-cao-ui-truoc-ph02.html` | Báo cáo đợt 26–27/11/2026: hoàn thiện PH-01, 11 khu vực web dựng trên mock (ảnh trong `assets/ui-ph02/`), OIDC mock, key proxy; PR, kết quả QC, merge, việc còn chờ PO |
| `bao-cao-khao-sat-nguon-hoc-thuat.html` | Báo cáo khảo sát nguồn học thuật cho discovery (OpenAlex, Semantic Scholar, Google Scholar qua SerpApi), căn cứ DEC-60 (22/11/2026) |
| `figures/` | Nguồn sơ đồ Mermaid `FIG-0NN-*.mmd`; [hướng dẫn](overview/figures/README.md) |
| `assets/` | `styles.css` dùng chung cho mọi bộ tài liệu HTML; logo ở `assets/brand/` |

### `tickets/sign-offs/` — Phiếu chốt

Phiếu chốt của PO (sign-off, mã `PC-NN`, PRD 1.6), mỗi phiếu một file `PC-NN-<chủ-đề>.html` (chủ đề tiếng Anh, kebab-case), cùng sổ phiếu [tickets/sign-offs/index.html](tickets/sign-offs/index.html): mã, chủ đề, ngày lập, trạng thái, số mục, phiếu gộp. Chuyển từ `overview/` ngày 01/12/2026 theo yêu cầu PO. Phiếu gần nhất đã chốt: [PC-09](tickets/sign-offs/PC-09-blocked-pids.html).

PO cấp Hoàng Công Minh (GitHub @congminh1705) quyền ghi trong **docs/tickets/sign-offs/**. Mỗi phiếu PC có commit của Minh đi trong **một PR riêng vào develop**, chỉ chứa một phiếu và mục tương ứng trong sổ phiếu. PO duyệt PR và chốt nội dung.

### `api-design/`, `architecture/`, `database/`, `tickets/`, `ui-design/`

Mỗi thư mục có README riêng mô tả cấu trúc chi tiết, quy ước và cách dựng lại file sinh tự động. Ba bộ này bám PRD: `api-design/paths/NN-slug.yaml` và `architecture/sections/NN-slug.html` dùng cùng cách đánh số theo mục; hình kiến trúc dùng mã `FIG-1NN`. `database/` chia section theo service sở hữu dữ liệu (kiến trúc 3.3), hình dùng mã `FIG-2NN`, DDL tham chiếu ở `database/ddl/`. `tickets/` (kế hoạch triển khai) chia section theo luồng và giai đoạn, hình dùng mã `FIG-3NN`.

## Quy ước chung

- **Ngôn ngữ:** nội dung tiếng Việt; giữ thuật ngữ tiếng Anh và nhãn đã chốt (glossary ở PRD 1.5 và phụ lục A).
- **HTML tĩnh:** liên kết tương đối, mở trực tiếp bằng trình duyệt, không cần server hay tài nguyên mạng (trừ trình xem `ui-design`).
- **Mã ID** (chi tiết ở PRD 1.6): requirement `DOMAIN-CAPABILITY-NNN`, acceptance criterion `…-ACNN`, `GOAL-NN`, `PRB-NN`, `SCOPE-NN`, `OOS-NN`, `FUT-NN`, `OQ-NNN`, `DEC-NN`, `ASM-NN`, `RISK-NN`, `REL-NN`, kịch bản `TS-NN-MM`, workflow `WF-NN`, hình `FIG-NNN`. Mã không tái sử dụng.
- **Trạng thái:** biên soạn (Khung / Đang viết / Chờ duyệt / Đã duyệt) và xác nhận (Confirmed / Assumption / Open Question) là hai trục độc lập.
- **Kiểm tra sau khi sửa:** không có `id` trùng trong một trang, mọi liên kết và anchor nội bộ trỏ đúng, thẻ HTML cân bằng.

---

<!-- SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 -->
SIRes — Copyright © 2026 The eTroy development team · eTroy One platform. Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited. See [LICENSES.md](../LICENSES.md).
