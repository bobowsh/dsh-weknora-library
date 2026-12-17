/**
 * dsh-weknora-library — the browser half.
 *
 * Registers one left-sidebar entry 「资料库」 and the page it opens, shaped
 * after WorkBuddy's 资料库: a secondary nav (最近 / 我的资料 / 团队资料 /
 * 连接更多), a table of documents with 名称 / 所有者 / 位置 / 访问时间,
 * tabs (最近访问 / 与我共享 / 我的收藏), a 新建 menu (上传文件 / 上传文件夹 /
 * 粘贴文字 / 添加链接 / 新建知识库), knowledge-base cards, a folder tree,
 * a preview drawer and row actions.
 *
 * Nothing here holds the API key or talks to the deployment directly: every
 * call goes to this bundle's own Host routes under /api/weknora-library.
 *
 * Module shape follows the DSH client-bundle contract: a
 * `window.__ModuleLoader__.load({ id, factory })` wrapper whose factory
 * requires host-provided modules and returns `{ apply, inject }`.
 */
window.__ModuleLoader__.load({
  id: 'dsh-weknora-library',
  factory: (require) => {
    var module = { exports: {} }
    var exports = module.exports
    Object.defineProperty(exports, Symbol.toStringTag, { value: 'Module' })

    const reactModule = require('react')
    const reactApi = (name) => (reactModule && reactModule[name])
      || (reactModule && reactModule.default && reactModule.default[name])
    const React = {
      createElement: reactApi('createElement'),
      useState: reactApi('useState'),
      useEffect: reactApi('useEffect'),
      useCallback: reactApi('useCallback'),
      useMemo: reactApi('useMemo'),
      useRef: reactApi('useRef'),
    }
    const h = React.createElement
    const { useState, useEffect, useCallback, useMemo, useRef } = React

    const PANEL_ID = 'weknora-library-view'
    const NS = 'weknora-library-view'
    const PANEL_ORDER = 30
    const API = '/api/weknora-library'

    const zh = {
      panel: '资料库',
      title: '资料库',
      loading: '正在加载…',
      retry: '重试',
      refresh: '刷新',
      empty: '这里还没有内容',
      new: '新建',
      searchPlaceholder: '搜索资料',
      recent: '最近',
      my: '我的资料',
      team: '团队资料',
      connectMore: '连接更多',
      recentVisit: '最近访问',
      sharedWithMe: '与我共享',
      favorites: '我的收藏',
      allTypes: '全部类型',
      colName: '名称',
      colOwner: '所有者',
      colLocation: '位置',
      colTime: '访问时间',
      openConsole: '进入后台 ↗',
      delete: '删除',
      cancel: '取消',
      confirm: '确定',
      save: '保存',
    }
    const en = {
      panel: 'Library',
      title: 'Library',
      loading: 'Loading…',
      retry: 'Retry',
      refresh: 'Refresh',
      empty: 'Nothing here yet',
      new: 'New',
      searchPlaceholder: 'Search library',
      recent: 'Recent',
      my: 'My library',
      team: 'Team library',
      connectMore: 'Connect more',
      recentVisit: 'Recently visited',
      sharedWithMe: 'Shared with me',
      favorites: 'Favorites',
      allTypes: 'All types',
      colName: 'Name',
      colOwner: 'Owner',
      colLocation: 'Location',
      colTime: 'Accessed',
      openConsole: 'Open console ↗',
      delete: 'Delete',
      cancel: 'Cancel',
      confirm: 'Confirm',
      save: 'Save',
    }

    const STYLE = `
.wkl-page {
  position: relative;
  display: flex;
  width: 100%;
  height: 100%;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
  color: var(--dsw-alias-label-primary);
  background: var(--dsw-alias-bg-base);
  font-size: 14px;
  line-height: 1.6;
}
.wkl-page *, .wkl-page *::before, .wkl-page *::after { box-sizing: border-box; }
.wkl-nav {
  flex: 0 0 208px;
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 24px 12px 14px;
  border-right: 0.5px solid var(--dsw-alias-line-1);
  background: var(--dsw-alias-bg-layer-1);
  overflow: auto;
}
.wkl-navTitle {
  padding: 0 10px 14px;
  font-size: 19px;
  font-weight: 600;
  line-height: 26px;
}
.wkl-navItem {
  display: flex;
  align-items: center;
  gap: 9px;
  width: 100%;
  height: 36px;
  padding: 0 10px;
  border: 0;
  border-radius: var(--dsw-radius-md);
  background: transparent;
  color: var(--dsw-alias-label-primary);
  font: inherit;
  font-size: 14px;
  text-align: left;
  cursor: pointer;
}
.wkl-navItem:hover { background: var(--dsw-alias-interactive-bg-hover); }
.wkl-navItem.is-active { background: var(--dsw-alias-interactive-bg-hover); font-weight: 600; }
.wkl-navItem svg { flex: none; }
.wkl-navItem .wkl-navCount { margin-left: auto; font-size: 12px; color: var(--dsw-alias-label-tertiary); font-weight: 400; }
.wkl-navDivider { height: 0.5px; margin: 8px 8px; background: var(--dsw-alias-line-1); }
.wkl-navSpacer { flex: 1; min-height: 12px; }
.wkl-storage {
  padding: 12px 10px 2px;
  border-top: 0.5px solid var(--dsw-alias-line-1);
  font-size: 12px;
  color: var(--dsw-alias-label-secondary);
}
.wkl-storageLine { display: flex; justify-content: space-between; gap: 8px; }
.wkl-storageBar { height: 4px; margin: 6px 0 8px; border-radius: 2px; background: var(--dsw-alias-line-1); overflow: hidden; }
.wkl-storageBar > i { display: block; height: 100%; border-radius: 2px; background: var(--dsw-alias-brand-primary); }
.wkl-consoleLink {
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--dsw-alias-label-secondary);
  font: inherit;
  font-size: 12px;
  cursor: pointer;
}
.wkl-consoleLink:hover { color: var(--dsw-alias-brand-primary); }
.wkl-main {
  position: relative;
  flex: 1;
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
}
.wkl-top {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 12px;
  padding: 24px clamp(20px, 4vw, 44px) 14px;
}
.wkl-topTitle { margin: 0; font-size: 20px; font-weight: 600; line-height: 28px; }
.wkl-topSpacer { flex: 1; }
.wkl-search {
  position: relative;
  flex: 0 1 260px;
  min-width: 120px;
}
.wkl-search input {
  width: 100%;
  height: 34px;
  padding: 0 12px 0 32px;
  border: 0.5px solid var(--dsw-alias-border-l3);
  border-radius: 17px;
  background: transparent;
  color: var(--dsw-alias-label-primary);
  font: inherit;
  font-size: 13px;
  outline: none;
}
.wkl-search input:focus { border-color: var(--dsw-alias-brand-primary); }
.wkl-search svg { position: absolute; left: 10px; top: 8px; color: var(--dsw-alias-label-tertiary); pointer-events: none; }
.wkl-newWrap { position: relative; }
.wkl-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  height: 32px;
  padding: 0 12px;
  border: 0.5px solid var(--dsw-alias-border-l3);
  border-radius: var(--dsw-radius-sm);
  background: transparent;
  color: var(--dsw-alias-label-primary);
  font: inherit;
  font-size: 13px;
  white-space: nowrap;
  cursor: pointer;
}
.wkl-btn:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover); }
.wkl-btn:disabled { color: var(--dsw-alias-label-tertiary); cursor: default; }
.wkl-btn.is-primary {
  border-color: var(--dsw-alias-brand-primary);
  background: var(--dsw-alias-brand-primary);
  color: #fff;
}
.wkl-btn.is-primary:hover:not(:disabled) { filter: brightness(1.08); background: var(--dsw-alias-brand-primary); }
.wkl-btn.is-danger { color: var(--dsw-alias-danger); }
.wkl-btn.is-ghost { border-color: transparent; padding: 0 8px; }
.wkl-btn.is-small { height: 26px; padding: 0 9px; font-size: 12px; }
.wkl-menu {
  position: absolute;
  top: calc(100% + 6px);
  right: 0;
  z-index: 40;
  min-width: 168px;
  padding: 6px;
  border: 0.5px solid var(--dsw-alias-border-l3);
  border-radius: var(--dsw-radius-md);
  background: var(--dsw-alias-bg-layer-2);
  box-shadow: 0 8px 28px rgba(0, 0, 0, 0.16);
}
.wkl-menuItem {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  height: 32px;
  padding: 0 10px;
  border: 0;
  border-radius: var(--dsw-radius-sm);
  background: transparent;
  color: var(--dsw-alias-label-primary);
  font: inherit;
  font-size: 13px;
  text-align: left;
  cursor: pointer;
  white-space: nowrap;
}
.wkl-menuItem:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover); }
.wkl-menuItem:disabled { color: var(--dsw-alias-label-tertiary); cursor: default; }
.wkl-menuSep { height: 0.5px; margin: 5px 6px; background: var(--dsw-alias-line-1); }
.wkl-body {
  flex: 1;
  min-height: 0;
  overflow: auto;
  padding: 0 clamp(20px, 4vw, 44px) 36px;
  scrollbar-gutter: stable;
}
.wkl-sectionHead {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin: 2px 0 10px;
}
.wkl-sectionTitle { margin: 0; font-size: 18px; font-weight: 600; line-height: 26px; }
.wkl-sectionSub { margin: 2px 0 0; font-size: 12px; color: var(--dsw-alias-label-secondary); }
.wkl-tabs { display: flex; gap: 4px; margin: 0 0 12px; border-bottom: 0.5px solid var(--dsw-alias-line-1); }
.wkl-tab {
  position: relative;
  padding: 7px 12px;
  border: 0;
  background: transparent;
  color: var(--dsw-alias-label-secondary);
  font: inherit;
  font-size: 13px;
  cursor: pointer;
}
.wkl-tab:hover { color: var(--dsw-alias-label-primary); }
.wkl-tab.is-active { color: var(--dsw-alias-label-primary); font-weight: 600; }
.wkl-tab.is-active::after {
  content: '';
  position: absolute;
  left: 12px;
  right: 12px;
  bottom: -0.5px;
  height: 2px;
  border-radius: 1px;
  background: var(--dsw-alias-label-primary);
}
.wkl-tableWrap { border-top: 0.5px solid var(--dsw-alias-line-1); }
.wkl-table { width: 100%; border-collapse: collapse; table-layout: fixed; }
.wkl-table th {
  height: 36px;
  padding: 0 10px;
  font-size: 12px;
  font-weight: 400;
  color: var(--dsw-alias-label-tertiary);
  text-align: left;
  white-space: nowrap;
}
.wkl-table th.wkl-colName { width: 30%; }
.wkl-table th.wkl-colStatus { width: 11%; }
.wkl-table th.wkl-colOwner { width: 12%; }
.wkl-table th.wkl-colLoc { width: 24%; }
.wkl-table th.wkl-colTime { width: 17%; }
.wkl-table td {
  height: 48px;
  padding: 0 10px;
  border-top: 0.5px solid var(--dsw-alias-line-1);
  font-size: 13px;
  vertical-align: middle;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.wkl-table tbody tr { cursor: pointer; }
.wkl-table tbody tr:hover { background: var(--dsw-alias-interactive-bg-hover); }
.wkl-cellName { display: flex; align-items: center; gap: 10px; min-width: 0; }
.wkl-cellNameText { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wkl-cellMuted { color: var(--dsw-alias-label-secondary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wkl-fileIcon {
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
  border-radius: 5px;
  color: #fff;
  font-size: 11px;
  font-weight: 700;
  line-height: 1;
}
.wkl-rowActions { display: flex; align-items: center; justify-content: flex-end; gap: 2px; }
.wkl-iconBtn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 26px;
  height: 26px;
  border: 0;
  border-radius: var(--dsw-radius-sm);
  background: transparent;
  color: var(--dsw-alias-label-tertiary);
  cursor: pointer;
}
.wkl-iconBtn:hover { background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-label-primary); }
.wkl-iconBtn.is-fav { color: #e3a008; }
.wkl-actionsCell { text-align: right; width: 58px; }
.wkl-actionsCell .wkl-iconBtn { visibility: hidden; }
.wkl-table tbody tr:hover .wkl-actionsCell .wkl-iconBtn,
.wkl-table tbody tr .wkl-iconBtn.is-fav { visibility: visible; }
.wkl-cards {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(250px, 1fr));
  gap: 12px;
}
.wkl-card {
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-height: 132px;
  padding: 16px;
  border: 0.5px solid var(--dsw-alias-settings-card-stroke);
  border-radius: var(--dsw-radius-lg);
  background: var(--dsw-alias-settings-card-fill);
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
}
.wkl-card:hover { border-color: var(--dsw-alias-brand-primary); }
.wkl-cardTop { display: flex; align-items: center; gap: 9px; min-width: 0; }
.wkl-cardName { flex: 1; min-width: 0; font-size: 14px; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wkl-cardDesc {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  overflow: hidden;
  min-height: 40px;
  margin: 0;
  font-size: 13px;
  line-height: 20px;
  color: var(--dsw-alias-label-secondary);
}
.wkl-cardMeta { font-size: 12px; color: var(--dsw-alias-label-tertiary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wkl-cardNew { align-items: center; justify-content: center; border-style: dashed; color: var(--dsw-alias-label-secondary); }
.wkl-badge {
  flex: none;
  display: inline-flex;
  align-items: center;
  height: 20px;
  padding: 0 7px;
  border-radius: 10px;
  background: var(--dsw-alias-bg-layer-2);
  color: var(--dsw-alias-label-secondary);
  font-size: 11px;
  font-weight: 400;
  line-height: 1;
}
.wkl-statusBadge {
  display: inline-flex;
  align-items: center;
  height: 20px;
  padding: 0 7px;
  border-radius: 10px;
  background: var(--dsw-alias-bg-layer-2);
  color: var(--dsw-alias-label-secondary);
  font-size: 11px;
  line-height: 1;
  white-space: nowrap;
}
.wkl-statusBadge.is-ok { color: var(--dsw-alias-success); }
.wkl-statusBadge.is-pending { color: var(--dsw-alias-brand-primary); }
.wkl-statusBadge.is-failed { color: var(--dsw-alias-danger); }
.wkl-kbHead { margin-bottom: 12px; }
.wkl-kbTitleRow { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; }
.wkl-kbTitle { margin: 0; font-size: 19px; font-weight: 600; line-height: 28px; }
.wkl-kbDesc { margin: 4px 0 0; font-size: 13px; color: var(--dsw-alias-label-secondary); }
.wkl-kbBody { display: flex; gap: 16px; min-height: 0; }
.wkl-tree {
  flex: 0 0 208px;
  align-self: flex-start;
  padding: 8px 6px;
  border: 0.5px solid var(--dsw-alias-line-1);
  border-radius: var(--dsw-radius-md);
  background: var(--dsw-alias-bg-layer-1);
  overflow: auto;
}
.wkl-treeHead { display: flex; justify-content: space-between; padding: 4px 8px 8px; font-size: 12px; color: var(--dsw-alias-label-tertiary); }
.wkl-treeItem {
  display: flex;
  align-items: center;
  gap: 6px;
  width: 100%;
  height: 32px;
  padding: 0 8px;
  border: 0;
  border-radius: var(--dsw-radius-sm);
  background: transparent;
  color: var(--dsw-alias-label-primary);
  font: inherit;
  font-size: 13px;
  text-align: left;
  cursor: pointer;
}
.wkl-treeItem:hover { background: var(--dsw-alias-interactive-bg-hover); }
.wkl-treeItem.is-active { background: var(--dsw-alias-interactive-bg-hover); font-weight: 600; }
.wkl-treeItem .wkl-treeName { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wkl-treeItem .wkl-treeCount { font-size: 11px; color: var(--dsw-alias-label-tertiary); font-weight: 400; }
.wkl-kbList { flex: 1; min-width: 0; }
.wkl-kbListHead { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 8px; }
.wkl-crumb { display: flex; align-items: center; gap: 6px; font-size: 13px; color: var(--dsw-alias-label-secondary); min-width: 0; }
.wkl-crumb strong { color: var(--dsw-alias-label-primary); font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wkl-notice {
  padding: 18px;
  border: 0.5px dashed var(--dsw-alias-line-1);
  border-radius: var(--dsw-radius-md);
  color: var(--dsw-alias-label-secondary);
  font-size: 13px;
  text-align: center;
}
.wkl-notice.is-error { border-color: var(--dsw-alias-danger); color: var(--dsw-alias-danger); }
.wkl-notice .wkl-btn { margin-top: 10px; }
.wkl-drawer {
  position: absolute;
  top: 0;
  right: 0;
  bottom: 0;
  z-index: 30;
  display: flex;
  flex-direction: column;
  width: min(480px, 48vw);
  border-left: 0.5px solid var(--dsw-alias-border-l3);
  background: var(--dsw-alias-bg-layer-1);
  box-shadow: -10px 0 30px rgba(0, 0, 0, 0.14);
}
.wkl-drawerHead { display: flex; align-items: flex-start; gap: 10px; padding: 18px 18px 10px; }
.wkl-drawerTitle { flex: 1; min-width: 0; margin: 0; font-size: 16px; font-weight: 600; line-height: 24px; overflow-wrap: anywhere; }
.wkl-drawerMeta { padding: 0 18px 10px; font-size: 12px; color: var(--dsw-alias-label-secondary); display: grid; grid-template-columns: auto 1fr; gap: 2px 10px; }
.wkl-drawerMeta dt { color: var(--dsw-alias-label-tertiary); }
.wkl-drawerMeta dd { margin: 0; min-width: 0; overflow-wrap: anywhere; }
.wkl-drawerActions { display: flex; flex-wrap: wrap; gap: 6px; padding: 0 18px 12px; border-bottom: 0.5px solid var(--dsw-alias-line-1); }
.wkl-drawerBody { flex: 1; min-height: 0; overflow: auto; padding: 14px 18px 24px; }
.wkl-pre {
  margin: 0;
  white-space: pre-wrap;
  word-break: break-word;
  font-family: var(--ds-font-family-code);
  font-size: 12.5px;
  line-height: 1.7;
}
.wkl-drawerBody img { display: block; max-width: 100%; height: auto; margin: 0 auto; border-radius: var(--dsw-radius-sm); }
.wkl-drawerBody iframe { display: block; width: 100%; height: 70vh; border: 0.5px solid var(--dsw-alias-line-1); border-radius: var(--dsw-radius-sm); }
.wkl-overlay {
  position: fixed;
  inset: 0;
  z-index: 80;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px;
  background: rgba(0, 0, 0, 0.28);
}
.wkl-dialog {
  width: min(460px, 100%);
  max-height: 86vh;
  overflow: auto;
  padding: 20px;
  border: 0.5px solid var(--dsw-alias-border-l3);
  border-radius: var(--dsw-radius-lg);
  background: var(--dsw-alias-bg-layer-2);
  box-shadow: 0 16px 50px rgba(0, 0, 0, 0.24);
}
.wkl-dialogTitle { margin: 0 0 14px; font-size: 16px; font-weight: 600; }
.wkl-field { display: flex; flex-direction: column; gap: 5px; margin-bottom: 12px; font-size: 13px; }
.wkl-field > span { color: var(--dsw-alias-label-secondary); font-size: 12px; }
.wkl-field input, .wkl-field select, .wkl-field textarea {
  width: 100%;
  padding: 7px 10px;
  border: 0.5px solid var(--dsw-alias-border-l3);
  border-radius: var(--dsw-radius-sm);
  background: var(--dsw-alias-bg-base);
  color: var(--dsw-alias-label-primary);
  font: inherit;
  font-size: 13px;
  outline: none;
}
.wkl-field input:focus, .wkl-field select:focus, .wkl-field textarea:focus { border-color: var(--dsw-alias-brand-primary); }
.wkl-field textarea { min-height: 140px; resize: vertical; line-height: 1.6; }
.wkl-field small { font-size: 11px; color: var(--dsw-alias-label-tertiary); }
.wkl-dialogHint { margin: 0 0 12px; font-size: 13px; color: var(--dsw-alias-label-secondary); line-height: 1.6; }
.wkl-dialogFoot { display: flex; justify-content: flex-end; gap: 8px; margin-top: 16px; }
.wkl-dialogError { margin: 0 0 10px; font-size: 12px; color: var(--dsw-alias-danger); }
.wkl-uploadList { list-style: none; margin: 0 0 10px; padding: 0; font-size: 12px; max-height: 140px; overflow: auto; }
.wkl-uploadList li { display: flex; justify-content: space-between; gap: 8px; padding: 3px 0; }
.wkl-uploadList .is-ok { color: var(--dsw-alias-success); }
.wkl-uploadList .is-fail { color: var(--dsw-alias-danger); }
.wkl-toast {
  position: absolute;
  left: 50%;
  bottom: 22px;
  z-index: 90;
  transform: translateX(-50%);
  max-width: 80%;
  padding: 8px 14px;
  border-radius: var(--dsw-radius-md);
  background: var(--dsw-alias-label-primary);
  color: var(--dsw-alias-bg-base);
  font-size: 12.5px;
  box-shadow: 0 6px 20px rgba(0, 0, 0, 0.2);
}
.wkl-toolbar { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.wkl-select {
  height: 30px;
  padding: 0 8px;
  border: 0.5px solid var(--dsw-alias-border-l3);
  border-radius: var(--dsw-radius-sm);
  background: transparent;
  color: var(--dsw-alias-label-primary);
  font: inherit;
  font-size: 12px;
  outline: none;
}
.wkl-onboard { margin-top: 26px; padding-top: 16px; border-top: 0.5px solid var(--dsw-alias-line-1); }
.wkl-onboardTitle { margin: 0 0 10px; font-size: 12px; color: var(--dsw-alias-label-tertiary); }
.wkl-onboardGrid { display: grid; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); gap: 10px; }
.wkl-onboardCard {
  padding: 14px;
  border: 0.5px solid var(--dsw-alias-line-1);
  border-radius: var(--dsw-radius-md);
  background: var(--dsw-alias-bg-layer-1);
  font-size: 12px;
  line-height: 1.7;
  color: var(--dsw-alias-label-secondary);
}
.wkl-onboardCard strong { display: block; margin-bottom: 2px; color: var(--dsw-alias-label-primary); font-size: 13px; font-weight: 600; }
@media (max-width: 820px) {
  .wkl-nav { flex-basis: 168px; }
  .wkl-colOwner { display: none; }
  .wkl-kbBody { flex-direction: column; }
  .wkl-tree { flex: none; width: 100%; }
  .wkl-drawer { width: 100%; }
}
`

    // #region helpers

    async function request(path, options = {}) {
      const res = await fetch(API + path, {
        ...options,
        headers: { accept: 'application/json', ...(options.headers || {}) },
      })
      const text = await res.text()
      let json
      try {
        json = text === '' ? {} : JSON.parse(text)
      } catch {
        throw new Error(`服务器返回了无效响应（HTTP ${res.status}）`)
      }
      if (!res.ok) throw new Error(json.error || `HTTP ${res.status}`)
      if (json && json.ok === false) {
        const error = new Error(json.error || '操作失败')
        error.payload = json
        throw error
      }
      return json
    }

    function sendJson(path, method, body) {
      return request(path, {
        method,
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body ?? {}),
      })
    }

    function fmtSize(bytes) {
      const n = Number(bytes)
      if (!Number.isFinite(n) || n <= 0) return '0 B'
      if (n < 1024) return `${n} B`
      if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`
      if (n < 1024 * 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1)} MB`
      return `${(n / 1024 / 1024 / 1024).toFixed(1)} GB`
    }

    function pad2(n) { return String(n).padStart(2, '0') }

    function fmtTime(value) {
      if (!value) return '—'
      const d = new Date(value)
      if (Number.isNaN(d.getTime())) return '—'
      const now = new Date()
      const sameDay = d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate()
      const hm = `${pad2(d.getHours())}:${pad2(d.getMinutes())}`
      if (sameDay) return `今天 ${hm}`
      const y = new Date(now.getTime() - 86400000)
      if (d.getFullYear() === y.getFullYear() && d.getMonth() === y.getMonth() && d.getDate() === y.getDate()) return `昨天 ${hm}`
      if (d.getFullYear() === now.getFullYear()) return `${d.getMonth() + 1}月${d.getDate()}日 ${hm}`
      return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日 ${hm}`
    }

    function extOf(doc) {
      const name = (doc && (doc.fileName || doc.title)) || ''
      const idx = name.lastIndexOf('.')
      return idx === -1 ? '' : name.slice(idx + 1).toLowerCase()
    }

    const EXT_STYLE = {
      md: ['M', '#2f6fed'], markdown: ['M', '#2f6fed'], txt: ['T', '#5b6b7f'],
      pdf: ['P', '#d64545'],
      doc: ['W', '#2b6cb0'], docx: ['W', '#2b6cb0'],
      xls: ['X', '#2f855a'], xlsx: ['X', '#2f855a'], csv: ['X', '#2f855a'],
      ppt: ['P', '#c05621'], pptx: ['P', '#c05621'],
      png: ['▣', '#805ad5'], jpg: ['▣', '#805ad5'], jpeg: ['▣', '#805ad5'], gif: ['▣', '#805ad5'], webp: ['▣', '#805ad5'], svg: ['▣', '#805ad5'], bmp: ['▣', '#805ad5'],
      url: ['↗', '#0f8f8f'], html: ['</>', '#0f8f8f'], htm: ['</>', '#0f8f8f'],
    }

    function fileBadge(doc) {
      const ext = doc && doc.type === 'url' ? 'url' : (doc && doc.source && /^https?:/i.test(doc.source) ? 'url' : extOf(doc))
      const hit = EXT_STYLE[ext]
      if (hit) return hit
      if (doc && doc.fileType) return [String(doc.fileType).slice(0, 1).toUpperCase(), '#718096']
      return ['F', '#718096']
    }

    function typeCategory(doc) {
      const ext = doc && doc.type === 'url' ? 'url' : extOf(doc)
      if (['xls', 'xlsx', 'csv'].includes(ext)) return 'sheet'
      if (['ppt', 'pptx'].includes(ext)) return 'slide'
      if (['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'bmp'].includes(ext)) return 'image'
      if (ext === 'url' || (doc && doc.type === 'url')) return 'link'
      return 'doc'
    }

    const TYPE_FILTERS = [
      ['all', '全部类型'],
      ['doc', '文档'],
      ['sheet', '表格'],
      ['slide', '演示'],
      ['image', '图片'],
      ['link', '链接'],
    ]

    function typeLabel(type) {
      if (type === 'faq') return '问答'
      if (type === 'wiki') return 'Wiki'
      return '文档'
    }

    function parseStatusKind(status) {
      const s = String(status || '').toLowerCase()
      if (s === 'completed' || s === 'success' || s === 'done') return 'ok'
      if (s === 'failed' || s === 'error') return 'failed'
      if (s === 'pending' || s === 'processing' || s === 'parsing' || s === 'running' || s === 'queued' || s === 'draft') return 'pending'
      return ''
    }

    function parseStatusLabel(status) {
      const kind = parseStatusKind(status)
      if (kind === 'ok') return '已解析'
      if (kind === 'failed') return '解析失败'
      if (kind === 'pending') return '解析中'
      const s = String(status || '').toLowerCase()
      return s || '—'
    }

    function isParsePending(status) {
      return parseStatusKind(status) === 'pending'
    }

    // #endregion

    // #region icons

    function Icon(props) {
      const size = typeof props.size === 'number' ? props.size : 16
      const common = {
        width: size, height: size, viewBox: '0 0 24 24', fill: 'none',
        stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round',
        'aria-hidden': true, focusable: 'false',
      }
      const p = props.path
      return h('svg', common, ...(Array.isArray(p) ? p.map((d) => h('path', { d })) : [h('path', { d: p })]))
    }

    const ICON = {
      clock: ['M12 7v5l3 2', 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0z'],
      folder: ['M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7z'],
      users: ['M16 19v-1a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v1', 'M9.5 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z', 'M17 11a3 3 0 1 0 0-6', 'M21 19v-1a4 4 0 0 0-3-3.8'],
      plug: ['M9 7V3', 'M15 7V3', 'M7 7h10v4a5 5 0 0 1-10 0V7z', 'M12 16v5'],
      search: ['M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16z', 'M21 21l-4.3-4.3'],
      plus: ['M12 5v14', 'M5 12h14'],
      star: ['M12 3l2.8 5.8 6.2.9-4.5 4.4 1.1 6.2L12 17.4 6.4 20.3l1.1-6.2L3 9.7l6.2-.9L12 3z'],
      more: ['M5 12h.01', 'M12 12h.01', 'M19 12h.01'],
      close: ['M6 6l12 12', 'M18 6L6 18'],
      back: ['M15 6l-6 6 6 6'],
      upload: ['M12 16V4', 'M7 9l5-5 5 5', 'M4 20h16'],
      link: ['M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7L11 7', 'M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7L13 17'],
      text: ['M5 6h14', 'M5 11h14', 'M5 16h9'],
      book: ['M4 5.5C6 4.5 9 4.5 12 6c3-1.5 6-1.5 8-.5v12c-2-1-5-1-8 .5-3-1.5-6-1.5-8-.5v-12z', 'M12 6v12'],
      refresh: ['M20 11a8 8 0 1 0-2.3 6', 'M20 5v6h-6'],
      trash: ['M4 7h16', 'M9 7V4h6v3', 'M6 7l1 13h10l1-13'],
      edit: ['M4 20h4l10-10-4-4L4 16v4z', 'M13.5 6.5l4 4'],
      move: ['M4 7a2 2 0 0 1 2-2h4l2 2h6a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7z', 'M12 10v6', 'M9.5 13.5L12 16l2.5-2.5'],
      download: ['M12 4v12', 'M7 11l5 5 5-5', 'M4 20h16'],
    }

    function Glyph(props) {
      const size = typeof props.size === 'number' ? props.size : 18
      return h('svg', {
        width: size, height: size, viewBox: '0 0 24 24', fill: 'none',
        stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round',
        'aria-hidden': true, focusable: 'false',
      },
        h('rect', { x: 5, y: 3.5, width: 14, height: 17, rx: 2.5 }),
        h('path', { d: 'M9 9h6' }),
        h('path', { d: 'M9 13h6' }),
        h('path', { d: 'M9 17h3.5' }),
      )
    }

    function LibraryIcon(props) {
      const size = typeof props.size === 'number' && Number.isFinite(props.size) ? props.size : 18
      return h('svg', {
        viewBox: '0 0 24 24', width: size, height: size, fill: 'none', stroke: 'currentColor',
        strokeWidth: 1.6, strokeLinecap: 'round', strokeLinejoin: 'round',
        'aria-hidden': true, focusable: 'false',
      },
        h('path', { d: 'M5 5.5A1.5 1.5 0 0 1 6.5 4H19v16H6.5A1.5 1.5 0 0 1 5 18.5v-13z' }),
        h('path', { d: 'M8.5 8.5h7' }),
        h('path', { d: 'M8.5 12.5h7' }),
        h('path', { d: 'M8.5 16.5h4' }),
      )
    }

    // #endregion

    // #region primitives

    function FileBadge(props) {
      const [label, color] = fileBadge(props.doc)
      return h('span', { className: 'wkl-fileIcon', style: { background: color } }, label)
    }

    function Notice(props) {
      return h('div', { className: `wkl-notice${props.error ? ' is-error' : ''}` },
        h('div', null, props.children),
        props.onRetry ? h('button', { className: 'wkl-btn is-small', type: 'button', onClick: props.onRetry }, '重试') : null,
      )
    }

    function Dialog(props) {
      useEffect(() => {
        const onKey = (e) => { if (e.key === 'Escape') props.onClose && props.onClose() }
        window.addEventListener('keydown', onKey)
        return () => window.removeEventListener('keydown', onKey)
      }, [props.onClose])
      return h('div', {
        className: 'wkl-overlay',
        onMouseDown: (e) => { if (e.target === e.currentTarget && props.onClose) props.onClose() },
      },
        h('div', { className: 'wkl-dialog', role: 'dialog', 'aria-modal': 'true' },
          h('h3', { className: 'wkl-dialogTitle' }, props.title),
          props.children,
        ),
      )
    }

    function Field(props) {
      return h('label', { className: 'wkl-field' },
        h('span', null, props.label),
        props.children,
        props.hint ? h('small', null, props.hint) : null,
      )
    }

    // #endregion

    // #region the page

    function LibraryPage() {
      const [boot, setBoot] = useState({ loading: true, error: '', bases: [], me: null, consoleUrl: '' })
      const [view, setView] = useState('recent')
      const [tab, setTab] = useState('recent')
      const [activeKbId, setActiveKbId] = useState('')
      const [folder, setFolder] = useState('')
      const [typeFilter, setTypeFilter] = useState('all')
      const [listState, setListState] = useState({ loading: false, error: '', items: [], source: '' })
      const [kbState, setKbState] = useState({ loading: false, error: '', kb: null, documents: [], folders: [], truncated: false })
      const [favorites, setFavorites] = useState([])
      const [query, setQuery] = useState('')
      const [searchState, setSearchState] = useState({ q: '', loading: false, error: '', items: [], total: 0 })
      const [preview, setPreview] = useState(null)
      const [dialog, setDialog] = useState(null)
      const [menuOpen, setMenuOpen] = useState(false)
      const [toast, setToast] = useState('')
      const [reloadKey, setReloadKey] = useState(0)
      const [rowMenu, setRowMenu] = useState(null)
      const uploadRef = useRef({})
      const searchInputRef = useRef(null)
      const previewSeq = useRef(0)
      const parsePollRef = useRef(0)

      const showToast = useCallback((msg) => { setToast(msg) }, [])
      useEffect(() => {
        if (!toast) return undefined
        const t = setTimeout(() => setToast(''), 2800)
        return () => clearTimeout(t)
      }, [toast])

      const loadOverview = useCallback(async (force) => {
        try {
          const data = await request(`/overview${force ? '?refresh=1' : ''}`)
          setBoot({ loading: false, error: '', bases: data.bases || [], me: data.me || null, consoleUrl: data.consoleUrl || '' })
          return data
        } catch (error) {
          setBoot((prev) => ({ ...prev, loading: false, error: error.message || String(error) }))
          return null
        }
      }, [])

      const loadState = useCallback(async () => {
        try {
          const data = await request('/state')
          setFavorites(Array.isArray(data.favorites) ? data.favorites : [])
        } catch {
          // Non-fatal: the page still works without favourites.
        }
      }, [])

      useEffect(() => { loadOverview(false); loadState() }, [loadOverview, loadState])

      // Close the 新建 menu / row menu when clicking elsewhere.
      useEffect(() => {
        if (!menuOpen && rowMenu === null) return undefined
        const close = () => { setMenuOpen(false); setRowMenu(null) }
        window.addEventListener('mousedown', close)
        return () => window.removeEventListener('mousedown', close)
      }, [menuOpen, rowMenu])

      // Load the document list for the current view / tab.
      useEffect(() => {
        let cancelled = false
        if (view === 'recent') {
          setListState({ loading: true, error: '', items: [], source: '' })
          const path = tab === 'favorites'
            ? '/favorites'
            : tab === 'shared'
              ? '/team-documents?limit=200'
              : '/recent?limit=100'
          request(path).then((data) => {
            if (cancelled) return
            setListState({ loading: false, error: '', items: data.items || [], source: data.source || '' })
          }).catch((error) => {
            if (cancelled) return
            setListState({ loading: false, error: error.message || String(error), items: [], source: '' })
          })
        }
        return () => { cancelled = true }
      }, [view, tab, reloadKey])

      const loadKb = useCallback(async (kbId, force, quiet) => {
        if (!kbId) return
        if (quiet !== true) setKbState((prev) => ({ ...prev, loading: true, error: '' }))
        try {
          const data = await request(`/documents?kb=${encodeURIComponent(kbId)}${force ? '&refresh=1' : ''}`)
          setKbState({
            loading: false,
            error: '',
            kb: data.kb || null,
            documents: data.documents || [],
            folders: data.folders || [],
            truncated: Boolean(data.truncated),
          })
        } catch (error) {
          if (quiet !== true) {
            setKbState((prev) => ({ ...prev, loading: false, error: error.message || String(error) }))
          } else {
            parsePollRef.current = 40
            showToast('解析状态刷新失败，请手动刷新')
          }
        }
      }, [showToast])

      useEffect(() => {
        if (view === 'kb' && activeKbId) loadKb(activeKbId, false)
      }, [view, activeKbId, reloadKey, loadKb])

      // While any document in the open knowledge base is still parsing, quietly
      // re-read the list so its status moves on to 已解析 / 解析失败 by itself.
      const kbPendingParse = useMemo(
        () => (kbState.documents || []).some((doc) => isParsePending(doc.parseStatus)),
        [kbState.documents],
      )

      useEffect(() => { parsePollRef.current = 0 }, [view, activeKbId, kbPendingParse, reloadKey])

      useEffect(() => {
        if (view !== 'kb' || activeKbId === '' || !kbPendingParse) return undefined
        const timer = setInterval(() => {
          if (parsePollRef.current >= 40) { clearInterval(timer); return }
          parsePollRef.current += 1
          loadKb(activeKbId, true, true)
        }, 3000)
        return () => clearInterval(timer)
      }, [view, activeKbId, kbPendingParse, reloadKey, loadKb])

      const bases = boot.bases || []
      const baseById = useMemo(() => {
        const map = {}
        for (const b of bases) map[b.id] = b
        return map
      }, [bases])
      const mineBases = useMemo(() => bases.filter((b) => b.mine !== false), [bases])
      const teamBases = useMemo(() => bases.filter((b) => b.mine === false), [bases])
      const favSet = useMemo(() => new Set(favorites.map((f) => f.id)), [favorites])

      const activeKb = view === 'kb' ? (kbState.kb || baseById[activeKbId] || null) : null

      const openKb = useCallback((kbId) => {
        setActiveKbId(kbId)
        setFolder('')
        setTypeFilter('all')
        setRowMenu(null)
        setPreview(null)
        setQuery('')
        setSearchState({ q: '', loading: false, error: '', items: [], total: 0 })
        setView('kb')
      }, [])

      const go = useCallback((next) => {
        setView(next)
        setRowMenu(null)
        setPreview(null)
        setQuery('')
        setSearchState({ q: '', loading: false, error: '', items: [], total: 0 })
        if (next !== 'kb') setActiveKbId('')
      }, [])

      const refresh = useCallback(() => {
        setReloadKey((k) => k + 1)
        if (view === 'kb' || view === 'mine' || view === 'team' || view === 'recent') loadOverview(true)
        loadState()
      }, [view, loadOverview, loadState])

      const recordVisit = useCallback((doc) => {
        sendJson('/state', 'POST', { op: 'visit', id: doc.id, kbId: doc.kbId || '' }).catch(() => {})
      }, [])

      const openPreview = useCallback((doc) => {
        if (!doc) return
        recordVisit(doc)
        const seq = previewSeq.current + 1
        previewSeq.current = seq
        setPreview({ doc, loading: true, error: '', data: null })
        request(`/preview?id=${encodeURIComponent(doc.id)}`).then((data) => {
          if (previewSeq.current !== seq) return
          setPreview({ doc, loading: false, error: '', data })
        }).catch((error) => {
          if (previewSeq.current !== seq) return
          setPreview({ doc, loading: false, error: error.message || String(error), data: null })
        })
      }, [recordVisit])

      const closePreview = useCallback(() => {
        previewSeq.current += 1
        setPreview(null)
      }, [])

      useEffect(() => {
        if (!preview) return undefined
        const onKey = (e) => { if (e.key === 'Escape') closePreview() }
        window.addEventListener('keydown', onKey)
        return () => window.removeEventListener('keydown', onKey)
      }, [preview, closePreview])

      const toggleFavorite = useCallback(async (doc) => {
        const on = favSet.has(doc.id)
        try {
          const data = await sendJson('/state', 'POST', { op: on ? 'unfavorite' : 'favorite', id: doc.id, kbId: doc.kbId || '' })
          setFavorites(Array.isArray(data.state?.favorites) ? data.state.favorites : [])
          showToast(on ? '已取消收藏' : '已收藏')
          if (view === 'recent' && tab === 'favorites') setReloadKey((k) => k + 1)
        } catch (error) {
          showToast(error.message || '操作失败')
        }
      }, [favSet, view, tab, showToast])

      const runSearch = useCallback(async (q) => {
        const needle = String(q || '').trim()
        if (needle === '') {
          setSearchState({ q: '', loading: false, error: '', items: [], total: 0 })
          return
        }
        setSearchState({ q: needle, loading: true, error: '', items: [], total: 0 })
        try {
          const data = await request(`/search?q=${encodeURIComponent(needle)}&limit=50`)
          setSearchState({ q: needle, loading: false, error: '', items: data.items || [], total: data.total || 0 })
        } catch (error) {
          setSearchState({ q: needle, loading: false, error: error.message || String(error), items: [], total: 0 })
        }
      }, [])

      const clearSearch = useCallback(() => {
        setQuery('')
        setSearchState({ q: '', loading: false, error: '', items: [], total: 0 })
      }, [])

      // ---- derived rows ----
      const filterByType = useCallback((items) => {
        if (typeFilter === 'all') return items
        return items.filter((item) => {
          const doc = item.document || item
          return typeCategory(doc) === typeFilter
        })
      }, [typeFilter])

      const kbDocs = useMemo(() => {
        const docs = kbState.documents || []
        if (folder === '') return docs
        return docs.filter((d) => d.folderPath === folder || d.folderPath.startsWith(`${folder}/`))
      }, [kbState.documents, folder])

      const kbItems = useMemo(() => filterByType(kbDocs.map((document) => ({ document }))), [kbDocs, filterByType])
      const filteredList = useMemo(() => filterByType(listState.items || []), [listState.items, filterByType])
      const filteredSearch = useMemo(() => filterByType(searchState.items || []), [searchState.items, filterByType])

      const docCount = view === 'kb' ? (kbState.documents || []).length : (listState.items || []).length
      const totalSize = useMemo(() => {
        const docs = view === 'kb' ? (kbState.documents || []) : (listState.items || []).map((i) => i.document)
        return docs.reduce((sum, d) => sum + (Number(d && d.fileSize) || 0), 0)
      }, [view, kbState.documents, listState.items])

      const ownerOf = useCallback((doc) => {
        const base = doc && doc.kbId ? baseById[doc.kbId] : null
        if (base && base.creatorName) return base.creatorName
        return '我'
      }, [baseById])

      // ---- upload ----
      const uploadFiles = useCallback(async (kbId, dir, files, onProgress) => {
        const results = []
        for (const file of files) {
          try {
            const rel = file.webkitRelativePath || file.name || 'file'
            const name = rel.split('/').pop() || file.name
            const sub = rel.includes('/') ? rel.slice(0, rel.lastIndexOf('/')) : ''
            const targetFolder = [dir, sub].filter(Boolean).join('/')
            const path = `/upload?kb=${encodeURIComponent(kbId)}&name=${encodeURIComponent(name)}&folder=${encodeURIComponent(targetFolder)}`
            const res = await fetch(API + path, {
              method: 'POST',
              headers: { accept: 'application/json', 'content-type': 'application/octet-stream' },
              body: file,
            })
            const json = await res.json().catch(() => ({}))
            if (!res.ok || json.ok === false) throw new Error(json.error || `上传失败（HTTP ${res.status}）`)
            results.push({ name, ok: true, message: '已上传' })
          } catch (error) {
            results.push({ name: file.name || 'file', ok: false, message: error.message || '上传失败' })
          }
          if (onProgress) onProgress(results.slice())
        }
        return results
      }, [])

      // ---- dialogs ----
      const openDialog = useCallback((kind, payload) => {
        setMenuOpen(false)
        setRowMenu(null)
        setDialog({ kind, ...(payload || {}) })
      }, [])

      const openRowMenu = useCallback((doc, e) => {
        if (e && typeof e.stopPropagation === 'function') e.stopPropagation()
        const x = e && Number.isFinite(e.clientX) ? Math.max(8, Math.min(e.clientX - 150, (window.innerWidth || 1200) - 210)) : 200
        const y = e && Number.isFinite(e.clientY) ? Math.max(8, Math.min(e.clientY, (window.innerHeight || 800) - 250)) : 200
        setRowMenu({ doc, x, y })
      }, [])

      const closeDialog = useCallback(() => { setDialog(null) }, [])

      const afterWrite = useCallback((kbId) => {
        if (view === 'kb' && kbId === activeKbId) loadKb(activeKbId, true)
        else setReloadKey((k) => k + 1)
        loadOverview(true)
      }, [view, activeKbId, loadKb, loadOverview])

      const deleteDoc = useCallback(async (doc) => {
        try {
          await request(`/document?id=${encodeURIComponent(doc.id)}&kb=${encodeURIComponent(doc.kbId || '')}`, { method: 'DELETE' })
          showToast('已删除')
          closePreview()
          afterWrite(doc.kbId)
        } catch (error) {
          showToast(error.message || '删除失败')
        }
      }, [afterWrite, closePreview, showToast])

      const reparseDoc = useCallback(async (doc) => {
        try {
          await sendJson('/document/reparse', 'POST', { id: doc.id, kbId: doc.kbId || '' })
          showToast('已重新提交解析')
          afterWrite(doc.kbId)
        } catch (error) {
          showToast(error.message || '操作失败')
        }
      }, [afterWrite, showToast])

      // ---- row menu ----
      function DocRow(props) {
        const { doc, at, onOpen, onFav, onMore, fav } = props
        const stop = (e) => e.stopPropagation()
        return h('tr', { onClick: () => onOpen(doc) },
          h('td', null,
            h('div', { className: 'wkl-cellName' },
              h(FileBadge, { doc }),
              h('span', { className: 'wkl-cellNameText', title: doc.title }, doc.title),
            ),
          ),
          h('td', { className: 'wkl-colStatus' },
            h('span', { className: `wkl-statusBadge is-${parseStatusKind(doc.parseStatus) || 'unknown'}` }, parseStatusLabel(doc.parseStatus)),
          ),
          h('td', { className: 'wkl-colOwner wkl-cellMuted' }, ownerOf(doc)),
          h('td', { className: 'wkl-colLoc wkl-cellMuted', title: `${doc.kbName || ''}${doc.folderPath ? ` / ${doc.folderPath}` : ''}` },
            `${doc.kbName || '—'}${doc.folderPath ? ` / ${doc.folderPath}` : ''}`),
          h('td', { className: 'wkl-colTime wkl-cellMuted' }, fmtTime(at || doc.updatedAt || doc.createdAt)),
          h('td', { className: 'wkl-actionsCell', onClick: stop },
            h('div', { className: 'wkl-rowActions' },
              h('button', {
                type: 'button',
                className: `wkl-iconBtn${fav ? ' is-fav' : ''}`,
                title: fav ? '取消收藏' : '收藏',
                onClick: (e) => { stop(e); onFav(doc) },
              }, h(Icon, { path: ICON.star, size: 15 })),
              h('button', {
                type: 'button',
                className: 'wkl-iconBtn',
                title: '更多',
                onClick: (e) => { stop(e); onMore(doc, e) },
              }, h(Icon, { path: ICON.more, size: 16 })),
            ),
          ),
        )
      }

      function DocTable(props) {
        const { items, loading, error, onRetry, empty, onOpen, onMore } = props
        if (loading) return h(Notice, null, '正在加载…')
        if (error) return h(Notice, { error: true, onRetry }, `加载失败：${error}`)
        if (!items || items.length === 0) {
          return h(Notice, null, empty || '这里还没有内容',
            onRetry ? null : undefined,
          )
        }
        return h('div', { className: 'wkl-tableWrap' },
          h('table', { className: 'wkl-table' },
            h('thead', null,
              h('tr', null,
                h('th', { className: 'wkl-colName' }, '名称'),
                h('th', { className: 'wkl-colStatus' }, '状态'),
                h('th', { className: 'wkl-colOwner' }, '所有者'),
                h('th', { className: 'wkl-colLoc' }, '位置'),
                h('th', { className: 'wkl-colTime' }, '访问时间'),
                h('th', { className: 'wkl-actionsCell' }, ''),
              ),
            ),
            h('tbody', null,
              items.map((item) => {
                const doc = item.document || item
                return h(DocRow, {
                  key: doc.id,
                  doc,
                  at: item.at,
                  fav: favSet.has(doc.id),
                  onOpen,
                  onFav: toggleFavorite,
                  onMore,
                })
              }),
            ),
          ),
        )
      }

      // ---- main sections ----
      function renderRecent() {
        return h('div', null,
          h('div', { className: 'wkl-sectionHead' },
            h('div', null,
              h('h2', { className: 'wkl-sectionTitle' }, '最近'),
              h('p', { className: 'wkl-sectionSub' },
                listState.source === 'updated'
                  ? '还没有访问记录，这里先按最近更新展示'
                  : '按访问时间排列'),
            ),
            h('div', { className: 'wkl-toolbar' },
              h('select', {
                className: 'wkl-select', value: typeFilter,
                onChange: (e) => setTypeFilter(e.target.value),
              }, TYPE_FILTERS.map(([value, label]) => h('option', { key: value, value }, label))),
            ),
          ),
          h('div', { className: 'wkl-tabs', role: 'tablist' },
            [['recent', '最近访问'], ['shared', '与我共享'], ['favorites', '我的收藏']].map(([key, label]) =>
              h('button', {
                key, type: 'button', role: 'tab',
                className: `wkl-tab${tab === key ? ' is-active' : ''}`,
                'aria-selected': tab === key,
                onClick: () => setTab(key),
              }, label),
            ),
          ),
          h(DocTable, {
            items: filteredList,
            loading: listState.loading,
            error: listState.error,
            onRetry: () => setReloadKey((k) => k + 1),
            empty: tab === 'shared'
              ? (teamBases.length === 0 ? '当前凭据下没有团队资料（其他成员创建的知识库）' : '团队资料里还没有文档')
              : tab === 'favorites' ? '还没有收藏；点击文档行的星标即可收藏' : '还没有最近访问的文档',
            onOpen: openPreview,
            onMore: openRowMenu,
          }),
          renderOnboarding(),
        )
      }

      function renderOnboarding() {
        return h('div', { className: 'wkl-onboard' },
          h('p', { className: 'wkl-onboardTitle' }, '一分钟了解资料库'),
          h('div', { className: 'wkl-onboardGrid' },
            h('div', { className: 'wkl-onboardCard' },
              h('strong', null, '把文件放进知识库'),
              '点击右上角「新建」上传文件、粘贴文字或添加链接；也可以在我的资料里新建知识库。'),
            h('div', { className: 'wkl-onboardCard' },
              h('strong', null, '和 Agent 一起用'),
              '文档解析完成后，Agent 就能通过 weknora_search / weknora_read_document 检索并引用它。'),
            h('div', { className: 'wkl-onboardCard' },
              h('strong', null, '在对话里 @ 引用'),
              '在输入框用 @ 选择知识库、文件夹或单篇文档，把检索范围限定到它。'),
          ),
        )
      }

      function renderBases(which) {
        const list = which === 'team' ? teamBases : mineBases
        const title = which === 'team' ? '团队资料' : '我的资料'
        const sub = which === 'team'
          ? (boot.me ? `由其他成员创建的知识库 · ${list.length} 个` : '当前凭据没有返回用户信息，无法区分团队资料')
          : `共 ${list.length} 个知识库`
        return h('div', null,
          h('div', { className: 'wkl-sectionHead' },
            h('div', null,
              h('h2', { className: 'wkl-sectionTitle' }, title),
              h('p', { className: 'wkl-sectionSub' }, sub),
            ),
            h('div', { className: 'wkl-toolbar' },
              h('select', {
                className: 'wkl-select', value: typeFilter,
                onChange: (e) => setTypeFilter(e.target.value),
              }, TYPE_FILTERS.map(([value, label]) => h('option', { key: value, value }, label))),
            ),
          ),
          list.length === 0
            ? h(Notice, null, which === 'team'
              ? '当前凭据下没有团队资料。WeKnora 的知识库归属由创建者决定，这里展示其他成员创建且当前凭据可见的知识库。'
              : '还没有知识库，点击下方卡片新建一个')
            : h('div', { className: 'wkl-cards' },
              list.map((base) => h('div', {
                key: base.id,
                className: 'wkl-card',
                role: 'button',
                tabIndex: 0,
                onClick: () => openKb(base.id),
                onKeyDown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openKb(base.id) } },
              },
                h('div', { className: 'wkl-cardTop' },
                  h('span', { className: 'wkl-fileIcon', style: { background: '#2f5fd0' } }, '库'),
                  h('span', { className: 'wkl-cardName', title: base.name }, base.name),
                  h('span', { className: 'wkl-badge' }, typeLabel(base.type)),
                  base.isPinned ? h('span', { className: 'wkl-badge' }, '置顶') : null,
                ),
                h('p', { className: 'wkl-cardDesc' }, base.description || '暂无描述'),
                h('div', { className: 'wkl-cardMeta' },
                  `${base.knowledgeCount || 0} 篇文档 · ${base.creatorName || '未知所有者'} · ${fmtTime(base.updatedAt)}`),
              )),
              which === 'mine'
                ? h('button', {
                  type: 'button', className: 'wkl-card wkl-cardNew',
                  onClick: () => openDialog('newkb'),
                }, h(Icon, { path: ICON.plus, size: 18 }), '新建知识库')
                : null,
            ),
        )
      }

      function renderKb() {
        const kb = activeKb
        if (!kb && kbState.loading) return h(Notice, null, '正在加载…')
        if (!kb) return h(Notice, { error: true, onRetry: () => loadKb(activeKbId, true) }, kbState.error || '知识库不存在')
        const folderLabel = folder === '' ? '全部文档' : folder
        return h('div', { className: 'wkl-kb' },
          h('div', { className: 'wkl-kbHead' },
            h('button', { type: 'button', className: 'wkl-btn is-ghost is-small', onClick: () => go(kb.mine === false ? 'team' : 'mine') },
              h(Icon, { path: ICON.back, size: 14 }), kb.mine === false ? '返回团队资料' : '返回我的资料'),
            h('div', { className: 'wkl-kbTitleRow', style: { marginTop: '4px' } },
              h('h2', { className: 'wkl-kbTitle' }, kb.name),
              h('span', { className: 'wkl-badge' }, typeLabel(kb.type)),
              kb.isPinned ? h('span', { className: 'wkl-badge' }, '置顶') : null,
              h('div', { className: 'wkl-topSpacer' }),
              h('div', { className: 'wkl-toolbar' },
                h('button', {
                  type: 'button', className: 'wkl-btn is-small',
                  disabled: kb.type === 'faq',
                  title: kb.type === 'faq' ? '问答型知识库不接受文档上传' : '上传文件到此知识库',
                  onClick: () => openDialog('upload', { kbId: kb.id, folder }),
                }, h(Icon, { path: ICON.upload, size: 14 }), '上传文件'),
                h('button', { type: 'button', className: 'wkl-btn is-small', onClick: () => openDialog('renamekb', { kb }) },
                  h(Icon, { path: ICON.edit, size: 14 }), '重命名'),
                h('button', {
                  type: 'button', className: 'wkl-btn is-small',
                  onClick: async () => {
                    try {
                      const data = await sendJson('/kb/pin', 'POST', { id: kb.id })
                      if (data.kb) setKbState((prev) => ({ ...prev, kb: { ...prev.kb, ...data.kb } }))
                      loadOverview(true)
                      showToast(data.kb && data.kb.isPinned ? '已置顶' : '已取消置顶')
                    } catch (error) { showToast(error.message || '操作失败') }
                  },
                }, kb.isPinned ? '取消置顶' : '置顶'),
                h('button', { type: 'button', className: 'wkl-btn is-small is-danger', onClick: () => openDialog('deletekb', { kb }) },
                  h(Icon, { path: ICON.trash, size: 14 }), '删除'),
                h('button', { type: 'button', className: 'wkl-btn is-small', onClick: () => loadKb(kb.id, true) },
                  h(Icon, { path: ICON.refresh, size: 14 }), '刷新'),
              ),
            ),
            kb.description ? h('p', { className: 'wkl-kbDesc' }, kb.description) : null,
          ),
          kbState.truncated
            ? h('div', { className: 'wkl-notice', style: { marginBottom: '10px' } }, '文档数量超过单次读取上限（1000 篇），列表只展示前 1000 篇。')
            : null,
          h('div', { className: 'wkl-kbBody' },
            h('aside', { className: 'wkl-tree' },
              h('div', { className: 'wkl-treeHead' },
                h('span', null, '目录'),
                h('span', null, `共 ${kbState.documents.length} 个文档`),
              ),
              h('button', {
                type: 'button',
                className: `wkl-treeItem${folder === '' ? ' is-active' : ''}`,
                onClick: () => setFolder(''),
              },
                h(Icon, { path: ICON.folder, size: 14 }),
                h('span', { className: 'wkl-treeName' }, '全部文档'),
                h('span', { className: 'wkl-treeCount' }, String(kbState.documents.length)),
              ),
              (kbState.folders || []).map((node) => {
                const depth = node.path.split('/').length - 1
                return h('button', {
                  key: node.path,
                  type: 'button',
                  className: `wkl-treeItem${folder === node.path ? ' is-active' : ''}`,
                  style: { paddingLeft: `${8 + depth * 14}px` },
                  title: node.path,
                  onClick: () => setFolder(node.path),
                },
                  h(Icon, { path: ICON.folder, size: 14 }),
                  h('span', { className: 'wkl-treeName' }, node.name),
                  h('span', { className: 'wkl-treeCount' }, String(node.total)),
                )
              }),
              h('div', { style: { padding: '8px 8px 2px' } },
                h('button', {
                  type: 'button', className: 'wkl-btn is-ghost is-small',
                  onClick: () => openDialog('newfolder', { kbId: kb.id }),
                }, h(Icon, { path: ICON.plus, size: 13 }), '新建文件夹'),
              ),
            ),
            h('div', { className: 'wkl-kbList' },
              h('div', { className: 'wkl-kbListHead' },
                h('div', { className: 'wkl-crumb' },
                  h('span', null, kb.name),
                  folder !== '' ? h('span', null, '/') : null,
                  folder !== '' ? h('strong', null, folderLabel) : null,
                  h('span', null, `· ${kbItems.length} 篇`),
                ),
                h('div', { className: 'wkl-toolbar' },
                  h('select', {
                    className: 'wkl-select', value: typeFilter,
                    onChange: (e) => setTypeFilter(e.target.value),
                  }, TYPE_FILTERS.map(([value, label]) => h('option', { key: value, value }, label))),
                  h('button', {
                    type: 'button', className: 'wkl-btn is-small',
                    disabled: kb.type === 'faq',
                    onClick: () => openDialog('upload', { kbId: kb.id, folder }),
                  }, '上传到此目录'),
                  h('button', { type: 'button', className: 'wkl-btn is-small', onClick: () => loadKb(kb.id, true) }, '刷新'),
                ),
              ),
              h(DocTable, {
                items: kbItems,
                loading: kbState.loading,
                error: kbState.error,
                onRetry: () => loadKb(kb.id, true),
                empty: kb.type === 'faq'
                  ? '问答型知识库的内容以问答对存储，请到部署后台管理'
                  : '这个目录下还没有文档，点击「上传到此目录」添加',
                onOpen: openPreview,
                onMore: openRowMenu,
              }),
            ),
          ),
        )
      }

      function renderSearch() {
        return h('div', null,
          h('div', { className: 'wkl-sectionHead' },
            h('div', null,
              h('h2', { className: 'wkl-sectionTitle' }, `搜索「${searchState.q}」`),
              h('p', { className: 'wkl-sectionSub' }, searchState.loading ? '正在搜索…' : `共 ${searchState.total} 个结果`),
            ),
            h('button', { type: 'button', className: 'wkl-btn is-small', onClick: clearSearch }, '清除搜索'),
          ),
          h(DocTable, {
            items: filteredSearch,
            loading: searchState.loading,
            error: searchState.error,
            onRetry: () => runSearch(searchState.q),
            empty: '没有匹配的文档',
            onOpen: openPreview,
            onMore: openRowMenu,
          }),
        )
      }

      function renderPreview() {
        if (!preview) return null
        const doc = preview.doc
        const data = preview.data
        const rawUrl = `${API}/preview/raw?id=${encodeURIComponent(doc.id)}`
        const dlUrl = `${API}/download?id=${encodeURIComponent(doc.id)}&name=${encodeURIComponent(doc.fileName || doc.title || 'file')}`
        const fav = favSet.has(doc.id)
        let body
        if (preview.loading) body = h(Notice, null, '正在加载预览…')
        else if (preview.error) body = h(Notice, { error: true, onRetry: () => openPreview(doc) }, `预览失败：${preview.error}`)
        else if (!data) body = h(Notice, null, '没有预览内容')
        else if (data.kind === 'text') {
          body = h('pre', { className: 'wkl-pre' }, data.text || '（空文档）')
          if (data.truncated) body = h('div', null, body, h('p', { className: 'wkl-dialogHint', style: { marginTop: '10px' } }, '内容过长，仅显示前 20 万字符。'))
        } else if (data.kind === 'image') {
          body = h('img', { src: rawUrl, alt: doc.title })
        } else if (data.kind === 'pdf') {
          body = h('iframe', { src: rawUrl, title: doc.title })
        } else if (data.kind === 'docx') {
          body = data.pdfPreview === false
            ? h(Notice, null, '当前环境没有 Office 转换服务（officeKit），Word 文档暂不支持在线预览，可下载后查看。',
              h('div', null, h('a', { className: 'wkl-btn is-small', href: dlUrl, style: { textDecoration: 'none' } }, '下载文件')))
            : h('iframe', { src: `${API}/preview/pdf?id=${encodeURIComponent(doc.id)}`, title: doc.title })
        } else {
          body = h(Notice, null, '该类型暂不支持内嵌预览，可下载后查看。',
            h('div', null, h('a', { className: 'wkl-btn is-small', href: dlUrl, style: { textDecoration: 'none' } }, '下载文件')))
        }
        return h('aside', { className: 'wkl-drawer' },
          h('div', { className: 'wkl-drawerHead' },
            h(FileBadge, { doc }),
            h('h3', { className: 'wkl-drawerTitle' }, doc.title),
            h('button', { type: 'button', className: 'wkl-iconBtn', title: '关闭', onClick: closePreview },
              h(Icon, { path: ICON.close, size: 16 })),
          ),
          h('dl', { className: 'wkl-drawerMeta' },
            h('dt', null, '知识库'), h('dd', null, doc.kbName || '—'),
            h('dt', null, '目录'), h('dd', null, doc.folderPath || '根目录'),
            h('dt', null, '类型'), h('dd', null, `${doc.fileType || typeCategory(doc)}`),
            h('dt', null, '大小'), h('dd', null, fmtSize(doc.fileSize)),
            h('dt', null, '状态'), h('dd', null, parseStatusLabel(doc.parseStatus)),
            h('dt', null, '更新'), h('dd', null, fmtTime(doc.updatedAt || doc.createdAt)),
          ),
          h('div', { className: 'wkl-drawerActions' },
            h('button', {
              type: 'button', className: `wkl-btn is-small${fav ? ' is-primary' : ''}`,
              onClick: () => toggleFavorite(doc),
            }, fav ? '★ 已收藏' : '☆ 收藏'),
            h('button', { type: 'button', className: 'wkl-btn is-small', onClick: () => openDialog('renamedoc', { doc }) }, '重命名'),
            h('button', { type: 'button', className: 'wkl-btn is-small', onClick: () => openDialog('movedoc', { doc }) }, '移动到'),
            h('button', { type: 'button', className: 'wkl-btn is-small', onClick: () => reparseDoc(doc) }, '重新解析'),
            h('a', { className: 'wkl-btn is-small', href: dlUrl, style: { textDecoration: 'none' } }, '下载'),
            h('button', { type: 'button', className: 'wkl-btn is-small is-danger', onClick: () => openDialog('deletedoc', { doc }) }, '删除'),
          ),
          h('div', { className: 'wkl-drawerBody' }, body),
        )
      }

      function renderRowMenu() {
        if (!rowMenu) return null
        const doc = rowMenu.doc
        return h('div', {
          className: 'wkl-menu',
          style: { position: 'fixed', left: `${rowMenu.x}px`, top: `${rowMenu.y}px`, right: 'auto', minWidth: '180px', zIndex: 70 },
          onMouseDown: (e) => e.stopPropagation(),
        },
          h('button', { type: 'button', className: 'wkl-menuItem', onClick: () => { setRowMenu(null); openPreview(doc) } }, '打开'),
          h('button', { type: 'button', className: 'wkl-menuItem', onClick: () => { setRowMenu(null); toggleFavorite(doc) } }, favSet.has(doc.id) ? '取消收藏' : '收藏'),
          h('button', { type: 'button', className: 'wkl-menuItem', onClick: () => { setRowMenu(null); openDialog('renamedoc', { doc }) } }, '重命名'),
          h('button', { type: 'button', className: 'wkl-menuItem', onClick: () => { setRowMenu(null); openDialog('movedoc', { doc }) } }, '移动到'),
          h('button', { type: 'button', className: 'wkl-menuItem', onClick: () => { setRowMenu(null); reparseDoc(doc) } }, '重新解析'),
          h('button', { type: 'button', className: 'wkl-menuItem', onClick: () => { setRowMenu(null); openDialog('deletedoc', { doc }) } }, '删除'),
        )
      }

      // ---- dialogs ----
      function renderDialog() {
        if (!dialog) return null
        const kind = dialog.kind
        if (kind === 'upload') return h(UploadDialog, { dialog, bases, defaultKbId: activeKbId || dialog.kbId || '', defaultFolder: dialog.folder || folder, uploadFiles, onClose: closeDialog, onDone: (kbId) => { closeDialog(); afterWrite(kbId); showToast('上传完成') }, showToast })
        if (kind === 'paste') return h(PasteDialog, { dialog, bases, defaultKbId: activeKbId || '', onClose: closeDialog, onDone: (kbId) => { closeDialog(); afterWrite(kbId); showToast('已保存到知识库') } })
        if (kind === 'link') return h(LinkDialog, { dialog, bases, defaultKbId: activeKbId || '', onClose: closeDialog, onDone: (kbId) => { closeDialog(); afterWrite(kbId); showToast('已添加链接') } })
        if (kind === 'newkb') return h(NewKbDialog, { dialog, onClose: closeDialog, onDone: (kb) => { closeDialog(); loadOverview(true); if (kb && kb.id) openKb(kb.id); showToast('已创建知识库') } })
        if (kind === 'renamekb') return h(RenameDialog, { title: '重命名知识库', initial: dialog.kb.name, onClose: closeDialog, onSubmit: async (value) => {
          await sendJson('/kb', 'PATCH', { id: dialog.kb.id, name: value })
          setKbState((prev) => ({ ...prev, kb: { ...prev.kb, name: value } }))
          loadOverview(true); closeDialog(); showToast('已重命名')
        } })
        if (kind === 'renamedoc') return h(RenameDialog, { title: '重命名文档', initial: dialog.doc.title, onClose: closeDialog, onSubmit: async (value) => {
          await sendJson('/document', 'PATCH', { id: dialog.doc.id, kbId: dialog.doc.kbId || '', title: value })
          closePreview(); closeDialog(); afterWrite(dialog.doc.kbId); showToast('已重命名')
        } })
        if (kind === 'newfolder') return h(NewFolderDialog, { dialog, onClose: closeDialog, onConfirm: (name) => { closeDialog(); openDialog('upload', { kbId: dialog.kbId, folder: [folder, name].filter(Boolean).join('/') }) } })
        if (kind === 'movedoc') return h(MoveDialog, { dialog, bases, onClose: closeDialog, onDone: (kbId, targetKb) => { closeDialog(); closePreview(); afterWrite(kbId); if (targetKb && targetKb !== kbId) loadOverview(true); showToast('已移动') } })
        if (kind === 'deletedoc') return h(ConfirmDialog, { title: '删除文档', message: `确定删除「${dialog.doc.title}」吗？删除后不可恢复。`, confirmLabel: '删除', danger: true, onClose: closeDialog, onConfirm: () => { closeDialog(); deleteDoc(dialog.doc) } })
        if (kind === 'deletekb') return h(ConfirmDialog, { title: '删除知识库', message: `确定删除知识库「${dialog.kb.name}」及其全部文档吗？删除后不可恢复。`, confirmLabel: '删除', danger: true, onClose: closeDialog, onConfirm: async () => {
          try {
            await request(`/kb?id=${encodeURIComponent(dialog.kb.id)}`, { method: 'DELETE' })
            closeDialog(); loadOverview(true); go('mine'); showToast('已删除知识库')
          } catch (error) { showToast(error.message || '删除失败') }
        } })
        return null
      }

      // ---- top bar ----
      const topTitle = view === 'recent' ? '资料库'
        : view === 'mine' ? '我的资料'
          : view === 'team' ? '团队资料'
            : (activeKb ? activeKb.name : '资料库')

      const counts = {
        recent: listState.items ? listState.items.length : 0,
        mine: mineBases.length,
        team: teamBases.length,
      }

      return h('div', { className: 'wkl-page' },
        h('style', null, STYLE),
        h('aside', { className: 'wkl-nav' },
          h('div', { className: 'wkl-navTitle' }, '资料库'),
          h('button', { type: 'button', className: `wkl-navItem${view === 'recent' ? ' is-active' : ''}`, onClick: () => go('recent') },
            h(Icon, { path: ICON.clock, size: 17 }), h('span', null, '最近'),
          ),
          h('div', { className: 'wkl-navDivider' }),
          h('button', { type: 'button', className: `wkl-navItem${view === 'mine' ? ' is-active' : ''}`, onClick: () => go('mine') },
            h(Icon, { path: ICON.folder, size: 17 }), h('span', null, '我的资料'), h('span', { className: 'wkl-navCount' }, String(counts.mine)),
          ),
          h('button', { type: 'button', className: `wkl-navItem${view === 'team' ? ' is-active' : ''}`, onClick: () => go('team') },
            h(Icon, { path: ICON.users, size: 17 }), h('span', null, '团队资料'), h('span', { className: 'wkl-navCount' }, String(counts.team)),
          ),
          h('div', { className: 'wkl-navDivider' }),
          h('button', { type: 'button', className: 'wkl-navItem', onClick: () => openDialog('newkb') },
            h(Icon, { path: ICON.plus, size: 17 }), h('span', null, '新建知识库'),
          ),
          h('div', { className: 'wkl-navSpacer' }),
          h('div', { className: 'wkl-storage' },
            h('div', { className: 'wkl-storageLine' },
              h('span', null, view === 'kb'
                ? `${docCount} 篇文档`
                : view === 'recent' ? `${docCount} 条记录` : `${bases.length} 个知识库`),
              h('span', null, view === 'kb' || view === 'recent' ? fmtSize(totalSize) : ''),
            ),
            h('div', { className: 'wkl-storageBar' }, h('i', { style: { width: '6%' } })),
            boot.consoleUrl
              ? h('a', { className: 'wkl-consoleLink', href: boot.consoleUrl, target: '_blank', rel: 'noreferrer' }, '连接更多 · 进入管理后台 ↗')
              : null,
          ),
        ),
        h('section', { className: 'wkl-main' },
          h('header', { className: 'wkl-top' },
            h('h1', { className: 'wkl-topTitle' }, topTitle),
            h('div', { className: 'wkl-topSpacer' }),
            h('div', { className: 'wkl-search' },
              h(Icon, { path: ICON.search, size: 15 }),
              h('input', {
                ref: searchInputRef,
                type: 'search',
                placeholder: '搜索资料（回车）',
                value: query,
                onChange: (e) => {
                  const v = e.target.value
                  setQuery(v)
                  if (v.trim() === '') setSearchState({ q: '', loading: false, error: '', items: [], total: 0 })
                },
                onKeyDown: (e) => { if (e.key === 'Enter') { e.preventDefault(); runSearch(query) } },
              }),
            ),
            h('div', { className: 'wkl-newWrap' },
              h('button', {
                type: 'button', className: 'wkl-btn is-primary',
                onMouseDown: (e) => e.stopPropagation(),
                onClick: () => setMenuOpen((v) => !v),
              }, h(Icon, { path: ICON.plus, size: 15 }), '新建'),
              menuOpen ? h('div', { className: 'wkl-menu', onMouseDown: (e) => e.stopPropagation() },
                h('button', { type: 'button', className: 'wkl-menuItem', onClick: () => openDialog('upload', { kbId: activeKbId, folder, mode: 'file' }) },
                  h(Icon, { path: ICON.upload, size: 15 }), '上传文件'),
                h('button', { type: 'button', className: 'wkl-menuItem', onClick: () => openDialog('upload', { kbId: activeKbId, folder, mode: 'folder' }) },
                  h(Icon, { path: ICON.upload, size: 15 }), '上传文件夹'),
                h('div', { className: 'wkl-menuSep' }),
                h('button', { type: 'button', className: 'wkl-menuItem', onClick: () => openDialog('paste') },
                  h(Icon, { path: ICON.text, size: 15 }), '粘贴文字'),
                h('button', { type: 'button', className: 'wkl-menuItem', onClick: () => openDialog('link') },
                  h(Icon, { path: ICON.link, size: 15 }), '添加链接'),
                h('div', { className: 'wkl-menuSep' }),
                h('button', { type: 'button', className: 'wkl-menuItem', onClick: () => openDialog('newkb') },
                  h(Icon, { path: ICON.book, size: 15 }), '新建知识库'),
                view === 'kb' ? h('button', { type: 'button', className: 'wkl-menuItem', onClick: () => openDialog('newfolder', { kbId: activeKbId }) },
                  h(Icon, { path: ICON.folder, size: 15 }), '新建文件夹') : null,
              ) : null,
            ),
          ),
          h('div', { className: 'wkl-body' },
            boot.loading
              ? h(Notice, null, '正在加载…')
              : boot.error && bases.length === 0
                ? h(Notice, { error: true, onRetry: () => loadOverview(true) }, `无法读取知识库列表：${boot.error}`)
                : searchState.q !== ''
                  ? renderSearch()
                  : view === 'recent'
                    ? renderRecent()
                    : view === 'mine'
                      ? renderBases('mine')
                      : view === 'team'
                        ? renderBases('team')
                        : renderKb(),
          ),
          renderPreview(),
          renderRowMenu(),
        ),
        renderDialog(),
        toast ? h('div', { className: 'wkl-toast', role: 'status' }, toast) : null,
      )
    }

    // #region dialogs

    function UploadDialog(props) {
      const { bases, defaultKbId, defaultFolder, uploadFiles, onClose, onDone } = props
      const docBases = bases.filter((b) => b.type !== 'faq')
      const initialKb = defaultKbId || (docBases[0] && docBases[0].id) || ''
      const [kbId, setKbId] = useState(initialKb)
      const [dir, setDir] = useState(defaultFolder || '')
      const [mode, setMode] = useState(props.dialog.mode || 'file')
      const [busy, setBusy] = useState(false)
      const [results, setResults] = useState([])
      const [error, setError] = useState('')
      const inputRef = useRef(null)
      const [picked, setPicked] = useState([])

      const onPick = (e) => {
        const files = Array.from(e.target.files || [])
        setPicked(files)
        setResults([])
        setError('')
      }

      const submit = async () => {
        if (!kbId) { setError('请选择目标知识库'); return }
        const files = picked
        if (files.length === 0) { setError('请选择要上传的文件'); return }
        setBusy(true)
        setError('')
        const out = await uploadFiles(kbId, dir.trim(), files, (list) => setResults(list))
        setBusy(false)
        const failed = out.filter((r) => !r.ok)
        if (failed.length > 0) {
          setError(`${failed.length} 个文件上传失败`)
          return
        }
        onDone(kbId)
      }

      return h(Dialog, { title: props.dialog.mode === 'folder' ? '上传文件夹' : '上传文件', onClose: onClose },
        docBases.length === 0
          ? h('p', { className: 'wkl-dialogHint' }, '没有可上传的知识库（问答型知识库不接受文档上传）。请先新建一个文档型知识库。')
          : h('div', null,
            h(Field, { label: '目标知识库' },
              h('select', { value: kbId, onChange: (e) => setKbId(e.target.value), disabled: busy },
                docBases.map((b) => h('option', { key: b.id, value: b.id }, b.name)),
              ),
            ),
            h(Field, { label: '目录（可选）', hint: '相对知识库根目录的路径，例如 产品/指南；不存在时自动创建' },
              h('input', { type: 'text', value: dir, placeholder: '例如 产品/指南', disabled: busy, onChange: (e) => setDir(e.target.value) }),
            ),
            h(Field, { label: '选择文件' },
              h('input', {
                ref: inputRef,
                type: 'file',
                multiple: true,
                disabled: busy,
                onChange: onPick,
                ...(mode === 'folder' ? { webkitdirectory: '', directory: '' } : {}),
              }),
            ),
            h('div', { className: 'wkl-dialogHint' }, mode === 'folder'
              ? '将上传整个文件夹；目录会保留相对结构，并追加到上面的目标目录下。'
              : '一次可选择多个文件；上传后会落到上面指定的目录。'),
            picked.length > 0 && busy
              ? h('ul', { className: 'wkl-uploadList' },
                results.map((r, i) => h('li', { key: i },
                  h('span', null, r.name),
                  h('span', { className: r.ok ? 'is-ok' : 'is-fail' }, r.message),
                )))
              : null,
            picked.length > 0 && !busy && results.length === 0
              ? h('p', { className: 'wkl-dialogHint' }, `已选择 ${picked.length} 个文件`)
              : null,
            error ? h('p', { className: 'wkl-dialogError' }, error) : null,
            h('div', { className: 'wkl-dialogFoot' },
              h('button', { type: 'button', className: 'wkl-btn', onClick: onClose, disabled: busy }, '取消'),
              h('button', { type: 'button', className: 'wkl-btn is-primary', onClick: submit, disabled: busy || docBases.length === 0 },
                busy ? '上传中…' : '上传'),
            ),
          ),
      )
    }

    function PasteDialog(props) {
      const { bases, defaultKbId, onClose, onDone } = props
      const docBases = bases.filter((b) => b.type !== 'faq')
      const [kbId, setKbId] = useState(defaultKbId || (docBases[0] && docBases[0].id) || '')
      const [title, setTitle] = useState('')
      const [content, setContent] = useState('')
      const [busy, setBusy] = useState(false)
      const [error, setError] = useState('')
      const submit = async () => {
        if (!kbId) { setError('请选择目标知识库'); return }
        if (!title.trim()) { setError('请填写标题'); return }
        if (!content.trim()) { setError('请填写内容'); return }
        setBusy(true); setError('')
        try {
          await sendJson('/ingest/text', 'POST', { kb: kbId, title: title.trim(), content })
          onDone(kbId)
        } catch (e) {
          setError(e.message || '保存失败'); setBusy(false)
        }
      }
      return h(Dialog, { title: '粘贴文字', onClose: onClose },
        h(Field, { label: '目标知识库' },
          h('select', { value: kbId, onChange: (e) => setKbId(e.target.value), disabled: busy },
            docBases.map((b) => h('option', { key: b.id, value: b.id }, b.name)),
          ),
        ),
        h(Field, { label: '标题' },
          h('input', { type: 'text', value: title, placeholder: '给这段文字取个名字', disabled: busy, onChange: (e) => setTitle(e.target.value) }),
        ),
        h(Field, { label: '内容' },
          h('textarea', { value: content, placeholder: '粘贴 Markdown 或纯文本内容', disabled: busy, onChange: (e) => setContent(e.target.value) }),
        ),
        error ? h('p', { className: 'wkl-dialogError' }, error) : null,
        h('div', { className: 'wkl-dialogFoot' },
          h('button', { type: 'button', className: 'wkl-btn', onClick: onClose, disabled: busy }, '取消'),
          h('button', { type: 'button', className: 'wkl-btn is-primary', onClick: submit, disabled: busy }, busy ? '保存中…' : '保存'),
        ),
      )
    }

    function LinkDialog(props) {
      const { bases, defaultKbId, onClose, onDone } = props
      const docBases = bases.filter((b) => b.type !== 'faq')
      const [kbId, setKbId] = useState(defaultKbId || (docBases[0] && docBases[0].id) || '')
      const [url, setUrl] = useState('')
      const [busy, setBusy] = useState(false)
      const [error, setError] = useState('')
      const submit = async () => {
        if (!kbId) { setError('请选择目标知识库'); return }
        if (!/^https?:\/\//i.test(url.trim())) { setError('链接必须以 http:// 或 https:// 开头'); return }
        setBusy(true); setError('')
        try {
          await sendJson('/ingest/url', 'POST', { kb: kbId, url: url.trim() })
          onDone(kbId)
        } catch (e) {
          setError(e.message || '添加失败'); setBusy(false)
        }
      }
      return h(Dialog, { title: '添加链接', onClose: onClose },
        h(Field, { label: '目标知识库' },
          h('select', { value: kbId, onChange: (e) => setKbId(e.target.value), disabled: busy },
            docBases.map((b) => h('option', { key: b.id, value: b.id }, b.name)),
          ),
        ),
        h(Field, { label: '链接地址', hint: '部署会抓取网页正文并切分入库' },
          h('input', { type: 'url', value: url, placeholder: 'https://example.com/article', disabled: busy, onChange: (e) => setUrl(e.target.value) }),
        ),
        error ? h('p', { className: 'wkl-dialogError' }, error) : null,
        h('div', { className: 'wkl-dialogFoot' },
          h('button', { type: 'button', className: 'wkl-btn', onClick: onClose, disabled: busy }, '取消'),
          h('button', { type: 'button', className: 'wkl-btn is-primary', onClick: submit, disabled: busy }, busy ? '添加中…' : '添加'),
        ),
      )
    }

    function NewKbDialog(props) {
      const { onClose, onDone } = props
      const [name, setName] = useState('')
      const [description, setDescription] = useState('')
      const [type, setType] = useState('document')
      const [busy, setBusy] = useState(false)
      const [error, setError] = useState('')
      const submit = async () => {
        if (!name.trim()) { setError('请填写知识库名称'); return }
        setBusy(true); setError('')
        try {
          const data = await sendJson('/kb', 'POST', { name: name.trim(), description: description.trim(), type })
          onDone(data.kb)
        } catch (e) {
          setError(e.message || '创建失败'); setBusy(false)
        }
      }
      return h(Dialog, { title: '新建知识库', onClose: onClose },
        h(Field, { label: '名称' },
          h('input', { type: 'text', value: name, placeholder: '为此知识库命名', disabled: busy, onChange: (e) => setName(e.target.value) }),
        ),
        h(Field, { label: '描述（选填）' },
          h('input', { type: 'text', value: description, placeholder: '一句话说明它装什么', disabled: busy, onChange: (e) => setDescription(e.target.value) }),
        ),
        h(Field, { label: '类型', hint: '文档型接收上传；问答型与 Wiki 型请在部署后台维护' },
          h('select', { value: type, onChange: (e) => setType(e.target.value), disabled: busy },
            h('option', { value: 'document' }, '文档'),
            h('option', { value: 'faq' }, '问答'),
            h('option', { value: 'wiki' }, 'Wiki'),
          ),
        ),
        error ? h('p', { className: 'wkl-dialogError' }, error) : null,
        h('div', { className: 'wkl-dialogFoot' },
          h('button', { type: 'button', className: 'wkl-btn', onClick: onClose, disabled: busy }, '取消'),
          h('button', { type: 'button', className: 'wkl-btn is-primary', onClick: submit, disabled: busy }, busy ? '创建中…' : '创建'),
        ),
      )
    }

    function RenameDialog(props) {
      const { title, initial, onClose, onSubmit } = props
      const [value, setValue] = useState(initial || '')
      const [busy, setBusy] = useState(false)
      const [error, setError] = useState('')
      const submit = async () => {
        if (!value.trim()) { setError('名称不能为空'); return }
        setBusy(true); setError('')
        try { await onSubmit(value.trim()) } catch (e) { setError(e.message || '保存失败'); setBusy(false) }
      }
      return h(Dialog, { title, onClose },
        h(Field, { label: '新名称' },
          h('input', { type: 'text', value, autoFocus: true, disabled: busy, onChange: (e) => setValue(e.target.value), onKeyDown: (e) => { if (e.key === 'Enter') submit() } }),
        ),
        error ? h('p', { className: 'wkl-dialogError' }, error) : null,
        h('div', { className: 'wkl-dialogFoot' },
          h('button', { type: 'button', className: 'wkl-btn', onClick: onClose, disabled: busy }, '取消'),
          h('button', { type: 'button', className: 'wkl-btn is-primary', onClick: submit, disabled: busy }, busy ? '保存中…' : '保存'),
        ),
      )
    }

    function NewFolderDialog(props) {
      const { onClose, onConfirm } = props
      const [value, setValue] = useState('')
      const [error, setError] = useState('')
      const submit = () => {
        const name = value.trim()
        if (!name) { setError('请填写文件夹名称'); return }
        if (name.includes('/') || name.includes('\\') || name === '.' || name === '..') { setError('文件夹名称不能包含 / 或 \\'); return }
        onConfirm(name)
      }
      return h(Dialog, { title: '新建文件夹', onClose },
        h('p', { className: 'wkl-dialogHint' }, 'WeKnora 的目录由文档路径推导，没有空的文件夹接口：确定后会打开上传窗口，上传到该目录时自动创建。'),
        h(Field, { label: '文件夹名称' },
          h('input', { type: 'text', value, autoFocus: true, placeholder: '例如 产品指南', onChange: (e) => { setValue(e.target.value); setError('') }, onKeyDown: (e) => { if (e.key === 'Enter') submit() } }),
        ),
        error ? h('p', { className: 'wkl-dialogError' }, error) : null,
        h('div', { className: 'wkl-dialogFoot' },
          h('button', { type: 'button', className: 'wkl-btn', onClick: onClose }, '取消'),
          h('button', { type: 'button', className: 'wkl-btn is-primary', onClick: submit }, '下一步：上传文件'),
        ),
      )
    }

    function MoveDialog(props) {
      const { dialog, bases, onClose, onDone } = props
      const doc = dialog.doc
      const docBases = bases.filter((b) => b.type !== 'faq' || b.id === doc.kbId)
      const [targetKb, setTargetKb] = useState(doc.kbId || (docBases[0] && docBases[0].id) || '')
      const [folder, setFolder] = useState('')
      const [folders, setFolders] = useState([])
      const [busy, setBusy] = useState(false)
      const [error, setError] = useState('')
      useEffect(() => {
        if (!targetKb) return undefined
        let cancelled = false
        request(`/documents?kb=${encodeURIComponent(targetKb)}`).then((data) => {
          if (!cancelled) setFolders(Array.isArray(data.folders) ? data.folders : [])
        }).catch(() => { if (!cancelled) setFolders([]) })
        return () => { cancelled = true }
      }, [targetKb])
      const submit = async () => {
        setBusy(true); setError('')
        try {
          await sendJson('/document/move', 'POST', { kb: doc.kbId || '', ids: [doc.id], folder: targetKb === doc.kbId ? folder.trim() : '', targetKb })
          onDone(doc.kbId || '', targetKb)
        } catch (e) {
          setError(e.message || '移动失败'); setBusy(false)
        }
      }
      return h(Dialog, { title: '移动到', onClose },
        h(Field, { label: '目标知识库' },
          h('select', { value: targetKb, onChange: (e) => { setTargetKb(e.target.value); setFolder('') }, disabled: busy },
            docBases.map((b) => h('option', { key: b.id, value: b.id }, b.name)),
          ),
        ),
        targetKb === doc.kbId
          ? h(Field, { label: '目标文件夹', hint: '相对知识库根目录；留空表示根目录' },
            h('input', { type: 'text', list: 'wkl-folder-list', value: folder, placeholder: '例如 产品/指南', disabled: busy, onChange: (e) => setFolder(e.target.value) }),
            h('datalist', { id: 'wkl-folder-list' }, folders.map((f) => h('option', { key: f.path, value: f.path }))),
          )
          : h('p', { className: 'wkl-dialogHint' }, '跨知识库移动会保留向量并异步完成，稍后刷新目标知识库即可看到。'),
        error ? h('p', { className: 'wkl-dialogError' }, error) : null,
        h('div', { className: 'wkl-dialogFoot' },
          h('button', { type: 'button', className: 'wkl-btn', onClick: onClose, disabled: busy }, '取消'),
          h('button', { type: 'button', className: 'wkl-btn is-primary', onClick: submit, disabled: busy }, busy ? '移动中…' : '移动'),
        ),
      )
    }

    function ConfirmDialog(props) {
      const { title, message, confirmLabel, danger, onClose, onConfirm } = props
      const [busy, setBusy] = useState(false)
      const confirm = async () => {
        setBusy(true)
        try { await onConfirm() } finally { setBusy(false) }
      }
      return h(Dialog, { title, onClose },
        h('p', { className: 'wkl-dialogHint' }, message),
        h('div', { className: 'wkl-dialogFoot' },
          h('button', { type: 'button', className: 'wkl-btn', onClick: onClose, disabled: busy }, '取消'),
          h('button', { type: 'button', className: `wkl-btn ${danger ? 'is-danger' : 'is-primary'}`, onClick: confirm, disabled: busy }, busy ? '处理中…' : (confirmLabel || '确定')),
        ),
      )
    }

    // #endregion

    const inject = ['slots', 'locale']

    function apply(ctx) {
      ctx.effect(
        () => ctx.locale.register(NS, { zh, en }),
        'weknora-library: page dictionaries',
      )
      const t = ctx.locale.bind(NS)
      ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
        name: 'sidebar.panellist',
        id: PANEL_ID,
        order: PANEL_ORDER,
        locale: NS,
        label: () => t('panel'),
      }, LibraryIcon))
      ctx.slots.inject('main', () => ctx.slots.register({
        name: 'main',
        key: PANEL_ID,
        locale: NS,
      }, LibraryPage))
    }

    exports.apply = apply
    exports.inject = inject
    exports.__internals = { fileBadge, typeCategory, fmtSize, fmtTime, parseStatusLabel, parseStatusKind, isParsePending }
    return module.exports
  },
})
