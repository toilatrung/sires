# SIRes UI — hướng dẫn thiết kế

Phiên bản 1.3, PO duyệt ngày 31/10/2026; bổ sung mục 2.4 Chuyển động (DEC-51) và 2.4.1 Tác vụ chạy lâu (DEC-52) ngày 01/11/2026; sửa theo rà soát ngày 01/11/2026 theo yêu cầu PO (bảng token đủ, dark mode, trạng thái agent, motion trong nguồn canvas, DEC-53); sửa ngày 04/12/2026 theo phiếu chốt PC-07 C4: ngoại lệ build LaTeX ở mục 2.4.1 (DEC-69); sửa ngày 04/12/2026 theo PC-07 F1, F2, F4, F6: thêm ở mục 4 các component Bắt đầu Task manual, Checklist dạng cây, Activity timeline, Trình soạn Draft, Usage tổng hợp, Bước tiếp theo gợi ý. Đây là bộ quy tắc cho bất kỳ ai, người hay agent, khi xây dựng hoặc review giao diện SIRes. Màn hình tham chiếu đã render nằm ở [`pages/`](pages/) và duyệt được qua [`index.html`](index.html). Nếu file này và màn tham chiếu mâu thuẫn, hãy nêu ra, đừng tự đoán.

Bối cảnh sản phẩm: SIRes (Super Intelligence Researcher) là ứng dụng web thuộc nền tảng eTroy cho người làm nghiên cứu (học viên cao học, NCS, giảng viên). Đây là công cụ làm việc hằng ngày trong phiên dài: Plan, Task, evidence, bản thảo LaTeX và nhiều AI agent làm việc dưới sự phê duyệt của con người. PRD ở [`../overview/`](../overview/index.html); hành vi màn hình nằm ở PRD mục 4 (kiến trúc thông tin) và mục 15 (yêu cầu UI/UX).

## 1. Nguyên tắc

1. **Quyết định luôn có ngữ cảnh.** Mọi phê duyệt (APR-01–APR-10) diễn ra cạnh đối tượng được duyệt và hệ quả của nó, không từ một danh sách trơn.
2. **Đề xuất và đã chốt phải nhìn khác nhau.** Draft, Proposed, Discovered Result và claim Unsupported không bao giờ trông giống Accepted, Approved hay Trusted.
3. **Không ẩn agent.** Người dùng luôn thấy agent nào đang làm gì và vì sao đang chờ.
4. **Không chỉ dựa vào màu.** Mọi trạng thái có chữ (và biểu tượng khi cần). Màn hình phải đọc đúng ở thang xám.
5. **Khung yên lặng, dữ liệu nổi bật.** Điều hướng, khung, tab giữ màu trung tính. Màu xanh thương hiệu chỉ dành cho một hành động chính của màn và dữ liệu cần chú ý.
6. **Là công cụ, không phải trang marketing.** Không hero, lời chào, minh họa, câu chữ quảng cáo hay chi tiết trang trí.

## 2. Token

Dùng đúng các giá trị dưới đây; không tự tạo sắc độ trung gian.

### 2.1 Màu

| Token | Hex | Dùng cho |
| --- | --- | --- |
| `ground` | `#F6F2EE` | Nền trang và ứng dụng |
| `surface` | `#FCF9F5` | Thẻ, pane, panel bên, khung bảng, top bar |
| `control` | `#E5DED5` | Nền ô nhập; trạng thái chọn trung tính (mục điều hướng đang mở) |
| `canvas` | `#EFEAE3` | Nền sau PDF preview và các vùng “tài liệu trên bàn” |
| `line` | `#DBD3C7` | Viền thẻ, pane, đường kẻ hàng |
| `line-control` | `#C7C7C7` | Viền ô nhập, select |
| `ink` | `#1C1B18` | Tiêu đề, chữ thân, chữ điều hướng đang chọn, công tắc bật, ô chọn của segmented control |
| `muted` | `#4D4A44` | Chữ phụ, nhãn, meta, tiêu đề cột (đạt AA trên mọi nền) |
| `disabled-ink` | `#7A756C` | Chữ trên điều khiển bị vô hiệu; luôn kèm lý do hiển thị |
| `brand` | `#0277DD` | Nền nút chính, viền trạng thái Running, thanh tiến độ |
| `brand-ink` | `#025FAC` | Chữ và liên kết màu xanh (`#0277DD` không đạt AA khi làm chữ trên nền kem) |
| `brand-tint` | `#EAF4FE` | Nền chip “cần bạn xử lý” và “Running”, dòng thêm trong diff |
| `brand-line` | `#80B9EE` | Viền chip “cần bạn xử lý”, vòng focus |
| `warn` | `#9A3412` | Blocked, Unsupported, Conflicting, needs review, Interrupted |
| `danger` | `#BE123C` | Failed, Invalid, lỗi, nút phá hủy |
| `danger-tint` | `#FFF1F2` | Nền hộp lỗi |
| `danger-ink` | `#9F1239` | Chữ trong chip lỗi |
| `highlight` | `#CFE6FC` | Phần khớp trong đoạn trích evidence |
| `diff-removed` | `#FFE4E6` | Dòng bị xóa trong diff của change proposal |
| `pdf-paper` | `#FFFFFF` | Chỉ trang giấy trong PDF preview; chữ trên nút chính và ô chọn màu `ink` |
| `scrim` | `rgba(28,27,24,.32)` | Lớp phủ sau dialog |
| `shadow-float` | `0 4px 16px rgba(28,27,24,.10)` | Bóng của lớp nổi (menu, popover, dialog); không dùng cho bề mặt tĩnh |

