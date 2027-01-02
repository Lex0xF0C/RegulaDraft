# Changelog

All notable changes to RegulaDraft are recorded in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/).

## [Unreleased]

### Changed
- **[Performance]** 300条規模の文書で1文字入力するたびに約0.1秒かかっていた(公開版の計測では約0.19秒)のを、約0.02秒に短縮した。原因は、打鍵のたびに(1) 3系統の検査(ミス防止・表現・構造監査)が画面の3か所で重複して実行されていたこと、(2) 編集していない約300条の整形表示まで毎回描き直していたこと。検査を App で1回だけ、入力より低い優先度(`useDeferredValue`)で計算して共有し、編集していない条は変更がなければ描き直さない(`React.memo`)ようにした。画面・保存・AKN出力は変わらない(検査結果の反映が打鍵より少し遅れることがある)。

- **[Performance]** 公開版での再計測(300条で1文字あたり約0.11〜0.12秒)を受けて、打鍵ごとに残っていた文書サイズ比例の処理を計測し、さらに削減した。(1) 閉じている「版・比較」ダイアログが、入力のたびに全条の新旧差分(条の類似度計算)を実行していた → 開いているときだけ描画。(2) 検査の遅延実行を `useDeferredValue`(入力の合間に割り込んで走り、入力を止めていた)から「入力が350ms止まってから」に変更。(3) 用語定義の解決も同様に入力が止まってから。(4) 自動保存(全文のJSON化+IndexedDB書き込み)を入力が0.4秒止まってからまとめて実行し、タブを隠す/閉じるときは即保存。(5) 条ごとの検査件数の集計を使い回し。画面・保存内容・AKN出力は変わらない。

### Fixed
- **[Performance]** 規程を切り替えた直後に、前の規程の精査件数・バッジが数秒間残る不具合を修正した。入力停止後に更新する仕組みが、別の規程に切り替えた場合も待っていたため。切り替え時はすぐ計算し直す。あわせて、用語定義の更新用の値が毎回新しくなり、停止後の更新が0.35秒ごとに繰り返されていた不具合を直した。

