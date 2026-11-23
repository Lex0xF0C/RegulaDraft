import type {
  ArticleNode,
  ComputedNumberInfo,
  LegalDocument,
  ParagraphNode,
} from '../types/legal';
import { computeDocumentNumbers, flattenArticles } from './numbering';

export type DiffItemStatus =
  | 'added'
  | 'deleted'
  | 'modified'
  | 'renumbered_only'
  | 'renumbered_and_modified'
  | 'unchanged';

export interface DiffTextChunk {
  type: 'equal' | 'insert' | 'delete';
  text: string;
}

export interface ArticleDiffItem {
  key: string;
  beforeArticleId?: string;
  afterArticleId?: string;
  beforeLabel?: string;
  afterLabel?: string;
  beforeIndex?: number;
  afterIndex?: number;
  status: DiffItemStatus;
  renumberShift?: number; // e.g. +1 for 1-article shift (繰下げ), -1 (繰上げ)
  beforeCaption?: string;
  afterCaption?: string;
  beforeContent: string;
  afterContent: string;
  changeSummary?: string;
  beforeChunks?: DiffTextChunk[];
  afterChunks?: DiffTextChunk[];
}

export interface RenumberShiftRule {
  id: string;
  fromBeforeArticleId?: string;
  fromBeforeIndex: number;
  fromBeforeLabel: string;
  offset: number; // e.g. +1, +2, -1
  note?: string;
}

export interface ManualPairOverride {
  beforeArticleId: string | null; // null means newly added
  afterArticleId: string | null;  // null means deleted
}

export interface DocumentDiffOptions {
  shiftRules?: RenumberShiftRule[];
  manualPairs?: ManualPairOverride[];
  useSmartHeuristics?: boolean;
}

export interface DocumentDiffResult {
  beforeTitle: string;
  afterTitle: string;
  beforeUpdatedAt: string;
  afterUpdatedAt: string;
  stats: {
    added: number;
    deleted: number;
    modified: number;
    renumberedOnly: number;
    renumberedAndModified: number;
    unchanged: number;
  };
  detectedShifts: RenumberShiftRule[];
  articleDiffs: ArticleDiffItem[];
}

export function stringifyArticle(art: ArticleNode | undefined): string {
  if (!art) return '';
  if (art.isDeleted) return '【削除条項】';
  const lines: string[] = [];
  art.paragraphs.forEach((p, idx) => {
    const numPrefix = art.paragraphs.length > 1 ? `${idx + 1}　` : '';
    lines.push(`${numPrefix}${p.content}`);
    p.items.forEach((it, iIdx) => {
      lines.push(`  (${iIdx + 1}) ${it.content}`);
      it.children.forEach((sub, sIdx) => {
        lines.push(`    ア.${sIdx + 1} ${sub.content}`);
      });
    });
  });
  return lines.join('\n');
}

/**
 * Basic character / token LCS difference for highlighting amended text (下線・傍線)
 */
