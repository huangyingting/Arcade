'use client';

import { useEffect, useState } from 'react';

export type SupportedUiLang = 'en' | 'zh-CN' | 'ja' | 'ko';

export const UI_LANGUAGES: { code: SupportedUiLang; shortLabel: string; nativeName: string }[] = [
  { code: 'en', shortLabel: 'EN', nativeName: 'English' },
  { code: 'zh-CN', shortLabel: '中文', nativeName: '简体中文' },
  { code: 'ja', shortLabel: '日本語', nativeName: '日本語' },
  { code: 'ko', shortLabel: '한국어', nativeName: '한국어' },
];

export interface UiLabels {
  home: string; library: string; brandKits: string; teamInsights: string; leads: string;
  inbox: string; memory: string; archive: string; trash: string; settings: string;
  create: string; searchWork: string; invitations: string; signOut: string;
  creativeWorkspace: string; heroTitle1: string; heroTitle2: string; heroIntro: string;
  projects: string; published: string; allProjects: string; templates: string; draft: string;
  duplicate: string; useTemplate: string; markTemplate: string; unmarkTemplate: string;
  copyLink: string; moveToTrash: string; filterSearch: string; allTeams: string; allStatuses: string;
  sortUpdated: string; sortName: string; sortViews: string; showingOf: string; prevPage: string; nextPage: string;
  save: string; publish: string; unpublish: string; updateLive: string; unpublishedEdits: string;
  undo: string; redo: string; autosaveOn: string; comments: string; mediaLibrary: string;
  exportMp4: string; exportGif: string; exportZip: string; deriveVideo: string; deriveVisuals: string;
  shareProtection: string; versionHistory: string; restoreVersion: string;
  insightsTitle: string; stepFunnel: string; uniqueVisitors: string; completionRate: string;
  views: string; completions: string; leadsTitle: string; exportCsv: string;
  interactiveWalkthrough: string; stepByStepGuide: string; readAsGuide: string; interactiveDemo: string;
  previous: string; next: string; finish: string; replay: string;
  exportMarkdown: string; exportHtml: string; printPdf: string; protectedStory: string; unlockStory: string;
  loading: string; saved: string; cancel: string; delete: string;
}

