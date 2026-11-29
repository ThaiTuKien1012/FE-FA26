# Customer homepage và bố cục đề xuất — 28/11/2026

## Kết quả

Homepage tổng đã hiển thị trọn vẹn bốn loại placement từ layout đang ACTIVE: **BANNER, BUNDLE, CROSS_SELL, FBT**. Giữ thứ tự Store, zone, block, position và sản phẩm do API trả về; không tự tính lại thứ hạng. Phần đề xuất đặt trước danh sách cửa hàng và catalogue.

Đã bỏ các giới hạn cũ chỉ đọc 6 Store và hiển thị 4 bundle. Đọc layout cho mọi Store public bằng 3 worker; catalogue được đọc qua các trang API tối đa 100 sản phẩm/request, để tìm kiếm và bộ lọc có cả sản phẩm ở trang sau. Rời trang sẽ hủy request; lỗi một Store có thông báo thử lại và không biến catalogue thành đề xuất giả.

Thiết kế đồng bộ màu xanh RetailSpace trên homepage, trang cửa hàng, product detail và giỏ hàng. Banner sản phẩm, nhóm gợi ý, gói sản phẩm và catalogue có bố cục riêng. Product detail có phần tiếp tục khám phá **đề xuất đang hiển thị tại cửa hàng**, không gọi đó là sản phẩm liên quan hoặc tạo API mới. Giỏ hàng có khu vực tổng hợp theo đúng giá server. Ảnh lỗi có placeholder; thao tác và chữ trên mobile được làm rõ.

## Quy tắc đã giữ

- Nguồn public duy nhất là F09 `/api/storefront/stores`, `/{slug}/home`, `/{slug}/products`, `/{slug}/products/{id}`. Không dùng F02/F06/F07 private DTO trên trang shopper.
- Chỉ layout được chọn trong campaign ACTIVE được hiển thị. Publish chưa thay homepage.
- `DEFAULT_CATALOG` trên trang Store hiển thị đầy đủ nhóm category theo thứ tự API, khi chưa áp dụng tìm kiếm/bộ lọc/sắp xếp riêng. Catalogue có filter/pagination riêng và tách khỏi các đề xuất.
- Gói rỗng, gói toàn bộ hết hàng và gói thiếu `bundleKey` vẫn xuất hiện. Nút thêm bị khóa với trạng thái tương ứng. Không suy đoán lý do nội bộ khi sản phẩm bị API lược bỏ.
- Chỉ BUNDLE dùng API thêm gói. CROSS_SELL/FBT dùng card sản phẩm và thêm từng sản phẩm tại đúng Store. Ở homepage tổng, card mở detail và nút xem gói mở đúng Store; việc thêm cả gói diễn ra tại Store có giỏ tương ứng.
- Giữ opaque key, strong quoted `If-Match`, server total, xác nhận trước khi xóa toàn bộ, hiển thị kết quả thêm từng thành phần, và xử lý stale bundle bằng tải lại Store home.
- Header homepage tổng mở bước chọn Store cho giỏ hàng, không gán số lượng giỏ 0 khi chưa có Store được chọn.
- Không hiển thị SKU, cost, số lượng tồn kho, utility hay thông tin review cho shopper. Không tạo checkout/thanh toán ngoài hợp đồng.

## Kiểm tra có kiểm soát (fixture browser)

`tests/customer-home.browser.mjs`: PASS. Có 8 Store, layout của Store thứ 8, 6 bundle, bốn loại zone đặt theo thứ tự khác mặc định, BANNER nhiều sản phẩm, gói rỗng/hết hàng/thiếu key, lỗi 503 và retry. So sánh trực tiếp DOM với từng zone/block/position/product ID. Kiểm tra navigation từ banner và cross-sell đến detail, tìm kiếm/bộ lọc/đã lưu, branding thiếu/lỗi, guest và session return.