Tên token khớp biến `--sires-<token>` trong `agent/skills/dev/sires-ui-executor/references/tokens.css`.

**Dark mode** hiện chỉ có ở component Agent List (`source/AgentList.dc.html`, xem cạnh light ở `AgentListPreview`). Cùng tên token, chỉ đổi giá trị (`[data-theme="dark"]` trong `tokens.css`). Khi làm dark theme cho toàn ứng dụng, mở rộng từ bảng này; không thêm giá trị ngoài bảng.

| Token | Hex (dark) | Dùng cho |
| --- | --- | --- |
| `ground` | `#12110F` | Nền trang; nền chip Đang rảnh |
| `surface` | `#1C1B18` | Thẻ, pane |
| `control` | `#2E2B26` | Ô nhập, vòng tròn chữ viết tắt của agent |
| `line` | `#3A372F` | Viền thẻ, đường kẻ hàng, viền chip Đang rảnh |
| `ink` | `#F6F2EE` | Chữ chính |
| `muted` | `#C9C2B6` | Chữ phụ |
| `brand` | `#3DA5FF` | Viền chip Đang chạy, chấm Đang chạy (`--sires-running-dot`) |
| `brand-ink` | `#7CC0FF` | Liên kết; viền và chữ chip “cần bạn xử lý” |
| `brand-tint` | `#0E2A45` | Nền chip Đang chạy và “cần bạn xử lý” |
| `warn` | `#FB923C` | Viền và chữ chip cảnh báo (Gián đoạn) |
| `danger` | `#F87171` | Viền và chữ chip lỗi (dark không có `danger-ink` riêng) |
| `danger-tint` | `#3A1518` | Nền chip lỗi |

### 2.2 Chữ

- **Montserrat** cho mọi thứ (400, 500, 600; 700 chỉ cho tiêu đề style guide). Tải từ Google Fonts.
- **JetBrains Mono** chỉ cho định danh và mã: mã Task (`T-2.3`), mã workflow và Agent Run (`wf-52d`, `ar-7f3a`), BibTeX key, mã lỗi, tên model, đường dẫn file, LaTeX, Mermaid. Không dùng cho giờ, số đếm hay dòng meta; những thứ đó dùng Montserrat với `font-variant-numeric: tabular-nums`.
- Chữ có chân (`'Times New Roman', Times, serif`) chỉ trong trang PDF preview và đoạn trích evidence, để giống tài liệu in.

| Vai trò | Cỡ / độ đậm |
| --- | --- |
| Tiêu đề màn (h1) | 26px / 600 (28px cho trang chi tiết; không quá 32px) |
| Tiêu đề khu vực | 20–22px / 600 |
| Tiêu đề thẻ, panel | 15–17px / 600 |
| Chữ thân, ô bảng, điều khiển | 14px / 400–500, line-height 1.5 |
| Nhãn, meta, chip | 12–13px / 500–600 (tối thiểu 11px) |

Viết hoa kiểu câu ở mọi nơi. Không nhãn chữ hoa giãn chữ, không eyebrow.

### 2.3 Hình khối và khoảng cách

- **Bo góc chặt và cố định**: thẻ, panel, dialog, khung bảng `8px`; nút, ô nhập, select, textarea, hộp nhỏ `6px`; chip, tag, skeleton và thanh tiến độ (rãnh và phần tô cao 4px) `4px`; avatar, chấm trạng thái, huy hiệu số đếm và núm công tắc tròn hoàn toàn. Không giá trị nào khác (không có 2px). Không nút dạng viên thuốc, không bo mềm 12–24px.
- **Không đổ bóng** trên bề mặt tĩnh. Chỉ lớp nổi (menu, popover, dialog) được dùng `0 4px 16px rgba(28,27,24,.10)`.
- **Viền**: 1px `line` cho thẻ và pane; 1.5px cho chip trạng thái và thẻ mang trạng thái (proposal, prompt, recovery).
- **Khoảng cách** theo lưới 4px. Padding thẻ 16–24px, khoảng cách giữa thẻ 16–24px, lề trang `clamp(16px, 3vw, 32px)`, khoảng cách giữa khu vực 24–32px.
- **Chiều cao điều khiển** 40px (36px trong toolbar dày; 44–48px cho hành động chính trên điện thoại). Vùng bấm không dưới 40px.
- **Không gradient, glass, blur, glow, emoji.** Icon nét 14–18px (stroke 1.8–2px) màu `ink` hoặc `muted`, không đặt trong ô vuông hay hình tròn tô màu.

### 2.4 Chuyển động