export const UI_DICTIONARY: Record<SupportedUiLang, UiLabels> = {
  en: {
    home: 'Overview', library: 'Your work', brandKits: 'Brand kits', teamInsights: 'Insights', leads: 'Leads',
    inbox: 'Inbox', memory: 'Brand knowledge', archive: 'Archive', trash: 'Trash', settings: 'Settings',
    create: 'Create', searchWork: 'Search your work', invitations: 'Account invitations', signOut: 'Sign out',
    creativeWorkspace: '01 / Creative workspace', heroTitle1: 'Make your product', heroTitle2: 'the story.',
    heroIntro: 'From the first interaction to the final frame. Your ideas, one connected studio.',
    projects: 'Projects', published: 'Published', allProjects: 'All projects', templates: 'Templates',
    draft: 'Draft', duplicate: 'Duplicate', useTemplate: 'Use template', markTemplate: 'Save as template',
    unmarkTemplate: 'Remove template', copyLink: 'Copy share link', moveToTrash: 'Move to trash',
    filterSearch: 'Filter by name or tag…', allTeams: 'All teams', allStatuses: 'All statuses',
    sortUpdated: 'Recently updated', sortName: 'Name (A–Z)', sortViews: 'Most viewed',
    showingOf: 'Showing', prevPage: 'Previous', nextPage: 'Next',
    save: 'Save', publish: 'Publish', unpublish: 'Unpublish', updateLive: 'Update live',
    unpublishedEdits: 'Unpublished draft edits', undo: 'Undo', redo: 'Redo', autosaveOn: 'Autosave',
    comments: 'Comments', mediaLibrary: 'Media library', exportMp4: 'Export MP4', exportGif: 'Export GIF',
    exportZip: 'Export all (ZIP)', deriveVideo: 'Derive video', deriveVisuals: 'Derive visuals',
    shareProtection: 'Access controls', versionHistory: 'Version history', restoreVersion: 'Restore',
    insightsTitle: 'Attention, observed.', stepFunnel: 'Step drop-off funnel', uniqueVisitors: 'Unique visitors',
    completionRate: 'Completion rate', views: 'Views', completions: 'Completions',
    leadsTitle: 'People, not placeholders.', exportCsv: 'Export visible leads',
    interactiveWalkthrough: 'Interactive walkthrough', stepByStepGuide: 'Step-by-step guide',
    readAsGuide: 'Read as guide', interactiveDemo: 'Interactive demo',
    previous: 'Previous', next: 'Next', finish: 'Finish', replay: 'Replay walkthrough',
    exportMarkdown: 'Export Markdown', exportHtml: 'Export HTML', printPdf: 'Print / PDF',
    protectedStory: 'Protected story', unlockStory: 'Unlock & continue',
    loading: 'Loading…', saved: 'Saved', cancel: 'Cancel', delete: 'Delete',
  },
  'zh-CN': {
    home: '工作台', library: '作品库', brandKits: '品牌套件', teamInsights: '数据洞察', leads: '潜在客户',
    inbox: '收件箱', memory: '品牌知识', archive: '已归档', trash: '回收站', settings: '设置',
    create: '创作', searchWork: '搜索作品与资产', invitations: '账号邀请管理', signOut: '退出登录',
    creativeWorkspace: '01 / 创意工作台', heroTitle1: '让你的产品', heroTitle2: '自己讲故事。',
    heroIntro: '从第一次点击交互到最终成片交付，所有产品叙事尽在同一工作室。',
    projects: '全部作品', published: '已发布', allProjects: '全部作品', templates: '模板库',
    draft: '草稿', duplicate: '复制', useTemplate: '基于模板创建', markTemplate: '设为模板',
    unmarkTemplate: '取消模板', copyLink: '复制分享链接', moveToTrash: '移入回收站',
    filterSearch: '按名称或标签筛选…', allTeams: '全部团队', allStatuses: '全部状态',
    sortUpdated: '最近更新', sortName: '按名称排序', sortViews: '按访问量排序',
    showingOf: '显示', prevPage: '上一页', nextPage: '下一页',
    save: '保存', publish: '发布', unpublish: '取消发布', updateLive: '更新线上版本',
    unpublishedEdits: '有未同步到线上的草稿修改', undo: '撤销', redo: '重做', autosaveOn: '自动保存',
    comments: '审稿评论', mediaLibrary: '媒体资产库', exportMp4: '导出 MP4', exportGif: '导出 GIF',
    exportZip: '批量打包 (ZIP)', deriveVideo: '派生发版视频', deriveVisuals: '派生营销视觉',
    shareProtection: '访问权限控制', versionHistory: '历史版本', restoreVersion: '恢复此版本',
    insightsTitle: '真实的观众行为。', stepFunnel: '分步流失漏斗', uniqueVisitors: '独立访客',
    completionRate: '完播 / 完成率', views: '访问量', completions: '完成次数',
    leadsTitle: '真实留资线索。', exportCsv: '导出当前线索 CSV',
    interactiveWalkthrough: '交互式产品演示', stepByStepGuide: '分步图文指南',
    readAsGuide: '图文指南模式', interactiveDemo: '交互演示模式',
    previous: '上一步', next: '下一步', finish: '完成', replay: '重新观看',
    exportMarkdown: '导出 Markdown', exportHtml: '导出 HTML', printPdf: '打印 / 存为 PDF',
    protectedStory: '受保护的分享内容', unlockStory: '验证并查看',
    loading: '加载中…', saved: '已保存', cancel: '取消', delete: '删除',
  },
  ja: {
    home: '概要', library: 'ライブラリ', brandKits: 'ブランドキット', teamInsights: 'インサイト', leads: 'リード',
    inbox: '受信トレイ', memory: 'ブランド知識', archive: 'アーカイブ', trash: 'ゴミ箱', settings: '設定',
    create: '作成', searchWork: '作品を検索', invitations: 'アカウント招待', signOut: 'サインアウト',
    creativeWorkspace: '01 / クリエイティブ空間', heroTitle1: 'プロダクト自体を', heroTitle2: '物語にする。',
    heroIntro: '最初のクリックから最終フレームまで、すべてのストーリーを一つのスタジオで。',
    projects: 'プロジェクト', published: '公開済み', allProjects: 'すべて', templates: 'テンプレート',
    draft: '下書き', duplicate: '複製', useTemplate: 'テンプレートから作成', markTemplate: 'テンプレート保存',
    unmarkTemplate: 'テンプレート解除', copyLink: '共有リンクをコピー', moveToTrash: 'ゴミ箱へ移動',
    filterSearch: '名前やタグで絞り込み…', allTeams: 'すべてのチーム', allStatuses: 'すべての状態',
    sortUpdated: '更新日順', sortName: '名前順', sortViews: '閲覧数順',
    showingOf: '表示中', prevPage: '前へ', nextPage: '次へ',
    save: '保存', publish: '公開', unpublish: '非公開にする', updateLive: '公開版を更新',
    unpublishedEdits: '未公開の下書き変更あり', undo: '元に戻す', redo: 'やり直す', autosaveOn: '自動保存',
    comments: 'コメント', mediaLibrary: 'メディア庫', exportMp4: 'MP4 出力', exportGif: 'GIF 出力',
    exportZip: '一括 ZIP 出力', deriveVideo: '動画へ展開', deriveVisuals: 'ビジュアル展開',
    shareProtection: 'アクセス制限', versionHistory: 'バージョン履歴', restoreVersion: '復元',
    insightsTitle: 'リアルな視聴データ。', stepFunnel: 'ステップ別離脱ファネル', uniqueVisitors: 'ユニーク訪問者',
    completionRate: '完了率', views: '閲覧数', completions: '完了数',
    leadsTitle: '獲得リード一覧。', exportCsv: 'CSV エクスポート',
    interactiveWalkthrough: 'インタラクティブデモ', stepByStepGuide: 'ステップガイド',
    readAsGuide: 'ガイドで読む', interactiveDemo: 'デモで操作',
    previous: '前へ', next: '次へ', finish: '完了', replay: '最初から再生',
    exportMarkdown: 'Markdown 出力', exportHtml: 'HTML 出力', printPdf: '印刷 / PDF',
    protectedStory: '保護された共有リンク', unlockStory: 'ロック解除して表示',
    loading: '読み込み中…', saved: '保存済み', cancel: 'キャンセル', delete: '削除',
  },
  ko: {
    home: '개요', library: '라이브러리', brandKits: '브랜드 키트', teamInsights: '인사이트', leads: '리드',
    inbox: '수신함', memory: '브랜드 지식', archive: '보관함', trash: '휴지통', settings: '설정',
    create: '만들기', searchWork: '작업 검색', invitations: '계정 초대', signOut: '로그아웃',
    creativeWorkspace: '01 / 크리에이티브 스튜디오', heroTitle1: '제품 그 자체를', heroTitle2: '이야기로.',
    heroIntro: '첫 클릭부터 마지막 프레임까지 하나의 연결된 스튜디오에서 완성하세요.',
    projects: '프로젝트', published: '게시됨', allProjects: '전체', templates: '템플릿',
    draft: '초안', duplicate: '복제', useTemplate: '템플릿 사용', markTemplate: '템플릿으로 저장',
    unmarkTemplate: '템플릿 해제', copyLink: '공유 링크 복사', moveToTrash: '휴지통으로 이동',
    filterSearch: '이름 또는 태그 필터…', allTeams: '전체 팀', allStatuses: '전체 상태',
    sortUpdated: '최근 수정순', sortName: '이름순', sortViews: '조회수순',
    showingOf: '표시', prevPage: '이전', nextPage: '다음',
    save: '저장', publish: '게시', unpublish: '게시 취소', updateLive: '게시본 업데이트',
    unpublishedEdits: '게시되지 않은 초안 변경 사항', undo: '실행 취소', redo: '다시 실행', autosaveOn: '자동 저장',
    comments: '검토 댓글', mediaLibrary: '미디어 라이브러리', exportMp4: 'MP4 내보내기', exportGif: 'GIF 내보내기',
    exportZip: '전체 ZIP 내보내기', deriveVideo: '비디오 파생', deriveVisuals: '비주얼 파생',
    shareProtection: '접근 제어', versionHistory: '버전 기록', restoreVersion: '복원',
    insightsTitle: '실제 시청 인사이트.', stepFunnel: '단계별 이탈 퍼널', uniqueVisitors: '순 방문자',
    completionRate: '완료율', views: '조회수', completions: '완료 수',
    leadsTitle: '수집된 리드.', exportCsv: 'CSV 내보내기',
    interactiveWalkthrough: '인터랙티브 데모', stepByStepGuide: '단계별 가이드',
    readAsGuide: '가이드로 보기', interactiveDemo: '데모로 보기',
    previous: '이전', next: '다음', finish: '완료', replay: '다시 보기',
    exportMarkdown: 'Markdown 내보내기', exportHtml: 'HTML 내보내기', printPdf: '인쇄 / PDF',
    protectedStory: '보호된 공유 스토리', unlockStory: '인증 후 보기',
    loading: '불러오는 중…', saved: '저장됨', cancel: '취소', delete: '삭제',
  },
};