### Added
- **[Editor plan B / UI]** 全文エディタ(試験)に「この条の後ろに条を追加」「この条を削除(確認つき)」を追加した(純関数 `insertArticleAfter`/`deleteArticle`、単体テスト追加。最後の1条は削除できない)。削除は版の履歴から復元できる。
- **[Editor plan B / UI]** 全文エディタ(試験)に、本文内の検証マークを追加した。確認が必要な条(重大・要注意のみ。ヘッダの件数・条のバッジと同じ基準)は左に赤い線が付き、条の末尾に「確認N件: 事項名…」を表示する(マウスを重ねると全件)。既定の表示は従来のカードのまま。検査の位置(文字単位)までは示さず、条単位の印まで。
- **[Editor plan B / UI]** 案Bの手順5として「全文エディタ(試験)」を追加した。執筆モードの「本則」見出し横の切替で、従来の条ごとのカード表示(既定)と、本則の全条を1つのエディタで編集する方式を選べる(端末に記憶。いつでもカードへ戻せる)。編集は変わった1条だけを `LegalDocument` へ反映し、条をまたぐ削除・貼り付けは受け付けない。条の分割・結合・移動は純関数 `editor/articleOps.ts`(単体テスト追加)と専用ボタン(Alt+↑/↓)で行う。区分の見出しも編集できる。番号は表示のみ。公布プレビューの1条ごとの描画をメモ化した。300条で1文字入力の遅さを計測(docs/07)。AKN出力・保存形式は変更なし。
- **[Editor plan B / UI]** 案Bの手順4として、条の本文を編集する「新エディタ(試験)」を追加した。編集状態の条で「本文の編集方式」を「従来のフォーム」と切り替えられ(既定は従来のフォーム。選択は端末に記憶)、いつでも従来のフォームへ戻せる。Enter/Tab/Shift+Tab/先頭Backspaceで項・号を操作し、項・号の番号は属性+CSSの表示のみで文書に入らない。貼り付けはプレーンテキストのみ、構造を壊す変更は受け付けない。変更は `ArticleNode` へ変換して正本(`LegalDocument`)へ反映するため保存・AKN出力・版管理は従来どおり。構造操作は純関数 `editor/ops.ts` として単体テスト。ProseMirror は試験版を開いたときだけ読み込む別チャンク。計測用の約300条の文書 `public/samples/large-300.json` と生成スクリプト `scripts/gen-large-doc.mjs` を追加した。
- **[Editor plan B]** 本文編集を ProseMirror による文書全体の構造化エディタへ移行する方針(案B、docs/07)を決定し、依存 `prosemirror-*`(全てMIT)を追加した。構造プロファイルからスキーマを生成する `src/editor/schema.ts` と、`LegalDocument` ⇄ エディタ文書の変換層 `src/editor/convert.ts`(番号は文書に入れない、ID・枝番・インラインXMLは属性で保持、プロファイル不適合でも無損失)を追加し、全シード×全プロファイルの往復完全一致テストを追加した。**UI・AKN出力は変更なし**(新コードはまだ画面から使われず、バンドルにも入らない)。
- **[Structure profile]** 構造プロファイル(段階G・最小版)を追加した。区分(編・章・節・款・目)の入れ子規則、最大階層、必須節(見出し照合/附則)、記入ガイド、標準文案をJSONに直せるデータ(`data/structureProfiles.ts`: 社内規程(標準・緩い)/日本法令標準(厳格)/ガイドライン・要綱型)として定義し、`utils/structureProfile.ts` が検査する(違反は「精査・確定」の構造監査に表示)。規程情報ドロワーでプロファイルを選べる。**既定は従来どおり緩く、同梱の全規程で警告は増えない**(テストで担保)。選択したプロファイルIDは `LegalDocument.profileId`(任意)に保持し、指定時のみAKNの `<proprietary>` に `reguladraft:structureProfile`(版付き)を出力して往復で復元する(未指定の出力は不変)。エディタのスキーマの出どころとして使う前提(docs/04・07)。
- **[Review / Data compatibility]** レビュー機能(段階F)を追加した。右ペインに「レビュー」タブを新設し、(1) 条に紐付くコメントと提案(本文の差し替え案。**提案は本文を変えず**、起草者が受け入れたときだけ反映。提案時点の本文と現在の本文が違うときは衝突として止め、「それでも置き換える」で強制可)、(2) 役割ラベル(起草者/査読者。自己申告であり認証や強制ではない。査読者は受け入れ・却下ができない)、(3) 注釈ファイル(`*.annotations.json`)の書き出し・取り込み(検証して丸ごと拒否/ID重複なしで統合/状態が進んだ側を採用)による返送、(4) 承認記録(誰が・いつ・未解決件数。承認時点の版を節目◆として保存)を使える。精査・確定ダイアログに未解決件数と承認件数を表示する。注釈・承認は `LegalDocument.annotations`/`approvals`(任意フィールド。既存データは無変更で互換、JSONバックアップに含まれる)に保持し、版スナップショットには複製せず、版の復元でも失われない。AKN出力は変更なし(注釈の `<proprietary>` 格納は未実装)。`utils/annotations.ts` と単体テストを追加した。
- **[UI]** 条文構成(アウトライン)の各条の横に、確認が必要な件数のバッジを追加した(重大・要注意のみ。ミス防止・条文作成アシスト・構造監査の3系統を条ごとに集計する `utils/articleIssues.ts`。ヘッダの「精査・確定」の件数と同じ基準・同じ集計)。整形表示の条の「確認N件」も同じ基準にそろえた。全シード規程の検査は最大でも約7msのため、「変更した条だけ再検証」は不要と判断し、全体を毎回再検証する方式を維持する(単体テストで計測・担保)。
- **[Data compatibility]** 版の種別に `milestone`(手続き上の節目)を追加した(LEOS の自動/保存/milestone の3段階に対応)。改正開始時の現行基準版と改正確定版を節目として保存し、版選択で ◆ を付けて区別する。任意フィールドのため既存データは無変更で互換。
- **[AKN import]** AKN取込時に、変更追跡 `<ins>`/`<del>` と改正指示 `<mod>`/`<quotedStructure>`/`<quotedText>` を検出して警告し(`XmlImportReport.trackedChangeCount`/`amendmentMarkupCount`)、`<del>` を編集用本文から除くようにした。未編集なら再出力で構造を保全し、編集した場合は構造が文章に置き換わることを明示する。出力XML(既存シード)は不変。
- LEOS・AKN4EU 講義録の知見と現在の実装の突き合わせ(`docs/06-leos-akn4eu-insights.md`)を追加し、計画 F・G の受入基準へ反映した。05 の変更追跡の記述(softaction)を訂正した。
- **[UI]** 条文執筆・精査画面のヘッダに「版・比較」ボタンを追加し、画面遷移せずに版履歴・スナップショット保存・復元・任意の版との新旧対照(差分)をダイアログで開けるようにした(執筆画面の「新旧対照表を確認」も同ダイアログを開く)。
- **[Data compatibility]** 版管理に自動スナップショットを追加した。編集時、前回の自動保存から30分以上経っていれば「編集直前の状態」を自動版(`DocumentRevision.kind='auto'`、任意フィールドのため既存データは無変更で互換)として履歴に追加し、自動版は最大8件で古いものから間引く(手動版は保持)。新旧対照の比較元に選べ、手動版には ★ を付けて区別する。純関数 `utils/revisions.ts` と単体テストを追加した。
- **[UI]** 条文執筆画面の右ペインに「検証」タブを追加し、③へ移動せずに、ミス防止検査(相対参照・括弧・重複文字・読替元など)の確認とワンクリック/一括修正、該当条へのジャンプを行えるようにした。
- 全シード規程の AKN 3.0 / 3.1 出力を `tests/golden/` と比較するゴールデンテスト(`tests/akn-golden.test.mjs`)を追加した。リファクタリング時の出力不変を担保する(意図的な変更時のみ `UPDATE_GOLDEN=1 npm test`)。
- 再設計の基礎資料(`docs/`)と `CLAUDE.md` を追加した。
- Akoma Ntoso 3.0 / 3.1 XML の安全インポート（往復変換基盤）を追加し、`<!DOCTYPE`/`<!ENTITY` を拒否したうえで未対応標準要素・外部名前空間要素を破棄せず `preservedXmlFragments` へ保持し、取込前の検証プレビューを表示するようにした。
- 公開出力スタジオに「全件バックアップ保存」を追加し、「規程を追加・取込」から単体 JSON および全件バックアップ JSON の両方を復元できるようにした。
- 今後の段階的改善計画（Phase 2 以降の仕様およびピアレビュー P3 拡張検討事項）をリポジトリ直下の `IMPROVEMENT_PLAN.md` として記録した。
- **[AKN output]** 段落・号のインライン XML ツリー（`inlineNodes` / `inlineSnapshotText`）を `ParagraphNode` / `ItemNode` 上に直接保持する仕組みを追加し、本文未編集時はインライン要素・属性をそのまま再出力するようにした。
- 外部依存を増やさずに Node.js 22 標準テストランナー（`node --test` / `npm test`）で実行できる Phase 1 受入テストスイート（`schemaVersion` 移行・将来版拒否・各階層の再帰深度制限・混合コンテンツ空白保持・未対応 XML 往復変換・AKN 3.0/3.1 互換プロファイル検証）を追加した。

