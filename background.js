console.log("[DEBUG] background.js loaded successfully.");

// 【v1.1】暗号化PDFの復号に対応 (decrypt-pdf.js)。
// 銀行の明細PDFなどは RC4 で暗号化されていることがあり、pdf-lib の
// ignoreEncryption は復号しないため、結合するとページ全体が真っ白になる。
// 結合前に DecryptPdf.decryptPdfIfEncrypted() で復号し、復号できない
// 暗号化PDFは結合から外してユーザーへ通知する (無言で白紙にしない)。
// あわせて、添付がないメールではツールバーボタンを無効化する
// (updateButtonState、詳細は下記)。

// 【v1.1.2】実行時文言の i18n 化 (ATNレビューでの指摘対応)。
// 通知・完了画面・スキップ理由は _locales のキー経由で表示する。
// decrypt-pdf.js はブラウザAPI非依存の純モジュールのため、理由は
// reasonKey/reasonParams で受け取り、ここでローカライズする。理由文は
// 通知と完了画面 (URLパラメータ) の両方に流れるので、生成側で訳す。

// 【v1.2.0】個別に開いたメール (別タブ・別ウィンドウ) での不具合修正。
// K子ちゃんが v1.1 系統で作った v1.2 の修正2点を、v1.1.2 (i18n化済み) へ
// 移植した。K子版 zip をそのまま採用しなかった理由: v1.1 系統のため
// i18n 化が巻き戻り (ロケール4キー・日本語ハードコード復活)、ライブラリが
// 宣言ソースとバイト不一致の旧配布物に戻り、icon48 と VENDOR.md の
// 機械可読形式も失われて、v1.1.0 却下理由が再発するため。
// 修正1: 完了画面はメールのタブの windowId を指定して同じウィンドウに開く。
//   捨てた選択肢: windows.create で新規ウィンドウ — 完了画面は一過性の
//   案内であり、ウィンドウを増やすと「PDFを開く」ボタンへの導線が散る。
// 修正2: tabs.onActivated でもボタン状態を同期し直す。onMessagesDisplayed
//   だけでは、個別タブを開いた直後などに状態がずれたまま残る場合がある。
//   前提: updateButtonState は表示中メッセージ省略時に自前で取得する。
// 修正3: getTargetMessage の取りこぼし修正 (2026-12-16 実機テストで判明)。
//   別タブでは getDisplayedMessages が MessageList 形式を返し得て .length
//   判定で外れ、mailTabs フォールバックも効かず「対象のメールが見つかり
//   ませんでした」になっていた。正規化 + getDisplayedMessage +
//   info.selectedMessages で拾う (詳細は getTargetMessage のコメント)。
// 修正4: 別ウィンドウ (メッセージ表示ウィンドウ) での完了画面の開き方。
//   公式ドキュメント上 tabs.create は通常ウィンドウでしか使えず、表示
//   ウィンドウでは同ウィンドウに開けない。その場合はメインウィンドウに
//   開いたうえで、その旨を通知する (無言で終わらせない)。
const t = (key, subs) => messenger.i18n.getMessage(key, subs);

// ポップアップ通知を表示する関数
function notify(message) {
  try {
    messenger.notifications.create({
      type: "basic",
      iconUrl: "icon.png",
      title: "Attach Print All",
      message: message
    });
  } catch (e) {
    console.log("[DEBUG] Notification error:", e);
  }
}

// 右クリックメニューの作成
try {
  messenger.menus.create({
    id: "print-all-attachments-menu",
    title: messenger.i18n.getMessage("contextMenuTitle"),
    contexts: ["message_attachments"]
  });
} catch (e) {}

// クリックイベントの登録
messenger.messageDisplayAction.onClicked.addListener(async (tab, info) => {
  notify(t("notifyStarting"));
  await processAndDownloadPdf(tab, info || null);
});

messenger.menus.onClicked.addListener(async (info, tab) => {
  if (info.menuItemId === "print-all-attachments-menu") {
    notify(t("notifyStarting"));
    await processAndDownloadPdf(tab, info);
  }
});

// 【v1.1・あずさ側で再実装】添付がないメールではボタンを無効化する。
// messageDisplayAction API には hide/show がなく、enable([tabId]) /
// disable([tabId]) (TB 71〜) しかないため、非表示ではなくグレーアウトで対応する。
// 注意: タブの enable 状態を個別に更新すると、それ以降の変更も個別に行う
// 必要があるため、本実装では常に tabId を渡して切り替える。
// 右クリックメニューは contexts: ["message_attachments"] のため添付ファイル上
// でしか表示されず、添付のないメールでは元々出ないので変更なし。
// 新しい権限の追加はない。

