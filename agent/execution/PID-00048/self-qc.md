# PID-00048 — Self-QC của Dev

**Kết luận:** S01 và S02 đạt. S03 đạt smoke cục bộ với provider giả lập, còn ca qua provider hoặc proxy được cấp.

- **Ticket:** [PID-00048](../../../docs/tickets/issues/PID-00048/index.html) · **Báo cáo:** [report.md](report.md)
- **Cập nhật:** 10/12/2026

## 1. Lệnh

| Lệnh | Kết quả |
| --- | --- |
| `uv run pytest -o addopts='' tests/test_connection.py tests/test_config.py tests/test_health.py tests/test_skeleton.py` | 30 đạt, gồm 23 ca PID-00048. |
| Nx affected với các file mã của PID | Lint và typecheck đạt. Agent-core 44 ca, eval 20 ca đều đạt. Testcontainers chạy qua IPv4. |
| `uv build --offline --package sires-agent-core` | Tạo được sdist và wheel. Dùng lệnh này vì agent-core không có target Nx build. |
| `helm template agent-core infra/helm/sires-service -f apps/agent-core/deploy/values.yaml` | Helm 3.19.0 render đạt. |
| `node scripts/development/check-tracks.mjs --stdin --strict` | Một luồng mã agent-core. Thay đổi kèm theo thuộc hồ sơ docs, báo cáo và lockfile gốc. |
| Kiểm hồ sơ tài liệu | `check-pid`, kiểm HTML và chỉ mục qua. |
| `node scripts/docs/add-license.mjs --check` | Không có file thiếu thông báo giấy phép. |

Lượt đầu bỏ qua một test SPK-08 vì thiếu client sinh từ hợp đồng. Đã sinh client bằng `@sires/contracts:generate-python` và chạy lại. Test SPK-08 cần thư mục tạm cùng ổ đĩa với repo trên Windows, nên lượt kiểm cuối đặt `TMPDIR` trong worktree.

## 2. AC → test

| AC | Test và kết quả |
| --- | --- |
| PID-00048-AC01 | `test_invalid_key_returns_auth_failed_without_secret`, đạt qua route thật với fixture và stub. |
| INT-PROVIDER-005-AC01 | `test_incompatible_openai_endpoint_returns_invalid`, đạt. |
| NFR-TRANSIT-001-AC01 | `test_provider_check_rejects_disallowed_base_url`, đạt tại biên agent-core. Kiểm từ chối lưu kết nối thuộc Identity. |
| H1 | `test_provider_model_catalog_matches_contract`, đạt với ba provider qua stub. Smoke Identity và provider thật chờ S03. |
| H2 | `test_provider_timeout_reports_temporary_error`, đạt cho mã lỗi phía agent-core. Chưa nghiệm thu giữ trạng thái trong Identity. |
| H3 | `test_registry_matches_contract`, `test_analysis_definition_has_two_instances`, đạt. |

## 3. Edge case

| Mã | Kết quả |
| --- | --- |
| EC01 | Đạt, sai key trả mã chuẩn và không xuất hiện trong log/phản hồi. Kiểm thêm mã lỗi Gemini `API_KEY_INVALID`. |
| EC02 | Đạt phía agent-core, S03 chờ Identity lưu đúng quy tắc. |
| EC03 | Đạt, token thiếu/sai trả 401, sai caller hoặc thiếu phạm vi tài khoản trả 403, kết nối không tồn tại hoặc envelope sai tài khoản trả 404. |
| EC04 | Đạt, chặn base URL trái hợp đồng và chuyển hướng. |
| EC05 | Đạt, giữ metadata do provider cung cấp theo enum và đơn vị token. |
| EC06 | Đạt, có một định nghĩa Analysis Agent với A/B và đúng quyền ghi. |

## 4. Tự kiểm

- [x] Hai route đi qua FastAPI và kiểm token có chữ ký. Test dùng fixture giả và stub HTTP.
- [x] Không đọc database của Identity và không thêm migration, tác vụ nền, event hoặc giao diện.
- [x] Đã kiểm ranh giới luồng và đối chiếu AC/EC với từng slice.
- Hạng mục cần môi trường hội tụ là smoke S03 với Identity và KMS tương ứng.

## 5. Tự đối chiếu (spec-converge-skill, DEC-58)

| G | Loại | Mức | Mô tả và căn cứ |
| --- | --- | --- | --- |
| G1 | missing | HIGH | S03 cần operation đọc envelope ở Identity. Hợp đồng đã khai báo operation nhưng mã Identity trên `origin/develop` chưa phục vụ route đó. |
| G2 | partial | HIGH | Agent-core trả `timeout` dưới dạng kết quả kiểm tạm thời. H2 cần hợp đồng mô tả việc Identity giữ nguyên trạng thái đã lưu, cùng smoke chứng minh cho cả ba trạng thái. |
| G3 | partial | HIGH | Đã kiểm format mở envelope của KMS cục bộ. Chưa có bằng chứng kiểm nối thật với Identity và KMS của môi trường hội tụ. |

## Lần 2 — 10/12/2026

- Identity và contracts qua lint, typecheck, build và test. Identity đạt 28 ca, gồm bảy ca smoke S03 với `PID48_S03_SMOKE=1`. Bộ ca riêng của agent-core cho PID-00048 đạt 23 ca.
- Redocly lint OpenAPI công khai và nội bộ agent-core đạt. Đã dựng lại bundle công khai và sinh type TypeScript.
- G1 đã xử lý. Endpoint envelope trả `Cache-Control: no-store`, từ chối truy cập sai service hoặc khác tài khoản.
- G2 đã xử lý. Smoke kiểm HTTP 503 và đối chiếu toàn bộ dòng kết nối trước và sau timeout ở Valid, Invalid và Untested. Outbox rỗng ở ba ca timeout.
- G3 còn một phần. Đã chạy Identity và agent-core thật với PostgreSQL và khóa thử dùng KMS cục bộ. Chưa có credential để chạy ca qua provider hoặc proxy thật.
- Ca thành công qua provider thật đã có trong `apps/identity/src/providers/providers.spec.ts` và chạy cùng chế độ `PID48_S03_SMOKE=1` khi môi trường test có `PID48_S03_PROVIDER_NAME`, `PID48_S03_PROVIDER_URL` và `PID48_S03_PROVIDER_KEY`. Bộ test không in giá trị credential ra báo cáo.

<!-- SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 -->
SIRes — Copyright © 2026 The eTroy development team · eTroy One platform. Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited. See [LICENSES.md](../../../LICENSES.md).