Chuyển động phải phục vụ một mục đích: phản hồi thao tác, cho biết vật thể đến từ đâu, hoặc báo trạng thái đã đổi. Không dùng để trang trí. Giá trị lấy từ token của Animate UI, áp dụng ở mức **subtle** (skill ở `agent/skills/ui-design/vendor/animate-ui`, DEC-51). Bản CSS dùng chung là [`assets/motion.css`](assets/motion.css), là nguồn chuẩn duy nhất. `tools/render.mjs` làm hai việc: chép nguyên văn file này vào khối `<style data-sires-motion>` trong `<helmet>` của mọi `source/*.dc.html`, để nguồn mở trên canvas tự hiển thị đúng chuyển động (thanh indeterminate, skeleton, chấm `data-running`, dialog, alert, tooltip, bấm); rồi bỏ khối đó khi dựng và gắn `motion.css` một lần bằng `<link>` vào mọi trang trong `pages/`. Muốn đổi chuyển động: sửa `motion.css`, chạy lại render; không sửa khối đã chép trong nguồn.

| Thành phần | Chuyển động | Giá trị |
| --- | --- | --- |
| Đổi màu (hover, focus, chọn) của link, nút, tab, radio, công tắc, ô nhập | Chuyển màu chữ, nền, viền | 200ms, `cubic-bezier(0.25, 0.1, 0.25, 1)` |
| Bấm nút, tab, radio, công tắc | Lún xuống 0.97; không phóng to khi hover | 160ms, `cubic-bezier(0.23, 1, 0.32, 1)` |
| Dialog | Hiện dần, co từ 0.9, giữ nguyên tâm, không nghiêng | 400ms, `cubic-bezier(0.215, 0.61, 0.355, 1)` |
| Tooltip, popover | Hiện dần, mọc từ phía nơi gọi nó, từ 0.85. Ghi phía bằng `data-side` (`bottom` mặc định, `top`, `left`, `right`); `motion.css` đặt `transform-origin` theo phía, căn mép đầu nơi gọi. Popover dùng thuộc tính `data-popover` | 220ms, `cubic-bezier(0.23, 1, 0.32, 1)` |
| Thông báo lỗi (`role="alert"`) | Hiện dần, nhích lên 4px | 300ms, `cubic-bezier(0.23, 1, 0.32, 1)` |
| Nội dung `<details>` khi mở | Hiện dần, trượt xuống 4px | 350ms, `cubic-bezier(0.215, 0.61, 0.355, 1)` |

- Chỉ animate `transform` và `opacity` (cùng màu sắc). Không animate `width`, `height`, `top`, `left`, `margin`.
- Không dùng ease-in cho thứ đi vào màn. Không blur, không nảy (bounce), không chạy khi tải trang ngoài dialog, tooltip và thông báo lỗi.
- `prefers-reduced-motion: reduce`: bỏ mọi dịch chuyển và co giãn, giữ hiệu ứng mờ dần; chấm Đang chạy đứng yên.
- Màn tham chiếu là HTML tĩnh nên chỉ thấy hiệu ứng lúc tải trang, hover và bấm. Menu, sheet, toast và chuyển tab khi triển khai thật dùng recipe tương ứng của skill (`references/recipes/`) ở cùng mức subtle.

#### 2.4.1 Tác vụ chạy lâu

Theo UX-STATE-001 (workflow, indexing, build, tìm kiếm). Chuyển động chỉ báo "đang làm"; chữ (bước, agent, thời gian đã chạy, hoạt động gần nhất) vẫn là thông tin chính. Ngoại lệ build LaTeX (UX-STATE-001, DEC-69, PO chốt 04/12/2026 ở PC-07 C4): thẻ build chỉ hiện trạng thái, thời gian đã chạy và log khi build xong; không có dòng hoạt động gần nhất.

| Tình huống | Hiển thị | Cách gắn trong mẫu (`motion.css`) |
| --- | --- | --- |
| Chip đang chạy: Running, In Progress, Indexing, Đang build, Đang tìm, Đang chạy (agent) | Chấm 7px `brand` nhấp nháy trước nhãn, 1.6s lặp; nền tối đặt `--sires-running-dot` | Thuộc tính `data-running` trên chip |
| Thao tác biết số bước | Thanh 4px, phần tô trượt từ 0 tới giá trị trong 550ms, không vượt; kèm chữ "Bước 2/4" | `data-progress` trên phần tô |
| Thao tác chưa biết thời lượng (build, tìm kiếm) | Rãnh 4px với dải `brand` 30% chạy lặp tuyến tính 1.4s; luôn kèm thời gian đã chạy | `data-progress="indeterminate"` trên rãnh |
| Tải danh sách ngắn (Library, Discover, bảng) | Skeleton theo đúng bố cục dòng thật: khối `control`, bo 4px, mờ dần lặp 1.6s, không shimmer; dòng chữ `role="status"` nêu đang tải gì; khối skeleton `aria-hidden` | `data-skeleton` trên từng khối |

- Thao tác của agent hay System không dùng skeleton mà dùng thẻ thao tác dài (`States`): tên thao tác, ai làm, thời gian đã chạy, thanh tiến độ, hoạt động gần nhất, nút hủy khi hủy được, ghi rõ rời trang được. Thẻ build LaTeX (`Manuscript` biến thể building) theo ngoại lệ ở đầu mục: không có dòng hoạt động gần nhất.
- Một màn chỉ có một thanh tiến độ cho mỗi thao tác; không đặt spinner xoay.
- `prefers-reduced-motion: reduce`: chấm và skeleton đứng yên, phần tô hiện ngay giá trị, thanh không xác định hiện cả rãnh màu nhạt.
- Màn tham chiếu: `States` (thẻ thao tác dài, thao tác chưa biết thời lượng, đang tải danh sách), `Library` biến thể loading, `Discover` biến thể searching, `Manuscript` biến thể building, `Workflow` (running, thảo luận đang chạy), `AgentList`.

