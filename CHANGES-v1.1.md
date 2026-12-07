# Attach_Print_All v1.1 変更点

## v1.1.2 (2026-12-07、実行時文言の i18n 化)
- ATNレビュー (per4mance さん、★5) で「完了画面の日本語が英語環境でもそのまま出る」と
  指摘を受けたため、実行時に表示される文言をすべて `_locales` (en/ja) 経由に変更。
  対象: 通知 (background.js)、完了画面 (result.html / result.js)、
  結合できなかった理由文 (decrypt-pdf.js の12件 + background.js 側2件)、一覧の区切り文字。
- decrypt-pdf.js はブラウザAPI非依存の純モジュールを維持するため、理由は完成文でなく
  reasonKey / reasonParams で返し、ローカライズは background.js 側で行う。
- 日本語環境での表示文言は v1.1.1 から変更なし (テストで原文一致を確認済み)。
- 同梱ライブラリ (jszip / pdf-lib) は v1.1.1 から無変更 (バイト一致を維持)。

## v1.1.1 (2026-11-16、ATN再提出のためのパッケージ修正のみ・機能変更なし)
- v1.1.0 が ATN 審査で差し戻されたため、指摘事項への対応のみを行った再提出版。
- `jszip.min.js` を、宣言ソース (cdn.jsdelivr.net の npm 配布物、jszip@3.10.1) と
  バイト単位で一致するファイルに入れ替え (従来は cdnjs 配布物でバイトが異なっていた)。
- `pdf-lib.min.js` も宣言ソース (unpkg の pdf-lib@1.17.1 配布物) とバイト一致のものに入れ替え。
- `VENDOR.md` を Thunderbird の vendoring ガイド仕様のブロック形式に書き換え
  (ファイルパスと正確な配布元 URL のペアで宣言)。
- アイコン: 48px 指定に実寸 128px の画像を流用していた警告を解消するため、
  48x48 の `icon48.png` を追加し manifest の "48" をそちらへ変更。
- ソースアーカイブは提出せず、XPI 単体で提出する (審査側の指示)。

## 修正した問題
- PayPay銀行の振込明細など、暗号化されたPDFを結合するとページ全体が真っ白になる問題を修正。
- 原因: 対象PDFは RC4 暗号化 (V=1/R=2、空パスワード) されているが、pdf-lib の
  `PDFDocument.load({ ignoreEncryption: true })` は復号しないため、暗号化されたままの
  ストリームが暗号化なしの出力PDFにコピーされ、ビューアが解読できず白紙化していた。
  しかも読み込み自体は成功するため警告も出なかった。

## 変更内容
- `decrypt-pdf.js` (新規、自作): 標準PDF暗号の復号。MD5 (RFC 1321)・RC4 とも純JS実装で、
  ブラウザAPIを使わない。対応範囲は `/Filter /Standard`、`/V 1`、`/R 2`、40bit鍵、
  空パスワードのみ。復号前に /U によるパスワード検証を行い、合わなければ復号しない。
- `background.js`: PDF結合の前に `DecryptPdf.decryptPdfIfEncrypted()` を呼ぶ。
  復号できたものは結合、復号できない暗号化PDF (AES / V=2以上 / R=3以上 /
  パスワード付き / 構造が読めないもの) は結合から外し、通知と完了画面に
  ファイル名と理由を表示する (無言で白紙にしない)。
  pdf-lib には常に `dec.bytes` (Uint8Array) を渡す。生の ArrayBuffer を渡すと
  実行環境によっては pdf-lib の型チェックで弾かれるため。
- `manifest.json`: バージョン 1.1.0。background scripts に `decrypt-pdf.js` を追加。
- `result.html` / `result.js`: 結合から外したファイルがある場合、完了画面に注意書きを表示。
- `VENDOR.md`: decrypt-pdf.js は自作コードである旨を追記。
- `background.js` (ボタン無効化、あずさ側で再実装): 添付のないメールを表示している時は
  ツールバーボタンを無効化 (グレーアウト) する。`messageDisplayAction` API には
  hide/show がなく enable/disable (TB 71〜) しかないため、非表示ではなく無効化で対応。
  `messageDisplay.onMessagesDisplayed` (TB 81〜) で表示中のメールが変わるたびに
  タブごとに切り替え、起動時は `tabs.query` + `getDisplayedMessages` で既に表示中の
  分も同期する。複数表示ではいずれかに添付があれば有効。添付の有無が取得できない
  場合は有効のままにする (fail-open)。新しい権限の追加はない。
  ※引き継ぎメモでは v1.1.0 同梱済みとされていたが、受領した zip には実装が
  含まれていなかったため、引き継ぎメモの仕様に基づき 2026-11-12 に再実装した。

## 検証 (2026-11-12、実PDFで確認)
- PayPay銀行 振込明細PDF (暗号化): v1.0 では結合後テキスト0件・描画は真っ白 →
  v1.1 では復号して結合し、368件のテキストが読めることを確認。
- 暗号化されていないPDF: そのまま結合され、内容は変わらないことを確認。
- ZIP内の暗号化PDF: ZIP展開後の再帰処理でも復号されることを確認。
- 非対応の暗号化PDF (V=2 に書き換えたもの、/U を壊したパスワード付き相当):
  結合から外れ、通知と完了画面に表示されることを確認。
- 詳細は `../verification-2026-11-12.md` を参照。
- ボタン有効/無効 (2026-11-12、あずさ側で再検証): messenger スタブで background.js を
  実実行し 14/14 通過。起動時同期 (添付あり=enable / 添付なし・表示なし=disable /
  取得失敗=enable の fail-open)、メール切り替えでの disable/enable、複数表示では
  いずれかに添付があれば enable、MessageList 形式の正規化を確認。
  テストは `../tests-azusa/test-button-azusa.js`。

## インストール
- このフォルダ一式を zip 化した `Attach_Print_All_v1.1.zip` を Thunderbird の
  「アドオンとテーマ」からインストールする (v1.0 と同じ手順)。
- 署名なしの .zip のため、恒久インストールには環境に応じた設定が必要な場合がある
  (v1.0 と同じ)。
