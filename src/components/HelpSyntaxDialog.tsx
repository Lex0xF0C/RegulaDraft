import { BookOpen, CheckCircle2, Cpu, Link2, ShieldCheck, X } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { Button } from './ui';

interface HelpSyntaxDialogProps {
  open: boolean;
  onClose: () => void;
}

export function HelpSyntaxDialog({ open, onClose }: HelpSyntaxDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  return (
    <dialog
      ref={dialogRef}
      onClose={onClose}
      aria-labelledby="help-dialog-title"
      className="m-auto w-[min(46rem,calc(100vw-2rem))] rounded-card border border-border bg-surface p-0 text-foreground backdrop:bg-foreground/30"
    >
      <div className="flex items-center justify-between px-4 py-3 border-b border-border">
        <div className="flex items-center gap-2">
          <BookOpen className="w-4 h-4 text-primary" />
          <h2 id="help-dialog-title" className="text-base font-semibold">
            RegulaDraft — 思想・実務的価値と設計仕様
          </h2>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="閉じる"
          className="p-1.5 rounded-control text-muted hover:text-foreground hover:bg-background cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="p-4 space-y-4 text-xs leading-relaxed text-foreground max-h-[80vh] overflow-y-auto">
        {/* 完全ブラウザ完結 */}
        <div className="flex items-start gap-2.5 p-3 rounded-control border border-border bg-background">
          <ShieldCheck className="w-4 h-4 text-valid shrink-0 mt-0.5" />
          <div>
            <div className="font-semibold text-foreground">完全ブラウザ完結・機密保持保証</div>
            <p className="text-muted mt-0.5">
              就業規則や人事規程、情報セキュリティ基準などの機微文書は、すべてブラウザのローカルメモリ（および <code>IndexedDB</code>）内でのみ処理されます。外部サーバへのデータ送信は一切行われません（利用者が明示的に「e-Gov API 取得」を実行した場合のみ、公開法令を取得します）。
            </p>
          </div>
        </div>

        {/* なぜ規程をXML化するのか？ */}
        <div className="space-y-2 p-3 rounded-control border border-primary/30 bg-primary/5">
          <div className="flex items-center gap-1.5 text-primary font-semibold text-sm">
            <Cpu className="w-4 h-4" />
            <span>なぜ社内規程をワープロではなく「XML」で構造化するのか？</span>
          </div>
          <p className="text-muted">
            WordやPDFなどの非構造化文書では、条文を1つ挿入しただけで後続の条番号がすべてずれ、<strong>「第15条の規定により…」といった規程内の相互参照や、他規程・ガイドラインからの引用リンクが破綻</strong>します。XML化することで以下の実務価値が生まれます:
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
            <div className="p-2 rounded-control bg-surface border border-border/60">
              <span className="font-semibold text-foreground flex items-center gap-1">
                <Link2 className="w-3.5 h-3.5 text-primary" />
                1. リンク切れ・削除条文参照の自動検出
              </span>
              <p className="text-muted text-xs mt-0.5">
                「精査・確定」ダイアログにより、存在しない条項・項・号への参照、前条・次条・同条のポインタズレ、読替元文言の不一致、括弧閉じ忘れ等を機械的に即時警告します。
              </p>
            </div>
            <div className="p-2 rounded-control bg-surface border border-border/60">
              <span className="font-semibold text-foreground flex items-center gap-1">
                <CheckCircle2 className="w-3.5 h-3.5 text-valid" />
                2. 改正枝番（第N条の2）の自動整合
              </span>
              <p className="text-muted text-xs mt-0.5">
                「枝番挿入」により、後続の条番号をずらさずに新条項を安全に追加。Akoma Ntoso の <code>eId</code> へ自動変換されます。
              </p>
            </div>
            <div className="p-2 rounded-control bg-surface border border-border/60">
              <span className="font-semibold text-foreground flex items-center gap-1">
                <BookOpen className="w-3.5 h-3.5 text-primary" />
                3. 定義語・重要用語の追跡
              </span>
              <p className="text-muted text-xs mt-0.5">
                定義条項で定めた用語を条文執筆中にリアルタイムハイライトし、クリックだけで定義元と意味を確認できます。
              </p>
            </div>
            <div className="p-2 rounded-control bg-surface border border-border/60">
              <span className="font-semibold text-foreground flex items-center gap-1">
                <Cpu className="w-3.5 h-3.5 text-primary" />
                4. 現行版保持・新旧対照表の自動生成
              </span>
              <p className="text-muted text-xs mt-0.5">
                「改正を開始」で現行版を自動スナップショット保存し、「出力」ダイアログで新旧対照表（印刷HTML・CSV）・Akoma Ntoso XML（互換プロファイル）を一貫生成します。
              </p>
            </div>
          </div>
        </div>

        {/* 実務ワークフロー */}
        <div className="space-y-1.5 p-3 rounded-control border border-border bg-background">
          <h3 className="font-semibold text-sm text-foreground">ワークフロー（2つのモード＋作業ダイアログ）</h3>
          <ol className="list-decimal pl-5 space-y-1 text-muted">
            <li>
              <strong>文書一覧（モード）</strong>: 体系図と相互参照グラフで関連規程を把握し、「新規規程・下位基準を策定」または「Word・PDFテキストをXML化」「既存規程の改正開始」を選んで執筆画面へ進みます。
            </li>
            <li>
              <strong>執筆（モード）</strong>: 左アウトライン・中央エディタ・右プレビュー／役職定義／体裁設定の3ペインで、枝番挿入や定義語ハイライトを活用して条文を起案・改定します。
            </li>
            <li>
              <strong>精査・確定（ヘッダのボタンから開くダイアログ）</strong>: 左カラムの「機械的検証（ミス防止・作成アシスト・リンク切れ監査）」と、右カラムの「人間側で精査すべき判断チェックリスト・他規程波及確認」を分けて点検します。問題箇所は1クリックで執筆画面の該当条文へ戻れます。
            </li>
            <li>
              <strong>出力（ヘッダのボタンから開くダイアログ）</strong>: 稟議用の新旧対照表（印刷HTML・CSV）、周知用の公布清書、システム連携用の Akoma Ntoso 3.1 XML を出力し、「改正を確定（現行規程化）」で完了します。
            </li>
          </ol>
        </div>

        {/* 法制執務・階層構造仕様 */}
        <div className="space-y-1.5">
          <h3 className="font-semibold text-sm">法制執務・採番・標準XML仕様</h3>
          <ul className="list-disc pl-5 space-y-1 text-muted">
            <li>
              <strong>条・項・号・細分</strong>: 日本の法制執務ルールに基づき、第1項の番号省略や、号・細分4階層のインデントを正確にプレビュー＆出力します。
            </li>
            <li>
              <strong>社内規程・ガイドライン対応</strong>: 一般企業で標準的な <code>(1)</code>・<code>ア</code>・<code>①</code> 形式や、要綱・通達で好まれるピリオド形式（<code>1.</code> / <code>1-2.</code>）にもワンクリックで切り替えられます。
            </li>
            <li>
              <strong>XML出力標準 — Akoma Ntoso 3.1 (Core v2.0 互換プロファイル・3.0 名前空間) &amp; 3.0 (Core v1.0)（プロトタイプ）</strong>:
              社内規程のXML標準は OASIS Akoma Ntoso に一本化しています。ルート要素 <code>&lt;act&gt;</code>、属性 <code>version="3.1"</code>、和暦属性（<code>calName="Japanese Imperial"</code>）、定義語・機能役割連携（<code>&lt;analysis&gt;</code> / <code>refersTo</code>）、HTML準拠 <code>&lt;thead&gt;</code> / <code>&lt;tbody&gt;</code> 表構造、<code>&lt;schedule&gt;</code>・<code>&lt;transitional&gt;</code> を出力します（出力名前空間は <code>.../ns/akn/3.0</code> 固定であり、正式な <code>.../ns/akn/3.1</code> 準拠・公式 XSD 照合は未実施。AKN 3.0 切替・AKN XML 再読込・4区分検証表示対応）。
            </li>
            <li>
              <strong>条文作成アシスト（表現・表記チェック）</strong>:
              日本の法令・規程実務で培われた「号末尾の句点（体言止めの不要句点排除・用言止めへの付加）」「用字（附する・付する）の使い分け」「接続詞（及び/並びに・又は/若しくは）の論理階層」「送り仮名の統一」をリアルタイム点検し、ワンクリック修正を支援します。
            </li>
            <li>
              <strong>外部根拠法の参照連携（e-Gov 法令API v1）</strong>:
              個人情報保護法や労働基準法など、社内規程から引用する日本法令の条文を「引用リンク」ダイアログや「規程を追加・取込」から参照取得できます（社内規程の出力形式に日本法令専用スキーマを強制することはありません）。
            </li>
          </ul>
        </div>

        <div className="pt-2 border-t border-border flex items-center justify-between text-xs text-muted">
          <span>Author: Lex0xF0C · License: MIT</span>
          <Button size="sm" onClick={onClose}>
            閉じる
          </Button>
        </div>
      </div>
    </dialog>
  );
}