## 3. Ngôn ngữ trạng thái

Mỗi trạng thái chuẩn (PRD mục 5) có một nhãn duy nhất, cùng chữ và kiểu trên mọi màn. Tên trạng thái giữ tiếng Anh ở cả hai ngôn ngữ giao diện (UX-I18N-003).

| Ý nghĩa | Kiểu | Dùng cho |
| --- | --- | --- |
| Đề xuất / chưa chốt | Viền 1.5px **nét đứt**, chữ brand-ink hoặc muted | Draft, Proposed (của entity khác Plan Version và Change Proposal), Discovered (“Chưa duyệt — không dùng làm nguồn”), Partially Supported, Selected, Imported |
| Đã chốt | Viền 1.5px **nét liền** | Approved, Ready, Supported (brand), Accepted, Trusted, Indexed, Valid, Active, Completed, Succeeded (ink) |
| **Cần bạn xử lý** | Nền `brand-tint`, viền `brand-line`, chữ `brand-ink`, kèm biểu tượng tròn có dấu chấm than | Waiting for User, In Review, Proposed của Plan Version và Change Proposal, Pending Approval, mọi pending action |
| Đang chạy | Viền liền `brand`, nền `brand-tint`, chữ ink, chấm 7px nhấp nháy trước nhãn (mục 2.4.1), đứng yên khi `prefers-reduced-motion` | In Progress, Running, Indexing, Đang chạy, Đang build, Đang tìm |
| Cảnh báo | Viền `warn` (liền = trạng thái, đứt = cờ nhẹ) | Blocked, Interrupted, Gián đoạn (agent), Conflicting, Revoked (liền); Unsupported, needs review, Stale, Outdated (đứt) |
| Lỗi | Viền `danger`, nền `danger-tint`, chữ `danger-ink` | Failed, Invalid, Unavailable, Lỗi |
| Trung tính / kết thúc | Viền `line`, nền `ground`, chữ muted | Queued, Pending (bước), Created, New, Not Indexed, Not Assessed, Untested, Excluded, Answered, Archived, Cancelled, Superseded, Rejected, Paused, Đang rảnh |
| Trung tính viền đứt | Viền 1.5px **nét đứt** `muted`, nền `ground`, chữ muted (như thẻ prompt Expired) | Expired |

Bảng bổ sung ngày 27/11/2026 (PID-00012 H4, phiếu chốt PC-05 P1) các trạng thái chuẩn trước đó chưa có dòng: Supported, Not Assessed (Claim); Indexed, Not Indexed, Unavailable (indexing của Reference); Revoked (duyệt Reference); Valid, Untested (kiểm tra Provider Connection); Active, Archived (Project); Active, Excluded, Stale (Evidence); New, Selected, Imported (kết quả discovery); Answered, Expired (Interactive Agent Prompt); Outdated (Change Proposal); Created; và kiểu “Trung tính viền đứt”. `Proposed` chọn kiểu theo loại entity: Plan Version và Change Proposal cần Researcher duyệt nên là “Cần bạn xử lý”, entity khác là “Đề xuất”. Trạng thái không có trong bảng thì không tự đặt kiểu; báo PO bổ sung bảng. Chip mẫu ở `Components`.

**Ngoại lệ: trạng thái của agent trong Agent List.** Quy tắc “tên trạng thái giữ tiếng Anh” áp dụng cho trạng thái chuẩn của entity ở PRD mục 5 (Task, Workflow, Workflow Step, Agent Run, Deliberation, Reference…). Agent (Orchestrator, Discovery Agent…) không phải entity có trạng thái chuẩn; Agent List chỉ tóm tắt việc agent đang làm trong project, nên dùng nhãn theo ngôn ngữ giao diện (EN: Running, Needs you, Interrupted, Error, Idle). Năm nhãn tiếng Việt, mỗi nhãn đúng một kiểu ở bảng trên:

| Nhãn agent | Kiểu | Khi nào |
| --- | --- | --- |
| Đang chạy | Đang chạy (chấm `data-running`) | Có Agent Run Running |
| Chờ bạn | Cần bạn xử lý (icon chấm than) | Workflow của agent đang Waiting for User vì prompt của agent đó |
| Gián đoạn | Cảnh báo, viền liền `warn` (icon tam giác) | Agent Run dừng vì workflow Interrupted |
| Lỗi | Lỗi (icon dấu ×) | Agent Run Failed sau khi thử lại, hoặc agent không chạy được (Provider Connection bị từ chối) |
| Đang rảnh | Trung tính | Không có việc trong project |

Một agent có nhiều việc cùng lúc hiện nhãn khẩn nhất: Chờ bạn > Lỗi > Gián đoạn > Đang chạy > Đang rảnh. Chi tiết dòng luôn nêu Task (hoặc workflow) và bước bằng chữ; trạng thái chuẩn của workflow và Agent Run vẫn ghi tiếng Anh ở màn Workflow.