// getDisplayedMessages / onMessagesDisplayed の戻り値を配列にそろえる。
// MV3 の公式ドキュメントでは配列だが、MessageList ({ messages: [...] }) 形式で
// 返る環境でも壊れないよう両形式に対応する。
function normalizeDisplayedMessages(displayed) {
  if (!displayed) return [];
  if (Array.isArray(displayed)) return displayed;
  if (Array.isArray(displayed.messages)) return displayed.messages;
  return [];
}

// 指定タブで表示中のメールに添付があるかを調べ、ボタンの有効/無効を切り替える。
// displayedMessages を渡された場合はそれを使い、なければ自分で取得する。
// 添付の有無が取得できなかった場合は有効のままにする (fail-open、従来動作を壊さない)。
async function updateButtonState(tab, displayedMessages) {
  const tabId = tab && typeof tab === "object" ? tab.id : tab;
  if (tabId === undefined || tabId === null) return;
  try {
    let messages = displayedMessages;
    if (messages === undefined || messages === null) {
      messages = await messenger.messageDisplay.getDisplayedMessages(tabId);
    }
    const list = normalizeDisplayedMessages(messages);
    if (list.length === 0) {
      await messenger.messageDisplayAction.disable(tabId);
      return;
    }
    let hasAttachments = false;
    for (const message of list) {
      if (!message || message.id === undefined) continue;
      const attachments = await messenger.messages.listAttachments(message.id);
      if (attachments && attachments.length > 0) {
        hasAttachments = true;
        break;
      }
    }
    if (hasAttachments) {
      await messenger.messageDisplayAction.enable(tabId);
    } else {
      await messenger.messageDisplayAction.disable(tabId);
    }
  } catch (e) {
    // fail-open: 取得に失敗したら有効のままにする
    try {
      await messenger.messageDisplayAction.enable(tabId);
    } catch (e2) {}
  }
}

// 表示中のメールが変わるたびにボタンの状態を切り替える
// (TB 81〜、単数・複数表示の両方で発火する)
try {
  messenger.messageDisplay.onMessagesDisplayed.addListener(
    async (tab, displayedMessages) => {
      await updateButtonState(tab, displayedMessages);
    }
  );
} catch (e) {}

// 【v1.2.0】タブを切り替えたときにもボタン状態を同期し直す。
// メールを個別のタブで開いた直後など、表示イベントと状態がずれた場合に、
// そのタブに戻ってきた時点で正しい有効/無効に戻す。新規権限は不要
// (tabs.onActivated は権限なしで使える)。
try {
  if (messenger.tabs && messenger.tabs.onActivated) {
    messenger.tabs.onActivated.addListener(async (activeInfo) => {
      if (activeInfo && activeInfo.tabId !== undefined) {
        await updateButtonState(activeInfo.tabId);
      }
    });
  }
} catch (e) {}

// 起動時に、既に表示中のメールの分もタブごとに同期する
(async () => {
  try {
    const tabs = await messenger.tabs.query({});
    for (const tab of tabs) {
      await updateButtonState(tab);
    }
  } catch (e) {}
})();

// 対象メッセージの取得
// 【v1.2.0】対象メールの取得を頑丈にする (実機テストで判明した取りこぼし対策)。
// getDisplayedMessages の戻り値は環境により配列 / MessageList ({messages:[...]})
// の両形式があり得るため、必ず normalizeDisplayedMessages でそろえる。
// 別タブで開いたメールでは mailTabs.getSelectedMessages() が救済にならない
// (メールタブの選択が無い) ので、単数形 getDisplayedMessage も試す。
// onClicked の info.selectedMessages があれば最優先で使う。
async function getTargetMessage(tab, info) {
  const fromInfo = normalizeDisplayedMessages(info && info.selectedMessages);
  if (fromInfo.length > 0) return fromInfo[0];
  if (tab && tab.id !== undefined) {
    try {
      const displayed = normalizeDisplayedMessages(
        await messenger.messageDisplay.getDisplayedMessages(tab.id)
      );
      if (displayed.length > 0) return displayed[0];
    } catch (e) {}
    try {
      if (messenger.messageDisplay.getDisplayedMessage) {
        const single = await messenger.messageDisplay.getDisplayedMessage(tab.id);
        if (single && single.id !== undefined) return single;
      }
    } catch (e) {}
  }
  try {
    const selected = normalizeDisplayedMessages(
      await messenger.mailTabs.getSelectedMessages()
    );
    if (selected.length > 0) return selected[0];
  } catch (e) {}
  return null;
}