### Changed
- **[UI]** 規程の「基本情報」フォームを、本文の上に広がる折りたたみ領域から、右側の「規程情報」ドロワー(Esc/外側クリック/閉じるで閉じる)へ移した。本文が常に先頭から読める。項目・データは変更なし。
- **[UI]** 条文編集を「整形表示が既定、クリックした条だけ編集フォーム」に変更した(要素単位編集。段階B)。条は読みやすい整形表示で並び、クリックまたはキーボード(Tab で条へ移動して Enter/Space)で編集に入り、「編集を終える」ボタンまたは Esc で整形表示に戻ってその条にフォーカスが戻る。左の条文構成から条を選ぶとその条が編集状態になる。整形表示には条番号・見出し・項・号の本文、役割ラベル、確認件数を出す。データ・AKN出力は変更なし(独立コミットのため戻しやすい)。
- **[UI]** 4段階ステップ(①規程一覧→②執筆→③精査→④出力)を、**「文書一覧」「執筆」の2モード**へ再編した。③は「精査・確定」、④は「出力」として、ヘッダのボタンから現在の画面の上に開く作業ダイアログにした(中身・機能は変更なし。精査の件数バッジ、規程の状態〔現行/改正中/廃止〕をヘッダに常時表示)。画面内の文言・ヘルプ・READMEを新しい呼び名へ更新した。データ・AKN出力は変更なし。
- **[Refactor]** `App.tsx` から文書集合・保存・版管理(スナップショット/復元/改正開始・確定)・引用リンクの状態を `store/useDocumentStore.ts` へ挙動不変で分離した(App.tsx 1037行→約810行)。編集の保存・リロード後の復元、改正開始の状態維持を画面で確認した。
- **[Refactor]** `StructuredEditor` から条カード(号リスト含む)を `ArticleCard.tsx` へ挙動不変で切り出した(1617行→約780行+約970行。条の編集・ツールバー・プレビュー反映を画面で確認、AKN出力はゴールデンテストで不変)。
- **[Data compatibility]** 規程データの保存先を `localStorage` から IndexedDB(`reguladraft`/`kv`)へ移行した(容量拡大。版履歴の増加に備える)。旧 `localStorage` データは初回起動時に自動移行し、読み戻し一致を確認できた場合のみ旧キーを削除する。IndexedDB が使えない場合・書込み失敗時は `localStorage` へフォールバックする。保存は直列化・最新値優先のキューで行う。JSON形式・スキーマは変更なし。`utils/docStorage.ts` と単体テストを追加した。
- **[UI]** 条文編集画面を整理した: 規程の「基本情報」フォームを既定で閉じ(必要時に「基本情報を編集」で展開)、各条の操作(枝番・削除扱い・役職用語・引用リンク・枝番/条挿入・役割・移動・削除)を、条にホバー/フォーカスしたとき(または選択中)だけ表示されるアイコンツールバーへ集約した。データ・AKN出力は変更なし。
- **[Refactor]** `StructuredEditor` から条文ツリー操作(`utils/provisionOps.ts`、単体テスト付き)と規程ヘッダ/基本情報パネル(`DocumentMetaPanel.tsx`)を挙動不変で切り出した(2110行→約1630行。AKN出力はゴールデンテストで不変を確認)。
- **[UI]** 画面全体の最小文字サイズを12px(`text-xs`)へ統一し、`text-[10px]`/`text-[11px]` を廃止した(可読性改善。再設計計画 段階A)。
- **[Data compatibility]** `LegalDocument` に `schemaVersion`（現在値 `2`）および Phase 2 以降のガバナンスデータ基盤型・`preservedXmlFragments` を追加し、起動時の非破壊自動マイグレーションと `localStorage` 破損時の退避保護・復旧バナーを実装した（既存 v1 データは起動時・JSON読込時に自動で v2 互換へ補完される）。
- **[Data compatibility]** 現行より新しい `schemaVersion`（`> 2`）の JSON・改版スナップショットについてダウングレードによるデータ損失を防ぐため読み込みを明示拒否し、`validateLegalDocument()` による構造検証を実装した。
- **[AKN output]** UI および内部バージョン表記を `AKN 3.1 (Core v2.0 プロファイル)` / `AKN 3.0 (Core v1.0 プロファイル)` へ統一し、旧 `<regulation>` 表記を撤去、`schemaVersion` や `preservedXmlFragments` を `<proprietary>` へ出力するようにした。
- **[AKN output]** Akoma Ntoso XML の検証表示を「① XML構文」「② 内蔵構造規則（抜粋ルール）」「③ 公式 XSD 照合（未検証）」「④ 意味・参照整合」の4区分へ整理し、内蔵規則の対象範囲を画面上に明示した。
- **[AKN output]** `parseAkomaNtosoXmlToDocument` および `validateAkomaNtosoDetailed` で名前空間と `version` 属性を厳格化し、仕様書記載の `.../ns/akn/3.1` については警告付き互換読込（再出力時は `.../ns/akn/3.0`）を許可し、非対応の `version` 指定はエラーとして拒否するようにした。
- GitHub Actions（`npm ci`）のビルド運用に合わせるため `package-lock.json` を生成し、`bun.lock` を削除した。
- **[AKN output]** Akoma Ntoso 3.0/3.1 スキーマ（`akomantoso30.xml`）との整合性を高めるため、ルート要素を `<act>` に統一し、`<meta>`・`<analysis>` 内の要素順修正、`eId`（`<definition>`・`<mapping>`・`<heading>`・`<content>`・インライン意味タグ等）および `<references>` 参照先の補完、箇条書きの `<blockList>`/`<item>` 化、附則の `<transitional>` 化、別表（v2.0）の `<body>` 内 `<schedule>` 化を実施した。

