# 03 アーキテクチャ

## 1. 方針
- 静的SPA(Vite + React + TypeScript)を維持。実行時依存は最小限(AGENTS.md §1)。
- **ドメイン(純関数)とUI(React)を分離**。ドメインは `src/utils/`(将来 `src/domain/`)でNodeテスト可能に保つ。
- LEOSの学びを取り入れる: 編集表現(型付きツリー)と保存表現(JSON/AKN XML)の分離、構造規則のデータ化、要素単位編集、版の3層(自動/明示/確定)。

## 2. レイヤ
```
UI(components) ─ 状態(store: reducer+selectors) ─ ドメイン(utils: numbering,diff,audit,akn,...)
                                   │
                          永続化アダプタ(storage/): IndexedDB(既定) / localStorage(旧データ移行元) / File書出
```
- `App.tsx`(964行)の状態管理を `store/`(useReducer+Context、外部ライブラリ追加なし)へ分離。
- 巨大コンポーネント(StructuredEditor 2110行、RegulationSuiteDashboard 1304行、RightInspector 1149行)を、ArticleCard/ParagraphEditor/ItemEditor/MetaDrawer/ArticleToolbar等に分割(挙動は変えない段階を先に作る)。

## 3. データモデル(追加分。既存 `legal.ts` は後方互換で拡張)
- `StructureProfile`(JSON): 要素ごとの `allowedChildren`、`numbering`、`deletable`、`required`、`guidance`、`alternatives`。同梱プロファイル(社内規程用)を既定とし、`LegalDocument.profileId` で参照。
- `Snapshot`: `{ id, docId, kind:'auto'|'saved'|'approved', label, createdAt, parentId, content, approval? }`。自動は編集セッション終了/一定量変更で作成、古い自動は間引き。
- (実装メモ 2026-12-31: 注釈・承認は別コレクションではなく `LegalDocument.annotations`/`approvals` の任意フィールドとして保持し、版スナップショットには複製しない。型は `src/types/legal.ts`、処理は `src/utils/annotations.ts`。)
- `Annotation`: `{ id, docId, nodeId, kind:'comment'|'suggestion'|'note', body, patch?, author(自己申告), visibility, status:'open'|'resolved'|'merged'|'rejected', createdAt }`。文書本体と別コレクション。AKN出力時は `<proprietary>` に任意で格納。
- `ApprovalRecord`: `{ snapshotId, approver(自己申告), at, checklist }`。署名の真正性は保証しない旨をUIに明記。
- ノードIDを不変の識別子とし、条番号は表示用に導出(既存numbering.tsの方針を維持)。

## 4. 保存
- 既定を IndexedDB(自前の薄いラッパ、依存追加なし)へ。`localStorage` からの初回移行と、失敗時のバックアップ退避。
- ストア分割: documents / snapshots / annotations / meta。大きいスナップショットは差分でなく全文+圧縮は後回し(まず計測)。
- File System Access API が使える環境では単一ファイル保存を任意提供(未対応ブラウザはダウンロードにフォールバック)。
- 破壊的変更は必ず schemaVersion を上げ、移行を `utils/migration.ts` に追加しテストする。

## 5. 検証パイプライン
- 既存 `mistakePrevention.ts`(1766行)・`xmlAudit.ts` を「ルール単位」に分割し、`Issue{ nodeId, severity, ruleId, fix? }` の共通型を返す。
- 編集中の検証は**変更した条のみ**を再計算(デバウンス)し、全文検証は保存時/明示実行。

## 6. 協働(静的でも成立させる)
- リアルタイム共同編集はしない。**JSON/AKNファイル交換**と、版IDの系譜(parentId)でのマージ支援。
- コメント/提案のみ別ファイル(`*.annotations.json`)で往復可能にする(レビュアーは編集せず返送)。
- Git運用(リポジトリにJSONを置く)でも差分が読めるよう、JSONは安定したキー順・整形で出力。

## 7. 非機能・品質
- テスト: `node --test`(現行)を拡張。移行、番号、差分、検証ルール、スナップショット間引き、注釈マージに単体テストを追加。UIはPlaywrightのスモークを検討(追加は AGENTS.md §9 の手順で承認)。
- ビルド: `npm run lint && npm test && npm run build` をCI必須(現行deploy.ymlに沿う)。
- バンドル: 依存追加は原則しない。追加時は §9 の手順。
