# Guest Homepage and Authentication — kết quả cuối

Ngày 2026-12-01, Asia/Saigon. Báo cáo này áp dụng quyết định mới nhất của người dùng: **cả 4 role Sign out về Login**. Quyết định này thay thế yêu cầu Sign out về Guest Homepage trong prompt đầu.

## Nhánh và phạm vi

- Giữ nhánh `feature/guest-homepage`, HEAD `3089c9c1c14928467839356fd270e33b3d7f90a9`. Không commit, push hoặc merge.
- Working tree FE/BE đã được kiểm tra sạch khi bắt đầu task; các thay đổi chưa commit của lượt triển khai trước được giữ và chỉnh theo yêu cầu mới.
- FE đã fetch GitHub và kiểm tra fast-forward với `dev` trong bước chuẩn bị; lúc đó `dev`, `origin/dev` và nhánh làm việc cùng SHA trên.
- Đã đối chiếu BE `dev` tại `50ef3efd8ed65e5c5bee025b497fa9a4d5a3916d`, F01/F09/F10 contracts và handoffs, SecurityConfig và các controller liên quan. GitHub connector xác nhận remote BE dev cùng SHA. Không sửa Backend.
- Không có diff trong `authService.ts`, `authSession.ts`, `navigationRouter.ts` hoặc `CustomerHomeView.tsx`. Không sửa Authentication, token/cookie, RBAC, refresh, session recovery hoặc hoạt động quản lý phiên.

## Nghiệp vụ cuối cùng

| Luồng | Kết quả |
|---|---|
| Guest truy cập URL gốc `/` | Guest Homepage hiện có tại `/customer-home`, tái sử dụng CustomerHomeView |
| Người đã đăng nhập truy cập `/` | Workspace theo role hiện tại |
| Guest browse Store/Product, search/filter | Tiếp tục sử dụng public API, không cần Login |
| Guest thao tác Add to cart | Sang Login, giữ `returnStore`; không gọi API cart trước xác thực |
| Homepage → Sign in | Login hiện tại |
| Login → Back to homepage | Guest Homepage, giữ thiết kế và responsive |
| Cả 4 role → Sign out | Login, giữ success toast |
| Cả 4 role → Profile → Sign out all devices | Login sau confirmation; giữ success toast |
| Cả 4 role → inactivity dialog → Sign out | Login; giữ dialog và cơ chế session hiện tại |
| Protected URL, phiên không còn hợp lệ | Giữ luồng Login/reauthentication hiện có |
| Customer/F06 return URLs | Giữ Store, Product, Cart và F06 miningRunId |
| Rời Login qua Back to homepage | Mở Guest Homepage, xóa toast cũ theo cơ chế hiện tại |

So với lượt triển khai trước trong phiên này, đích Sign out/logout-all/inactivity logout đổi từ Guest Homepage sang Login. Nút Back to homepage và Guest default ở URL gốc được giữ.

## File thay đổi

| File | Thay đổi |
|---|---|
| `src/App.tsx` | Đặt URL Login trước khi logout làm App remount; áp dụng cho mọi role; truyền callback Back to homepage. Bỏ qua callback điều hướng Login bị trễ nếu người dùng đã Sign out |
| `src/features/auth/components/LoginView.tsx` | Thêm link Back to homepage trong card hiện có, icon, focus indicator và touch target 44px |
| `src/features/auth/components/SessionBoundary.tsx` | Chỉ đặt URL Login trong onClick của nút Sign out; giữ nguyên lifecycle, refresh, recovery, dialog và notices |
| `tests/auth-session.browser.mjs` | Kiểm tra 4 role với Sign out/logout-all/inactivity logout về Login, delayed callback, toast, Guest, responsive và các luồng auth hiện có |
| `tests/customer-resume.browser.mjs` | Customer logout/logout-all về Login, success notice, Back to homepage; bảo toàn kiểm tra return URLs |
| `tests/f05.browser.mjs` | Xác nhận chính xác URL Login và success notice sau System Admin logout |
| Báo cáo này | Ghi nhận quyết định mới và kết quả kiểm thử cuối |

Browser test đã phát hiện callback điều hướng Login trễ 350ms có thể ghi lại URL workspace sau một lần Sign out rất nhanh. Guard trong App chỉ ngăn điều hướng cũ khi không còn người dùng tương ứng; không thay đổi kết quả xác thực hoặc trạng thái session. Regression chờ qua mốc callback và xác nhận URL vẫn là Login.

## Kiểm thử trên bản cuối

Node `v22.16.0`, Windows, Google Chrome headless. Dependency đã được cài đúng lockfile bằng `npm.cmd ci --no-audit --no-fund` ở lượt chuẩn bị; dependency/lockfile không thay đổi trong lượt chỉnh Sign out.

| Lệnh/nhóm | Kết quả |
|---|---|
| `npm.cmd run lint` | PASS, tsc --noEmit |
| `npm.cmd test` | PASS: 790 Node tests + 27 F11 Vitest + 68 F09/F10 Vitest = 885 |
| `npm.cmd run build` | PASS |
| `node --import tsx tests/auth-session.browser.mjs` | PASS, 218 intercepted API calls, 0 real Backend writes |
| `node --import tsx tests/customer-resume.browser.mjs` | PASS, 84 intercepted API calls, 0 real Backend writes |
| Toàn bộ 21 fixture browser suites | 20 PASS, 1 FAIL do selector giao diện cũ, chi tiết bên dưới |
| Live Guest incognito với Backend thật | PASS, 39 API calls, 0 Backend writes |
| `git diff --check` và Node syntax check cho test sửa | PASS |

