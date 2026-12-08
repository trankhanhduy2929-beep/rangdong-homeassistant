# Rạng Đông Smart cho Home Assistant

Custom integration điều khiển thiết bị Rạng Đông qua LAN, dùng local key lấy từ
add-on **Rạng Đông Key Helper** qua bridge nội bộ của Home Assistant.

## Yêu cầu

- Home Assistant `2026.8.0` trở lên.
- Đã cài **HACS**.
- Add-on **Rạng Đông Key Helper 0.3.7** trở lên.
- Home Assistant và thiết bị Rạng Đông cùng mạng LAN.

## Cài custom integration

1. Mở HACS → **Integrations** → menu ba chấm → **Custom repositories**.
2. Thêm `trankhanhduy2929-beep/rangdong-homeassistant`, chọn loại **Integration**.
3. Tìm **Rạng Đông Smart**, cài phiên bản `0.3.6` trở lên.
4. Khởi động lại Home Assistant.

## Cài add-on lấy local key

1. Vào **Settings → Add-ons → Add-on Store** → menu ba chấm → **Repositories**.
2. Thêm:

   ```text
   https://github.com/trankhanhduy2929-beep/my_hass_addon_public
   ```

3. Cài **Rạng Đông Key Helper 0.3.7** trở lên, bật **Start** và **Show in sidebar**.
4. Mở add-on, nhập email/số điện thoại và mật khẩu tài khoản **Rạng Đông**.
5. Bấm **Đăng nhập và lấy key**, chọn thiết bị cần dùng.

Mật khẩu chỉ dùng cho một lần đăng nhập cloud; add-on không lưu mật khẩu.
Không nhập mật khẩu Google hay mật khẩu website license.

## Kích hoạt license

Một license dùng cho **1 add-on + 1 custom integration trên cùng một Home
Assistant**. License gồm dùng thử 1 ngày, gói 30 ngày và gói vĩnh viễn.

1. Mở `https://dkore.vndns.io.vn/rangdong`.
2. Đăng nhập hoặc tạo tài khoản bằng email và mật khẩu.
3. Nhận dùng thử hoặc mua gói, sau đó sao chép License Key bắt đầu bằng `RD-`.
4. Mở add-on **Rạng Đông Key Helper**, dán License Key vào mục license và kích hoạt.
5. Dùng cùng License Key đó trong custom integration khi được yêu cầu.

Không dùng local key thiết bị thay cho License Key.

## Thêm thiết bị vào Home Assistant

1. Mở add-on, đăng nhập Rạng Đông và lấy key.
2. Vào **Settings → Devices & services → Add integration**.
3. Chọn **Rạng Đông Smart**.
4. Chọn **LAN nội bộ → Key Helper / bridge**.
5. Chọn thiết bị đã xuất hiện trong add-on.

Mỗi thiết bị Wi-Fi là một config entry riêng. Thiết bị Zigbee cần dùng ZHA,
Zigbee2MQTT hoặc gateway tương ứng.

## Xử lý lỗi thường gặp

- **Không thấy thiết bị:** kiểm tra Home Assistant và thiết bị cùng LAN/VLAN,
  firewall cho phép Home Assistant truy cập thiết bị, rồi khởi động lại add-on.
- **Add-on không đăng nhập được:** kiểm tra email/số điện thoại và mật khẩu
  Rạng Đông; tài khoản có thể yêu cầu xác minh/captcha trong app chính thức.
- **License không hợp lệ:** kiểm tra License Key `RD-`, trạng thái license và
  đúng Home Assistant. Nhấn **Kiểm tra lại** trong add-on sau khi gia hạn.
- **License đã gắn thiết bị khác:** liên hệ người bán để reset sau khi xác minh.
- **Không điều khiển được thiết bị:** mở cấu hình integration, kiểm tra IP và
  local key; đặt DHCP reservation để IP không đổi.

## Bảo mật

- Không chia sẻ License Key, local key, mật khẩu Rạng Đông hoặc bản sao lưu
  Home Assistant chứa danh tính license.
- Khóa/thu hồi license không thu hồi được local key đã sao chép.
- Add-on chỉ mở qua Ingress dành cho quản trị viên Home Assistant.

License Key và hướng dẫn mua/gia hạn: `https://dkore.vndns.io.vn/rangdong`.
