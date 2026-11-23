import type { DefinedEntity, LegalDocument, StyleConfig } from '../types/legal';
import { STYLE_PRESETS } from '../utils/numbering';

export function createSeedDocuments(): LegalDocument[] {
  // =========================================================================
  // ① 【Tier 1: 基本・管理規程】 情報セキュリティ管理規程
  // =========================================================================
  const secMgmtDoc: LegalDocument = {
    id: 'doc_sec_mgmt',
    meta: {
      title: '情報セキュリティ管理規程',
      lawNum: '規程第10号',
      kind: 'regulation',
      lawType: 'CorporateRegulation',
      era: 'Reiwa',
      year: 8,
      num: '10',
      promulgationDate: '2026-04-01',
      effectiveDate: '2026-04-01',
      department: '情報セキュリティ統括部・法務コンプライアンス部',
      language: 'ja',
      enactingFormula: '',
    },
    style: structuredClone(STYLE_PRESETS.corporate_standard.config),
    preamble:
      '当社が事業活動において保有又は管理する情報資産の機密性、完全性及び可用性を確実に確保し、高度化するサイバー脅威から顧客情報及び経営資源を防衛するとともに、社会的信頼の向上に資するため、本規程を制定する。',
    status: 'active',
    regulationSystem: '情報セキュリティ（ISMS）',
    documentCategory: '基本規程',
    delegatedToDocIds: [
      'doc_sec_access',
      'doc_sec_physical',
      'doc_sec_network',
      'doc_sec_vendor',
      'doc_sec_incident',
    ],
    entities: [
      {
        id: 'ciso',
        name: '情報セキュリティ責任者',
        kind: 'role',
        definedArticleId: 'mgmt_art_3',
        definedArticleLabel: '第3条第1項第1号',
        definitionText:
          '全社的な情報セキュリティ方針の策定、対策の総括指揮及び重大インシデント時の緊急意思決定を行う役職（最高情報セキュリティ責任者・CISO）。',
        aliases: ['CISO', '情報統括責任者'],
        mandateArticleIds: ['mgmt_art_4', 'mgmt_art_6', 'mgmt_art_7'],
      },
      {
        id: 'sec_committee',
        name: '情報セキュリティ委員会',
        kind: 'organization',
        definedArticleId: 'mgmt_art_3',
        definedArticleLabel: '第3条第1項第2号',
        definitionText:
          '代表取締役、CISO及び主要部門長で構成され、全社的セキュリティ方針の審議及び重要施策を統括する常設機関。',
        aliases: ['情セキ委員会'],
        mandateArticleIds: ['mgmt_art_5'],
      },
      {
        id: 'info_asset',
        name: '情報資産',
        kind: 'term',
        definedArticleId: 'mgmt_art_3',
        definedArticleLabel: '第3条第1項第3号',
        definitionText:
          '電子データ、帳票、契約書面、情報システム及び通信設備を含む、業務上取り扱う一切の情報及びその記録媒体。',
        mandateArticleIds: ['mgmt_art_6'],
      },
      {
        id: 'secret_info',
        name: '秘密情報',
        kind: 'term',
        definedArticleId: 'mgmt_art_3',
        definedArticleLabel: '第3条第1項第4号',
        definitionText:
          '第6条の規定により「極秘」又は「社外秘」として格付けされた技術上、営業上及び個人データを含む非公開情報。',
        mandateArticleIds: ['mgmt_art_6'],
      },
    ],
    provisions: [
      {
        kind: 'container',
        id: 'mgmt_ch_1',
        level: 'chapter',
        title: '総則',
        children: [
          {
            kind: 'article',
            id: 'mgmt_art_1',
            caption: '目的',
            paragraphs: [
              {
                id: 'mgmt_art_1_p1',
                content:
                  'この規程は、当社における情報セキュリティ管理の基本方針、推進体制及び情報資産の取扱い基準を定めることにより、サイバー攻撃、不正アクセス、情報漏えいその他のリスクから情報資産を保護し、事業の健全な継続を図ることを目的とする。',
                items: [],
              },
            ],
          },
          {
            kind: 'article',
            id: 'mgmt_art_2',
            caption: '適用範囲',
            paragraphs: [
              {
                id: 'mgmt_art_2_p1',
                content:
                  'この規程は、役員、正社員、契約社員、パートタイマー及び派遣労働者を含むすべての従業員（以下「全従業員」という。）並びに当社の情報資産を利用する業務委託先に適用する。',
                items: [],
              },
            ],
          },
          {
            kind: 'article',
            id: 'mgmt_art_3',
            caption: '定義',
            semanticRole: 'definition',
            paragraphs: [
              {
                id: 'mgmt_art_3_p1',
                content: 'この規程において、次の各号に掲げる用語の意義は、当該各号に定めるところによる。',
                items: [
                  {
                    id: 'mgmt_art_3_i1',
                    content:
                      '情報セキュリティ責任者　全社的な情報セキュリティの統括、基本方針の策定及び対策の総合的推進を行う役職（CISO）をいう。',
                    children: [],
                  },
                  {
                    id: 'mgmt_art_3_i2',
                    content:
                      '情報セキュリティ委員会　全社のセキュリティ基本方針を審議決定するため、第5条の規定に基づき設置される常設の統括機関をいう。',
                    children: [],
                  },
                  {
                    id: 'mgmt_art_3_i3',
                    content:
                      '情報資産　業務上知り得た顧客データ、技術資料、契約書、帳票及びこれらを蓄積・処理する情報システム並びにネットワークインフラをいう。',
                    children: [],
                  },
                  {
                    id: 'mgmt_art_3_i4',
                    content:
                      '秘密情報　第6条の規定により「極秘」又は「社外秘」として格付けされた情報資産をいう。',
                    children: [],
                  },
                ],
              },
            ],
          },
        ],
      },
      {
        kind: 'container',
        id: 'mgmt_ch_2',
        level: 'chapter',
        title: '推進体制及び情報資産の管理',
        children: [
          {
            kind: 'article',
            id: 'mgmt_art_4',
            caption: '体制及び責任者',
            paragraphs: [
              {
                id: 'mgmt_art_4_p1',
                content:
                  '取締役会は、役員の中から情報セキュリティ責任者（以下「CISO」という。）を任命し、全社的な情報セキュリティ管理体制を統轄させるものとする。',
                items: [],
              },
              {
                id: 'mgmt_art_4_p2',
                content:
                  'CISOは、社内の情報セキュリティに関する最高責任者として、規程の制定改廃の具申、教育の実施、並びに重大なセキュリティ事案発生時における即時停止及び緊急措置を命ずる権限を有する。',
                items: [],
              },
            ],
          },
          {
            kind: 'article',
            id: 'mgmt_art_5',
            caption: '情報セキュリティ委員会',
            paragraphs: [
              {
                id: 'mgmt_art_5_p1',
                content:
                  '全社的なセキュリティ方針の審議及び重要事項の決定を行うため、情報セキュリティ委員会（以下「委員会」という。）を設置する。',
                items: [],
              },
              {
                id: 'mgmt_art_5_p2',
                content:
                  '委員会はCISOを委員長とし、各部門の情報セキュリティ推進責任者をもって構成し、原則として四半期に1回開催する。',
                items: [],
              },
            ],
          },
          {
            kind: 'article',
            id: 'mgmt_art_6',
            caption: '情報資産の分類及び取扱基準',
            paragraphs: [
              {
                id: 'mgmt_art_6_p1',
                content:
                  '全従業員は、取り扱う情報資産の重要度及び機密性に応じて、次の区分に従い適切に格付けを行い、これに応じた保護措置を講じなければならない。',
                items: [
                  {
                    id: 'mgmt_art_6_i1',
                    content:
                      '極秘（Top Secret）　漏えい又は滅失により会社の存立、極めて重大な信用失墜若しくは法的責任を生ずる情報（未公表決算情報、極秘研究開発データ等）。',
                    children: [],
                  },
                  {
                    id: 'mgmt_art_6_i2',
                    content:
                      '社外秘（Confidential）　関係者以外の社外への開示が禁止され、漏えいにより損害が生ずる情報（顧客個人データ、社内契約書、人事考課情報等）。',
                    children: [],
                  },
                  {
                    id: 'mgmt_art_6_i3',
                    content:
                      '社内限定（Internal Use）　社外への無断配布は禁止されるが、社内での共有が原則として認められる情報（社内通達、標準業務マニュアル等）。',
                    children: [],
                  },
                  {
                    id: 'mgmt_art_6_i4',
                    content:
                      '一般公開（Public）　プレスリリース、会社案内等、社外への公開を前提とした情報。',
                    children: [],
                  },
                ],
              },
            ],
          },
        ],
      },
      {
        kind: 'container',
        id: 'mgmt_ch_3',
        level: 'chapter',
        title: '個別規程への委任',
        children: [
          {
            kind: 'article',
            id: 'mgmt_art_7',
            caption: 'アクセス管理に関する委任',
            semanticRole: 'delegation',
            paragraphs: [
              {
                id: 'mgmt_art_7_p1',
                content:
                  '情報システム、ネットワーク及びデータベースに対するアカウントの発行、パスワード認証基準、特権IDの管理並びに棚卸しに関する具体的な基準は、別に定める「アクセス管理規程」によるものとする。',
                items: [],
              },
            ],
          },
          {
            kind: 'article',
            id: 'mgmt_art_8',
            caption: '物理的セキュリティに関する委任',
            semanticRole: 'delegation',
            paragraphs: [
              {
                id: 'mgmt_art_8_p1',
                content:
                  '執務室及びサーバ室への入退室管理、セキュリティ区域のゾーニング、並びにPC・記録媒体の社外持ち出し制限については、別に定める「物理的セキュリティ管理規程」によるものとする。',
                items: [],
              },
            ],
          },
          {
            kind: 'article',
            id: 'mgmt_art_9',
            caption: '端末及びネットワーク管理に関する委任',
            semanticRole: 'delegation',
            paragraphs: [
              {
                id: 'mgmt_art_9_p1',
                content:
                  '業務用PC・スマートフォンの利用基準、私物端末（BYOD）の禁止、社内ネットワーク接続並びにクラウドサービス・生成AIの利用基準については、別に定める「端末・ネットワーク管理規程」によるものとする。',
                items: [],
              },
            ],
          },
          {
            kind: 'article',
            id: 'mgmt_art_10',
            caption: '委託先管理に関する委任',
            semanticRole: 'delegation',
            paragraphs: [
              {
                id: 'mgmt_art_10_p1',
                content:
                  '業務の外部委託における委託先の選定審査、契約締結時のセキュリティ義務、再委託の制限並びに定期監査に関する基準は、別に定める「委託先管理規程」によるものとする。',
                items: [],
              },
            ],
          },
          {
            kind: 'article',
            id: 'mgmt_art_11',
            caption: 'インシデント対応に関する委任',
            semanticRole: 'delegation',
            paragraphs: [
              {
                id: 'mgmt_art_11_p1',
                content:
                  '情報漏えい、不正アクセスその他のセキュリティ事故が発生し、又は発生するおそれがある場合の初動対応、緊急連絡、原因究明及び事業継続（BCP）体制については、別に定める「情報セキュリティインシデント対応規程」によるものとする。',
                items: [],
              },
            ],
          },
        ],
      },
      {
        kind: 'container',
        id: 'mgmt_ch_4',
        level: 'chapter',
        title: '監査、教育及び罰則',
        children: [
          {
            kind: 'article',
            id: 'mgmt_art_12',
            caption: '教育及び訓練',
            paragraphs: [
              {
                id: 'mgmt_art_12_p1',
                content:
                  'CISOは、全従業員を対象として、年1回以上の情報セキュリティ教育及び標的型攻撃メール訓練を実施しなければならない。',
                items: [],
              },
            ],
          },
          {
            kind: 'article',
            id: 'mgmt_art_13',
            caption: '内部監査及び是正',
            paragraphs: [
              {
                id: 'mgmt_art_13_p1',
                content:
                  '内部監査室は、情報セキュリティ管理の運用状況について定期的に内部監査を実施し、その結果を代表取締役及びCISOに報告しなければならない。',
                items: [],
              },
            ],
          },
          {
            kind: 'article',
            id: 'mgmt_art_14',
            caption: '違反に対する制裁',
            semanticRole: 'penalty',
            paragraphs: [
              {
                id: 'mgmt_art_14_p1',
                content:
                  '従業員が故意又は重大な過失によりこの規程又は下位規程に違反したときは、就業規則に定めるところにより懲戒処分に付するものとし、これにより会社に損害を与えた場合は賠償を請求することがある。',
                items: [],
              },
            ],
          },
        ],
      },
    ],
    supplProvisions: [
      {
        id: 'mgmt_suppl_1',
        title: '附則（令和8年4月1日規程第10号）',
        amendLawNum: '規程第10号',
        articles: [],
        paragraphs: [
          {
            id: 'mgmt_suppl_1_p1',
            content: 'この規程は、令和8年4月1日から施行する。',
            items: [],
          },
        ],
      },
    ],
    appendices: [],
    citations: [
      {
        id: 'cite_mgmt_to_access',
        sourceArticleId: 'mgmt_art_7',
        phrase: 'アクセス管理規程',
        targetType: 'external_regulation',
        targetDocId: 'doc_sec_access',
        targetDocTitle: 'アクセス管理規程',
        targetArticleRef: '第1条（目的）',
        note: 'Tier 2 運用規程への権限委任',
      },
      {
        id: 'cite_mgmt_to_phys',
        sourceArticleId: 'mgmt_art_8',
        phrase: '物理的セキュリティ管理規程',
        targetType: 'external_regulation',
        targetDocId: 'doc_sec_physical',
        targetDocTitle: '物理的セキュリティ管理規程',
        targetArticleRef: '第1条（目的）',
        note: 'Tier 2 運用規程への施設管理委任',
      },
      {
        id: 'cite_mgmt_to_net',
        sourceArticleId: 'mgmt_art_9',
        phrase: '端末・ネットワーク管理規程',
        targetType: 'external_regulation',
        targetDocId: 'doc_sec_network',
        targetDocTitle: '端末・ネットワーク管理規程',
        targetArticleRef: '第1条（目的）',
        note: 'Tier 2 運用規程へのITインフラ委任',
      },
      {
        id: 'cite_mgmt_to_vendor',
        sourceArticleId: 'mgmt_art_10',
        phrase: '委託先管理規程',
        targetType: 'external_regulation',
        targetDocId: 'doc_sec_vendor',
        targetDocTitle: '委託先管理規程',
        targetArticleRef: '第1条（目的）',
        note: 'Tier 2 運用規程へのサードパーティ管理委任',
      },
      {
        id: 'cite_mgmt_to_inc',
        sourceArticleId: 'mgmt_art_11',
        phrase: '情報セキュリティインシデント対応規程',
        targetType: 'external_regulation',
        targetDocId: 'doc_sec_incident',
        targetDocTitle: '情報セキュリティインシデント対応規程',
        targetArticleRef: '第1条（目的）',
        note: 'Tier 3 緊急規程へのBCP委任',
      },
      {
        id: 'cite_mgmt_to_wr_penalty',
        sourceArticleId: 'mgmt_art_14',
        phrase: '就業規則',
        targetType: 'external_regulation',
        targetDocId: 'doc_workrules',
        targetDocTitle: '就業規則',
        targetArticleId: 'wr_art_15',
        targetArticleRef: '懲戒処分',
        note: '情報セキュリティ違反に対する懲戒処分の根拠規程',
      },
    ],
    revisions: [],
    updatedAt: '2026-04-01T09:00:00.000Z',
  };

  // =========================================================================
  // ② 【Tier 2: 運用管理規程】 アクセス管理規程
  // =========================================================================
  const secAccessDoc: LegalDocument = {
    id: 'doc_sec_access',
    meta: {
      title: 'アクセス管理規程',
      lawNum: '規程第11号',
      kind: 'regulation',
      lawType: 'CorporateRegulation',
      era: 'Reiwa',
      year: 8,
      num: '11',
      promulgationDate: '2026-04-01',
      effectiveDate: '2026-04-01',
      department: '情報セキュリティ統括部・情報システム部',
      language: 'ja',
      enactingFormula: '',
    },
    style: structuredClone(STYLE_PRESETS.corporate_standard.config),
    preamble:
      '情報セキュリティ管理規程第7条の規定に基づき、社内情報システム、クラウド基盤及びネットワークにおける不正アクセスの防止並びにアカウントの厳格な統制を期するため、本規程を定める。',
    status: 'active',
    regulationSystem: '情報セキュリティ（ISMS）',
    documentCategory: '個別規程',
    delegatedFromDocId: 'doc_sec_mgmt',
    entities: [
      {
        id: 'user_account',
        name: '個別利用者ID',
        kind: 'term',
        definedArticleId: 'acc_art_3',
        definedArticleLabel: '第3条第1項第1号',
        definitionText: '特定の従業員又は利用者に1対1で割り当てられた一意の識別子。',
      },
      {
        id: 'privileged_account',
        name: '特権ID',
        kind: 'role',
        definedArticleId: 'acc_art_3',
        definedArticleLabel: '第3条第1項第2号',
        definitionText:
          'システム管理者権限、root権限、データベース管理者権限等、広範な設定変更や全データ参照権限を有するアカウント。',
        mandateArticleIds: ['acc_art_6'],
      },
      {
        id: 'mfa',
        name: '多要素認証',
        kind: 'term',
        definedArticleId: 'acc_art_3',
        definedArticleLabel: '第3条第1項第3号',
        definitionText:
          '知識情報（パスワード等）、所持情報（ワンタイムパスワードトークン、認証アプリ等）、生体情報の3要素のうち2つ以上を組み合わせて本人性を確認する方式（MFA）。',
      },
    ],
    provisions: [
      {
        kind: 'container',
        id: 'acc_ch_1',
        level: 'chapter',
        title: '総則',
        children: [
          {
            kind: 'article',
            id: 'acc_art_1',
            caption: '目的',
            paragraphs: [
              {
                id: 'acc_art_1_p1',
                content:
                  'この規程は、情報セキュリティ管理規程第7条の委任に基づき、当社が管理する情報システム及びネットワークに対するアカウントの登録、利用基準、特権IDの管理並びにアクセス権の棚卸しに関する事項を定め、不正アクセスの発生を防止することを目的とする。',
                items: [],
              },
            ],
          },
          {
            kind: 'article',
            id: 'acc_art_2',
            caption: '適用範囲',
            paragraphs: [
              {
                id: 'acc_art_2_p1',
                content:
                  'この規程は、当社のすべての情報システム、業務アプリケーション、データベース、ネットワーク機器及び外部クラウドサービスに対するアクセスに適用する。',
                items: [],
              },
            ],
          },
          {
            kind: 'article',
            id: 'acc_art_3',
            caption: '定義',
            semanticRole: 'definition',
            paragraphs: [
              {
                id: 'acc_art_3_p1',
                content: 'この規程において、次の各号に掲げる用語の意義は、当該各号に定めるところによる。',
                items: [
                  {
                    id: 'acc_art_3_i1',
                    content: '個別利用者ID　利用者を一意に特定するために1人に1つ付与される識別符号をいう。',
                    children: [],
                  },
                  {
                    id: 'acc_art_3_i2',
                    content:
                      '特権ID　システムの導入、設定変更、ユーザー管理又は監査ログの閲覧等を行うことができる管理者権限を有するアカウントをいう。',
                    children: [],
                  },
                  {
                    id: 'acc_art_3_i3',
                    content:
                      '多要素認証　パスワードのほかに、ワンタイムパスワード、認証用スマートフォンアプリ等の所持情報又は生体情報を用いて本人確認を行う方式をいう。',
                    children: [],
                  },
                ],
              },
            ],
          },
        ],
      },
      {
        kind: 'container',
        id: 'acc_ch_2',
        level: 'chapter',
        title: 'アカウント発行及び認証基準',
        children: [
          {
            kind: 'article',
            id: 'acc_art_4',
            caption: 'アカウントの発行及び共有の禁止',
            paragraphs: [
              {
                id: 'acc_art_4_p1',
                content:
                  'アカウントの発行を受けようとする者は、所属長の承認を得た上でシステム管理者に申請しなければならない。',
                items: [],
              },
              {
                id: 'acc_art_4_p2',
                content:
                  'アカウントは個人固有のものとし、同一のアカウントを複数人で共有してはならない。業務上のやむを得ない事由により共有アカウントを利用する場合は、事前にCISOの書面による承認を受けなければならない。',
                items: [],
              },
            ],
          },
          {
            kind: 'article',
            id: 'acc_art_5',
            caption: 'パスワード設定基準及び多要素認証',
            paragraphs: [
              {
                id: 'acc_art_5_p1',
                content:
                  '利用者は、パスワードを設定するに当たっては、次の要件を満たさなければならない。',
                items: [
                  {
                    id: 'acc_art_5_i1',
                    content: '長さは12文字以上とし、英大文字、英小文字、数字及び記号のうち3種以上を組み合わせること。',
                    children: [],
                  },
                  {
                    id: 'acc_art_5_i2',
                    content: '氏名、生年月日、辞書に掲載されている単語等、推測が容易な文字列を用いないこと。',
                    children: [],
                  },
                  {
                    id: 'acc_art_5_i3',
                    content: '他の私的サービス又は別システムと同一のパスワードを使い回さないこと。',
                    children: [],
                  },
                ],
              },
              {
                id: 'acc_art_5_p2',
                content:
                  '社外からアクセスするすべてのクラウドサービス及び社内基幹システムへのログインにおいては、多要素認証（MFA）を必須とする。',
                items: [],
              },
            ],
          },
        ],
      },
      {
        kind: 'container',
        id: 'acc_ch_3',
        level: 'chapter',
        title: '特権ID管理及びアクセス権棚卸し',
        children: [
          {
            kind: 'article',
            id: 'acc_art_6',
            caption: '特権IDの厳格管理',
            paragraphs: [
              {
                id: 'acc_art_6_p1',
                content:
                  'システム管理者は、特権IDの利用者を業務上真に必要な最小限の担当者に限定し、特権ID管理台帳により管理しなければならない。',
                items: [],
              },
              {
                id: 'acc_art_6_p2',
                content:
                  '特権IDによる保守作業を実施するときは、事前の作業申請及び承認を必須とし、作業終了後は速やかにログを採取して不正利用の有無を点検しなければならない。',
                items: [],
              },
            ],
          },
          {
            kind: 'article',
            id: 'acc_art_7',
            caption: 'アカウントの棚卸し及び削除',
            paragraphs: [
              {
                id: 'acc_art_7_p1',
                content:
                  'システム管理者は、四半期に1回、全システムのアカウント及び付与されたアクセス権の棚卸しを実施し、不要なアカウントが存在しないことを確認しなければならない。',
                items: [],
              },
              {
                id: 'acc_art_7_p2',
                content:
                  '従業員が退職、休職又は出向したときは、人事担当部門は直ちにシステム管理者に通知し、システム管理者は24時間以内に当該アカウントを停止又は削除しなければならない。',
                items: [],
              },
            ],
          },
          {
            kind: 'article',
            id: 'acc_art_8',
            caption: 'アクセスログの保存及び監査',
            paragraphs: [
              {
                id: 'acc_art_8_p1',
                content:
                  'システム管理者は、利用者のログイン、ログアウト、特権操作及び重要データへのアクセス記録（アクセスログ）を少なくとも1年間保存しなければならない。',
                items: [],
              },
            ],
          },
        ],
      },
    ],
    supplProvisions: [
      {
        id: 'acc_suppl_1',
        title: '附則（令和8年4月1日規程第11号）',
        amendLawNum: '規程第11号',
        articles: [],
        paragraphs: [
          {
            id: 'acc_suppl_1_p1',
            content: 'この規程は、令和8年4月1日から施行する。',
            items: [],
          },
        ],
      },
    ],
    appendices: [],
    citations: [
      {
        id: 'cite_acc_to_mgmt',
        sourceArticleId: 'acc_art_1',
        phrase: '情報セキュリティ管理規程第7条',
        targetType: 'external_regulation',
        targetDocId: 'doc_sec_mgmt',
        targetDocTitle: '情報セキュリティ管理規程',
        targetArticleRef: '第7条（アクセス管理に関する委任）',
        note: '上位基本規程の委任規定への準拠',
      },
    ],
    revisions: [],
    updatedAt: '2026-04-01T09:00:00.000Z',
  };

  // =========================================================================
  // ③ 【Tier 2: 運用管理規程】 物理的セキュリティ管理規程
  // =========================================================================
  const secPhysicalDoc: LegalDocument = {
    id: 'doc_sec_physical',
    meta: {
      title: '物理的セキュリティ管理規程',
      lawNum: '規程第12号',
      kind: 'regulation',
      lawType: 'CorporateRegulation',
      era: 'Reiwa',
      year: 8,
      num: '12',
      promulgationDate: '2026-04-01',
      effectiveDate: '2026-04-01',
      department: '総務部・情報セキュリティ統括部',
      language: 'ja',
      enactingFormula: '',
    },
    style: structuredClone(STYLE_PRESETS.corporate_standard.config),
    preamble:
      '情報セキュリティ管理規程第8条の規定に基づき、オフィス執務室、データセンター及び通信施設への物理的な不正侵入、情報資産の盗難・紛失及び破損を防止するため、本規程を定める。',
    status: 'active',
    regulationSystem: '情報セキュリティ（ISMS）',
    documentCategory: '個別規程',
    delegatedFromDocId: 'doc_sec_mgmt',
    entities: [
      {
        id: 'security_zone',
        name: 'セキュリティ区域',
        kind: 'term',
        definedArticleId: 'phy_art_3',
        definedArticleLabel: '第3条第1項',
        definitionText: '重要度及び機密性に応じてゾーニングされた執務室、サーバ室等の防護区画。',
      },
      {
        id: 'clear_desk',
        name: 'クリアデスク・クリアスクリーン',
        kind: 'term',
        definedArticleId: 'phy_art_6',
        definedArticleLabel: '第6条第1項',
        definitionText:
          '離席時又は退社時に、机上に書類を放置せず施錠保管し、かつPC画面をロックして情報の覗き見を防止する運用規律。',
      },
    ],
    provisions: [
      {
        kind: 'container',
        id: 'phy_ch_1',
        level: 'chapter',
        title: '総則及びセキュリティ区域',
        children: [
          {
            kind: 'article',
            id: 'phy_art_1',
            caption: '目的',
            paragraphs: [
              {
                id: 'phy_art_1_p1',
                content:
                  'この規程は、情報セキュリティ管理規程第8条の委任に基づき、当社施設への入退館管理、執務室及びサーバ室の物理的保護、並びに情報機器・記録媒体の社外持ち出し基準を定め、情報資産の物理的な破壊、盗難及び覗き見を防止することを目的とする。',
                items: [],
              },
            ],
          },
          {
            kind: 'article',
            id: 'phy_art_2',
            caption: '適用範囲',
            paragraphs: [
              {
                id: 'phy_art_2_p1',
                content:
                  'この規程は、本社、各支社、営業所、データセンターその他当社の管理下にあるすべての事業所及び敷地に適用する。',
                items: [],
              },
            ],
          },
          {
            kind: 'article',
            id: 'phy_art_3',
            caption: 'セキュリティ区域の区分',
            paragraphs: [
              {
                id: 'phy_art_3_p1',
                content:
                  '総務部長及びCISOは、社屋内の各区域を次の3区分にゾーニングし、適切な入退室境界措置を講じなければならない。',
                items: [
                  {
                    id: 'phy_art_3_i1',
                    content:
                      '第1区域（受付・共用区域）　来訪者が立ち入ることのできるエントランス及び応接室等の共用エリア。',
                    children: [],
                  },
                  {
                    id: 'phy_art_3_i2',
                    content:
                      '第2区域（一般執務区域）　社員証又はセキュリティカードにより認証された従業員のみが立入可能な執務エリア。',
                    children: [],
                  },
                  {
                    id: 'phy_art_3_i3',
                    content:
                      '第3区域（重要防護区域）　サーバ室、通信機械室及び重要機密文書保管庫等の高度防護エリア。',
                    children: [],
                  },
                ],
              },
            ],
          },
        ],
      },
      {
        kind: 'container',
        id: 'phy_ch_2',
        level: 'chapter',
        title: '入退室管理及び施設防護',
        children: [
          {
            kind: 'article',
            id: 'phy_art_4',
            caption: '入退室手続及び来訪者管理',
            paragraphs: [
              {
                id: 'phy_art_4_p1',
                content:
                  '従業員は、社屋内に所在するときは、常に社員証を胸元に着用しなければならない。',
                items: [],
              },
              {
                id: 'phy_art_4_p2',
                content:
                  '第2区域に来訪者を招じ入れるときは、受付にて来訪者記録簿に記帳させ、ビジターカードを貸与するとともに、社内滞在中は担当従業員が常時同伴しなければならない。',
                items: [],
              },
              {
                id: 'phy_art_4_p3',
                content:
                  '第3区域（サーバ室等）への立入りは、CISOがあらかじめ指定したシステム管理者に限り許可し、電子錠による生体認証ログ又はカード履歴を保存しなければならない。',
                items: [],
              },
            ],
          },
        ],
      },
      {
        kind: 'container',
        id: 'phy_ch_3',
        level: 'chapter',
        title: '機器・媒体の持ち出し及びクリアデスク',
        children: [
          {
            kind: 'article',
            id: 'phy_art_5',
            caption: '端末及び記録媒体の持ち出し制限',
            paragraphs: [
              {
                id: 'phy_art_5_p1',
                content:
                  'ノートPC、タブレット、スマートフォン、USBメモリその他電子データを記録した媒体を事業所外に持ち出そうとする者は、あらかじめ持ち出し申請書により部門長の承認を得なければならない。',
                items: [],
              },
              {
                id: 'phy_art_5_p2',
                content:
                  '社外へ持ち出す端末及び外部記憶媒体は、内蔵ストレージ全体が会社指定の暗号化方式（BitLocker、FileVault等）により暗号化されていなければならない。',
                items: [],
              },
            ],
          },
          {
            kind: 'article',
            id: 'phy_art_6',
            caption: 'クリアデスク及びクリアスクリーンの徹底',
            paragraphs: [
              {
                id: 'phy_art_6_p1',
                content:
                  '従業員は、自席を離れるときは、PCの画面をロック状態にしなければならない。設定により5分以上無操作のときは自動ロックが作動するように構成するものとする。',
                items: [],
              },
              {
                id: 'phy_art_6_p2',
                content:
                  '退社時には、秘密情報を含む書類、ノートPC及び記録媒体を机上に放置せず、鍵のかかるキャビネット又は引き出しに施錠保管しなければならない。',
                items: [],
              },
            ],
          },
          {
            kind: 'article',
            id: 'phy_art_7',
            caption: '機器及び媒体の廃棄手続',
            paragraphs: [
              {
                id: 'phy_art_7_p1',
                content:
                  'ハードディスク、SSDその他の電磁的記録媒体を廃棄又はリース返却するときは、専用消去ソフトウェアによる上書き消去又は物理的破砕を行い、データ消去証明書を徴収して5年間保管しなければならない。',
                items: [],
              },
            ],
          },
        ],
      },
    ],
    supplProvisions: [
      {
        id: 'phy_suppl_1',
        title: '附則（令和8年4月1日規程第12号）',
        amendLawNum: '規程第12号',
        articles: [],
        paragraphs: [
          {
            id: 'phy_suppl_1_p1',
            content: 'この規程は、令和8年4月1日から施行する。',
            items: [],
          },
        ],
      },
    ],
    appendices: [],
    citations: [
      {
        id: 'cite_phy_to_mgmt',
        sourceArticleId: 'phy_art_1',
        phrase: '情報セキュリティ管理規程第8条',
        targetType: 'external_regulation',
        targetDocId: 'doc_sec_mgmt',
        targetDocTitle: '情報セキュリティ管理規程',
        targetArticleRef: '第8条（物理的セキュリティに関する委任）',
        note: '上位基本規程の物理的防護委任',
      },
    ],
    revisions: [],
    updatedAt: '2026-04-01T09:00:00.000Z',
  };

  // =========================================================================
  // ④ 【Tier 2: 運用管理規程】 端末・ネットワーク管理規程
  // =========================================================================
  const secNetworkDoc: LegalDocument = {
    id: 'doc_sec_network',
    meta: {
      title: '端末・ネットワーク管理規程',
      lawNum: '規程第13号',
      kind: 'regulation',
      lawType: 'CorporateRegulation',
      era: 'Reiwa',
      year: 8,
      num: '13',
      promulgationDate: '2026-04-01',
      effectiveDate: '2026-04-01',
      department: '情報セキュリティ統括部・インフラ基盤部',
      language: 'ja',
      enactingFormula: '',
    },
    style: structuredClone(STYLE_PRESETS.corporate_standard.config),
    preamble:
      '情報セキュリティ管理規程第9条の規定に基づき、社内ネットワークインフラ、端末エンドポイント及びクラウド環境におけるサイバー攻撃の防御、私物端末の統制並びに生成AI等の安全な利用基準を定める。',
    status: 'active',
    regulationSystem: '情報セキュリティ（ISMS）',
    documentCategory: '個別規程',
    delegatedFromDocId: 'doc_sec_mgmt',
    entities: [
      {
        id: 'byod',
        name: '私物端末',
        kind: 'term',
        definedArticleId: 'net_art_3',
        definedArticleLabel: '第3条第1項第1号',
        definitionText:
          '従業員個人が所有するPC、スマートフォン、タブレット等の情報通信機器（BYOD）。',
      },
      {
        id: 'edr',
        name: 'エンドポイント検知応答（EDR）',
        kind: 'term',
        definedArticleId: 'net_art_3',
        definedArticleLabel: '第3条第1項第2号',
        definitionText:
          '端末上の不正な挙動をリアルタイムで検知し、インシデント発生時に遠隔隔離等を行うセキュリティソフトウェア。',
      },
      {
        id: 'gen_ai',
        name: '生成AIサービス',
        kind: 'concept',
        definedArticleId: 'net_art_3',
        definedArticleLabel: '第3条第1項第3号',
        definitionText:
          '大規模言語モデル（LLM）等を用いて文章、画像又はプログラムコードを自動生成する外部クラウドAIツール。',
        mandateArticleIds: ['net_art_7'],
      },
    ],
    provisions: [
      {
        kind: 'container',
        id: 'net_ch_1',
        level: 'chapter',
        title: '総則及び私物端末の利用禁止',
        children: [
          {
            kind: 'article',
            id: 'net_art_1',
            caption: '目的',
            paragraphs: [
              {
                id: 'net_art_1_p1',
                content:
                  'この規程は、情報セキュリティ管理規程第9条の委任に基づき、業務用端末、社内ネットワーク及びクラウドサービスの利用基準を定め、マルウェア感染、不正通信及び情報流出を防止することを目的とする。',
                items: [],
              },
            ],
          },
          {
            kind: 'article',
            id: 'net_art_2',
            caption: '適用範囲',
            paragraphs: [
              {
                id: 'net_art_2_p1',
                content:
                  'この規程は、会社支給端末、社内LAN、Wi-Fi環境、VPN、SaaSクラウド及び生成AIサービスを利用する全従業員に適用する。',
                items: [],
              },
            ],
          },
          {
            kind: 'article',
            id: 'net_art_3',
            caption: '定義',
            semanticRole: 'definition',
            paragraphs: [
              {
                id: 'net_art_3_p1',
                content: 'この規程において、次の各号に掲げる用語の意義は、当該各号に定めるところによる。',
                items: [
                  {
                    id: 'net_art_3_i1',
                    content: '私物端末　従業員個人が所有するノートPC、スマートフォン及びタブレット端末をいう。',
                    children: [],
                  },
                  {
                    id: 'net_art_3_i2',
                    content: 'EDR　端末内の不審な挙動を常時監視し、攻撃を自動検知・隔離するエンドポイント防護機能をいう。',
                    children: [],
                  },
                  {
                    id: 'net_art_3_i3',
                    content:
                      '生成AIサービス　対話型AI、画像生成AIその他プロンプト入力に基づき出力を生成するクラウドサービスをいう。',
                    children: [],
                  },
                ],
              },
            ],
          },
          {
            kind: 'article',
            id: 'net_art_4',
            caption: '私物端末（BYOD）の原則利用禁止',
            paragraphs: [
              {
                id: 'net_art_4_p1',
                content:
                  '従業員は、私物端末を業務に使用し、又は会社の情報資産を私物端末内に保存してはならない。また、私物端末を社内ネットワーク（有線LAN及び業務用Wi-Fi）に接続してはならない。',
                items: [],
              },
              {
                id: 'net_art_4_p2',
                content:
                  '前項の規定にかかわらず、会社指定のMDM（モバイル端末管理）エージェントを導入し、CISOが個別に許可したスマートフォンに限り、例外的に業務連絡用としての利用を認めることがある。',
                items: [],
              },
            ],
          },
        ],
      },
      {
        kind: 'container',
        id: 'net_ch_2',
        level: 'chapter',
        title: '端末セキュリティ及びネットワーク利用',
        children: [
          {
            kind: 'article',
            id: 'net_art_5',
            caption: '会社支給端末の管理基準',
            paragraphs: [
              {
                id: 'net_art_5_p1',
                content:
                  '会社支給のPC及びスマートデバイスには、会社指定のEDR及びウイルス対策ソフトウェアを常時稼働させなければならず、利用者がこれを停止してはならない。',
                items: [],
              },
              {
                id: 'net_art_5_p2',
                content:
                  'OS及び導入済みソフトウェアのセキュリティパッチは自動更新を有効とし、配信後速やかに適用しなければならない。',
                items: [],
              },
              {
                id: 'net_art_5_p3',
                content:
                  '利用者は、業務上承認されていないフリーソフト、P2Pファイル共有ソフトその他の未承認ソフトウェアを端末にインストールしてはならない。',
                items: [],
              },
            ],
          },
          {
            kind: 'article',
            id: 'net_art_6',
            caption: 'ネットワーク接続及び遠隔アクセス',
            paragraphs: [
              {
                id: 'net_art_6_p1',
                content:
                  '自宅又は外出先から社内ネットワーク又は業務システムにアクセスするときは、会社指定の暗号化VPN又はZero Trust Network Access（ZTNA）を経由しなければならない。',
                items: [],
              },
              {
                id: 'net_art_6_p2',
                content:
                  'パスワード暗号化の施されていない公衆無線LAN（フリーWi-Fi）に業務端末を直接接続して業務を行ってはならない。',
                items: [],
              },
            ],
          },
        ],
      },
      {
        kind: 'container',
        id: 'net_ch_3',
        level: 'chapter',
        title: 'クラウドサービス及び生成AIの利用統制',
        children: [
          {
            kind: 'article',
            id: 'net_art_7',
            caption: 'クラウドサービス及び生成AIの利用基準',
            paragraphs: [
              {
                id: 'net_art_7_p1',
                content:
                  '業務において新たなクラウドサービス（SaaS、PaaS、IaaS）を利用しようとする部門は、事前にシステム管理者に利用申請を行い、セキュリティ適合性の審査を受けなければならない。',
                items: [],
              },
              {
                id: 'net_art_7_p2',
                content:
                  '生成AIサービスを利用するに当たっては、情報セキュリティ管理規程第6条に規定する「極秘」及び「社外秘」情報（顧客個人データ、未公開ソースコード等を含む。）を入力してはならない。ただし、入力データがAIの学習に利用されないことが規約上保証された法人契約環境については、CISOの承認を得た範囲で利用することができる。',
                items: [],
              },
            ],
          },
          {
            kind: 'article',
            id: 'net_art_8',
            caption: '通信監視及び遮断措置',
            paragraphs: [
              {
                id: 'net_art_8_p1',
                content:
                  'システム管理者は、サイバー攻撃及び情報漏えいを防止するため、社内ネットワークの通信パケット及びログを監視し、不正な通信又は外部C2サーバへの接続を検知したときは、直ちに該当端末の通信を遮断することができる。',
                items: [],
              },
            ],
          },
        ],
      },
    ],
    supplProvisions: [
      {
        id: 'net_suppl_1',
        title: '附則（令和8年4月1日規程第13号）',
        amendLawNum: '規程第13号',
        articles: [],
        paragraphs: [
          {
            id: 'net_suppl_1_p1',
            content: 'この規程は、令和8年4月1日から施行する。',
            items: [],
          },
        ],
      },
    ],
    appendices: [],
    citations: [
      {
        id: 'cite_net_to_mgmt',
        sourceArticleId: 'net_art_1',
        phrase: '情報セキュリティ管理規程第9条',
        targetType: 'external_regulation',
        targetDocId: 'doc_sec_mgmt',
        targetDocTitle: '情報セキュリティ管理規程',
        targetArticleRef: '第9条（端末及びネットワーク管理に関する委任）',
        note: '上位規程のインフラ統制委任',
      },
      {
        id: 'cite_net_to_mgmt_sec6',
        sourceArticleId: 'net_art_7',
        phrase: '情報セキュリティ管理規程第6条',
        targetType: 'external_regulation',
        targetDocId: 'doc_sec_mgmt',
        targetDocTitle: '情報セキュリティ管理規程',
        targetArticleRef: '第6条（情報資産の分類及び取扱基準）',
        note: '生成AIへの機密データ入力禁止基準',
      },
    ],
    revisions: [],
    updatedAt: '2026-04-01T09:00:00.000Z',
  };

  // =========================================================================
  // ⑤ 【Tier 2: 運用管理規程】 委託先管理規程
  // =========================================================================
  const secVendorDoc: LegalDocument = {
    id: 'doc_sec_vendor',
    meta: {
      title: '委託先管理規程',
      lawNum: '規程第14号',
      kind: 'regulation',
      lawType: 'CorporateRegulation',
      era: 'Reiwa',
      year: 8,
      num: '14',
      promulgationDate: '2026-04-01',
      effectiveDate: '2026-04-01',
      department: '法務コンプライアンス部・情報セキュリティ統括部',
      language: 'ja',
      enactingFormula: '',
    },
    style: structuredClone(STYLE_PRESETS.corporate_standard.config),
    preamble:
      '情報セキュリティ管理規程第10条の規定に基づき、外部委託に伴う情報資産の漏えい、滅失及び毀損を防止し、サプライチェーン全体のセキュリティ水準を担保するため、本規程を定める。',
    status: 'active',
    regulationSystem: '情報セキュリティ（ISMS）',
    documentCategory: '個別規程',
    delegatedFromDocId: 'doc_sec_mgmt',
    entities: [
      {
        id: 'vendor',
        name: '委託先',
        kind: 'organization',
        definedArticleId: 'ven_art_3',
        definedArticleLabel: '第3条第1項第1号',
        definitionText:
          '業務委託契約、請負契約、準委任契約等に基づき、当社の情報資産を取り扱う外部事業者。',
      },
      {
        id: 'subcontract',
        name: '再委託',
        kind: 'concept',
        definedArticleId: 'ven_art_3',
        definedArticleLabel: '第3条第1項第2号',
        definitionText: '委託先が委託業務の全部又は一部を第三者に委託すること。',
        mandateArticleIds: ['ven_art_6'],
      },
    ],
    provisions: [
      {
        kind: 'container',
        id: 'ven_ch_1',
        level: 'chapter',
        title: '総則及び選定評価',
        children: [
          {
            kind: 'article',
            id: 'ven_art_1',
            caption: '目的',
            paragraphs: [
              {
                id: 'ven_art_1_p1',
                content:
                  'この規程は、情報セキュリティ管理規程第10条の委任に基づき、当社が外部事業者に情報資産の取扱責任を伴う業務を委託する際における選定審査、契約締結時の遵守義務、再委託の統制並びに定期点検について定め、委託先におけるセキュリティ事故を防止することを目的とする。',
                items: [],
              },
            ],
          },
          {
            kind: 'article',
            id: 'ven_art_2',
            caption: '適用範囲',
            paragraphs: [
              {
                id: 'ven_art_2_p1',
                content:
                  'この規程は、システム開発、データ入力、運用保守、コールセンター、クラウド事業者、清掃・廃棄事業者等、当社の情報資産又は施設に接するすべての外部委託先に適用する。',
                items: [],
              },
            ],
          },
          {
            kind: 'article',
            id: 'ven_art_3',
            caption: '定義',
            semanticRole: 'definition',
            paragraphs: [
              {
                id: 'ven_art_3_p1',
                content: 'この規程において、次の各号に掲げる用語の意義は、当該各号に定めるところによる。',
                items: [
                  {
                    id: 'ven_art_3_i1',
                    content: '委託先　業務委託契約に基づき当社の情報資産を取り扱う受託事業者をいう。',
                    children: [],
                  },
                  {
                    id: 'ven_art_3_i2',
                    content: '再委託　委託先が委託された業務の全部又は一部をさらに別の事業者に委託することをいう。',
                    children: [],
                  },
                ],
              },
            ],
          },
          {
            kind: 'article',
            id: 'ven_art_4',
            caption: '委託先の選定審査',
            paragraphs: [
              {
                id: 'ven_art_4_p1',
                content:
                  '業務を外部委託しようとする部門長は、契約締結に先立ち、委託先選定チェックシートを用いて、委託候補先の情報セキュリティ管理体制、ISMS（ISO/IEC 27001）若しくはプライバシーマークの取得状況、及び財務健全性を審査しなければならない。',
                items: [],
              },
              {
                id: 'ven_art_4_p2',
                content:
                  '「極秘」又は「社外秘」情報を取り扱う業務の委託については、CISOの事前承認を得なければならない。',
                items: [],
              },
            ],
          },
        ],
      },
      {
        kind: 'container',
        id: 'ven_ch_2',
        level: 'chapter',
        title: '契約義務及び再委託統制',
        children: [
          {
            kind: 'article',
            id: 'ven_art_5',
            caption: '契約におけるセキュリティ条項の義務化',
            paragraphs: [
              {
                id: 'ven_art_5_p1',
                content:
                  '委託契約の締結に当たっては、次の各号に掲げるセキュリティ事項を契約書又は秘密保持契約書（NDA）に明記しなければならない。',
                items: [
                  {
                    id: 'ven_art_5_i1',
                    content: '秘密保持義務及び目的外利用の禁止。',
                    children: [],
                  },
                  {
                    id: 'ven_art_5_i2',
                    content: '当社の情報セキュリティ管理基準と同等以上の安全管理措置を講ずる義務。',
                    children: [],
                  },
                  {
                    id: 'ven_art_5_i3',
                    content: 'セキュリティ事故発生時における直ちの報告義務及び原因調査協力義務。',
                    children: [],
                  },
                  {
                    id: 'ven_art_5_i4',
                    content: '契約終了時における預託データ及び複製の返還又は完全消去証明書の提出義務。',
                    children: [],
                  },
                  {
                    id: 'ven_art_5_i5',
                    content: '当社による現地立入監査権及び是正勧告権の留保。',
                    children: [],
                  },
                ],
              },
            ],
          },
          {
            kind: 'article',
            id: 'ven_art_6',
            caption: '再委託の制限及び事前承諾制',
            paragraphs: [
              {
                id: 'ven_art_6_p1',
                content:
                  '委託先は、当社の事前の書面による承諾を得ることなく、委託業務の全部又は一部を第三者に再委託してはならない。',
                items: [],
              },
              {
                id: 'ven_art_6_p2',
                content:
                  '再委託を承諾する場合においても、委託先は再委託先に対し、本契約と同等以上のセキュリティ遵守義務を負わせ、委託先と連帯してその責任を負わなければならない。',
                items: [],
              },
            ],
          },
        ],
      },
      {
        kind: 'container',
        id: 'ven_ch_3',
        level: 'chapter',
        title: 'モニタリング及び契約解除',
        children: [
          {
            kind: 'article',
            id: 'ven_art_7',
            caption: '年次モニタリング及び監査',
            paragraphs: [
              {
                id: 'ven_art_7_p1',
                content:
                  '委託部門は、委託先に対して年1回以上、セキュリティ自己点検報告書の提出を求め、安全管理措置が適正に維持されていることを確認しなければならない。',
                items: [],
              },
            ],
          },
          {
            kind: 'article',
            id: 'ven_art_8',
            caption: '事故時の対応及び契約解除',
            paragraphs: [
              {
                id: 'ven_art_8_p1',
                content:
                  '委託先において情報漏えいその他の事故が発生したときは、委託部門は直ちにCISOに報告するとともに、「情報セキュリティインシデント対応規程」の定めるところにより対応しなければならない。',
                items: [],
              },
              {
                id: 'ven_art_8_p2',
                content:
                  '委託先が重大なセキュリティ義務に違反し、是正勧告に従わないときは、当社は催告を要することなく直ちに委託契約を解除することができる。',
                items: [],
              },
            ],
          },
        ],
      },
    ],
    supplProvisions: [
      {
        id: 'ven_suppl_1',
        title: '附則（令和8年4月1日規程第14号）',
        amendLawNum: '規程第14号',
        articles: [],
        paragraphs: [
          {
            id: 'ven_suppl_1_p1',
            content: 'この規程は、令和8年4月1日から施行する。',
            items: [],
          },
        ],
      },
    ],
    appendices: [],
    citations: [
      {
        id: 'cite_ven_to_mgmt',
        sourceArticleId: 'ven_art_1',
        phrase: '情報セキュリティ管理規程第10条',
        targetType: 'external_regulation',
        targetDocId: 'doc_sec_mgmt',
        targetDocTitle: '情報セキュリティ管理規程',
        targetArticleRef: '第10条（委託先管理に関する委任）',
        note: '上位規程の委託先管理委任',
      },
      {
        id: 'cite_ven_to_inc',
        sourceArticleId: 'ven_art_8',
        phrase: '情報セキュリティインシデント対応規程',
        targetType: 'external_regulation',
        targetDocId: 'doc_sec_incident',
        targetDocTitle: '情報セキュリティインシデント対応規程',
        targetArticleRef: '第1条（目的）',
        note: '委託先事故発生時の緊急対応準用',
      },
    ],
    revisions: [],
    updatedAt: '2026-04-01T09:00:00.000Z',
  };

  // =========================================================================
  // ⑥ 【Tier 3: 緊急対応・BCP規程】 情報セキュリティインシデント対応規程
  // =========================================================================
  const secIncidentDoc: LegalDocument = {
    id: 'doc_sec_incident',
    meta: {
      title: '情報セキュリティインシデント対応規程',
      lawNum: '規程第15号',
      kind: 'regulation',
      lawType: 'CorporateRegulation',
      era: 'Reiwa',
      year: 8,
      num: '15',
      promulgationDate: '2026-04-01',
      effectiveDate: '2026-04-01',
      department: '情報セキュリティ統括部（CSIRT事務局）',
      language: 'ja',
      enactingFormula: '',
    },
    style: structuredClone(STYLE_PRESETS.corporate_standard.config),
    preamble:
      '情報セキュリティ管理規程第11条の規定に基づき、ランサムウェア、不正アクセス、機密情報漏えい等の重大事故発生時における迅速な初動、被害拡大の防止、関係機関への適法な届出及び事業継続を期するため、本規程を制定する。',
    status: 'active',
    regulationSystem: '情報セキュリティ（ISMS）',
    documentCategory: '手順書・運用要領・BCP',
    delegatedFromDocId: 'doc_sec_mgmt',
    entities: [
      {
        id: 'incident',
        name: 'インシデント',
        kind: 'concept',
        definedArticleId: 'inc_art_3',
        definedArticleLabel: '第3条第1項第1号',
        definitionText:
          '情報資産の機密性、完全性若しくは可用性を脅かす事象、又はサイバー攻撃、機器の紛失、不正利用の疑いが生じた事態。',
      },
      {
        id: 'csirt',
        name: 'CSIRT',
        kind: 'organization',
        definedArticleId: 'inc_art_3',
        definedArticleLabel: '第3条第1項第2号',
        definitionText:
          'インシデント発生時の技術的調査、封じ込め及び対外調整を機動的に遂行する専門対策チーム（Computer Security Incident Response Team）。',
        aliases: ['シーサート'],
        mandateArticleIds: ['inc_art_4', 'inc_art_5', 'inc_art_6'],
      },
    ],
    provisions: [
      {
        kind: 'container',
        id: 'inc_ch_1',
        level: 'chapter',
        title: '総則及び緊急体制',
        children: [
          {
            kind: 'article',
            id: 'inc_art_1',
            caption: '目的',
            paragraphs: [
              {
                id: 'inc_art_1_p1',
                content:
                  'この規程は、情報セキュリティ管理規程第11条の委任に基づき、当社において情報セキュリティインシデント（以下「インシデント」という。）が発生し、又は発生のおそれがある場合における初動対応、緊急連絡、原因究明、関係当局への報告及び事業継続（BCP）体制を確立することを目的とする。',
                items: [],
              },
            ],
          },
          {
            kind: 'article',
            id: 'inc_art_2',
            caption: '適用範囲',
            paragraphs: [
              {
                id: 'inc_art_2_p1',
                content:
                  'この規程は、役員、全従業員及び当社の委託先が関与するすべてのインシデントに適用する。',
                items: [],
              },
            ],
          },
          {
            kind: 'article',
            id: 'inc_art_3',
            caption: '定義及び重大度区分',
            semanticRole: 'definition',
            paragraphs: [
              {
                id: 'inc_art_3_p1',
                content: 'この規程において、次の各号に掲げる用語の意義は、当該各号に定めるところによる。',
                items: [
                  {
                    id: 'inc_art_3_i1',
                    content:
                      'インシデント　ランサムウェア感染、標的型攻撃、個人データ漏えい、不正アクセスその他当社の情報資産に損害を及ぼす事象をいう。',
                    children: [],
                  },
                  {
                    id: 'inc_art_3_i2',
                    content:
                      'CSIRT　CISOを本部長とし、情報システム部、法務部、広報部及び外部フォレンジック専門家等で組織される常設対策チームをいう。',
                    children: [],
                  },
                ],
              },
              {
                id: 'inc_art_3_p2',
                content:
                  'インシデントの重大度は、レベル1（軽微：通常運用内）、レベル2（中度：部門影響）、レベル3（重大：全社影響・顧客個人データ漏えい）の3区分とする。',
                items: [],
              },
            ],
          },
          {
            kind: 'article',
            id: 'inc_art_4',
            caption: 'CSIRTの設置及び指揮権限',
            paragraphs: [
              {
                id: 'inc_art_4_p1',
                content:
                  '当社は、重大インシデントに即応するため、CISOを統括責任者とするCSIRTを常設する。',
                items: [],
              },
              {
                id: 'inc_art_4_p2',
                content:
                  'CISOは、レベル2以上のインシデント発生時において、被害拡大を防止するため、予告なく業務システムの全停止、通信回線の切断及び全社端末の隔離を命ずる専決権限を有する。',
                items: [],
              },
            ],
          },
        ],
      },
      {
        kind: 'container',
        id: 'inc_ch_2',
        level: 'chapter',
        title: '初動対応及び証拠保全',
        children: [
          {
            kind: 'article',
            id: 'inc_art_5',
            caption: '発見者の初動対応及び報告義務',
            paragraphs: [
              {
                id: 'inc_art_5_p1',
                content:
                  'マルウェア感染、不審な画面表示又は情報漏えいの兆候を発見した従業員は、直ちに次の初動措置を実施しなければならない。',
                items: [
                  {
                    id: 'inc_art_5_i1',
                    content: '直ちにLANケーブルを抜線し、又はWi-Fi機能をOFFにしてネットワークから物理的に切断すること。',
                    children: [],
                  },
                  {
                    id: 'inc_art_5_i2',
                    content: '端末の電源は切断せず、画面の状態を保持すること（揮発性メモリの証拠保全のため）。',
                    children: [],
                  },
                  {
                    id: 'inc_art_5_i3',
                    content: '発見後15分以内にヘルプデスク及びCSIRT窓口へ電話又は内線により第1報を報告すること。',
                    children: [],
                  },
                ],
              },
            ],
          },
          {
            kind: 'article',
            id: 'inc_art_6',
            caption: '封じ込め及びデジタルフォレンジック保全',
            paragraphs: [
              {
                id: 'inc_art_6_p1',
                content:
                  'CSIRTは、報告を受けたときは直ちに当該端末及び関連サーバのアカウントを凍結し、侵入経路の遮断（封じ込め）を実施しなければならない。',
                items: [],
              },
              {
                id: 'inc_art_6_p2',
                content:
                  '法的責任の追及及び監督官庁への報告に備え、ディスクイメージの保全及びネットワークログの退避（デジタルフォレンジック）を優先して実施しなければならない。',
                items: [],
              },
            ],
          },
        ],
      },
      {
        kind: 'container',
        id: 'inc_ch_3',
        level: 'chapter',
        title: '対外報告、公表及び再発防止',
        children: [
          {
            kind: 'article',
            id: 'inc_art_7',
            caption: '個人情報保護委員会への72時間速報及び外部届出',
            paragraphs: [
              {
                id: 'inc_art_7_p1',
                content:
                  '個人データの漏えい等が発生し、又はそのおそれがある事態が生じたときは、法務コンプライアンス部は個人情報保護法に基づき、事態を知った時から概ね3日以内（72時間以内）に個人情報保護委員会へ速報を行わなければならない。',
                items: [],
              },
              {
                id: 'inc_art_7_p2',
                content:
                  '前項の事態が確定したときは、事態を知った日から30日以内（不正アクセスの場合は60日以内）に個人情報保護委員会へ確報を提出しなければならない。',
                items: [],
              },
              {
                id: 'inc_art_7_p3',
                content:
                  'サイバー犯罪の疑いがあるときは、速やかに管轄警察署サイバー犯罪対策課へ相談し、被害届を提出するものとする。',
                items: [],
              },
            ],
          },
          {
            kind: 'article',
            id: 'inc_art_8',
            caption: '本人通知及び広報公表',
            paragraphs: [
              {
                id: 'inc_art_8_p1',
                content:
                  '漏えいした個人データの本人に対しては、速やかに事実関係、講じた措置及び問い合わせ窓口を個別に通知しなければならない。',
                items: [],
              },
              {
                id: 'inc_art_8_p2',
                content:
                  '社会的影響が大きい事案のプレスリリース及び公式ウェブサイトへの公表は、代表取締役、CISO及び広報担当役員が協議の上決定する。',
                items: [],
              },
            ],
          },
          {
            kind: 'article',
            id: 'inc_art_9',
            caption: '再発防止策の策定及びBCP改定',
            paragraphs: [
              {
                id: 'inc_art_9_p1',
                content:
                  'CSIRTは、事故終息後2週間以内にインシデント最終調査報告書を作成し、取締役会へ報告するとともに、根本原因に対する再発防止策を立案し、関連規程及びシステム構成の是正を実施しなければならない。',
                items: [],
              },
            ],
          },
        ],
      },
    ],
    supplProvisions: [
      {
        id: 'inc_suppl_1',
        title: '附則（令和8年4月1日規程第15号）',
        amendLawNum: '規程第15号',
        articles: [],
        paragraphs: [
          {
            id: 'inc_suppl_1_p1',
            content: 'この規程は、令和8年4月1日から施行する。',
            items: [],
          },
        ],
      },
    ],
    appendices: [],
    citations: [
      {
        id: 'cite_inc_to_mgmt',
        sourceArticleId: 'inc_art_1',
        phrase: '情報セキュリティ管理規程第11条',
        targetType: 'external_regulation',
        targetDocId: 'doc_sec_mgmt',
        targetDocTitle: '情報セキュリティ管理規程',
        targetArticleRef: '第11条（インシデント対応に関する委任）',
        note: '上位規程の緊急事態対応委任',
      },
      {
        id: 'cite_inc_to_pipa',
        sourceArticleId: 'inc_art_7',
        phrase: '個人情報の保護に関する法律（平成15年法律第57号）',
        targetType: 'external_law',
        targetDocTitle: '個人情報の保護に関する法律',
        targetArticleRef: '第26条（漏えい等の報告等）',
        note: '個人情報保護委員会への72時間速報及び30日/60日確報義務',
      },
    ],
    revisions: [],
    updatedAt: '2026-04-01T09:00:00.000Z',
  };

  // =========================================================================
  // ⑦ 【全社基本規則】 就業規則（全社横断的・懲戒条項連動サンプル）
  // =========================================================================
  const workRulesDoc: LegalDocument = {
    id: 'doc_workrules',
    meta: {
      title: '就業規則',
      lawNum: '規則第1号',
      kind: 'regulation',
      lawType: 'CorporateRegulation',
      era: 'Reiwa',
      year: 8,
      num: '1',
      promulgationDate: '2026-04-01',
      effectiveDate: '2026-04-01',
      department: '人事労務部・法務部',
      language: 'ja',
      enactingFormula: '',
    },
    style: structuredClone(STYLE_PRESETS.corporate_workrules.config),
    preamble:
      'この就業規則は、労働基準法第89条の規定に基づき、従業員の労働条件、服務規律及びセキュリティ遵守基準を定める。',
    status: 'active',
    regulationSystem: '人事・労務',
    documentCategory: '基本規程',
    entities: [],
    provisions: [
      {
        kind: 'container',
        id: 'wr_ch_1',
        level: 'chapter',
        title: '総則',
        children: [
          {
            kind: 'article',
            id: 'wr_art_1',
            caption: '目的',
            paragraphs: [
              {
                id: 'wr_art_1_p1',
                content:
                  'この規則は、労働基準法その他関係法令に基づき、当社の従業員の労働条件、服務規律その他の就業に関する基本事項を定めることを目的とする。',
                items: [],
              },
            ],
          },
          {
            kind: 'article',
            id: 'wr_art_2',
            caption: '従業員の定義',
            semanticRole: 'definition',
            paragraphs: [
              {
                id: 'wr_art_2_p1',
                content:
                  'この規則において「従業員」とは、当社に採用され、所定の労働契約を締結した者をいう。',
                items: [],
              },
            ],
          },
        ],
      },
      {
        kind: 'container',
        id: 'wr_ch_2',
        level: 'chapter',
        title: '服務規律及びセキュリティ義務',
        children: [
          {
            kind: 'article',
            id: 'wr_art_14',
            caption: '秘密保持及びセキュリティ遵守義務',
            paragraphs: [
              {
                id: 'wr_art_14_p1',
                content:
                  '従業員は、会社の「情報セキュリティ管理規程」及び関連規程を誠実に遵守し、業務上の機密情報、個人データ及び営業秘密を漏えいしてはならない。退職後も同様とする。',
                items: [],
              },
            ],
          },
          {
            kind: 'article',
            id: 'wr_art_15',
            caption: '懲戒処分',
            semanticRole: 'penalty',
            paragraphs: [
              {
                id: 'wr_art_15_p1',
                content:
                  '会社は、従業員が故意又は過失により情報セキュリティ管理規程、アクセス管理規程その他の社内規程に違反したときは、情状に応じてけん責、減給、出勤停止又は懲戒解雇に付する。',
                items: [],
              },
            ],
          },
        ],
      },
    ],
    supplProvisions: [
      {
        id: 'wr_suppl_1',
        title: '附則（令和8年4月1日施行）',
        amendLawNum: '規則第1号',
        articles: [],
        paragraphs: [
          {
            id: 'wr_suppl_1_p1',
            content: 'この規則は、令和8年4月1日から施行する。',
            items: [],
          },
        ],
      },
    ],
    appendices: [],
    citations: [
      {
        id: 'cite_wr_to_sec',
        sourceArticleId: 'wr_art_14',
        phrase: '情報セキュリティ管理規程',
        targetType: 'external_regulation',
        targetDocId: 'doc_sec_mgmt',
        targetDocTitle: '情報セキュリティ管理規程',
        targetArticleRef: '第6条（情報資産の分類及び取扱基準）',
        note: '就業規則上の秘密保持義務の根拠規程',
      },
    ],
    revisions: [],
    updatedAt: '2026-04-01T09:00:00.000Z',
  };

  // =========================================================================
  // ⑧ 【未連携・独立細則ドラフト】 生成AI業務利用ガイドライン
  // =========================================================================
  const aiGuidelineDoc: LegalDocument = {
    id: 'doc_ai_guideline',
    meta: {
      title: '生成AI業務利用ガイドライン',
      lawNum: '細則GL-08（案）',
      kind: 'guideline',
      lawType: 'Guideline',
      era: 'Reiwa',
      year: 8,
      num: '8',
      promulgationDate: '2026-05-01',
      effectiveDate: '2026-05-01',
      department: 'DX推進室（情報セキュリティ統括部 未連携）',
      language: 'ja',
      enactingFormula: '',
    },
    style: structuredClone(STYLE_PRESETS.guideline_circular.config),
    preamble:
      '本ガイドラインは、生成AIサービスの業務利用にあたり、機密情報の入力禁止及び出力結果の検証手順を定める（現在、上位の端末・ネットワーク管理規程等との委任・引用リンク未設定）。',
    status: 'active',
    regulationSystem: 'DX・AIガバナンス',
    documentCategory: 'ガイドライン・ガイダンス',
    entities: [],
    provisions: [
      {
        kind: 'article',
        id: 'ai_art_1',
        caption: '目的',
        paragraphs: [
          {
            id: 'ai_art_1_p1',
            content:
              'このガイドラインは、社内で外部生成AIサービスを利用する際の情報漏えい防止及び著作権リスク低減のための遵守事項を定める。',
            items: [],
          },
        ],
      },
      {
        kind: 'article',
        id: 'ai_art_2',
        caption: '機密情報・個人データの入力禁止',
        paragraphs: [
          {
            id: 'ai_art_2_p1',
            content:
              '役職員は、会社が承認した法人契約環境以外の生成AIサービスに対し、次の各号に掲げる情報を入力してはならない。',
            items: [
              {
                id: 'ai_art_2_i1',
                content: '顧客の個人データ及び未公開の取引先情報',
                children: [],
              },
              {
                id: 'ai_art_2_i2',
                content: '社外秘以上の機密区分に該当する技術資料及びソースコード',
                children: [],
              },
            ],
          },
        ],
      },
    ],
    supplProvisions: [
      {
        id: 'ai_suppl_1',
        title: '附則',
        articles: [],
        paragraphs: [
          {
            id: 'ai_suppl_1_p1',
            content: 'このガイドラインは、制定の日から実施する。',
            items: [],
          },
        ],
      },
    ],
    appendices: [],
    citations: [],
    revisions: [],
    updatedAt: '2026-05-01T09:00:00.000Z',
  };

  return [
    secMgmtDoc,
    secAccessDoc,
    secPhysicalDoc,
    secNetworkDoc,
    secVendorDoc,
    secIncidentDoc,
    workRulesDoc,
    aiGuidelineDoc,
  ];
}