export function getSavedUiLang(): SupportedUiLang {
  if (typeof window === 'undefined') return 'en';
  const saved = window.localStorage.getItem('showreel_ui_lang');
  return UI_LANGUAGES.find((lang) => lang.code === saved)?.code || 'en';
}

export function setSavedUiLang(lang: SupportedUiLang) {
  if (typeof window === 'undefined') return;
  window.localStorage.setItem('showreel_ui_lang', lang);
  window.dispatchEvent(new CustomEvent('showreel-lang-change', { detail: lang }));
}

export function useI18n() {
  const [lang, setLangState] = useState<SupportedUiLang>('en');
  useEffect(() => {
    setLangState(getSavedUiLang());
    const onCustom = (event: Event) => {
      const detail = (event as CustomEvent<SupportedUiLang>).detail;
      if (detail && detail in UI_DICTIONARY) setLangState(detail);
    };
    const onStorage = (event: StorageEvent) => {
      if (event.key === 'showreel_ui_lang') setLangState(getSavedUiLang());
    };
    window.addEventListener('showreel-lang-change', onCustom);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener('showreel-lang-change', onCustom);
      window.removeEventListener('storage', onStorage);
    };
  }, []);
  return {
    lang,
    t: UI_DICTIONARY[lang],
    setLang: (next: SupportedUiLang) => {
      setLangState(next);
      setSavedUiLang(next);
    },
  };
}
