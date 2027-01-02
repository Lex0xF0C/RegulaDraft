import {
  AlertCircle,
  BookMarked,
  BookOpen,
  Check,
  CheckCircle2,
  Copy,
  FileCheck2,
  GitBranch,
  Layers,
  Scale,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import { useState } from 'react';
import { Button } from './ui';

interface ClbKnowledgeDialogProps {
  open: boolean;
  onClose: () => void;
}

type KnowledgeTab =
  | 'terminology'
  | 'conjunctions'
  | 'punctuation'
  | 'revisions'
  | 'suppl'
  | 'prevention';

export function ClbKnowledgeDialog({ open, onClose }: ClbKnowledgeDialogProps) {
  const [activeTab, setActiveTab] = useState<KnowledgeTab>('terminology');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  if (!open) return null;

  const copySnippet = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 2000);
    } catch {
      // ignore
    }
  };

  const tabs: { id: KnowledgeTab; label: string; icon: typeof BookOpen }[] = [
    { id: 'terminology', label: '用字・用語の峻別', icon: BookMarked },
    { id: 'conjunctions', label: '接続詞の階層規準', icon: Layers },
    { id: 'punctuation', label: '号末尾の句点ルール', icon: FileCheck2 },
    { id: 'revisions', label: '枝番 vs 繰下げの判断', icon: GitBranch },
    { id: 'suppl', label: '附則配列・読替え準用', icon: Scale },
    { id: 'prevention', label: '条文ミス防止指針', icon: ShieldCheck },
  ];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="clb-dialog-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-background/70 backdrop-blur-sm animate-in fade-in duration-150"
    >
      <div className="w-full max-w-4xl max-h-[90vh] flex flex-col rounded-panel border border-border bg-surface shadow-2xl overflow-hidden">
        {/* Header */}
        <header className="px-5 py-3.5 border-b border-border flex items-center justify-between gap-3 bg-surface shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="p-1.5 rounded-control bg-primary/10 text-primary">
              <Scale className="w-5 h-5" />
            </div>
            <div>
              <h2 id="clb-dialog-title" className="text-base font-semibold text-foreground flex items-center gap-2">
                <span>条文作成ガイド（社内規程・ルールの書き方アシスト）</span>
              </h2>
              <p className="text-xs text-muted">
                解釈のブレや曖昧さをなくすための、日本語条文・箇条書き・改正の実務ルールと定型テンプレート集
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="閉じる"
            className="p-1.5 rounded-control text-muted hover:text-foreground hover:bg-background cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </header>

        {/* Tab Navigation */}
        <div className="px-5 border-b border-border bg-background/50 flex gap-2 overflow-x-auto shrink-0">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`py-2.5 px-3 text-xs font-medium cursor-pointer border-b-2 flex items-center gap-1.5 whitespace-nowrap transition-colors ${
                  isActive
                    ? 'border-primary text-primary font-semibold'
                    : 'border-transparent text-muted hover:text-foreground'
                }`}
              >
                <Icon className="w-4 h-4" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* Content Body */}
        <div className="flex-1 min-h-0 overflow-y-auto p-5 sm:p-6 space-y-6 text-sm text-foreground">
          {/* TAB 1: 用字・用語 */}
          {activeTab === 'terminology' && (
            <div className="space-y-6">
              <div className="p-3.5 rounded-control border border-primary/20 bg-primary/5 space-y-1">
                <div className="flex items-center gap-1.5 font-semibold text-primary text-xs">
                  <Sparkles className="w-4 h-4 shrink-0" />
                  <span>基本原則: 用字・用語の統一で「意味の同一性」と「読みやすさ」を担保する</span>
                </div>
                <p className="text-xs text-muted leading-relaxed">
                  社内規程やガイドラインでもっとも誤用されやすい「付と附」「時ととき」「場合ととき」の使い分けを統一することで、現場での解釈の迷いやトラブルを防げます。
                </p>
              </div>

              {/* 付する vs 附する */}
              <div className="space-y-2.5">
                <h3 className="font-semibold text-sm">
                  「付する」 vs 「附する」（用字の使い分け）
                </h3>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                  <div className="p-3 rounded-control border border-accent/30 bg-accent/5 space-y-1.5">
                    <span className="font-semibold text-accent flex items-center gap-1">
                      <AlertCircle className="w-3.5 h-3.5" />
                      「附」を使うのは厳格に限定された6語のみ！
                    </span>
                    <p className="text-muted leading-relaxed">
                      法制執務では、<strong>附則、附属、附帯、附置、寄附、附箋</strong>（および附表・附図）の限られた語句のみに「附」を用います。
                    </p>
                  </div>
                  <div className="p-3 rounded-control border border-valid/30 bg-valid/5 space-y-1.5">
                    <span className="font-semibold text-valid flex items-center gap-1">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      それ以外はすべて「付」を使用！
                    </span>
                    <p className="text-muted leading-relaxed">
                      <strong>添付、交付、付記、付与、付設</strong>。また「条件を付する」「見出しを付する」「理由を付して」のように動詞として付ける場合もすべて<strong>「付」</strong>です。
                    </p>
                  </div>
                </div>
              </div>

              {/* とき vs 時 */}
              <div className="space-y-2.5 pt-3 border-t border-border">
                <h3 className="font-semibold text-sm">
                  「とき」 vs 「時」（仮定条件と時点の区分）
                </h3>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                  <div className="p-3 rounded-control border border-border bg-background space-y-1">
                    <span className="font-semibold text-foreground">平仮名「とき」＝ 条件・仮定 (if)</span>
                    <p className="text-muted leading-relaxed">
                      「社員が退職を申し出た<strong>ときは</strong>」「遅刻した<strong>ときは</strong>」。接続助詞的に条件を示す場合は必ず平仮名にします。
                    </p>
                  </div>
                  <div className="p-3 rounded-control border border-border bg-background space-y-1">
                    <span className="font-semibold text-foreground">漢字「時」＝ 特定時点・時刻・瞬間 (time)</span>
                    <p className="text-muted leading-relaxed">
                      「就業の<strong>時</strong>」「始業及び終業の<strong>時</strong>」「採用<strong>時</strong>」。具体的な時刻や特定の時期を示す場合は漢字を用います。
                    </p>
                  </div>
                </div>
              </div>

              {/* 場合 vs とき の重層構造 */}
              <div className="space-y-2.5 pt-3 border-t border-border">
                <h3 className="font-semibold text-sm">
                  「場合」 vs 「とき」の重層構造
                </h3>
                <p className="text-xs text-muted leading-relaxed">
                  条件が2重に重なる場合、より<strong>包括的・大前提の条件に「場合」</strong>を用い、その中の<strong>個別の限定条件に「とき」</strong>を用います。
                </p>
                <div className="p-3 rounded-control border border-border bg-background font-mono text-xs text-foreground flex items-center justify-between">
                  <span>社員がテレワークを実施する<strong>場合において</strong>、業務上の通信障害が生じた<strong>ときは</strong>、速やかに報告しなければならない。</span>
                  <Button
                    size="sm"
                    tone="quiet"
                    onClick={() =>
                      copySnippet(
                        'baai_toki',
                        '社員がテレワークを実施する場合において、業務上の通信障害が生じたときは、速やかに所属長に報告しなければならない。'
                      )
                    }
                  >
                    {copiedKey === 'baai_toki' ? <Check className="w-3.5 h-3.5 text-valid" /> : <Copy className="w-3.5 h-3.5" />}
                  </Button>
                </div>
              </div>

              {/* 時間的即時性 */}
              <div className="space-y-2 pt-3 border-t border-border">
                <h3 className="font-semibold text-sm">時間的即時性の3段階</h3>
                <div className="grid grid-cols-3 gap-2 text-xs">
                  <div className="p-2.5 rounded-control border border-border bg-background">
                    <div className="font-semibold text-accent">① 直ちに</div>
                    <div className="text-muted mt-1">いかなる遅滞も許されず即時に行う（最上位の緊急度）</div>
                  </div>
                  <div className="p-2.5 rounded-control border border-border bg-background">
                    <div className="font-semibold text-primary">② 速やかに</div>
                    <div className="text-muted mt-1">合理的な理由のない遅延を許さないが、直ちにほど絶対的ではない</div>
                  </div>
                  <div className="p-2.5 rounded-control border border-border bg-background">
                    <div className="font-semibold text-foreground">③ 遅滞なく</div>
                    <div className="text-muted mt-1">正当な理由・業務都合による遅延は許される最も緩やかな期間</div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* TAB 2: 接続詞の階層 */}
          {activeTab === 'conjunctions' && (
            <div className="space-y-6">
              <div className="p-3.5 rounded-control border border-primary/20 bg-primary/5 space-y-1">
                <div className="flex items-center gap-1.5 font-semibold text-primary text-xs">
                  <Layers className="w-4 h-4 shrink-0" />
                  <span>接続詞の入れ子ルール（AND / OR の論理構造）</span>
                </div>
                <p className="text-xs text-muted leading-relaxed">
                  複数の条件や対象を繋ぐとき、日本語の条文では接続詞を使い分けることで括弧を使わずに「入れ子（階層構造）」を表現できます。逆転して使うと対象範囲の解釈が破綻します。
                </p>
              </div>

              {/* 及び vs 並びに */}
              <div className="space-y-3">
                <h3 className="font-semibold text-sm flex items-center justify-between">
                  <span>1. 併合的接続: 「及び」 vs 「並びに」</span>
                  <span className="text-xs text-muted font-normal">階層: 小＝及び / 大＝並びに</span>
                </h3>
                <div className="p-3 rounded-control border border-border bg-background space-y-2 text-xs">
                  <p className="text-muted">
                    単純な2者または同列の接続には<strong>「及び」</strong>を用います。複数のグループをさらに束ねて大段階の接続を行う場合に<strong>「並びに」</strong>を用います。
                  </p>
                  <div className="p-2.5 rounded-control bg-surface border border-border font-mono text-foreground space-y-1">
                    <div className="text-primary font-semibold">[正例: (小階層) 及び (小階層) 並びに (大階層)]</div>
                    <div>「社員の<strong>氏名及び住所</strong><span className="text-primary font-bold">並びに</span><strong>生年月日及びマイナンバー</strong>」</div>
                  </div>
                  <div className="p-2.5 rounded-control bg-accent/5 border border-accent/30 font-mono text-accent space-y-1">
                    <div className="font-semibold">[誤例: 並びにを単独で使う／及びと逆転させる]</div>
                    <div>「社員の氏名<span className="underline font-bold">並びに</span>住所」（※「氏名<span className="font-bold">及び</span>住所」とすべき）</div>
                  </div>
                </div>
              </div>

              {/* 又は vs 若しくは */}
              <div className="space-y-3 pt-3 border-t border-border">
                <h3 className="font-semibold text-sm flex items-center justify-between">
                  <span>2. 選択的接続: 「又は」 vs 「若しくは」</span>
                  <span className="text-xs text-muted font-normal">階層: 大＝又は / 小＝若しくは</span>
                </h3>
                <div className="p-3 rounded-control border border-border bg-background space-y-2 text-xs">
                  <p className="text-muted">
                    選択肢が2段階に分かれる場合、<strong>最も大きな選択段階に「又は」</strong>を用い、<strong>その下位の小さな選択段階に「若しくは」</strong>を用います。
                  </p>
                  <div className="p-2.5 rounded-control bg-surface border border-border font-mono text-foreground space-y-1">
                    <div className="text-primary font-semibold">[正例: (小階層 若しくは 小階層) 又は (小階層 若しくは 小階層)]</div>
                    <div>「<strong>書面<span className="text-primary font-bold">若しくは</span>電磁的記録</strong>の交付<span className="text-primary font-bold">又は</span><strong>口頭<span className="text-primary font-bold">若しくは</span>電話</strong>による通知」</div>
                  </div>
                  <div className="p-2.5 rounded-control bg-accent/5 border border-accent/30 font-mono text-accent space-y-1">
                    <div className="font-semibold">[誤例: 又はを使わずに若しくはを単独で使う]</div>
                    <div>「書面<span className="underline font-bold">若しくは</span>口頭」（※「書面<span className="font-bold">又は</span>口頭」とすべき）</div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* TAB 3: 号末尾の句点 */}
          {activeTab === 'punctuation' && (
            <div className="space-y-6">
              <div className="p-3.5 rounded-control border border-primary/20 bg-primary/5 space-y-1">
                <div className="flex items-center gap-1.5 font-semibold text-primary text-xs">
                  <FileCheck2 className="w-4 h-4 shrink-0" />
                  <span>箇条書き（号）末尾の句点「。」ルール</span>
                </div>
                <p className="text-xs text-muted leading-relaxed">
                  社内規程やガイドラインのレビューで<strong>最も指摘頻度が高い表記揺れ</strong>が「箇条書き（号）の末尾に句点（。）を付けるかどうか」です。
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                {/* 原則: 体言止めには句点を打たない */}
                <div className="p-4 rounded-control border border-border bg-background space-y-2">
                  <div className="font-semibold text-primary text-sm flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4 text-primary" />
                    <span>【原則】名詞止めは句点「。」なし</span>
                  </div>
                  <p className="text-muted leading-relaxed">
                    号の各項目が名詞（体言）で終わっているときは、<strong>文末に句点「。」を付けてはなりません</strong>。
                  </p>
                  <div className="p-2.5 rounded-control bg-surface border border-border font-mono space-y-1">
                    <div className="text-valid font-semibold">○ 正しい記載:</div>
                    <div>一　氏名、住所及び生年月日</div>
                    <div>二　職務上の地位又は役職</div>
                    <div className="text-accent font-semibold pt-1">× 誤った記載:</div>
                    <div className="line-through text-muted">一　氏名、住所及び生年月日。</div>
                  </div>
                </div>

                {/* 例外: 文章・こと止めには句点を打つ */}
                <div className="p-4 rounded-control border border-border bg-background space-y-2">
                  <div className="font-semibold text-primary text-sm flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4 text-primary" />
                    <span>【例外】「こと」「とき」は句点「。」必須</span>
                  </div>
                  <p className="text-muted leading-relaxed">
                    号の末尾が<strong>「…すること。」「…したとき。」</strong>などの用言や結びの形式で終わる場合、または号の内部に第2文（ただし書・後段）が続く場合は、必ず<strong>句点「。」を付します</strong>。
                  </p>
                  <div className="p-2.5 rounded-control bg-surface border border-border font-mono space-y-1">
                    <div className="text-valid font-semibold">○ 正しい記載:</div>
                    <div>一　所定の期日までに誓約書を提出すること。</div>
                    <div>二　会社財産を毀損したとき。</div>
                    <div className="text-accent font-semibold pt-1">× 誤った記載:</div>
                    <div className="line-through text-muted">一　所定の期日までに誓約書を提出すること</div>
                  </div>
                </div>
              </div>

              <div className="p-3 rounded-control border border-border bg-background text-xs space-y-1.5">
                <span className="font-semibold text-foreground">💡 RegulaDraft のアシスト機能</span>
                <p className="text-muted leading-relaxed">
                  「RegulaDraft」では、規程内の全号を自動スキャンし、体言止めに誤って句点が打たれている箇所や、「こと」止めで句点が欠落している箇所を自動検知して「ワンクリック修正」できます。
                </p>
              </div>
            </div>
          )}

          {/* TAB 4: 改正条項（枝番 vs 繰下げ） */}
          {activeTab === 'revisions' && (
            <div className="space-y-6">
              <div className="p-3.5 rounded-control border border-primary/20 bg-primary/5 space-y-1">
                <div className="flex items-center gap-1.5 font-semibold text-primary text-xs">
                  <GitBranch className="w-4 h-4 shrink-0" />
                  <span>改正時の条番号設計（一部改正・枝番の考え方）</span>
                </div>
                <p className="text-xs text-muted leading-relaxed">
                  社内規程の条項を追加・削除するとき、既存の条番号をずらす（繰下げ改番）べきか、枝番（第N条の2等）を設けるべきかは、他規程やシステム参照を守る上での最重要設計判断です。
                </p>
              </div>

              <div className="space-y-3">
                <h3 className="font-semibold text-sm">枝番方式と繰下げ方式の比較</h3>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                  <div className="p-3.5 rounded-control border border-valid/30 bg-valid/5 space-y-2">
                    <span className="font-semibold text-valid text-sm">A. 枝番方式（第N条の2）（推奨）</span>
                    <ul className="space-y-1 text-muted list-disc pl-4">
                      <li><strong>他規程への波及ゼロ</strong>: 就業規則の条番号を引用している「育児介護休業規程」「賃金規程」等の条番号リンクが一切壊れません。</li>
                      <li><strong>人事労務システムへの影響なし</strong>: 勤怠・給与計算ソフトの参照番号を変える必要がありません。</li>
                      <li><strong>新旧対照表がシンプル</strong>: 「第15条の次に次の1条を加える」だけで完結します。</li>
                    </ul>
                  </div>

                  <div className="p-3.5 rounded-control border border-border bg-background space-y-2">
                    <span className="font-semibold text-foreground text-sm">B. 繰下げ改番方式（第16条を第17条に繰下げ）</span>
                    <ul className="space-y-1 text-muted list-disc pl-4">
                      <li><strong>番号体系が綺麗</strong>: 枝番がつかず連番が保たれます。</li>
                      <li><strong>極めて高い改版リスク</strong>: 以降のすべての条番号が1つずつズレるため、就業規則内の内部参照・他の社内規程・申請書式に記載された条番号をすべて総点検・一括修正する必要があります。</li>
                      <li><strong>全面改定時のみ推奨</strong>: 規程を抜本的に再編するとき以外は避けるのが鉄則です。</li>
                    </ul>
                  </div>
                </div>
              </div>

              <div className="p-3 rounded-control border border-border bg-background text-xs space-y-2">
                <span className="font-semibold text-foreground">一部改正条文（社内通達・規程改定文）の定型書式</span>
                <div className="p-2.5 rounded-control bg-surface border border-border font-mono text-muted space-y-1">
                  <div>就業規則（令和6年規程第1号）の一部を次のように改正する。</div>
                  <div className="text-foreground">第12条の次に次の1条を加える。</div>
                  <div className="text-primary">（テレワーク時の勤務規律）</div>
                  <div className="text-primary">第12条の2　社員は、テレワーク勤務を行う場合にあっては…</div>
                </div>
              </div>
            </div>
          )}

          {/* TAB 5: 附則配列と読替え準用 */}
          {activeTab === 'suppl' && (
            <div className="space-y-6">
              <div className="p-3.5 rounded-control border border-primary/20 bg-primary/5 space-y-1">
                <div className="flex items-center gap-1.5 font-semibold text-primary text-xs">
                  <Scale className="w-4 h-4 shrink-0" />
                  <span>附則の標準的な配置順序と読替え・準用パターン</span>
                </div>
                <p className="text-xs text-muted leading-relaxed">
                  附則は単なる「おまけ」ではなく、施行日、旧規程の廃止、移行時の経過措置、関係規程の調整を整理する実務上重要なセクションです。
                </p>
              </div>

              {/* 附則の標準配列順序 */}
              <div className="space-y-2.5">
                <h3 className="font-semibold text-sm">附則条項の標準配置順序</h3>
                <div className="space-y-1.5 text-xs">
                  {[
                    { step: '第1条', name: '施行期日', desc: 'この規程がいつから効力を持つか（「公布の日」「令和○年○月1日」等）' },
                    { step: '第2条', name: '旧規程の廃止・失効', desc: '旧就業規則や旧ガイドラインの廃止を明記' },
                    { step: '第3条', name: '経過措置', desc: '改定前の雇用契約、旧制度下での有給残日数などの保護措置' },
                    { step: '第4条', name: '他規程の一部改正', desc: '新設に伴い影響を受ける「賃金規程」「旅費規程」の連動改正' },
                    { step: '第5条', name: '失効規定・検討条項', desc: '3年後の制度見直しや時限措置' },
                  ].map((s, idx) => (
                    <div key={idx} className="p-2.5 rounded-control border border-border bg-background flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-bold text-primary">{s.step}</span>
                        <span className="font-semibold text-foreground">{s.name}</span>
                      </div>
                      <span className="text-muted text-xs">{s.desc}</span>
                    </div>
                  ))}
                </div>
              </div>

              {/* 読替え準用テンプレート */}
              <div className="space-y-2.5 pt-3 border-t border-border">
                <h3 className="font-semibold text-sm">社内規程間の連携: 読替え準用規定テンプレート</h3>
                <p className="text-xs text-muted">
                  契約社員規程やパートタイム規程で、正社員就業規則の条文を準用する際の最も洗練された定型文です。
                </p>

                <div className="p-3 rounded-control border border-border bg-background font-mono text-xs space-y-2">
                  <div className="flex items-center justify-between text-muted border-b border-border/50 pb-1">
                    <span>定型条文（クリックでコピー）</span>
                    <Button
                      size="sm"
                      tone="quiet"
                      onClick={() =>
                        copySnippet(
                          'mutatis_mutandis',
                          '（就業規則の準用）\n第25条　正社員就業規則第15条から第20条まで（慶弔休暇及び特別休暇）の規定は、契約社員について準用する。この場合において、同規則第16条第1項中「正社員」とあるのは「契約社員」と読み替えるものとする。'
                        )
                      }
                    >
                      {copiedKey === 'mutatis_mutandis' ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-valid" />
                          コピー完了
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" />
                          条文をコピー
                        </>
                      )}
                    </Button>
                  </div>
                  <div className="text-foreground leading-relaxed">
                    （就業規則の準用）<br />
                    第25条　正社員就業規則第15条から第20条まで（慶弔休暇及び特別休暇）の規定は、契約社員について準用する。この場合において、同規則第16条第1項中「正社員」とあるのは「契約社員」と読み替えるものとする。
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* TAB 6: 条文ミス防止指針 */}
          {activeTab === 'prevention' && (
            <div className="space-y-6">
              <div className="p-3.5 rounded-control border border-primary/20 bg-primary/5 space-y-1">
                <div className="flex items-center gap-1.5 font-semibold text-primary text-xs">
                  <ShieldCheck className="w-4 h-4 shrink-0" />
                  <span>XML構造化＋静的解析＋人手確認の3層で条文ミスを防止する</span>
                </div>
                <p className="text-xs text-muted leading-relaxed">
                  紙・Wordベースの新旧対照や改め文方式で頻発していた「誤ヒット」「採番ズレ」「読替え元不一致」を、XML構造編集と右パネルの「条文ミス防止支援」によって段階的にブロックします。
                </p>
              </div>

              <div className="space-y-2.5">
                <h3 className="font-semibold text-sm">1. XML構造編集によりすでに防げているミス</h3>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                  <div className="p-3 rounded-control border border-valid/30 bg-valid/5 space-y-1">
                    <span className="font-semibold text-valid">改め文の誤ヒット・溶け込み失敗</span>
                    <p className="text-muted leading-relaxed">
                      「『〇〇』を『△△』に改める」式のテキスト置換ではなく、条・項・号のXMLノード自体を編集するため、意図しない別箇所への誤置換が起こりません。
                    </p>
                  </div>
                  <div className="p-3 rounded-control border border-valid/30 bg-valid/5 space-y-1">
                    <span className="font-semibold text-valid">採番ズレ・新旧対照表の転記漏れ</span>
                    <p className="text-muted leading-relaxed">
                      枝番や欠番保持の採番、字下げレイアウト、スナップショットからの新旧対照表生成を単一ソース（Single Source of Truth）で自動化しています。
                    </p>
                  </div>
                </div>
              </div>

              <div className="space-y-2.5 pt-3 border-t border-border">
                <h3 className="font-semibold text-sm">2. ツールがリアルタイム自動検知するミス</h3>
                <ul className="space-y-1.5 text-xs text-muted list-disc pl-5">
                  <li>
                    <strong>相対参照ポインタのズレ</strong>: 「前条」「次条」「前項」「次項」「同条」が削除条文や範囲外を指していないか、改定前のスナップショットと比較して指す条文が変わっていないかを検証します。
                  </li>
                  <li>
                    <strong>項・号・範囲指定の粒度不整合</strong>: 「第○条第△項第□号」が実在するか、単一項に「第1項」と誤記していないか、「第X条から第Y条まで」に削除条文が含まれないかを検査します。
                  </li>
                  <li>
                    <strong>準用・読替元の文言不一致</strong>: <code>第Y条中「○○」とあるのは「△△」</code> と書く場合、参照先の第Y条に「○○」という文字列が実際に存在するかを自動照合します。
                  </li>
                  <li>
                    <strong>括弧開閉・重複文字・脱字・略称スコープ</strong>: 「」や（）の閉じ忘れ、「第第」「ととともに」「若ししくは」「第二十三の二（条抜け）」「末満」「他数」、略称の定義前使用を検出します。
                  </li>
                  <li>
                    <strong>他規程への改版波及</strong>: 本規程の条文を改番・削除した際、その条文を参照している他社内規程の引用リンクが壊れていないかを横断チェックします。
                  </li>
                </ul>
              </div>

              <div className="space-y-2.5 pt-3 border-t border-border">
                <h3 className="font-semibold text-sm">3. リリース前に人の目で最終確認すべき項目</h3>
                <p className="text-xs text-muted leading-relaxed">
                  右パネル「条文ミス防止支援」内の<strong>リリース前・改定確定チェックリスト</strong>を使い、構文チェックだけでは判定できない「金額・日数・割合（以上／以下／未満）の正しさ」「変更条文の前後通読」「外部法令の最新施行状況」「第三者による読み合わせ」を確認してから確定してください。
                </p>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <footer className="px-5 py-3 border-t border-border bg-surface flex items-center justify-between shrink-0">
          <span className="text-xs text-muted">
            参考原則: 日本の法制執務・公用文作成の標準実務を社内規程・ガイドライン作成向けに整理
          </span>
          <Button tone="primary" onClick={onClose}>
            閉じる
          </Button>
        </footer>
      </div>
    </div>
  );
}