Execution label là tag (bo 4px) có icon riêng, luôn tiếng Anh: **Available for agent** (icon chip, viền `line`, nền `ground`) và **Manual editor requirement** (icon bút, viền 1.5px `ink`). Xuất hiện ở mọi nơi có Task.

Thẻ Interactive Agent Prompt có bốn trạng thái: Open (viền 1.5px brand, thao tác được), Answered (viền thường, chỉ đọc, ghi ai và lúc nào), Expired và Cancelled (viền đứt muted, nền `ground`, chỉ đọc, luôn ghi “Không được tính là đồng ý”). Phương án agent đề xuất có nhãn “Đề xuất của agent” nhưng không bao giờ được chọn sẵn; nút xác nhận vô hiệu cho tới khi người dùng chọn.

## 4. Component

Nguồn tham chiếu ở `source/`, bản render ở `pages/`.

| Component | Tham chiếu | Quy tắc |
| --- | --- | --- |
| Top bar | `TopBar` | Logo → Dashboard; bộ chuyển ngữ cảnh (“Global” hoặc tên project); tab khu vực Global (gạch chân màu `ink`, không dùng brand); bên phải: Trợ lý (chỉ ở Global), Pending Actions kèm số đếm mọi pending action của tài khoản (phần khung duy nhất có viền brand), chuông Notifications kèm số chưa đọc (mở `Notifications`), VI/EN, Settings, avatar. Avatar là nút mở menu tài khoản (lớp nổi, mục 2.3): họ tên và email, “Hồ sơ” (EN “Profile”, tới Settings → Profile, `/settings/profile`) và “Đăng xuất” (EN “Sign out”); mở, chọn, đóng bằng bàn phím (Enter, Space, mũi tên, Esc), Esc trả focus về avatar. “Đăng xuất” gửi form `POST /auth/logout` kèm CSRF token (hợp đồng `logout`) để trình duyệt rời SIRes tới trang kết thúc phiên của IdP. Biến thể `menu: vi`, `menu: en` của `TopBar`. Có trên mọi màn. Số trên Pending Actions bằng số mục ở `PendingActions`, `Dashboard`, `MobilePending`; tổng số trên Project rail bằng số pending action của project đó. |
| Project rail | `ProjectRail` | 220–240px, nền `surface`, tên project + trạng thái Plan, tám khu vực, số việc chờ người dùng, ô active task ở đáy. Mục đang chọn: nền `control`, chữ ink. Manuscript ẩn rail để đủ chỗ và có nút “Project” để quay lại. |
| Nút | `Components`, `Main` | Chính: nền `brand`, chữ trắng, **một nút mỗi màn**. Phụ: nền `surface`, viền `line`, chữ ink. Viền xanh (hành động phụ trong thẻ quyết định): viền `brand`, chữ brand-ink. Nút chữ: brand-ink, không viền. Phá hủy: viền và chữ `danger` trên `surface`. Vô hiệu: nền `ground`, chữ `disabled-ink`, kèm lý do viết cạnh nút. |
| Ô nhập | mọi form | Nhãn phía trên (13px/600), cao 40px, nền `control`, viền `line-control`, bo 6px. Lỗi: viền 1.5px `danger` + thông báo dưới ô nêu sai gì và cho biết chưa lưu. |
| Công tắc | `SettingsProfile`, `SettingsPreferences` | Rãnh 44×26; tắt = nền `surface`, núm `muted`; bật = nền `ink`, núm trắng. Nhãn ghi trạng thái hiện tại bằng chữ. |
| Segmented control | `Plan`, `Manuscript` | Viền `line`, ô đang chọn nền `ink`, chữ trắng. |
| Bảng | `Projects`, `Library`, `GlobalActivity` | Đặt trong thẻ `surface`; tiêu đề cột 12px muted, viết hoa kiểu câu; đường kẻ hàng 1px; không zebra, không dải nền tiêu đề; ID dùng mono; wrapper `position: relative; overflow-x: auto` để bảng rộng cuộn trong thẻ. |
| Danh sách chờ | `Dashboard`, `PendingActions`, `Overview`, `MobilePending` | Cũ nhất lên trên; mỗi dòng: chip cần-xử-lý ghi loại, tiêu đề, project và thời điểm, một nút viền xanh mở đối tượng trong đúng ngữ cảnh. Tên loại đúng nguyên văn PRD 4.4, giống bộ lọc: Plan approval request, Interactive Agent Prompt, Reference approval, Task review request, Manual work required, Manuscript change proposal, Recovery decision. Việc hết hiệu lực ở nhóm riêng viền đứt kèm lý do. |
| Notifications | `Notifications`, `States` | Tách khỏi Pending Actions (PRD 4.4): mới nhất lên trên; chấm brand = chưa đọc, chấm rỗng = đã đọc, kèm nhãn cho trình đọc màn hình; chip loại (Blocked task và Impact warning kiểu cảnh báo, Failure và Provider issue kiểu lỗi, Completion kiểu đã chốt); project, thời điểm, một liên kết mở đúng đối tượng. Lọc theo Chưa đọc và theo loại. Không nút chính tô màu. |
| Danh sách workflow | `GlobalActivity`, `ProjectActivity` | UX-MONITOR-001: bảng gồm mã và loại workflow, Task, trạng thái, bước · agent hiện tại, thời gian chạy (tính cả lúc chờ), prompt đang chờ, điều khiển hợp lệ. Workflow đang hoạt động ở trên. Running và Waiting for User có Tạm dừng và Hủy (DEC-53); Paused có Tiếp tục và Hủy; đã kết thúc chỉ có “Xem chi tiết”. |
| Chi tiết workflow | `Workflow` | Ba chế độ xem: Dòng thời gian, Danh sách bước (bước, agent, StepStatus, đầu vào và đầu ra dạng liên kết, UX-MONITOR-002), Thảo luận (UX-MONITOR-006; Deliberation Running, Completed, Failed kèm prompt chạy lại hoặc tiếp tục không thảo luận, Cancelled giữ entry đã ghi). Panel Agent Run bên phải. |
| Dependency graph | `Plan` (biến thể graph, graph-cycle) | UX-TASK-002: nút Task theo Phase, chip trạng thái như board; cạnh đã thỏa nét liền `muted`, cạnh đang chặn nét đứt `warn`; Task bị chặn có viền `warn` và ghi Task gây chặn; danh sách chữ “Task đang bị chặn” kèm liên kết tới Task gây chặn; sơ đồ cuộn ngang trong thẻ. Khi soạn Draft có chu trình: Task và cạnh trong chu trình viền liền `danger` 2–2.5px, hộp `role="alert"` nêu chuỗi Task, mã lỗi và nút bỏ dependency vừa thêm; Draft vẫn lưu nhưng không gửi đề xuất được. |
| Gửi kết quả Task manual | `Plan` (biến thể task manual-submit) | WF-03.S2–S4: panel Task có chip In Progress và label Manual editor requirement; khối “Bạn cần thực hiện” (việc cần làm, agent không làm thay); checklist đánh dấu được và acceptance criteria; form “Gửi kết quả” mỗi đầu ra một khung theo `expectedOutputs` (loại, bắt buộc hay không; văn bản: tiêu đề, nội dung; file: tên, cỡ, nút gỡ, chọn file khác), ghi chú, dòng đếm đầu ra bắt buộc đã có; nút chính “Gửi kết quả” (`submitManualWork`); câu hệ quả: lưu Artifact Version `manual_submission` ở Draft, Task sang In Review; thiếu đầu ra bắt buộc thì chỉ rõ ô thiếu. |
| Bắt đầu Task manual | `Plan` (biến thể task manual-ready, manual-ready-dialog) | PC-07 F6, `activateTask`: panel Task có chip Ready (viền liền brand) và label Manual editor requirement; khối “Bạn cần thực hiện” kèm đầu ra theo `expectedOutputs` (bắt buộc hay không); kết quả readiness check và giờ kiểm; nút chính “Bắt đầu thực hiện” mở dialog (mục Dialog) nêu hệ quả bằng số: Ready → In Progress, Pending Actions thêm 1 Manual work required, số đầu ra bắt buộc, agent không làm thay, ghi phê duyệt APR-02; nút hủy “Để sau, giữ Ready”. Lỗi 409 (`readiness_failed`, `active_workflow_exists`, `invalid_transition`, `project_archived`) theo mục Trống / lỗi: Task vẫn Ready, kèm mã lỗi. |
| Checklist dạng cây | `Plan` (biến thể view checklist) | PLAN-VIEWS-001: mỗi Phase là nhóm mở, đóng được, Phase đang chạy mở sẵn; mỗi Task một dòng: mã mono, tiêu đề (liên kết mở panel Task), chip trạng thái như board, label, “n/m mục” đã xong; dưới Task là các mục checklist (subtask là mục checklist của Task, ASM-19), biểu tượng Đã xong hoặc Chưa xong có nhãn cho trình đọc màn hình; Task không có checklist ghi rõ. Chỉ đọc: đánh dấu mục ở panel Task (`updateTaskChecklist`). |
| Activity timeline | `Plan` (biến thể view timeline) | PLAN-VIEWS-001: sự kiện của Plan và Task, mới nhất trước, nhóm theo ngày, trục dọc và chấm như `Workflow`; mỗi sự kiện: giờ, actor, câu mô tả, nhãn loại (Plan Version, Kích hoạt, Chuyển trạng thái, Nghiệm thu), mã APR (mono) nếu có, trạng thái cũ → chip trạng thái mới, liên kết mở đối tượng. Lọc theo loại sự kiện và theo Task; liên kết sang `History` cho toàn bộ Audit Event. Nguồn dữ liệu và cách lọc theo loại chờ OQ-128. |
| Trình soạn Draft | `Plan` (biến thể view draft; graph-cycle là graph của cùng Draft) | PLAN-REVIEW-001: thanh Draft gồm version kèm chip Draft (viền đứt), nguồn gốc (tạo khi rút lại version Proposed), thay đổi so với baseline kèm mã MC-01–MC-08, trạng thái lưu (`role="status"`), liên kết so sánh với baseline, nút phá hủy “Hủy Draft”, nút chính duy nhất “Trình duyệt”, câu hệ quả. Board và Timeline luôn theo baseline; Draft sửa ở Checklist và Dependency graph. Danh sách Phase và Task: tay nắm kéo là nút, thay được bằng phím mũi tên, chỉ sắp xếp trong Phase (PLAN-VIEWS-001; thứ tự là thứ tự trong `tasks`, ASM-20); thẻ thay đổi Thêm, Sửa, Xóa cùng kiểu `PlanCompare`; Task bị xóa gạch ngang kèm “Hoàn tác xóa”. Panel phải là form sửa Task theo `TaskDefinition` (tiêu đề, mục tiêu, Phase, execution label, dependency, đầu vào, đầu ra, acceptance criteria, checklist), ghi mã MC khi đổi label hay dependency; lỗi theo mục Ô nhập. Lưu bằng `updatePlanVersionDraft` (If-Match): Draft vừa lưu ở nơi khác thì báo và tải lại, không ghi đè. Đề xuất sửa Draft của Orchestrator chưa thiết kế (OQ-127). |
| Usage tổng hợp | `ProjectActivity` (mặc định nhóm theo agent; biến thể usage task, connection, loading, empty, error) | NFR-USAGE-001–004, `getUsageSummary`: chỉ Agent Run đã kết thúc; khoảng thời gian (mặc định từ khi tạo project; Tùy chọn có “Từ ngày”, “Đến hết ngày”) và segmented control “Nhóm theo” Agent, Task, Provider Connection, Không nhóm (chỉ dòng tổng). Bảng: Agent Run, Token vào, Token ra, Lời gọi, “Chi phí ước tính (USD)”, “Không có dữ liệu”; dòng tổng ở chân bảng lấy từ hệ thống, không cộng ở giao diện. Không có dữ liệu không bao giờ ghi 0: nhóm toàn Agent Run không dữ liệu ghi “—”, chi phí “—” khi không Agent Run nào có giá; ghi chú dưới bảng nêu số Agent Run có chi phí trên tổng. Không ước lượng trước, không hạn mức, không cảnh báo ngân sách. |
| Bước tiếp theo gợi ý | `Overview` | PC-07 F1: lấy pending action Open cũ nhất của project: dòng loại (tên loại như Danh sách chờ), tiêu đề, một nút viền xanh mở đúng đối tượng; không ghi agent nào gợi ý. Không có pending action Open thì ẩn khối (chờ PO trả lời PID-00058 I2). |
| Thẻ prompt | `Chat`, `MobilePrompt` | Xem mục 3. Phương án là các dòng radio rộng hết thẻ, kèm hệ quả. |
| Change proposal | `Manuscript` | Hộp viền đứt brand ngay trong editor: agent tác giả, Task, số claim/evidence, diff (− nền `#FFE4E6`, + nền `brand-tint`, theo unified diff), file khác của proposal mở rộng được, chip kiểm tra citation, key lỗi đánh dấu trong dòng diff; chấp nhận/từ chối cả proposal. Chấp nhận vô hiệu kèm lý do khi citation lỗi hoặc file của proposal còn thay đổi chưa lưu; Từ chối mở dialog có ô lý do tùy chọn. Khi Outdated thay nút Chấp nhận bằng “Yêu cầu tạo lại” (dialog chỉ dẫn soạn sẵn, sửa được); Archived chỉ còn “Xem evidence”. Điện thoại: thẻ một cột, nút cao 44–48px (`Manuscript` biến thể `viewport: phone`). |
| Evidence Inspector | `Evidence` | Liên kết Reference, vị trí (trang, đoạn, chunk), đoạn trích chữ có chân với phần khớp tô `#CFE6FC`, các claim đang dùng, Active/Excluded/Stale. Claim Conflicting hiện cả evidence hỗ trợ và phản bác. |
| Agent List | `AgentList`, `AgentListPreview` | Tiêu đề “Agents” + tóm tắt bằng chữ (“1 đang chạy, 2 chờ bạn, 1 lỗi, 6 đang rảnh”) + phạm vi (project, thời điểm); mỗi dòng: vòng tròn chữ viết tắt, tên, vai trò, chip trạng thái, liên kết Task và bước khi không rảnh. Đủ 10 dòng: Orchestrator, Discovery, Reference Processing, Evidence Retrieval, Synthesis, Writing, Verification, Diagram, Analysis Agent A, Analysis Agent B. Nhãn trạng thái theo ngoại lệ ở mục 3. Bind theo trạng thái workflow và các workflow khác của project. |
| Banner | `Dashboard`, `Overview` | Khôi phục (viền 1.5px `warn`), nhắc thêm API key lần đầu (viền đứt brand), Archived chỉ đọc (viền 1.5px muted). Một câu nêu chuyện gì xảy ra, cái gì đã giữ lại, một hành động. |
| Dialog | `SettingsAgents` (xác nhận đổi embedding) | Rộng 480px, nền `surface`, bo 8px, lớp phủ `rgba(28,27,24,.32)`; nêu hệ quả bằng con số trước nút xác nhận; nút hủy gọi tên phương án an toàn. |
| Trống / lỗi / đang tải | `States` | Trống: lý do + hành động tiếp. Lỗi: chuyện gì xảy ra, cái gì đã lưu, làm gì tiếp, mã lỗi; không stack trace, không key. Thao tác dài: bước, agent, thời gian đã chạy, hoạt động gần nhất (build LaTeX: ngoại lệ ở mục 2.4.1). |

