// 【v1.1.2】完了画面の文言を i18n 化 (ATNレビューでの指摘対応)。
// 静的HTML側のデフォルト文は default_locale (en) で、ここで表示言語に差し替える。
const t = (key, subs) => messenger.i18n.getMessage(key, subs);

document.addEventListener("DOMContentLoaded", () => {
  const urlParams = new URLSearchParams(window.location.search);
  const downloadId = parseInt(urlParams.get("downloadId"), 10);
  const filename = urlParams.get("filename");
  const skipped = urlParams.get("skipped");

  document.getElementById("result-heading").textContent = t("resultHeading");
  document.getElementById("open-btn").textContent = t("resultOpenButton");

  if (filename) {
    document.getElementById("filename-display").textContent = t("resultSaved", [filename]);
  } else {
    document.getElementById("filename-display").textContent = t("resultSavedDefault");
  }

  // 【v1.1】結合から外したファイル (暗号化PDFなど) があれば表示する
  if (skipped) {
    const skippedElem = document.getElementById("skipped-display");
    if (skippedElem) {
      skippedElem.textContent = t("resultSkippedNotice", [skipped]);
      skippedElem.style.display = "block";
    }
  }

  const openBtn = document.getElementById("open-btn");

  if (downloadId && openBtn) {
    openBtn.addEventListener("click", async () => {
      try {
        await messenger.downloads.open(downloadId);
        const currentTab = await messenger.tabs.getCurrent();
        if (currentTab && currentTab.id) {
          await messenger.tabs.remove(currentTab.id);
        }
      } catch (error) {
        console.error("Failed to open downloaded file:", error);
        alert(t("resultOpenFailed", [error.message]));
      }
    });
  }
});