- **[Data compatibility]** `validateLegalDocument()` に `validateInlineXmlNode()` を追加し、`inlineNodes` / `inlineSnapshotText` の型・属性・要素名・ネスト深度制限を検証するようにした。
- **[Data compatibility]** `migrateDocument()` の改版履歴再帰に深度制限（最大深度 2）を追加し、`validateLegalDocument()` と統一して過度に深いネストや不正な全件バックアップ `schemaVersion`（非整数・1未満等）を `invalid_structure` として拒否するようにした。
- **[AKN output]** 公開出力スタジオおよび `README.md` に、AKN 3.1 (Core v2.0 互換プロファイル) における名前空間（`.../ns/akn/3.0`）・`version="3.1"` 属性・Core v2.0 拡張要素の仕様上の位置付けを明記した。
- 新規版スナップショット保存時に `snapshot` 内の入れ子 `revisions` を除外し、履歴保存の肥大化を防ぐようにした。
- **[Data compatibility]** `validateLegalDocument()` に条文・区分階層（`MAX_PROVISION_DEPTH = 10`）および号階層（`MAX_ITEM_DEPTH = 10`）の再帰深度制限を追加し、過度に深いネストを構造検証エラーとして安全に拒否するようにした。
- **[Data compatibility]** `validateProvisionNode()` と `validateItemNode()` の深度カウントを先頭ノード=1始まりへ統一し、10階層までを許容・11階層目以降を拒否するよう境界値と受入テストを整合させた。
- `.github/workflows/deploy.yml` に `npm test` および `npm run lint` ステップを追加し、テストと型チェックに成功した場合のみビルドおよび GitHub Pages デプロイへ進む構成とした。
- **[AKN output]** AKN 3.1 モードの位置付けを「Core v2.0 互換プロファイル・3.0 名前空間（正式な `.../ns/akn/3.1` 準拠および公式 XSD 照合は未実施）」として明確化し、出力 XML 先頭コメント・`<reguladraft:aknStandardVersion>`・UI（出力スタジオ／規程追加モーダル／ヘルプ）・`README.md` の表記を統一した。
- `IMPROVEMENT_PLAN.md` の Phase 1 ステータスを受入テスト確認済みの「完了」へ更新した。

### Deprecated

### Removed
- 添付資料・検証用の一時ディレクトリ `public/` を削除した（計画書の未実装部分は `IMPROVEMENT_PLAN.md` へ移行）。

### Fixed
- **[AKN output]** インライン要素を本文保持と `preservedXmlFragments` の双方へ二重記録・二重出力していた問題、および `<body>`/`<container>`/`<conclusions>` 内の未対応 XML 断片が元位置へ復元されず `<proprietary>` に滞留していた問題を修正した（復元不可・親要素削除済みの断片のみ `<proprietary>` へ退避）。
- **[AKN output]** インライン XML 要素を含む混合コンテンツの取り込み時に改行前後の空白や区切りが消失する問題を修正し、ブロック端の整形用改行・字下げのみを除いて本文中の空白・改行を忠実に保持するようにした。

### Security
- **[External communication]** `index.html` からの Google Fonts 実行時読み込みを廃止し、OS 標準のシステム日本語フォントへのフォールバックに切り替えた。

[Unreleased]: https://github.com/Lex0xF0C/RegulaDraft/compare/HEAD...HEAD
