(function () {
  var btn = document.getElementById("retry-btn");
  var box = document.getElementById("status-box");
  var badge = document.getElementById("header-badge");

  function tryReload() {
    if (navigator.onLine) {
      if (box) {
        box.className = "notice online";
        box.textContent = "Back online! Reconnecting to Social-Hub…";
      }
      if (badge) badge.textContent = "Reconnecting…";
      window.location.reload();
    } else if (box) {
      box.className = "notice";
      box.textContent = "Still offline — please check Wi-Fi or mobile data and try again.";
    }
  }

  if (btn) btn.addEventListener("click", tryReload);
  window.addEventListener("online", tryReload);
})();