## 5. Bố cục

- **Màn Global**: top bar + cột giữa (tối đa 1240–1320px) hoặc cột + panel phải (340–440px).
- **Màn Project**: top bar + project rail + vùng làm việc; panel chi tiết ở bên phải rộng 360–440px.
- **Manuscript**: toolbar + cây file (200–230px) + editor + vùng PDF/build log/lịch sử, theo tinh thần Overleaf, không rail.
- **Settings**: menu Settings bên trái (bốn khu vực, mỗi khu vực một view riêng) + một panel cho mỗi nhóm, một nút lưu cho mỗi view.
- **Responsive** (UX-RESP-001): hỗ trợ đầy đủ ≥ 1280px; tablet dùng được (rail xếp xuống, bảng cuộn trong thẻ); điện thoại (< 768px) cho Pending Actions, prompt, phê duyệt và theo dõi tiến độ với thanh tab dưới đáy (`MobilePending`, `MobilePrompt`). Không cuộn ngang trang ở 390px.
- Dùng hàng flex có `flex-wrap: wrap` (cột chính `flex: 999 1 560px; min-width: 0`) để panel bên rơi xuống dưới khi màn hẹp.

## 6. Câu chữ

- Ngôn ngữ giao diện tiếng Việt hoặc English (bộ chuyển có trên mọi màn); nội dung nghiên cứu, bản thảo và thuật ngữ cố định (Task, Plan, Artifact, Trusted Reference, Agent Run, tên trạng thái, execution label) giữ nguyên.
- Tiêu đề là danh từ (“Pending Actions”, “Plan Version v4”), không phải câu hay lời chào.
- Lỗi và banner: chuyện gì xảy ra, ảnh hưởng, bước tiếp, mã lỗi. Nút gọi tên hành động (“Duyệt v4”, “Mở Recovery decision”), không dùng “Bắt đầu ngay” hay “Tìm hiểu thêm”.
- Ngày `dd/mm/yyyy`, giờ `HH:mm`, theo múi giờ máy; số dùng chữ số đều cột. English: dấu phẩy ngăn nghìn, dấu chấm thập phân; tiếng Việt: dấu chấm ngăn nghìn, dấu phẩy thập phân; ngày giờ cùng mẫu ở cả hai ngôn ngữ (PID-00012 H3, PC-05 P4).
- Dữ liệu mẫu phải hợp lý và nhất quán (tổng khớp, cùng một Task có cùng mã và trạng thái ở mọi nơi); dùng ngoặc vuông khi chưa có giá trị thật.

