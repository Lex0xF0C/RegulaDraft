import { type NodeSpec, Schema } from 'prosemirror-model';
import { getStructureProfile } from '../utils/structureProfile';
import type { ContainerLevel, StructureProfile } from '../types/legal';

/**
 * 構造プロファイルからエディタ(ProseMirror)のスキーマを組み立てる。
 * 区分の入れ子・条の置き場はプロファイルの allowedChildLevels / articleAllowedIn から生成する。
 * 番号は文書に入れない(numbering.ts の結果を飾りとして表示する)。
 * 取込データがプロファイルに合わない場合も失わないよう、変換層は検査なしでノードを作る。
 */
export const CONTAINER_LEVELS: ContainerLevel[] = ['part', 'chapter', 'section', 'subsection', 'division'];

export const containerNodeName = (level: ContainerLevel) => `container_${level}`;

const idAttr = { default: '' };
const optional = { default: null as unknown };

export interface SchemaOptions {
  /**
   * true のとき、区分の入れ子・条の置き場をプロファイルで縛らない。
   * 編集中に文書を扱うエディタ用: プロファイルに合わない既存文書でも編集でき、違反は精査(構造監査)で示す。
   */
  permissive?: boolean;
}

export function buildSchema(profile: StructureProfile = getStructureProfile(), options: SchemaOptions = {}): Schema {
  const anyChild = `(${[...CONTAINER_LEVELS.map(containerNodeName), 'article'].join(' | ')})*`;
  const childExpr = (parent: ContainerLevel | 'root'): string => {
    if (options.permissive) return anyChild;
    const parts = profile.allowedChildLevels[parent].map(containerNodeName);
    if (profile.articleAllowedIn.includes(parent)) parts.push('article');
    return parts.length > 0 ? `(${parts.join(' | ')})*` : '';
  };

  const nodes: Record<string, NodeSpec> = {
    doc: { content: childExpr('root') || 'article*' },
    text: {},
    article: {
      content: 'article_caption paragraph+',
      attrs: { id: idAttr, isBranch: optional, manualBranch: optional, isDeleted: optional, semanticRole: optional },
      defining: true,
      toDOM: () => ['div', { class: 'pm-article' }, 0],
    },
    article_caption: { content: 'text*', marks: '', toDOM: () => ['p', { class: 'pm-caption' }, 0] },
    paragraph: {
      content: 'para_text item*',
      attrs: { id: idAttr, isDeleted: optional, inlineNodes: optional, inlineSnapshotText: optional },
      toDOM: () => ['div', { class: 'pm-para' }, 0],
    },
    para_text: { content: 'text*', marks: '', toDOM: () => ['p', { class: 'pm-ptext' }, 0] },
    item: {
      content: 'item_text item*',
      attrs: { id: idAttr, isBranch: optional, manualBranch: optional, isDeleted: optional, inlineNodes: optional, inlineSnapshotText: optional },
      toDOM: () => ['div', { class: 'pm-item' }, 0],
    },
    item_text: { content: 'text*', marks: '', toDOM: () => ['p', { class: 'pm-itext' }, 0] },
    container_title: { content: 'text*', marks: '', toDOM: () => ['h3', { class: 'pm-ctitle' }, 0] },
  };
  for (const level of CONTAINER_LEVELS) {
    const children = childExpr(level);
    nodes[containerNodeName(level)] = {
      content: children ? `container_title ${children}` : 'container_title',
      attrs: { id: idAttr, level: { default: level }, isBranch: optional, manualBranch: optional },
      toDOM: () => ['section', { class: 'pm-container' }, 0],
    };
  }
  // text ノードは inline グループ。title/caption 等は text* を直接持つ
  return new Schema({ nodes, marks: {} });
}