`tests/customer-resume.browser.mjs`: PASS. Kiểm tra return từ detail/Store/cart, cả 6 route F10, quantity/clear/removal, partial bundle/skipped component, strong version và responsive cart. Fixture browser không ghi dữ liệu Backend thật.

Lệnh macOS (chạy lần lượt, FE đang ở port 3000):

```bash
CUSTOMER_TEST_CHROME='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' PASPM_TEST_ORIGIN=http://127.0.0.1:3000 node --import tsx tests/customer-home.browser.mjs
CUSTOMER_TEST_CHROME='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' PASPM_TEST_ORIGIN=http://127.0.0.1:3000 node --import tsx tests/customer-resume.browser.mjs
```

## Kiểm tra Backend thật

Đọc hợp đồng Backend local `dev` tại `2871d2b` và handoff F09/F10; source Backend không thay đổi. Các API được kiểm tra tại FE `localhost:3000` qua proxy đến Backend `localhost:8080` và MySQL Docker đang chạy.

Trong Store QA `qa-f07-f11-mwztnod1`, tạo campaign **8**, Layout B **16** với bốn placement manual từ snapshot READY **3**: BANNER → sản phẩm 64, BUNDLE → 65, CROSS_SELL → 66, FBT → 67. Tất cả đều là sản phẩm QA đã tồn tại và có tồn có thể bán. Đã đi qua save → READY → CHOOSE_B → publish → activate bằng role đúng. Publish giữ home cũ; activate mới public đủ bốn zone và kết thúc campaign QA 7 theo contract. Không chỉnh sản phẩm, giá, inventory, Store A hoặc Store B.

`tests/customer-layout.live.browser.mjs --cart`: **PASS**, 68 API response thực, 0 exception browser, 0 API 5xx. Không interception. Đối chiếu DOM và API đầy đủ trên homepage, Store và detail. Kiểm tra fallback của Store A giữ nguyên các category và đủ sản phẩm. Kiểm tra mặt hàng INACTIVE 69 trả not-found.

Luồng ghi chỉ dùng tài khoản customer QA và giỏ của Store QA: guest → login → đúng Store → thêm từng sản phẩm CROSS_SELL → thêm BUNDLE → cart → tăng quantity → xóa dòng → hủy clear → xác nhận clear. Mọi cart write được quan sát HTTP 200 và strong quoted version. Giỏ của tài khoản QA dùng kiểm tra được dọn trống sau lượt test. Không giảm stock qua thao tác giỏ.

Đã xem screenshot và kiểm tra ở **320, 390, 768, 1440 px** cho homepage, Store, detail, catalogue fallback và giỏ có hàng: không tràn ngang, ảnh giải mã thành công. Screenshot và kết quả đầy đủ của lượt có cart ở `/var/folders/xh/49tf3mqn7dq_hr6pj74lmyjc0000gn/T/paspm-customer-layout-live-zezo2d/`.

Lượt đọc public có thể chạy lại với `node tests/customer-layout.live.browser.mjs` khi môi trường local đã có Store QA chứa đủ bốn zone. `--cart` yêu cầu JSON stdin `{allowQaCartWrites:true,slug,shopper:{email,password}}`; không đặt credential trong argv, source hoặc artifact.

## Kiểm tra build và phạm vi

- Node 22, dependency hiện tại không thay đổi; không cài thêm thư viện.
- `npm run lint`: PASS.
- `npm test`: **811 PASS** (744 Node + 27 F11 + 40 F09/F10).
- `npm run build`: PASS. Còn cảnh báo bundle lớn và Vite config đã có trước.
- `git diff --check`: PASS.
- Không chạy lại toàn bộ browser suite staff F02–F11 trong lượt redesign này; các kiểm tra browser tập trung vào customer và session return có liên quan.
- Chỉnh sửa nằm trong FE, trên nhánh `feature/f10-f11-customer-integration`. Database QA chỉ thay đổi trên môi trường local, không tự đồng bộ qua Git.