## 7. Khả năng tiếp cận

WCAG 2.1 AA cho mọi màn của WF-01–WF-07: tương phản chữ ≥ 4.5:1 (lý do chữ xanh dùng `#025FAC`, chữ phụ dùng `#4D4A44`); vòng focus 3px `#80B9EE` nhìn thấy được; mọi điều khiển là `<button>`, `<a href>`, `<label>` thật; `aria-label` cho nút chỉ có icon; `aria-live="polite"` cho dòng thời gian workflow và trạng thái agent; mọi phê duyệt và prompt làm được hoàn toàn bằng bàn phím; animation tôn trọng `prefers-reduced-motion`.

## 8. Không bao giờ

- Nút hoặc ô nhập dạng viên thuốc, bo góc khác 8/6/4px, bóng trên thẻ tĩnh, gradient, glass, glow, emoji.
- Chuyển động trang trí: hiệu ứng chữ, shimmer, nền chuyển động, phóng to khi hover, hiệu ứng vào trang cho nội dung chính.
- Chip trạng thái màu đặc chữ trắng lặp khắp danh sách; màu brand trên điều hướng, tab hoặc mọi nút.
- Hơn một nút chính tô màu trên một màn.
- Mono cho giờ hay meta; nhãn chữ hoa nhỏ; dòng meta đặt phía trên tiêu đề (đặt bên dưới).
- Icon trong ô vuông hoặc hình tròn tô màu; minh họa trang trí; câu chữ quảng cáo; “Chào mừng trở lại”.
- Hiển thị API key, suy luận thô của model hoặc stack trace ở bất kỳ đâu.
- Chọn sẵn phương án agent đề xuất, hoặc bất kỳ phê duyệt nào không kèm hệ quả.

## 9. Tệp

| Đường dẫn | Nội dung |
| --- | --- |
| `index.html` | Trình duyệt mọi màn, component và biến thể |
| `pages/*.html` | Màn tham chiếu HTML tĩnh (sinh tự động, không sửa tay) |
| `source/*.dc.html`, `source/canvas.json` | Nguồn thiết kế, trùng với canvas https://claude.ai/artifact/PVpjdSkkPJZrNHnwXDFCqK |
| `tools/render.mjs` | Dựng lại `pages/` và `index.html` từ `source/` |
| `tools/serve.mjs` | Phục vụ thư mục tại http://localhost:5178 |
| `assets/sires-logo.svg` | Logo |
| `assets/motion.css` | Token và quy tắc chuyển động (mục 2.4, 2.4.1); nguồn chuẩn, `render.mjs` chép vào helmet của mọi nguồn và gắn vào mọi trang |

---

<!-- SPDX-License-Identifier: LicenseRef-eTroy-NC-1.0 -->
SIRes — Copyright © 2026 The eTroy development team · eTroy One platform. Sole decision-maker: PO Trịnh Quang Trung. Non-commercial use only; commercial use in any form is prohibited. See [LICENSES.md](../../LICENSES.md).
