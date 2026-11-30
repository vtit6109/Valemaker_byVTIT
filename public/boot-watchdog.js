// T-055: mã game (module) chưa chạy sau 25 giây (mạng chậm / máy chủ dev đang dịch) → báo và cho tải lại,
// không đứng mãi ở "Đang kiểm tra tài khoản…".
setTimeout(function () {
  if (window.__myfarmStarted) return;
  var status = document.getElementById('authStatus'), retry = document.getElementById('authRetry');
  if (status) status.textContent = 'Tải game lâu hơn bình thường. Hãy kiểm tra mạng rồi bấm Thử lại.';
  if (retry) { retry.hidden = false; retry.onclick = function () { location.reload(); }; }
}, 25000);