export function computeTextDiffChunks(before: string, after: string): {
  beforeChunks: DiffTextChunk[];
  afterChunks: DiffTextChunk[];
} {
  if (before === after) {
    return {
      beforeChunks: [{ type: 'equal', text: before }],
      afterChunks: [{ type: 'equal', text: after }],
    };
  }
  if (!before) {
    return {
      beforeChunks: [],
      afterChunks: [{ type: 'insert', text: after }],
    };
  }
  if (!after) {
    return {
      beforeChunks: [{ type: 'delete', text: before }],
      afterChunks: [],
    };
  }

  // Tokenize by Japanese punctuation and characters
  const tokenize = (text: string): string[] => {
    // split into clauses / phrases / tokens
    return text.match(/[\u4e00-\u9faf]+|[\u3040-\u309f]+|[\u30a0-\u30ff]+|[a-zA-Z0-9]+|[^\s\w]|[\n\s]/g) || [text];
  };

  const aTokens = tokenize(before);
  const bTokens = tokenize(after);

  // Classic LCS on tokens (bounded to prevent runaway computation on large articles)
  const n = Math.min(aTokens.length, 300);
  const m = Math.min(bTokens.length, 300);

  const dp: number[][] = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < m; j++) {
      if (aTokens[i] === bTokens[j]) {
        dp[i + 1][j + 1] = dp[i][j] + 1;
      } else {
        dp[i + 1][j + 1] = Math.max(dp[i + 1][j], dp[i][j + 1]);
      }
    }
  }

  const beforeChunks: DiffTextChunk[] = [];
  const afterChunks: DiffTextChunk[] = [];

  let i = n;
  let j = m;

  const aTemp: DiffTextChunk[] = [];
  const bTemp: DiffTextChunk[] = [];

  while (i > 0 || j > 0) {
    if (i > 0 && j > 0 && aTokens[i - 1] === bTokens[j - 1]) {
      aTemp.unshift({ type: 'equal', text: aTokens[i - 1] });
      bTemp.unshift({ type: 'equal', text: bTokens[j - 1] });
      i--;
      j--;
    } else if (j > 0 && (i === 0 || dp[i][j - 1] >= dp[i - 1][j])) {
      bTemp.unshift({ type: 'insert', text: bTokens[j - 1] });
      j--;
    } else if (i > 0) {
      aTemp.unshift({ type: 'delete', text: aTokens[i - 1] });
      i--;
    }
  }

  // Consolidate adjacent chunks of identical type
  const consolidate = (chunks: DiffTextChunk[]): DiffTextChunk[] => {
    const res: DiffTextChunk[] = [];
    for (const c of chunks) {
      const last = res[res.length - 1];
      if (last && last.type === c.type) {
        last.text += c.text;
      } else {
        res.push({ ...c });
      }
    }
    return res;
  };

  return {
    beforeChunks: consolidate(aTemp),
    afterChunks: consolidate(bTemp),
  };
}

/**
 * Calculate similarity between two articles based on caption and content
 */
export function calculateArticleSimilarity(a: ArticleNode, b: ArticleNode): number {
  if (a.id === b.id) return 1.0;
  let score = 0;

  // Caption match is very strong in legal drafting (e.g. 「休職」 or 「目的」)
  const capA = (a.caption || '').trim();
  const capB = (b.caption || '').trim();
  if (capA && capB) {
    if (capA === capB) score += 0.5;
    else if (capA.includes(capB) || capB.includes(capA)) score += 0.3;
  }

  // Content similarity (Jaccard on words/tokens)
  const textA = a.paragraphs.map((p) => p.content).join(' ');
  const textB = b.paragraphs.map((p) => p.content).join(' ');
  if (!textA && !textB) return score + 0.5;
  if (!textA || !textB) return score;

  const setA = new Set(textA.match(/[\u4e00-\u9faf]{2,}|[a-zA-Z0-9]{3,}/g) || []);
  const setB = new Set(textB.match(/[\u4e00-\u9faf]{2,}|[a-zA-Z0-9]{3,}/g) || []);

  if (setA.size === 0 || setB.size === 0) {
    return score + (textA === textB ? 0.5 : 0);
  }

  let intersection = 0;
  for (const word of setA) {
    if (setB.has(word)) intersection++;
  }
  const union = setA.size + setB.size - intersection;
  const jaccard = union > 0 ? intersection / union : 0;

  score += jaccard * 0.5;
  return Math.min(1.0, score);
}

/**
 * Automatically detect likely 繰下げ (shift) patterns by comparing articles
 */
export function detectRenumberingShifts(
  beforeArticles: ArticleNode[],
  afterArticles: ArticleNode[],
  beforeNumbers: Map<string, ComputedNumberInfo>
): RenumberShiftRule[] {
  const detected: RenumberShiftRule[] = [];
  if (beforeArticles.length === 0 || afterArticles.length === 0) return detected;

  // Search for an insertion point where afterArticles has +1 or +2 articles and subsequent
  // captions / text match closely with an offset
  const possibleOffsets = [1, 2, 3, -1, -2];

  for (const offset of possibleOffsets) {
    for (let i = 0; i < beforeArticles.length; i++) {
      const bArt = beforeArticles[i];
      const directSim = i < afterArticles.length ? calculateArticleSimilarity(bArt, afterArticles[i]) : 0;
      const targetAfterIndex = i + offset;

      if (targetAfterIndex >= 0 && targetAfterIndex < afterArticles.length) {
        const shiftedSim = calculateArticleSimilarity(bArt, afterArticles[targetAfterIndex]);

        // If shifted similarity is noticeably higher than direct similarity for several consecutive articles
        if (shiftedSim >= 0.4 && shiftedSim > directSim + 0.2) {
          // Check next 2 articles as well to confirm it's a trend, not a one-off
          let streak = 1;
          for (let step = 1; step <= 2; step++) {
            const nextB = i + step;
            const nextA = targetAfterIndex + step;
            if (nextB < beforeArticles.length && nextA < afterArticles.length) {
              const sSim = calculateArticleSimilarity(beforeArticles[nextB], afterArticles[nextA]);
              if (sSim >= 0.35) streak++;
            }
          }

          if (streak >= 2) {
            const bInfo = beforeNumbers.get(bArt.id);
            const bLabel = bInfo?.displayLabel ?? `第${i + 1}条`;
            const ruleId = `shift_${bArt.id}_${offset}`;
            if (!detected.some((r) => r.offset === offset && Math.abs(r.fromBeforeIndex - i) < 2)) {
              detected.push({
                id: ruleId,
                fromBeforeArticleId: bArt.id,
                fromBeforeIndex: i,
                fromBeforeLabel: bLabel,
                offset,
                note: `自動検出: ${bLabel}以降が ${offset > 0 ? `+${offset}条繰下げ` : `${offset}条繰上げ`} に一致`,
              });
            }
          }
        }
      }
    }
  }

  return detected;
}