export function createBlankDocument(
  presetId: StyleConfig['presetId'],
  title: string
): LegalDocument {
  const today = new Date().toISOString().slice(0, 10);
  const preset = STYLE_PRESETS[presetId];
  const isStatute = presetId === 'egov_standard';
  const isGuideline = presetId === 'guideline_circular';

  return {
    id: `doc_${Math.random().toString(36).slice(2, 10)}`,
    meta: {
      title: title || (isStatute ? '新規条例案' : isGuideline ? '新規運用ガイドライン' : '新規情報セキュリティ規程'),
      lawNum: isStatute ? '令和八年条例第〇号' : isGuideline ? '通達第1号' : '規程第1号',
      kind: isStatute ? 'ordinance' : isGuideline ? 'guideline' : 'regulation',
      lawType: isStatute ? 'Rule' : isGuideline ? 'Guideline' : 'CorporateRegulation',
      era: 'Reiwa',
      year: 8,
      num: '1',
      promulgationDate: today,
      effectiveDate: today,
      department: isStatute ? '総務部法制担当' : '情報セキュリティ統括部・法務部',
      language: 'ja',
      enactingFormula: '',
    },
    style: structuredClone(preset.config),
    preamble: '',
    status: 'active',
    regulationSystem: isStatute
      ? '参照法令・条例'
      : presetId === 'corporate_workrules'
      ? '人事・労務'
      : '未分類・独立',
    documentCategory: isStatute
      ? '法令・条例'
      : isGuideline
      ? 'ガイドライン・ガイダンス'
      : presetId === 'corporate_workrules'
      ? '基本規程'
      : '個別規程',
    entities: [],
    provisions: [
      {
        kind: 'container',
        id: `ch_${Math.random().toString(36).slice(2, 8)}`,
        level: 'chapter',
        title: '総則',
        children: [
          {
            kind: 'article',
            id: `art_${Math.random().toString(36).slice(2, 8)}`,
            caption: '目的',
            paragraphs: [
              {
                id: `para_${Math.random().toString(36).slice(2, 8)}`,
                content: 'この規程は、必要な基本的事項を定めることを目的とする。',
                items: [],
              },
            ],
          },
        ],
      },
    ],
    supplProvisions: [
      {
        id: `suppl_${Math.random().toString(36).slice(2, 8)}`,
        title: '附則',
        articles: [],
        paragraphs: [
          {
            id: `suppl_p_${Math.random().toString(36).slice(2, 8)}`,
            content: 'この規程は、制定の日から施行する。',
            items: [],
          },
        ],
      },
    ],
    appendices: [],
    citations: [],
    revisions: [],
    updatedAt: new Date().toISOString(),
  };
}
