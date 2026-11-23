import {
  BookOpen,
  FileText,
  Globe,
  Link2,
  Loader2,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type {
  ComputedNumberInfo,
  CustomCitationLink,
  LegalDocument,
} from '../types/legal';
import {
  type EGovLawListItem,
  fetchEGovLawList,
  fetchEGovLawXml,
} from '../utils/egovApi';
import { computeDocumentNumbers, flattenArticles } from '../utils/numbering';
import { parseEGovXmlToDocument } from '../utils/xmlEGov';
import { Button, Field, inputClassName, selectClassName } from './ui';

interface CitationLinkDialogProps {
  open: boolean;
  onClose: () => void;
  doc: LegalDocument;
  allDocs?: LegalDocument[];
  numbers: Map<string, ComputedNumberInfo>;
  activeArticleId?: string;
  onSaveCitation: (citation: CustomCitationLink) => void;
  onDeleteCitation: (citationId: string) => void;
}

const COMMON_REFERENCE_LAWS: { title: string; lawNum: string; hint: string }[] = [
  { title: '個人情報の保護に関する法律', lawNum: '平成十五年法律第五十七号', hint: '個人情報保護法' },
  { title: '不正アクセス行為の禁止等に関する法律', lawNum: '平成十一年法律第百二十八号', hint: '不正アクセス禁止法' },
  { title: 'サイバーセキュリティ基本法', lawNum: '平成二十六年法律第百四号', hint: '基本法' },
  { title: '労働基準法', lawNum: '昭和二十二年法律第四十九号', hint: '就業規則・懲戒根拠' },
  { title: '不正競争防止法', lawNum: '平成五年法律第四十七号', hint: '営業秘密管理' },
  { title: '電子計算機を使用して作成する国税関係帳簿書類の保存方法等の特例に関する法律', lawNum: '平成十年法律第二十五号', hint: '電帳法' },
];

function makeId(prefix: string): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 10)}`;
}

export function CitationLinkDialog({
  open,
  onClose,
  doc,
  allDocs = [],
  numbers,
  activeArticleId,
  onSaveCitation,
  onDeleteCitation,
}: CitationLinkDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const articles = useMemo(() => flattenArticles(doc.provisions), [doc.provisions]);
  const otherRegulations = useMemo(
    () => allDocs.filter((d) => d.id !== doc.id),
    [allDocs, doc.id]
  );

  const [sourceArticleId, setSourceArticleId] = useState<string>(
    activeArticleId || articles[0]?.id || ''
  );
  const [phrase, setPhrase] = useState('');
  const [targetType, setTargetType] = useState<'internal' | 'external_law' | 'external_regulation'>('internal');
  const [targetArticleId, setTargetArticleId] = useState<string>(articles[1]?.id || articles[0]?.id || '');
  const [targetDocId, setTargetDocId] = useState<string>('');
  const [targetDocTitle, setTargetDocTitle] = useState('');
  const [targetRegArticleId, setTargetRegArticleId] = useState<string>('');
  const [targetArticleRef, setTargetArticleRef] = useState('');
  const [note, setNote] = useState('');

  // e-Gov API reference law lookup state
  const [showEgovLookup, setShowEgovLookup] = useState(false);
  const [egovCategory, setEgovCategory] = useState<'1' | '2' | '3' | '4'>('2');
  const [egovQuery, setEgovQuery] = useState('');
  const [lawList, setLawList] = useState<EGovLawListItem[]>([]);
  const [loadingList, setLoadingList] = useState(false);
  const [loadingLawId, setLoadingLawId] = useState<string | null>(null);
  const [loadedLawDoc, setLoadedLawDoc] = useState<LegalDocument | null>(null);
  const [selectedLawArtId, setSelectedLawArtId] = useState<string>('');
  const [egovError, setEgovError] = useState<string | null>(null);

  useEffect(() => {
    if (activeArticleId) {
      setSourceArticleId(activeArticleId);
    } else if (!sourceArticleId && articles[0]?.id) {
      setSourceArticleId(articles[0].id);
    }
  }, [activeArticleId, articles, sourceArticleId]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
      setEgovError(null);
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  const selectedRegDoc = useMemo(
    () => otherRegulations.find((d) => d.id === targetDocId),
    [otherRegulations, targetDocId]
  );

  const selectedRegArticles = useMemo(() => {
    if (!selectedRegDoc) return [];
    const regNums = computeDocumentNumbers(selectedRegDoc);
    return flattenArticles(selectedRegDoc.provisions).map((art) => ({
      art,
      info: regNums.get(art.id),
    }));
  }, [selectedRegDoc]);

  const loadedLawArticles = useMemo(() => {
    if (!loadedLawDoc) return [];
    const lawNums = computeDocumentNumbers(loadedLawDoc);
    return flattenArticles(loadedLawDoc.provisions).map((art) => ({
      art,
      info: lawNums.get(art.id),
    }));
  }, [loadedLawDoc]);

  const selectedLawArticleObj = useMemo(
    () => loadedLawArticles.find((x) => x.art.id === selectedLawArtId) ?? loadedLawArticles[0],
    [loadedLawArticles, selectedLawArtId]
  );

  const filteredLaws = useMemo(() => {
    const q = egovQuery.trim().toLowerCase();
    if (!q) return lawList.slice(0, 25);
    return lawList
      .filter(
        (item) =>
          item.lawName.toLowerCase().includes(q) ||
          item.lawNo.toLowerCase().includes(q)
      )
      .slice(0, 30);
  }, [lawList, egovQuery]);

  const handleFetchEgovList = async () => {
    setLoadingList(true);
    setEgovError(null);
    try {
      const items = await fetchEGovLawList(egovCategory);
      setLawList(items);
    } catch (err) {
      setEgovError(err instanceof Error ? err.message : 'e-Gov 法令一覧の取得に失敗しました。');
    } finally {
      setLoadingList(false);
    }
  };

  const handleLoadEgovLaw = async (lawId: string) => {
    setLoadingLawId(lawId);
    setEgovError(null);
    try {
      const xml = await fetchEGovLawXml(lawId);
      const parsed = parseEGovXmlToDocument(xml);
      setLoadedLawDoc(parsed);
      const firstArts = flattenArticles(parsed.provisions);
      setSelectedLawArtId(firstArts[0]?.id || '');
    } catch (err) {
      setEgovError(err instanceof Error ? err.message : '法令データの取得に失敗しました。');
    } finally {
      setLoadingLawId(null);
    }
  };

  const handleApplyEgovLawCitation = () => {
    if (!loadedLawDoc) return;
    const artLabel = selectedLawArticleObj?.info?.shortLabel || '';
    const artCaption = selectedLawArticleObj?.art.caption
      ? `（${selectedLawArticleObj.art.caption}）`
      : '';
    const refStr = artLabel ? `${artLabel}${artCaption}` : '';
    setTargetDocTitle(loadedLawDoc.meta.title);
    setTargetArticleRef(refStr);
    if (!phrase.trim()) {
      setPhrase(artLabel ? `${loadedLawDoc.meta.title}${artLabel}` : loadedLawDoc.meta.title);
    }
    if (!note.trim() && loadedLawDoc.meta.lawNum) {
      setNote(`根拠法令: ${loadedLawDoc.meta.lawNum}`);
    }
    setShowEgovLookup(false);
  };

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!phrase.trim()) return;

    const newCitation: CustomCitationLink = {
      id: makeId('cite'),
      sourceArticleId,
      phrase: phrase.trim(),
      targetType,
      targetArticleId:
        targetType === 'internal'
          ? targetArticleId
          : targetType === 'external_regulation' && targetRegArticleId
          ? targetRegArticleId
          : undefined,
      targetDocId:
        targetType === 'external_regulation' && targetDocId ? targetDocId : undefined,
      targetDocTitle: targetType !== 'internal' ? targetDocTitle.trim() : undefined,
      targetArticleRef: targetType !== 'internal' ? targetArticleRef.trim() : undefined,
      note: note.trim() || undefined,
    };

    onSaveCitation(newCitation);
    setPhrase('');
    setNote('');
    setTargetArticleRef('');
    setTargetRegArticleId('');
  };

  const currentCitations = (doc.citations || []).filter(
    (c) => !activeArticleId || c.sourceArticleId === activeArticleId
  );

  return (
    <dialog
      ref={dialogRef}
      onClose={onClose}
      aria-labelledby="citation-dialog-title"
      className="m-auto w-[min(48rem,calc(100vw-2rem))] rounded-card border border-border bg-surface p-0 text-foreground backdrop:bg-foreground/30 shadow-lg"
    >
      <div className="flex items-center justify-between px-4 py-3 border-b border-border">
        <div className="flex items-center gap-2">
          <Link2 className="w-4 h-4 text-primary" />
          <h2 id="citation-dialog-title" className="text-base font-semibold">
            条文引用リンク・根拠法令連携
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

      <div className="p-4 space-y-4 max-h-[82vh] overflow-y-auto">
        <p className="text-xs text-muted leading-relaxed">
          規程内の別条項、ワークスペース内の他規程（委任・罰則根拠）、または日本の外部法令（e-Gov 法令API参照含む）への引用リンクを登録します。登録したリンクは Akoma Ntoso 3.1 の相互参照メタデータに反映されます。
        </p>

        {/* 登録フォーム */}
        <form onSubmit={handleCreate} className="p-3.5 rounded-control border border-border bg-background space-y-3">
          <div className="text-xs font-semibold text-foreground flex items-center gap-1.5">
            <Plus className="w-3.5 h-3.5 text-primary" />
            <span>新規引用リンクを追加</span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <Field label="引用元の条文">
              <select
                value={sourceArticleId}
                onChange={(e) => setSourceArticleId(e.target.value)}
                className={selectClassName}
              >
                {articles.map((art) => {
                  const info = numbers.get(art.id);
                  return (
                    <option key={art.id} value={art.id}>
                      {info?.shortLabel} {art.caption ? `（${art.caption}）` : ''}
                    </option>
                  );
                })}
              </select>
            </Field>

            <Field label="条文中の引用フレーズ">
              <input
                type="text"
                required
                value={phrase}
                onChange={(e) => setPhrase(e.target.value)}
                placeholder="例: 「個人情報の保護に関する法律」「就業規則第15条」"
                className={inputClassName}
              />
            </Field>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <Field label="引用先種別">
              <select
                value={targetType}
                onChange={(e) => {
                  const next = e.target.value as typeof targetType;
                  setTargetType(next);
                  setTargetDocId('');
                  setTargetDocTitle('');
                  setTargetArticleRef('');
                  setTargetRegArticleId('');
                }}
                className={selectClassName}
              >
                <option value="internal">同一規程内の別条項</option>
                <option value="external_regulation">他の社内規程・細則</option>
                <option value="external_law">外部法令（法律・政省令）</option>
              </select>
            </Field>

            {targetType === 'internal' && (
              <Field label="参照先条文" className="sm:col-span-2">
                <select
                  value={targetArticleId}
                  onChange={(e) => setTargetArticleId(e.target.value)}
                  className={selectClassName}
                >
                  {articles.map((art) => {
                    const info = numbers.get(art.id);
                    return (
                      <option key={art.id} value={art.id}>
                        {info?.shortLabel} {art.caption ? `（${art.caption}）` : ''}
                      </option>
                    );
                  })}
                </select>
              </Field>
            )}

            {targetType === 'external_regulation' && (
              <>
                <Field label="対象の社内規程">
                  <select
                    value={targetDocId || '__manual__'}
                    onChange={(e) => {
                      const val = e.target.value;
                      if (val === '__manual__') {
                        setTargetDocId('');
                        setTargetRegArticleId('');
                      } else {
                        const found = otherRegulations.find((d) => d.id === val);
                        setTargetDocId(val);
                        setTargetDocTitle(found?.meta.title || '');
                        setTargetRegArticleId('');
                      }
                    }}
                    className={selectClassName}
                  >
                    <option value="__manual__">手入力する（体系外規程）</option>
                    {otherRegulations.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.meta.title}
                      </option>
                    ))}
                  </select>
                </Field>
                {targetDocId ? (
                  <Field label="対象条項（一覧から選択）">
                    <select
                      value={targetRegArticleId}
                      onChange={(e) => {
                        const artId = e.target.value;
                        setTargetRegArticleId(artId);
                        const match = selectedRegArticles.find((x) => x.art.id === artId);
                        setTargetArticleRef(
                          match?.info?.shortLabel
                            ? `${match.info.shortLabel}${match.art.caption ? `（${match.art.caption}）` : ''}`
                            : ''
                        );
                      }}
                      className={selectClassName}
                    >
                      <option value="">規程全体を参照</option>
                      {selectedRegArticles.map(({ art, info }) => (
                        <option key={art.id} value={art.id}>
                          {info?.shortLabel} {art.caption ? `（${art.caption}）` : ''}
                        </option>
                      ))}
                    </select>
                  </Field>
                ) : (
                  <Field label="規程名（手入力）">
                    <input
                      type="text"
                      required
                      value={targetDocTitle}
                      onChange={(e) => setTargetDocTitle(e.target.value)}
                      placeholder="例: 就業規則"
                      className={inputClassName}
                    />
                  </Field>
                )}
              </>
            )}

            {targetType === 'external_law' && (
              <>
                <Field label="外部法令名">
                  <input
                    type="text"
                    required
                    value={targetDocTitle}
                    onChange={(e) => setTargetDocTitle(e.target.value)}
                    placeholder="例: 個人情報の保護に関する法律"
                    className={inputClassName}
                  />
                </Field>
                <Field label="該当条項（任意）">
                  <input
                    type="text"
                    value={targetArticleRef}
                    onChange={(e) => setTargetArticleRef(e.target.value)}
                    placeholder="例: 第23条（安全管理措置）"
                    className={inputClassName}
                  />
                </Field>
              </>
            )}
          </div>

          {targetType === 'external_regulation' && !targetDocId && (
            <Field label="該当条項（任意）">
              <input
                type="text"
                value={targetArticleRef}
                onChange={(e) => setTargetArticleRef(e.target.value)}
                placeholder="例: 第15条第2項"
                className={inputClassName}
              />
            </Field>
          )}

          {/* External Law Helpers: Common Laws & e-Gov API Lookup */}
          {targetType === 'external_law' && (
            <div className="p-2.5 rounded-control border border-border bg-surface space-y-2.5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] font-semibold text-foreground flex items-center gap-1">
                  <BookOpen className="w-3.5 h-3.5 text-primary" />
                  主要関連法令・e-Gov 法令検索から選択
                </span>
                <Button
                  size="sm"
                  tone={showEgovLookup ? 'primary' : 'quiet'}
                  onClick={() => setShowEgovLookup((v) => !v)}
                >
                  <Globe className="w-3.5 h-3.5" />
                  {showEgovLookup ? 'e-Gov検索を閉じる' : 'e-Gov API で実条文を検索'}
                </Button>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {COMMON_REFERENCE_LAWS.map((law) => (
                  <button
                    key={law.title}
                    type="button"
                    onClick={() => {
                      setTargetDocTitle(law.title);
                      if (!note.trim()) setNote(`根拠法令: ${law.lawNum}`);
                    }}
                    className="px-2 py-1 rounded-control border border-border bg-background hover:border-primary text-[11px] text-foreground cursor-pointer"
                    title={law.lawNum}
                  >
                    {law.hint}
                  </button>
                ))}
              </div>

              {showEgovLookup && (
                <div className="pt-2 border-t border-border/60 space-y-2.5">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 items-end">
                    <Field label="法令種別">
                      <select
                        value={egovCategory}
                        onChange={(e) =>
                          setEgovCategory(e.target.value as '1' | '2' | '3' | '4')
                        }
                        className={selectClassName}
                      >
                        <option value="2">憲法・法律</option>
                        <option value="3">政令・勅令</option>
                        <option value="4">府省令・規則</option>
                        <option value="1">全法令</option>
                      </select>
                    </Field>
                    <Field label="法令名キーワード">
                      <input
                        type="text"
                        value={egovQuery}
                        onChange={(e) => setEgovQuery(e.target.value)}
                        placeholder="例: 個人情報 / 労働基準"
                        className={inputClassName}
                      />
                    </Field>
                    <Button onClick={handleFetchEgovList} disabled={loadingList}>
                      {loadingList ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Search className="w-3.5 h-3.5" />
                      )}
                      法令一覧を取得
                    </Button>
                  </div>

                  {egovError && (
                    <p className="text-[11px] text-accent">{egovError}</p>
                  )}

                  {lawList.length > 0 && !loadedLawDoc && (
                    <div className="border border-border rounded-control divide-y divide-border/50 max-h-40 overflow-y-auto bg-background">
                      {filteredLaws.length === 0 ? (
                        <p className="p-2.5 text-[11px] text-muted">
                          一致する法令が見つかりませんでした。
                        </p>
                      ) : (
                        filteredLaws.map((item) => (
                          <div
                            key={item.lawId}
                            className="flex items-center justify-between gap-2 px-2.5 py-1.5 text-[11px]"
                          >
                            <div className="min-w-0">
                              <div className="font-medium text-foreground truncate">
                                {item.lawName}
                              </div>
                              <div className="text-[10px] text-muted">{item.lawNo}</div>
                            </div>
                            <Button
                              size="sm"
                              tone="quiet"
                              disabled={loadingLawId !== null}
                              onClick={() => handleLoadEgovLaw(item.lawId)}
                            >
                              {loadingLawId === item.lawId ? '読込中...' : '条文を参照'}
                            </Button>
                          </div>
                        ))
                      )}
                    </div>
                  )}

                  {loadedLawDoc && (
                    <div className="p-2.5 rounded-control border border-primary/30 bg-primary/5 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <div className="font-semibold text-foreground">
                          {loadedLawDoc.meta.title}
                          <span className="ml-2 text-[10px] text-muted font-normal">
                            ({loadedLawDoc.meta.lawNum})
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => setLoadedLawDoc(null)}
                          className="text-[11px] text-primary hover:underline cursor-pointer"
                        >
                          別法令を選び直す
                        </button>
                      </div>

                      <Field label="引用する条文を選択">
                        <select
                          value={selectedLawArtId}
                          onChange={(e) => setSelectedLawArtId(e.target.value)}
                          className={selectClassName}
                        >
                          {loadedLawArticles.map(({ art, info }) => (
                            <option key={art.id} value={art.id}>
                              {info?.shortLabel} {art.caption ? `（${art.caption}）` : ''}
                            </option>
                          ))}
                        </select>
                      </Field>

                      {selectedLawArticleObj && (
                        <div className="p-2 rounded bg-surface border border-border text-[11px] text-muted max-h-24 overflow-y-auto leading-relaxed">
                          {selectedLawArticleObj.art.paragraphs
                            .map((p) => p.content)
                            .join(' ')}
                        </div>
                      )}

                      <div className="flex justify-end">
                        <Button
                          size="sm"
                          tone="primary"
                          onClick={handleApplyEgovLawCitation}
                        >
                          この法令・条文を引用先にセット
                        </Button>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          <div className="flex items-end gap-2">
            <Field label="メモ・趣旨（任意）" className="flex-1">
              <input
                type="text"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="例: 個人情報保護法第23条の安全管理措置に基づく"
                className={inputClassName}
              />
            </Field>
            <Button size="sm" type="submit" tone="primary">
              <Plus className="w-3.5 h-3.5" />
              リンクを登録
            </Button>
          </div>
        </form>

        {/* 登録済みリンク一覧 */}
        <div className="space-y-2">
          <div className="text-xs font-semibold text-foreground">
            登録済みの引用リンク一覧 ({currentCitations.length}件)
          </div>

          {currentCitations.length === 0 ? (
            <p className="text-xs text-muted p-3 border border-dashed border-border rounded-control text-center">
              手動で登録された引用リンクはありません。上のフォームから追加できます。
            </p>
          ) : (
            <div className="divide-y divide-border/60 border border-border rounded-control overflow-hidden">
              {currentCitations.map((cite) => {
                const srcArt = articles.find((a) => a.id === cite.sourceArticleId);
                const srcInfo = srcArt ? numbers.get(srcArt.id) : undefined;
                const targetArt = cite.targetArticleId
                  ? articles.find((a) => a.id === cite.targetArticleId)
                  : undefined;
                const targetInfo = targetArt ? numbers.get(targetArt.id) : undefined;

                return (
                  <div key={cite.id} className="p-2.5 bg-surface hover:bg-background flex items-center justify-between gap-3 text-xs">
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex items-center gap-1.5 flex-wrap font-medium">
                        <span className="text-primary font-semibold">{srcInfo?.shortLabel ?? '条'}</span>
                        <span className="text-muted">「{cite.phrase}」</span>
                        <span className="text-muted">→</span>
                        {cite.targetType === 'internal' ? (
                          <span className="text-valid font-medium">
                            {targetInfo?.shortLabel ?? '条文'} {targetArt?.caption ? `（${targetArt.caption}）` : ''}
                          </span>
                        ) : (
                          <span className="text-foreground font-medium flex items-center gap-1">
                            <FileText className="w-3 h-3 text-primary" />
                            {cite.targetDocTitle} {cite.targetArticleRef}
                          </span>
                        )}
                      </div>
                      {cite.note && (
                        <p className="text-[11px] text-muted">{cite.note}</p>
                      )}
                    </div>
                    <Button
                      size="sm"
                      tone="ghost"
                      aria-label="引用リンクを削除"
                      onClick={() => onDeleteCitation(cite.id)}
                    >
                      <Trash2 className="w-3.5 h-3.5 text-accent" />
                    </Button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </dialog>
  );
}
