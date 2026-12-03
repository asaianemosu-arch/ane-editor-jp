# Ane Editor JP

日本語を書く人のための、Mac 用の軽いテキストエディタです。

「1行○文字 × ○行」で原稿を書く、桁折り・縦書きプレビュー・原稿用紙換算を中心にした作りです。

## 主な機能

- 桁数での折り返し（全角=2桁・半角=1桁、行頭・行末禁則）、実際の改行を入れる「桁折り改行」と「連結」
- ルーラー、桁ガイド、ページガイド、原稿用紙換算（文字数・行数）
- 縦書きプレビュー（流し込み / 原稿用紙のマス目、カーソル・スクロール連動）
- タブ、Grep検索（拡張子の絞り込み・よく使う指定の登録、結果のテキスト保存、結果行からファイルへジャンプ）
- 差分比較（その場で編集して保存）
- 文字コードの判定・変換・指定して開き直し（UTF-8 / UTF-8 BOM / Shift_JIS / EUC-JP）
- 印刷・PDF保存（横書き / 縦書き、余白、プレビュー）
- 自動保存、バックアップ（世代管理）、クラッシュ復旧
- 空白・タブ・改行記号の表示、フォント選択、色の設定、設定の書き出し / 読み込み

変更点は [更新履歴](CHANGELOG.md) をご覧ください。

## インストール

[Releases](../../releases) から `.dmg` をダウンロードし、`Ane Editor JP` を「アプリケーション」フォルダへドラッグします。
- aarch64 が Apple Silicon 用、x64 が Intel 用です。
- Intel で確認済み、Apple Silicon 用は未確認です。

このアプリは Apple の署名・公証を受けていません。ダウンロードしたあと、初回に「壊れている」「開けません」と表示されたときは、ターミナルで次を実行してから開いてください。

```bash
xattr -cr "/Applications/Ane Editor JP.app"
```

## 開発

必要なもの: Node.js、Rust、Xcode Command Line Tools

```bash
npm install
npm run tauri dev                          # 開発用に起動
npm run tauri build -- --bundles app,dmg   # アプリと dmg を作る
```

Tauri v2 / React / TypeScript / Tailwind CSS v4 / Monaco Editor を使っています。

## ライセンス

[MIT License](LICENSE)

無料ソフトです。ソフトウェアは現状のまま提供され、いかなる保証もありません。作者は、損害の責任を負いません。個別のご連絡や、対応は約束できません。不具合は GitHub の Issuesへ。