// ファイル名の生成（MA_YYYYMMDD_HHMMSS_送信者名.pdf）
function generateFilename(message) {
  const d = new Date(message.date);
  const pad = (n) => String(n).padStart(2, "0");
  const dateStr = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;

  let sender = message.author || "Unknown";
  const match = sender.match(/^"?([^"<]+)"?\s*<([^>]+)>/) || sender.match(/<([^>]+)>/);
  if (match) {
    sender = match[1] ? match[1].trim() : match[2].trim();
  }

  sender = sender.replace(/[\\/:*?"<>|]/g, "_").replace(/\s+/g, "_");
  return `MA_${dateStr}_${sender}.pdf`;
}

// 画像・PDF・ZIPの抽出と結合処理
// 戻り値: { skipped: true, reason } = 結合から外した (暗号化PDFなど)
//         { skipped: false } = 結合した (または対象外で何もしなかった)
async function appendBufferToPdf(arrayBuffer, fileName, mergedPdf) {
  const lowerName = fileName.toLowerCase();

  if (lowerName.endsWith(".pdf")) {
    // 【v1.1】暗号化PDFは復号してから結合する
    // dec.bytes (Uint8Array) を常に使う: 生の ArrayBuffer をそのまま渡すと
    // 実行環境によっては pdf-lib の型チェックで弾かれるため。
    let pdfBytes = arrayBuffer;
    if (typeof DecryptPdf !== "undefined" && DecryptPdf.decryptPdfIfEncrypted) {
      const dec = DecryptPdf.decryptPdfIfEncrypted(arrayBuffer);
      if (dec.status === "decrypted" || dec.status === "not-encrypted") {
        pdfBytes = dec.bytes;
      } else if (dec.status === "unsupported" || dec.status === "failed") {
        console.warn("[DEBUG] 暗号化PDFのためスキップ:", fileName, dec.reasonKey);
        return { skipped: true, reason: dec.reasonKey ? t(dec.reasonKey, dec.reasonParams) : t("reasonCannotMergeEncrypted") };
      }
    }
    try {
      const srcPdf = await PDFLib.PDFDocument.load(pdfBytes, { ignoreEncryption: true });
      const copiedPages = await mergedPdf.copyPages(srcPdf, srcPdf.getPageIndices());
      copiedPages.forEach((page) => mergedPdf.addPage(page));
      return { skipped: false };
    } catch (pdfError) {
      console.warn("[DEBUG] PDFの読み込みに失敗したためスキップ:", fileName);
      return { skipped: true, reason: t("reasonNotReadableAsPdf") };
    }
  } else if (lowerName.endsWith(".png")) {
    try {
      const image = await mergedPdf.embedPng(arrayBuffer);
      const page = mergedPdf.addPage([image.width, image.height]);
      page.drawImage(image, { x: 0, y: 0, width: image.width, height: image.height });
    } catch (imgError) {}
    return { skipped: false };
  } else if (lowerName.endsWith(".jpg") || lowerName.endsWith(".jpeg")) {
    try {
      const image = await mergedPdf.embedJpg(arrayBuffer);
      const page = mergedPdf.addPage([image.width, image.height]);
      page.drawImage(image, { x: 0, y: 0, width: image.width, height: image.height });
    } catch (imgError) {}
    return { skipped: false };
  } else if (lowerName.endsWith(".zip")) {
    try {
      if (typeof JSZip !== "undefined") {
        const zip = await JSZip.loadAsync(arrayBuffer);
        let zipSkipped = null;
        for (const relativePath of Object.keys(zip.files)) {
          const zipEntry = zip.files[relativePath];
          if (!zipEntry.dir) {
            const entryBuffer = await zipEntry.async("arraybuffer");
            const r = await appendBufferToPdf(entryBuffer, zipEntry.name, mergedPdf);
            if (r && r.skipped && !zipSkipped) {
              zipSkipped = { skipped: true, reason: r.reason };
            }
          }
        }
        if (zipSkipped) return zipSkipped;
      }
    } catch (zipError) {}
    return { skipped: false };
  }
  return { skipped: false };
}

// メイン処理
async function processAndDownloadPdf(tab, info) {
  try {
    if (typeof PDFLib === "undefined") {
      notify(t("errPdfLibMissing"));
      return;
    }

    const message = await getTargetMessage(tab, info);
    if (!message || !message.id) {
      notify(t("errNoMessageFound"));
      return;
    }

    const attachments = await messenger.messages.listAttachments(message.id);
    if (!attachments || attachments.length === 0) {
      notify(t("errNoAttachments"));
      return;
    }

    notify(t("notifyParsing", [String(attachments.length)]));
    const mergedPdf = await PDFLib.PDFDocument.create();
    // 【v1.1】結合から外したファイル (暗号化PDFなど) を集める
    const skippedFiles = [];

    for (const att of attachments) {
      const partName = att.partName || att.id;
      const file = await messenger.messages.getAttachmentFile(message.id, partName);
      const arrayBuffer = await file.arrayBuffer();
      const r = await appendBufferToPdf(arrayBuffer, att.name, mergedPdf);
      if (r && r.skipped) {
        skippedFiles.push({ name: att.name, reason: r.reason });
      }
    }

    if (mergedPdf.getPageCount() === 0) {
      if (skippedFiles.length > 0) {
        const names = skippedFiles.map((f) => f.name).join(t("listSeparator"));
        notify(t("mergeFailedWithSkipped", [String(skippedFiles.length), names, skippedFiles[0].reason]));
      } else {
        notify(t("noMergeableFiles"));
      }
      return;
    }

    const outputFilename = generateFilename(message);
    const pdfBytes = await mergedPdf.save();
    const blob = new Blob([pdfBytes], { type: "application/pdf" });
    const blobUrl = URL.createObjectURL(blob);

    const downloadId = await messenger.downloads.download({
      url: blobUrl,
      filename: outputFilename,
      saveAs: false
    });

    // 【v1.1】結合から外したファイルがあれば完了画面にも表示する
    const skippedParam = skippedFiles.length > 0
      ? `&skipped=${encodeURIComponent(skippedFiles.map((f) => `${f.name} (${f.reason})`).join(" / "))}`
      : "";

    // 【v1.2.0】完了画面はメールと同じウィンドウに開く (windowId 指定)。
    // 指定なしだと背景側のウィンドウ (メイン) に開き、別タブでメールを
    // 開いていると「PDFを開く」ボタンに気づけない。
    // ただし tabs.create は通常ウィンドウでしか使えない (公式ドキュメント)。
    // メッセージ表示ウィンドウ (別ウィンドウ) では同ウィンドウに開けない
    // ため、その場合はメインウィンドウに開き、その旨を通知する。
    // どちらにも開けない場合は保存済みファイル名を通知する。
    const resultUrl = `result.html?downloadId=${downloadId}&filename=${encodeURIComponent(outputFilename)}${skippedParam}`;
    let resultOpened = false;
    let winType = null;
    if (tab && tab.windowId !== undefined && messenger.windows && messenger.windows.get) {
      try {
        const win = await messenger.windows.get(tab.windowId);
        winType = win && win.type;
      } catch (e) {}
    }
    // 通常ウィンドウ (または種別不明) のときだけ同ウィンドウを試す
    if (tab && tab.windowId !== undefined && (!winType || winType === "normal")) {
      try {
        await messenger.tabs.create({ url: resultUrl, active: true, windowId: tab.windowId });
        resultOpened = true;
      } catch (e) {}
    }
    if (!resultOpened) {
      try {
        await messenger.tabs.create({ url: resultUrl, active: true });
        resultOpened = true;
        // メインウィンドウ側に開いた場合は、見ていない可能性があるので知らせる
        notify(t("notifyResultInMainWindow", [outputFilename]));
      } catch (e) {}
    }
    if (!resultOpened) {
      notify(t("notifySavedOpenFromDownloads", [outputFilename]));
    }

    if (skippedFiles.length > 0) {
      const names = skippedFiles.map((f) => f.name).join(t("listSeparator"));
      notify(t("mergeSucceededWithSkipped", [String(skippedFiles.length), names, skippedFiles[0].reason]));
    }

    setTimeout(() => URL.revokeObjectURL(blobUrl), 10000);

  } catch (error) {
    console.error("[DEBUG] Error:", error);
    notify(t("errGeneric", [error.message]));
  }
}