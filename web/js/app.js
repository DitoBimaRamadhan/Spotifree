// Tabs
const tabs = document.querySelectorAll(".tab");
const panels = document.querySelectorAll(".panel");

tabs.forEach((tab, i) => {
  tab.addEventListener("click", () => {
    tabs.forEach(t => { t.classList.remove("is-active"); t.setAttribute("aria-selected", "false"); });
    panels.forEach(p => p.classList.remove("is-active"));
    tab.classList.add("is-active");
    tab.setAttribute("aria-selected", "true");
    document.querySelector(`[data-panel="${tab.dataset.tab}"]`).classList.add("is-active");
  });
});

// Copy
const toast = document.getElementById("toast");
let toastTimer;

function showToast(msg) {
  toast.textContent = msg;
  toast.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove("show"), 1800);
}

document.querySelectorAll(".copybtn").forEach(btn => {
  btn.addEventListener("click", async () => {
    const code = btn.closest(".cmdcopy").querySelector("code").textContent.trim();
    try {
      await navigator.clipboard.writeText(code);
      showToast("Disalin ke clipboard");
    } catch {
      showToast("Gagal menyalin");
    }
  });
});

// Scroll to section
document.querySelectorAll("[data-scroll]").forEach(el => {
  el.addEventListener("click", () => {
    document.querySelector(el.dataset.scroll).scrollIntoView({ behavior: "smooth" });
  });
});
