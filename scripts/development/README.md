# Môi trường phát triển

Cách chia của SIRes trên máy Windows:

| Ở đâu | Cài gì | Vì sao |
| --- | --- | --- |
| Windows | Git, Node (theo `.nvmrc`), pnpm (theo `packageManager` trong `package.json`), uv, Python (theo `.python-version`, do uv cài) | Không cần Docker; chạy build, lint, typecheck, test đơn vị ngay trên Windows |
| WSL2 (Ubuntu 24.04) | Docker Engine (`docker-ce`, compose plugin) | Testcontainers và `pnpm local:up` cần Docker; không dùng Docker Desktop |

Test trên Windows gọi Docker trong WSL qua `DOCKER_HOST=tcp://localhost:2375`; dockerd chỉ nghe `127.0.0.1:2375` trong WSL, WSL2 chuyển cổng localhost sang Windows. Cổng không có xác thực: mọi tiến trình trên máy điều khiển được Docker, nên chỉ dùng trên máy phát triển. Máy Linux hoặc macOS: chạy `setup-wsl.sh --no-tcp` (Linux) hoặc tự cài Docker, rồi cài Node, pnpm, uv như bảng trên.

## Quy tắc cài môi trường

PO chốt 21/11/2026:

- Gói, công cụ cài được trực tiếp trên Windows (PowerShell) thì cài trên Windows. Chỉ cài trong WSL khi bắt buộc cần Linux: Docker Engine, hoặc thứ không chạy được trên Windows (ví dụ phần mở rộng native bị Smart App Control chặn).
- Thêm gói hay công cụ môi trường mới, kể cả gói của spike, thì cập nhật script cài tự động trong cùng PR: phần Windows ở `setup-windows.ps1`, phần WSL ở `setup-wsl.sh`. Máy khác phải dựng lại được bằng script, không cài tay.

## Cài đặt

Từ gốc repo, PowerShell thường (không cần mở bằng quyền admin):

```powershell
powershell -ExecutionPolicy Bypass -File scripts\development\setup-windows.ps1
```

Script kiểm từng bước, hỏi trước khi cài, rồi gọi `setup-wsl.sh` trong WSL:

1. WSL2: chưa bật thì chạy `wsl --install --no-distribution` (hộp thoại UAC, sau đó khởi động lại máy); chưa có Ubuntu 24.04 thì cài, bạn tạo tài khoản Linux ở lần mở đầu tiên, rồi chạy lại script.
2. Git, Node, uv bằng winget nếu thiếu; pnpm bằng `npm install -g`; Python bằng `uv python install --no-bin`.
3. Trong WSL: bật systemd, cài Docker Engine từ kho apt của Docker, thêm bạn vào nhóm `docker`, mở `127.0.0.1:2375` (hỏi mật khẩu sudo; Docker khởi động lại).
4. Đặt biến môi trường user `DOCKER_HOST`, chạy `pnpm install`, `uv sync --all-packages`.

`-Check` chỉ kiểm và báo; `-Yes` không hỏi lại. Mở terminal mới sau khi chạy để nhận PATH và `DOCKER_HOST`.

`-Spikes` cài thêm gói của spike, chỉ khi làm spike đó: mỗi `apps/*/spikes/*/requirements.txt` (ghim kèm hash) cài bằng Python của uv vào `%LOCALAPPDATA%\sires\spikes\<spike>`, ngoài repo và ngoài venv của workspace; script của spike chạy bằng Python đó với `PYTHONPATH` trỏ thư mục này. Cài lại khi `requirements.txt` đổi.

Môi trường cục bộ (PostgreSQL 16 + pgvector, RabbitMQ, MinIO, OIDC mock ở `http://localhost:9400` thay eTroy OIDC — [infra/local/oidc-mock](../../infra/local/oidc-mock/README.md); sửa mã hay file cấu hình của mock thì chạy `pnpm local:up --build`), chạy compose trong WSL khi ở Windows:

```powershell
pnpm local:up
```

Trên Windows, Docker Engine chỉ chạy khi distro WSL còn chạy: WSL tắt distro khi không còn tiến trình nào, và container
của compose dừng theo. Giữ một cửa sổ `wsl -d Ubuntu-24.04` mở trong lúc dùng môi trường cục bộ.

## Database cục bộ