Build vẫn có warning hiện hữu về `__dirname` trong Vite config và chunk lớn hơn 500 kB.

Session suite xác nhận:

- Từng role SYSTEM_ADMIN, STORE_ADMIN, MERCHANDISER, END_CUSTOMER: login qua form, workspace đúng role, mở URL gốc và reload khôi phục phiên.
- Cả 4 role: Sign out, Profile logout-all và inactivity dialog Sign out đều về Login, giữ thông báo thành công; Back to homepage mở Guest Homepage.
- Callback Login trễ không ghi đè URL sau Sign out.
- Toast chỉ hiện sau server confirmation; tự đóng 3 giây, có manual dismissal; không làm dịch chuyển form Login; duplicate/legacy messages không khôi phục toast cũ.
- Guest root/reload, Product search, Category/Store filters, cart gate không gửi cart GET/write.
- Homepage → Login → Homepage ở 320/390/768/1440px, không horizontal overflow; link Back to homepage có touch target 44px.
- Protected URL khi anonymous vẫn vào Login.
- Google credential pipeline bằng fixture; memory-only access token, HttpOnly cookie, /me validation, refresh, cross-tab recovery và single coordinated rotation.
- Inactivity dialog giữ focus và unsaved draft; Stay signed in; CSRF 403, 429/backoff, network recovery; invalid refresh về Login.
- Logout-all confirmation/cancel/submit và propagation sang tab khác; pending logout không báo thành công trước server confirmation.
- Forgot Password request, OTP error privacy và back links.
- Register navigation, OTP verification, strict completion payload và fallback về Login khi auto-login thất bại. Auto-login thành công sau Register không được kiểm tra trong suite này.

Đã xem ảnh Login desktop/mobile của lượt trước và ảnh `logout-login-toast.png` của bản cuối.

## Browser regression F01–F11

Chạy tuần tự bằng `node --import tsx tests/<suite>.browser.mjs` trên Vite port 3000; tất cả API của các suite dưới đây dùng fixture.

| Suite | Kết quả cuối |
|---|---|
| auth-session | PASS |
| customer-highlights | PASS |
| customer-home | FAIL: selector cũ |
| customer-product-image | PASS |
| customer-resume | PASS; Customer/F06 return URLs |
| date-picker | PASS |
| f02 | PASS |
| f02.pagination | PASS |
| f02.tables | PASS |
| f03 | PASS |
| f04 | PASS |
| f05.admin-history | PASS |
| f05 | PASS |
| f06.browse | PASS |
| f06 | PASS |
| f06.complete | PASS |
| f06.expiry | PASS |
| f07 | PASS |
| f11 | PASS |
| legacy-route | PASS |
| store-management | PASS |

`customer-home.browser.mjs` FAIL tại dòng 185 vì tìm `.customer-hero`, trong khi CustomerHomeView trên dev dùng `.freshora-hero`. View và suite này không có diff so với origin/dev; failure xảy ra trước nghiệp vụ logout. Không đổi Homepage để khớp selector cũ.

Trong quá trình hoàn thiện session harness, đã sửa assertion Profile theo button/route dùng chung cho các role có heading khác nhau và chờ Add button hết disabled/loading trước khi click. Lượt session cuối PASS. Không sửa application UI để đáp ứng các lỗi harness này.

## Live Backend và giới hạn

Helper read-only tạm `node "$env:TEMP\guest-homepage-live.mjs"` chạy với Chrome incognito/profile mới, không chặn hoặc mock API, origin `http://localhost:3000`:

- URL gốc mở Guest Homepage với Store/Product thật.
- Search và filter Category không cần đăng nhập.
- Homepage → Login → Homepage ở 320/390/768/1440px, không overflow.
- Refresh Homepage chờ đúng document mới.
- Chọn Add của Product còn hàng: sang Login với returnStore, không gọi API cart.
- Protected `/store/inventory` khi chưa đăng nhập: sang Login.

Lượt cuối PASS, exit 0, 39 API calls, 0 Backend writes. Video Login không nằm trong bước chụp screenshot live; screenshot Login dùng fixture suite như harness hiện hữu.

NOT RUN với tài khoản thật: login/logout 4 role, Google OAuth consent, gửi/nhận email OTP và Register auto-login thành công. Các ca auth đã kiểm tra bằng fixture được liệt kê ở trên. Không chạy hai suite live cần QA configuration riêng: customer-layout.live và f07-f11.live. Revision của process BE đang chạy chưa được xác minh qua build metadata.

Evidence local:

- `%TEMP%/guest-homepage-v2-unit.log`
- `%TEMP%/guest-homepage-v2-browser-results.json`
- `%TEMP%/guest-homepage-v2-<suite>.browser.mjs.log`
- `%TEMP%/guest-homepage-v2-live.log`
- Ảnh Login/toast: `%TEMP%/paspm-session-preview-CPiCXB/`
- Ảnh Guest live: `%TEMP%/guest-home-live-evidence-MNaGhK/`

## Bàn giao

Giữ nhánh `feature/guest-homepage`, tất cả thay đổi chưa commit. Không push hoặc merge. Backend không thay đổi. Vite đang phục vụ `http://localhost:3000` để kiểm tra giao diện thực tế.
