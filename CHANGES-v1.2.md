# Attach_Print_All v1.2.0 変更点

## 修正した問題
- メールを個別に開いた場合 (別タブ・別ウィンドウ) にうまく動かない問題を改善。
  - 完了画面 (「PDFを開く」ボタンがある result.html) が、メールを開いている
    ウィンドウとは別のウィンドウ (メインウィンドウ側) に開いてしまい、
    ボタンに気づけないことがあった。
  - 個別に開いたタブで、ツールバーボタンの有効/無効の状態がずれたままに
    なることがあった。

## 変更内容
- `background.js`: 完了画面を開くときに、メールを開いているタブの
  `windowId` を指定して同じウィンドウに開く。同じウィンドウに開けない場合は
  指定なしで開き直し、それも開けない場合は保存済みのファイル名を通知する
  (無言で終わらせない。通知文は i18n キー `notifySavedOpenFromDownloads`)。
- `background.js`: メッセージ表示ウィンドウ (別ウィンドウ) 対応。公式
  ドキュメント上 `tabs.create` は通常ウィンドウでしか使えないため、表示
  ウィンドウでは同ウィンドウに開けない。その場合はメインウィンドウに開き、
  その旨を通知する (i18n キー `notifyResultInMainWindow`)。ウィンドウ種別は
  `windows.get` で判定し、取れない場合は同ウィンドウを試す。
- `background.js`: タブを切り替えたとき (`tabs.onActivated`) にもボタンの
  有効/無効を同期し直す。個別に開いたタブに戻ってきた時点で、正しい状態に
  戻る。新しい権限の追加はない。
- `background.js`: 対象メールの取得 (`getTargetMessage`) を頑丈にした
  (2026-12-16 実機テストで判明)。別タブでは `getDisplayedMessages` が
  MessageList 形式を返し得て `.length` 判定で取りこぼし、mailTabs
  フォールバックも効かず「対象のメールが見つかりませんでした」になっていた。
  戻り値を正規化し、単数形 `getDisplayedMessage` と `onClicked` の
  `info.selectedMessages` も使うようにした。
- `_locales/{en,ja}/messages.json`: `notifySavedOpenFromDownloads` を追加
  (計36キー)。
- `manifest.json`: バージョン 1.2.0。

## 移植の経緯 (v1.1.2 への移植)
- 修正2点は K子ちゃんが v1.1 系統で作った v1.2 のもので、v1.1.2 (i18n化済み)
  へ移植した。K子版 zip をそのまま採用しなかった理由: v1.1 系統のため
  i18n 化が巻き戻り (ロケール4キー・日本語ハードコード復活)、ライブラリが
  宣言ソースとバイト不一致の旧配布物に戻り、icon48.png と VENDOR.md の
  機械可読形式も失われて、v1.1.0 の却下理由が再発するため。
- ライブラリ2本 (jszip / pdf-lib)、decrypt-pdf.js、result.html / result.js、
  VENDOR.md は v1.1.2 から無変更。

## 検証 (2026-12-16、あずさ。Node ハーネスで background.js を実実行)
- `tests-azusa/test-button-120.js`: 21/21 合格 (起動時同期・表示切替・
  onActivated 再同期・複数表示・正規化・fail-open)。
- `tests-azusa/test-i18n-120.js`: 115/115 合格 (全キーの en/ja 存在と
  プレースホルダ一致、日本語文言は v1.1.1 原文と一致、新規キー含む)。
- `tests-azusa/test-v120-single-message.js`: 32/32 合格 (同ウィンドウで
  完了画面、windowId 失敗時の再試行とメインウィンドウ通知、両方失敗時の
  ファイル名通知、windowId なしタブ、右クリックメニュー経由、
  メッセージ表示ウィンドウ、ウィンドウ種別取得失敗時)。
- `tests-azusa/test-v120-target-message.js`: 12/12 合格 (配列/MessageList
  両形式、例外時の単数形フォールバック、mailTabs フォールバック、
  info.selectedMessages、負ケース)。修正前は MessageList 形式などで
  6件失敗し、実機の症状を再現した。
- webext-linter: 結果は提出パケット (ATN-SUBMISSION-v1.2.0.md) に記録。