/**
 * Main Diff Computation supporting:
 * - Smart Automatic Pairing
 * - Renumbering Shift Rules (繰下げ・繰上げ)
 * - Manual Alignment Overrides (手動結びつき整理)
 * - Underline / Deletion token highlighting for side-by-side display
 */
export function computeDocumentDiff(
  beforeDoc: LegalDocument,
  afterDoc: LegalDocument,
  options?: DocumentDiffOptions
): DocumentDiffResult {
  const beforeNumbers = computeDocumentNumbers(beforeDoc);
  const afterNumbers = computeDocumentNumbers(afterDoc);

  const beforeArticles = flattenArticles(beforeDoc.provisions);
  const afterArticles = flattenArticles(afterDoc.provisions);

  const beforeMap = new Map<string, ArticleNode>(beforeArticles.map((a) => [a.id, a]));
  const afterMap = new Map<string, ArticleNode>(afterArticles.map((a) => [a.id, a]));

  const beforeIndexMap = new Map<string, number>(beforeArticles.map((a, i) => [a.id, i]));
  const afterIndexMap = new Map<string, number>(afterArticles.map((a, i) => [a.id, i]));

  // Auto-detect renumbering shifts
  const detectedShifts = detectRenumberingShifts(beforeArticles, afterArticles, beforeNumbers);

  // Active shift rules: user-supplied rules take precedence
  const activeShiftRules = options?.shiftRules && options.shiftRules.length > 0
    ? options.shiftRules
    : [];

  // Active manual pair overrides
  const manualPairMap = new Map<string, string | null>();
  const reverseManualPairMap = new Map<string, string | null>();
  if (options?.manualPairs) {
    for (const pair of options.manualPairs) {
      if (pair.beforeArticleId) {
        manualPairMap.set(pair.beforeArticleId, pair.afterArticleId);
      }
      if (pair.afterArticleId) {
        reverseManualPairMap.set(pair.afterArticleId, pair.beforeArticleId);
      }
    }
  }

  // Determine pairing between beforeArticles and afterArticles
  const pairedAfterIds = new Set<string>();
  const pairedBeforeIds = new Set<string>();
  const pairs: { before?: ArticleNode; after?: ArticleNode; shift?: number }[] = [];

  // Step 1: Process manual pairs
  if (options?.manualPairs && options.manualPairs.length > 0) {
    for (const mp of options.manualPairs) {
      if (mp.beforeArticleId && mp.afterArticleId) {
        const b = beforeMap.get(mp.beforeArticleId);
        const a = afterMap.get(mp.afterArticleId);
        if (b && a) {
          const bIdx = beforeIndexMap.get(b.id) ?? 0;
          const aIdx = afterIndexMap.get(a.id) ?? 0;
          pairs.push({ before: b, after: a, shift: aIdx - bIdx });
          pairedBeforeIds.add(b.id);
          pairedAfterIds.add(a.id);
        }
      } else if (mp.beforeArticleId && !mp.afterArticleId) {
        // Explicitly marked as deleted
        const b = beforeMap.get(mp.beforeArticleId);
        if (b) {
          pairs.push({ before: b, after: undefined });
          pairedBeforeIds.add(b.id);
        }
      } else if (!mp.beforeArticleId && mp.afterArticleId) {
        // Explicitly marked as newly added
        const a = afterMap.get(mp.afterArticleId);
        if (a) {
          pairs.push({ before: undefined, after: a });
          pairedAfterIds.add(a.id);
        }
      }
    }
  }

  // Helper to determine offset for an article index based on shift rules
  const getOffsetForBeforeIndex = (idx: number): number => {
    let offset = 0;
    for (const rule of activeShiftRules) {
      if (idx >= rule.fromBeforeIndex) {
        offset = rule.offset; // apply rule
      }
    }
    return offset;
  };

  // Step 2: For beforeArticles not yet manually paired, apply Shift Rules or ID/Heuristic pairing
  for (let bIdx = 0; bIdx < beforeArticles.length; bIdx++) {
    const bArt = beforeArticles[bIdx];
    if (pairedBeforeIds.has(bArt.id)) continue;

    const offset = getOffsetForBeforeIndex(bIdx);

    if (offset !== 0) {
      // With offset rule active
      const candidateIndex = bIdx + offset;
      if (candidateIndex >= 0 && candidateIndex < afterArticles.length) {
        const candidateAfter = afterArticles[candidateIndex];
        if (!pairedAfterIds.has(candidateAfter.id)) {
          pairs.push({ before: bArt, after: candidateAfter, shift: offset });
          pairedBeforeIds.add(bArt.id);
          pairedAfterIds.add(candidateAfter.id);
          continue;
        }
      }
    }

    // Direct ID match if IDs are identical and no shift requested
    if (afterMap.has(bArt.id) && !pairedAfterIds.has(bArt.id)) {
      const aArt = afterMap.get(bArt.id)!;
      const aIdx = afterIndexMap.get(aArt.id) ?? bIdx;
      pairs.push({ before: bArt, after: aArt, shift: aIdx - bIdx });
      pairedBeforeIds.add(bArt.id);
      pairedAfterIds.add(aArt.id);
      continue;
    }

    // Smart heuristic: search for best matching afterArticle by caption / similarity
    let bestMatch: ArticleNode | null = null;
    let highestSim = 0.35; // threshold
    for (let aIdx = 0; aIdx < afterArticles.length; aIdx++) {
      const aArt = afterArticles[aIdx];
      if (pairedAfterIds.has(aArt.id)) continue;
      const sim = calculateArticleSimilarity(bArt, aArt);
      if (sim > highestSim) {
        highestSim = sim;
        bestMatch = aArt;
      }
    }

    if (bestMatch) {
      const aIdx = afterIndexMap.get(bestMatch.id) ?? bIdx;
      pairs.push({ before: bArt, after: bestMatch, shift: aIdx - bIdx });
      pairedBeforeIds.add(bArt.id);
      pairedAfterIds.add(bestMatch.id);
    } else {
      // Unpaired before article -> deleted
      pairs.push({ before: bArt, after: undefined });
      pairedBeforeIds.add(bArt.id);
    }
  }

  // Step 3: Any remaining afterArticles are newly added (新設)
  for (const aArt of afterArticles) {
    if (!pairedAfterIds.has(aArt.id)) {
      pairs.push({ before: undefined, after: aArt });
      pairedAfterIds.add(aArt.id);
    }
  }

  // Step 4: Sort pairs so they appear in natural reading order of the new/old documents
  pairs.sort((p1, p2) => {
    const idx1 = p1.after ? (afterIndexMap.get(p1.after.id) ?? 9999) : (p1.before ? (beforeIndexMap.get(p1.before.id) ?? 9999) : 0);
    const idx2 = p2.after ? (afterIndexMap.get(p2.after.id) ?? 9999) : (p2.before ? (beforeIndexMap.get(p2.before.id) ?? 9999) : 0);
    return idx1 - idx2;
  });

  // Step 5: Build final ArticleDiffItems
  const diffs: ArticleDiffItem[] = [];
  let added = 0;
  let deleted = 0;
  let modified = 0;
  let renumberedOnly = 0;
  let renumberedAndModified = 0;
  let unchanged = 0;

  for (let i = 0; i < pairs.length; i++) {
    const { before: bArt, after: aArt, shift } = pairs[i];
    const key = `pair_${bArt?.id || 'none'}_${aArt?.id || 'none'}_${i}`;

    if (!bArt && aArt) {
      // Newly added article
      added += 1;
      const aInfo = afterNumbers.get(aArt.id);
      const afterLabel = aInfo?.displayLabel ?? '条';
      const afterContent = stringifyArticle(aArt);
      const { afterChunks } = computeTextDiffChunks('', afterContent);

      diffs.push({
        key,
        afterArticleId: aArt.id,
        afterIndex: afterIndexMap.get(aArt.id),
        afterLabel,
        status: 'added',
        afterCaption: aArt.caption,
        beforeContent: '',
        afterContent,
        changeSummary: '新設条文',
        beforeChunks: [],
        afterChunks,
      });
    } else if (bArt && !aArt) {
      // Deleted article
      deleted += 1;
      const bInfo = beforeNumbers.get(bArt.id);
      const beforeLabel = bInfo?.displayLabel ?? '条';
      const beforeContent = stringifyArticle(bArt);
      const { beforeChunks } = computeTextDiffChunks(beforeContent, '');

      diffs.push({
        key,
        beforeArticleId: bArt.id,
        beforeIndex: beforeIndexMap.get(bArt.id),
        beforeLabel,
        status: 'deleted',
        beforeCaption: bArt.caption,
        beforeContent,
        afterContent: '',
        changeSummary: '条文削除・除却',
        beforeChunks,
        afterChunks: [],
      });
    } else if (bArt && aArt) {
      const bInfo = beforeNumbers.get(bArt.id);
      const aInfo = afterNumbers.get(aArt.id);
      const beforeLabel = bInfo?.displayLabel ?? '条';
      const afterLabel = aInfo?.displayLabel ?? '条';

      const beforeContent = stringifyArticle(bArt);
      const afterContent = stringifyArticle(aArt);

      const isCapChanged = (bArt.caption || '') !== (aArt.caption || '');
      const isDelChanged = Boolean(bArt.isDeleted) !== Boolean(aArt.isDeleted);
      const isContentChanged = beforeContent !== afterContent;
      const isRenumbered = beforeLabel !== afterLabel || (shift !== undefined && shift !== 0);

      const { beforeChunks, afterChunks } = computeTextDiffChunks(beforeContent, afterContent);

      let status: DiffItemStatus = 'unchanged';
      const reasons: string[] = [];

      if (isRenumbered && (isContentChanged || isCapChanged || isDelChanged)) {
        status = 'renumbered_and_modified';
        renumberedAndModified += 1;
        reasons.push(shift && shift > 0 ? `${shift}条繰下げ` : shift && shift < 0 ? `${Math.abs(shift)}条繰上げ` : '改番');
        if (isCapChanged) reasons.push('見出し改定');
        if (isContentChanged) reasons.push('本文改定');
      } else if (isRenumbered) {
        status = 'renumbered_only';
        renumberedOnly += 1;
        reasons.push(shift && shift > 0 ? `${shift}条繰下げ（内容不変）` : shift && shift < 0 ? `${Math.abs(shift)}条繰上げ` : '改番（内容同一）');
      } else if (isContentChanged || isCapChanged || isDelChanged) {
        status = 'modified';
        modified += 1;
        if (isCapChanged) reasons.push('見出し改定');
        if (isDelChanged) reasons.push(aArt.isDeleted ? '削除指定' : '復活');
        if (isContentChanged) reasons.push('本文改定');
      } else {
        status = 'unchanged';
        unchanged += 1;
      }

      diffs.push({
        key,
        beforeArticleId: bArt.id,
        afterArticleId: aArt.id,
        beforeIndex: beforeIndexMap.get(bArt.id),
        afterIndex: afterIndexMap.get(aArt.id),
        beforeLabel,
        afterLabel,
        status,
        renumberShift: shift,
        beforeCaption: bArt.caption,
        afterCaption: aArt.caption,
        beforeContent,
        afterContent,
        changeSummary: reasons.join('、') || undefined,
        beforeChunks,
        afterChunks,
      });
    }
  }

  return {
    beforeTitle: beforeDoc.meta.title,
    afterTitle: afterDoc.meta.title,
    beforeUpdatedAt: beforeDoc.updatedAt,
    afterUpdatedAt: afterDoc.updatedAt,
    stats: {
      added,
      deleted,
      modified,
      renumberedOnly,
      renumberedAndModified,
      unchanged,
    },
    detectedShifts,
    articleDiffs: diffs,
  };
}