`pnpm local:up` áp thêm vai trò database theo service (`infra/local/postgres/init/02-roles.sql`, PID-00159): bảng vai
trò, mật khẩu cục bộ và DSN mẫu ở [infra/README.md](../../infra/README.md#môi-trường-cục-bộ). Volume tạo trước PID-00159
được áp vai trò ở lần `local:up` đầu tiên; dữ liệu giữ nguyên.

| Lệnh | Dùng để |
| --- | --- |
| `pnpm local:roles` | Áp lại `02-roles.sql` lên PostgreSQL đang chạy (chạy lại không đổi) |
| `pnpm local:check-db` | Kiểm vai trò, chủ database, kết nối, mật khẩu, `vector`, chạy lại không đổi, áp thử DDL tham chiếu; có `LỖI` thì mã 1 |
| `pnpm local:reset-db <service> --yes` | Xóa database `sires_<service>` cục bộ, tạo lại rỗng và áp vai trò; mọi dữ liệu của database đó mất |

Các lệnh cần compose đang chạy; chưa chạy thì báo chạy `pnpm local:up` trước. Chạy thử trên volume riêng, không đụng
volume `sires-local`: đặt `SIRES_LOCAL_PROJECT=<tên>` cho mọi lệnh `local:*`, rồi `local:down -v` với cùng tên để xóa
(dừng project `sires-local` trước vì hai project dùng chung cổng).

## Chạy cả hệ thống trên máy

```powershell
pnpm local:up
pnpm local:migrate
pnpm local:services
```

`local:migrate [service…]` build các service Node rồi chạy migration của mọi service có database (hoặc các service
nêu tên) bằng vai trò `sires_<svc>_migrator`: Node `node dist/migrate.js`, Python
`uv run --no-sync python -m alembic -c apps/<service>/alembic.ini upgrade head` (gọi bằng module vì Smart App Control
chặn `alembic.exe`). Service chưa có lệnh migrate được bỏ qua và ghi ra màn hình. Chạy lại không áp lại migration đã
ghi sổ.

`local:services [service…]` build rồi chạy service (mặc định cả 12) với cổng ở `apps/<service>/deploy/values.yaml`:
gateway 3000, identity…sandbox-runner 3101–3109, agent-core 8101, knowledge 8102; đợi `/health` trả 200, in bảng kết
quả và chạy tới khi Ctrl+C. `--check` dừng mọi service sau khi kiểm và trả mã 0 khi cả 12 đạt; `--no-build` bỏ bước
build. Web chạy riêng: `pnpm --filter @sires/web dev` (cổng 5173).

Biến môi trường lấy từ `infra/local/.env.example`, ghi đè bằng `infra/local/.env` (không commit) rồi biến của shell.
Mỗi tiến trình nhận `DATABASE_APP_URL`, `DATABASE_SYSTEM_URL` (`local:services`) hoặc `DATABASE_MIGRATOR_URL`
(`local:migrate`) của đúng service đó, lấy từ dòng `<SERVICE>_DATABASE_*_URL`. `IDENTITY_LOCAL_KEK`,
`SERVICE_AUTH_DEV_SEED`, `LOG_ACCOUNT_HASH_KEY`, `GATEWAY_CSRF_KEY` để trống thì lần chạy đầu sinh ngẫu nhiên và ghi
vào `infra/local/.env`; giữ file này để KEK và seed không đổi giữa các lần chạy.

## Dọn môi trường thừa

Hai script mặc định chỉ liệt kê; thêm `-Apply` / `--apply` mới xóa, hỏi từng mục.

```powershell
powershell -ExecutionPolicy Bypass -File scripts\development\clean-windows.ps1 -Caches
```

Windows: shim Python của uv mà Smart App Control chặn, alias Python của Microsoft Store, Python và conda cài ngoài uv, nvm-windows; `-Caches` thêm cache npm, uv, pnpm, pip. Không đụng Node đang dùng, uv, Python do uv cài, Git, gói npm toàn cục.

```bash
bash scripts/development/clean-wsl.sh
```

WSL: venv, pyenv, conda, gói `pip --user`, uv, nvm, cache npm, gói `nodejs` của apt, image treo và build cache Docker. `--docker-other` thêm container, volume có nhãn và image của các dự án Docker khác ngoài `sires-local`; `--docker-unlabeled-volumes` thêm volume không nhãn. Hai cờ này xóa dữ liệu vĩnh viễn. Không bao giờ xóa Python 3 hệ thống của Ubuntu (apt cần nó), Docker Engine và thư mục dự án của bạn.

## Smart App Control

Windows 11 bật Smart App Control thì chặn file `.exe` do pip hay uv sinh trên máy (`pytest.exe`, `mypy.exe`, shim `python3.12.exe`). Python thật và công cụ phổ biến như `ruff.exe`, `esbuild.exe` vẫn chạy. Gọi công cụ Python bằng module:

```powershell
uv run python -m pytest
```

Target Nx của dự án Python viết theo cách này. Không tắt Smart App Control để né lỗi: tắt rồi thì không bật lại được nếu không cài lại Windows.

## Key provider

Key và base URL của Anthropic, OpenAI, Google Gemini nằm trong một file của máy Dev, ngoài Git, để mọi worktree và phiên làm việc nạp lại. Key của cổng trung gian (proxy) do PO tự cấp được dùng để test và phát triển (PO, 26/11/2026). Nhập hoặc sửa, từ gốc repo hay một worktree:

```powershell
powershell -ExecutionPolicy Bypass -File scripts\development\set-provider-keys.ps1
```

Script hỏi key (một key dùng chung cho cả ba, Enter để nhập riêng từng provider), base URL từng provider (trống là endpoint chính thức; OpenAI gồm `/v1`), key chính thức riêng nếu có. Mọi câu trả lời, kể cả base URL và y/N, gõ ẩn và không vào history: lỡ dán key vào câu hỏi khác thì key cũng không hiện; script in lại dạng đã nhận (độ dài key, URL đã che host). Sau đó script ghi file `<checkout chính>\.sires\provider-keys.env` (hoặc `-Path`, `SIRES_PROVIDER_KEYS_FILE`); dòng khác đã có trong file, như `SPK01_MODEL_*`, được giữ, còn tên cũ `SPK01_BASE_URL_*`, `GOOGLE_API_KEY` thì bỏ. Thư mục `.sires` có `.gitignore` riêng nên Git luôn bỏ qua; quyền của thư mục và file chỉ còn user hiện tại (`icacls`). Cuối cùng hỏi có ghi, xóa biến môi trường cấp User hay không (mặc định không đổi). `-Check` báo dạng key (độ dài, loại tiền tố), base URL đã che host và quyền của file, không in giá trị.

| Biến | Nghĩa |
| --- | --- |
| `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `GEMINI_API_KEY` | Key của kết nối, chỉ gửi tới base URL của chính kết nối đó (SCOPE-13, kiến trúc 8.2) |
| `SIRES_BASE_URL_ANTHROPIC`, `SIRES_BASE_URL_OPENAI`, `SIRES_BASE_URL_GOOGLE` | Base URL của kết nối; trống là endpoint chính thức. Tên cũ `SPK01_BASE_URL_*` vẫn đọc được |
| `ANTHROPIC_API_KEY_OFFICIAL`, `OPENAI_API_KEY_OFFICIAL`, `GEMINI_API_KEY_OFFICIAL` | Key chính thức riêng, chỉ gửi tới endpoint chính thức, khi kết nối ở trên trỏ cổng |

Nạp vào phiên đang mở (thay `<file>` bằng đường dẫn script in ra):

```powershell
Get-Content -LiteralPath '<file>' | ForEach-Object { if ($_ -match '^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$') { Set-Item -LiteralPath "env:$($Matches[1])" -Value $Matches[2].Trim().Trim("'").Trim('"') } }
```

```bash
set -a; . '<file>'; set +a
```

Script của SPK-01 tự đọc file khi biến môi trường chưa có key ([README của spike](../../apps/agent-core/spikes/spk-01/README.md)). Không ghi key, host hay URL của cổng vào repo, commit, PR, log hay evidence. Biến cấp User `ANTHROPIC_API_KEY` được mọi chương trình của bạn đọc, kể cả công cụ dòng lệnh khác dùng SDK Anthropic; chỉ ghi biến cấp User khi cần.

## Script khác

| File | Dùng để |
| --- | --- |
| `check-tracks.mjs` | Cảnh báo PR chạm nhiều luồng (quy tắc 1.4.1) |
| `local-env.mjs` | `pnpm local:up`, `local:down`, `local:roles`, `local:check-db`, `local:reset-db`, `local:migrate`, `local:services`: docker compose cho `infra/local` (qua WSL khi ở Windows), vai trò database, chạy cả hệ thống |
| `local-lib.mjs`, `local-services.mjs` | Phần dùng chung (gọi compose, tên vai trò, DSN) và phần `local:migrate`, `local:services` của `local-env.mjs` |
| `setup-windows.ps1`, `setup-wsl.sh` | Cài môi trường (trên) |
| `clean-windows.ps1`, `clean-wsl.sh` | Dọn môi trường thừa (trên) |
| `set-provider-keys.ps1` | Nhập key provider vào file của máy Dev (trên) |

## Chạy SIRes với eTroyOne Mock

### Cổng kiểm thử local

| Cổng | Mục đích | Lệnh chạy ở gốc repo |
| --- | --- | --- |
| [5175](http://127.0.0.1:5175/) | Demo giao diện với dữ liệu mẫu MSW | `pnpm --filter @sires/web dev:mock --host 127.0.0.1 --port 5175 --strictPort` |
| [5174](http://127.0.0.1:5174/) | Giao diện nối gateway local ở cổng 3001 | `pnpm --filter @sires/web dev:real` |
| [5181](http://127.0.0.1:5181/) | API Explorer | `pnpm api:explorer:serve` |

Để chạy cổng 5174, khởi động PostgreSQL và áp migration bằng `pnpm local:up postgres` và `pnpm local:migrate gateway`.
Chạy `pnpm local:services gateway --port=3001` trong terminal riêng và xác nhận [gateway health](http://127.0.0.1:3001/health)
trả 200 rồi chạy web. Web gọi gateway trực tiếp qua proxy cùng origin. Nếu gateway chưa có route phiên đăng nhập, web
báo không kiểm được phiên và vùng nghiệp vụ chờ phiên hợp lệ.

Explorer có bộ lọc API thật · hạ tầng, Mock, Chỉ có đặc tả và Chưa xác minh. Danh mục đối chiếu mã nguồn và OpenAPI,
gồm mock MSW của demo lẫn mock OIDC ở dưới. Một operation có thể có hai dòng nếu demo mô phỏng operation đó trong khi
gateway mới có đặc tả. `pnpm api:explorer` tạo lại bản HTML và `inventory.json` trong `dist/api-explorer`.

Để nạp kết quả kiểm tra Gateway thật vào Explorer, đặt `SIRES_API_RUNTIME_REPORT` trỏ tới file JSON do bộ test tạo
rồi chạy lại `pnpm api:explorer`. Một báo cáo chứa `environment`, `deployment`, `mockRevision`, `checkedAt`
và mảng `endpoints`. Mỗi endpoint có `operationId`, `source: "real-gateway"` và mảng `cases`.
Mỗi ca có `name` và mảng `assertions` với `field`, `mock`, `actual` (chuỗi tóm tắt an toàn) và `match` (boolean).
Runner đối chiếu status, schema và hành vi theo OpenAPI sinh Mock hoặc ca MSW. Chỉ xuất endpoint đã xác minh
phản hồi từ Gateway thật. Explorer tổng hợp kết quả và hiển thị trường lệch. Dùng `cases: []` khi đã có bằng
chứng triển khai nhưng chưa chạy ca đối chiếu. Báo cáo chỉ nên chứa giá trị đã loại bỏ thông tin nhạy cảm vì
nội dung xuất hiện trong bản HTML và JSON.

Chạy đối chiếu GET trên Mock MSW và Gateway local bằng `node e2e/api-mock-compare.mjs cases.json dist/api-runtime.json`.
Ví dụ cấu hình cho một ca danh sách dự án, khi Gateway có dữ liệu thử và phiên đăng nhập hợp lệ:

```json
{
  "mockOrigin": "http://127.0.0.1:5175",
  "gatewayOrigin": "http://127.0.0.1:3001",
  "environment": "local",
  "deployment": "gateway-build-sha",
  "mockRevision": "mock-build-sha",
  "cases": [
    {
      "name": "Danh sách dự án",
      "operationId": "listProjects",
      "path": "/api/v1/projects",
      "captureResponse": true,
      "checks": [{ "pointer": "/items", "mode": "type" }]
    }
  ]
}
```

Runner kiểm tra HTTP status và các trường JSON được khai báo. Dùng `type` để so kiểu hoặc `value` để so giá trị
ổn định. Mỗi trường cần có trong phản hồi Mock của ca đó. Có thể cấp cookie thử cho Gateway qua
`SIRES_GATEWAY_TEST_COOKIE`. Đặt `captureResponse: true` cho ca chạy bằng dữ liệu thử để lưu JSON Gateway
vào báo cáo và xem ngay trên thẻ **Backend API → Phản hồi Backend thật**. JSON được đính kèm nguyên nội dung vào HTML và
bản kê của Explorer, nên hãy dùng phản hồi đã loại bỏ dữ liệu nhạy cảm.
Runner dùng Chromium của Playwright hoặc kênh trình duyệt trong
`SIRES_COMPARE_BROWSER` (ví dụ `msedge`). Sau khi chạy, đặt `SIRES_API_RUNTIME_REPORT` trỏ đến
`dist/api-runtime.json` và chạy lại `pnpm api:explorer`. Mã thoát 1 báo có ca lệch hoặc bị chặn.

### Kiểm thử xác thực eTroyOne Mock qua PostgreSQL

Từ gốc repo chạy `pnpm dev:mock` rồi mở http://localhost:5173. Launcher build gateway và dùng lại OpenID Provider giả lập `@sires/oidc-mock` của PID-00160 tại http://localhost:9400. PostgreSQL dùng service local hiện có. Nếu DB chưa phản hồi và chưa đặt DSN riêng, launcher khởi động riêng PostgreSQL trong compose. Nhấn Ctrl+C để dừng web, gateway và provider do launcher mở.

Bấm **Đăng nhập bằng eTroyOne** để vào ngay bằng tài khoản mẫu A. Dùng `pnpm dev:mock --manual-login` để mở form và chọn tài khoản A hoặc B theo [hướng dẫn provider mock](../../infra/local/oidc-mock/README.md#client-và-tài-khoản-cục-bộ). Dùng `localhost` cho web và provider để cookie và callback khớp. Hồ sơ mẫu ở chế độ chỉ đọc. `pnpm dev:mock --skip-build` dùng lại bản build. `pnpm mock:oidc` chỉ bật provider trên loopback.

| Thành phần | Nguồn dữ liệu |
| --- | --- |
| eTroyOne Mock | Hai tài khoản mẫu lấy từ fixture local. Phiên IdP, khóa ký và token do tiến trình provider sinh. |
| Gateway Mock | Account, pending login và phiên lưu trong schema `mock_auth` của PostgreSQL `sires_gateway`. Account khớp theo issuer/sub. ID phiên được băm và payload được mã hóa khi lưu. |
| Web và API nghiệp vụ | Chế độ OIDC dùng hồ sơ chỉ đọc và tắt MSW. Chế độ demo riêng của web tạo dữ liệu nghiệp vụ giả lập trong trình duyệt. |

Gateway dùng PKCE, state, nonce và xác minh chữ ký qua JWKS. `GET /auth/session` gia hạn phiên còn hiệu lực, `GET /me` đọc hồ sơ. Đăng xuất xóa phiên PostgreSQL, xóa cookie và thử thu hồi refresh token. Gateway nhận POST kèm Origin cùng app và CSRF từ session. Form trình duyệt chuyển về `/sign-in` sau khi đăng xuất, còn client dùng header `X-CSRF-Token` nhận 204. Lần đăng nhập tiếp theo bắt đầu khi người dùng bấm nút. Khởi động lại gateway giữ dữ liệu PostgreSQL. Provider khởi động lại sẽ tạo khóa và trạng thái IdP mới.

`SIRES_AUTH_MODE=mock` bật module riêng trên loopback và bị chặn trong production. `VITE_AUTH_MODE=mock` bật trải nghiệm mock trên web. `SIRES_MOCK_DATABASE_URL` có thể trỏ PostgreSQL local khác. Checkout này chưa tích hợp eTroyOne thật hoặc Identity thật vào luồng mock.

Khi launcher đang chạy, mở terminal khác để kiểm thử trình duyệt.

```powershell
$env:SIRES_MOCK_E2E='1'
pnpm --filter @sires/e2e exec playwright test tests/mock-auth.spec.ts --project=vi
```

Để chạy thêm ca hai tài khoản, khởi động launcher với `--manual-login` và đặt thêm `SIRES_MOCK_MANUAL_E2E=1` trong terminal chạy test.

---

<!-- SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 -->
SIRes — Copyright © 2026 The eTroy development team · eTroy One platform. Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited. See [LICENSES.md](../../LICENSES.md).
