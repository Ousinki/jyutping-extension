// 給 background.js 用的最小 chrome API 替身：記錄右鍵選單操作，storage 存在記憶體，事件可手動觸發。
import { readFileSync } from 'node:fs';

export function installFakeChrome({ local = {}, sync = {} } = {}) {
  const stores = { local: { ...local }, sync: { ...sync } };
  const listeners = new Map();
  const event = (name) => {
    const fns = [];
    listeners.set(name, fns);
    return { addListener: (fn) => fns.push(fn), removeListener() {}, hasListener: () => false };
  };
  const menus = new Map();
  const menuLog = [];
  const actionState = { badgeText: null, badgeBackgroundColor: null, iconPath: null };
  const area = (name) => ({
    get: async (keys) => {
      const list = keys == null ? Object.keys(stores[name]) : Array.isArray(keys) ? keys : typeof keys === 'string' ? [keys] : Object.keys(keys);
      return Object.fromEntries(list.filter((k) => k in stores[name]).map((k) => [k, stores[name][k]]));
    },
    set: async (items) => {
      const changes = {};
      for (const [k, v] of Object.entries(items)) {
        changes[k] = { oldValue: stores[name][k], newValue: v };
        stores[name][k] = v;
      }
      for (const fn of listeners.get('storage.onChanged') || []) fn(changes, name);
    },
    remove: async (keys) => { for (const k of [].concat(keys)) delete stores[name][k]; },
  });
  // 用 Proxy 讓未模擬的 API 呼叫也不會出錯
  const stub = (path) => new Proxy(function () {}, {
    get: (_t, prop) => {
      if (prop === 'then') return undefined;
      if (prop === 'addListener') return (fn) => { const k = path; if (!listeners.has(k)) listeners.set(k, []); listeners.get(k).push(fn); };
      return stub(`${path}.${String(prop)}`);
    },
    apply: () => Promise.resolve(undefined),
  });
  const chrome = new Proxy({
    runtime: new Proxy({
      getURL: (p) => `chrome-extension://test/${p}`,
      getManifest: () => ({ version: '1.6.0' }),
      onInstalled: event('runtime.onInstalled'),
      onStartup: event('runtime.onStartup'),
      onMessage: event('runtime.onMessage'),
      lastError: undefined,
    }, { get: (t, p) => (p in t ? t[p] : stub(`runtime.${String(p)}`)) }),
    storage: { local: area('local'), sync: area('sync'), session: area('local'), onChanged: event('storage.onChanged') },
    action: new Proxy({
      setBadgeText: ({ text }) => { actionState.badgeText = text; return Promise.resolve(); },
      setBadgeBackgroundColor: ({ color }) => { actionState.badgeBackgroundColor = color; return Promise.resolve(); },
      setIcon: ({ path }) => { actionState.iconPath = path; return Promise.resolve(); },
      onClicked: event('action.onClicked'),
    }, { get: (t, p) => (p in t ? t[p] : stub(`action.${String(p)}`)) }),
    i18n: { getMessage: () => 'BROWSER-LOCALE-TITLE', getUILanguage: () => 'en-US' },
    contextMenus: {
      ACTION_MENU_TOP_LEVEL_LIMIT: 6,
      create: (props, cb) => {
        if (menus.has(props.id)) throw new Error(`duplicate id ${props.id}`);
        menus.set(props.id, { ...props });
        menuLog.push(['create', props.id]);
        cb && cb();
      },
      update: async (id, props) => {
        if (!menus.has(id)) throw new Error(`no such id ${id}`);
        Object.assign(menus.get(id), props);
      },
      removeAll: async () => { menus.clear(); menuLog.push(['removeAll']); },
      onClicked: event('contextMenus.onClicked'),
    },
  }, { get: (t, p) => (p in t ? t[p] : stub(String(p))) });

  globalThis.chrome = chrome;
  // service worker 全域（self / addEventListener）
  globalThis.self = globalThis;
  if (!globalThis.addEventListener) globalThis.addEventListener = () => {};
  globalThis.fetch = async (url) => {
    const rel = String(url).replace('chrome-extension://test/', '');
    const text = readFileSync(new URL(`../../${rel}`, import.meta.url), 'utf8');
    return { ok: true, json: async () => JSON.parse(text), text: async () => text };
  };
  const fire = async (name, ...args) => {
    for (const fn of listeners.get(name) || []) await fn(...args);
  };
  return { chrome, stores, menus, menuLog, actionState, fire, setLocal: area('local').set, setSync: area('sync').set };
}

export const settle = async (ms = 20) => { for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, ms)); };
