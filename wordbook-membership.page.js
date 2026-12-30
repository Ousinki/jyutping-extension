var JyutWordbookMembership = (() => {
  var __defProp = Object.defineProperty;
  var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
  var __getOwnPropNames = Object.getOwnPropertyNames;
  var __hasOwnProp = Object.prototype.hasOwnProperty;
  var __export = (target, all) => {
    for (var name in all)
      __defProp(target, name, { get: all[name], enumerable: true });
  };
  var __copyProps = (to, from, except, desc) => {
    if (from && typeof from === "object" || typeof from === "function") {
      for (let key of __getOwnPropNames(from))
        if (!__hasOwnProp.call(to, key) && key !== except)
          __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
    }
    return to;
  };
  var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

  // wordbook-membership.js
  var wordbook_membership_exports = {};
  __export(wordbook_membership_exports, {
    DEFAULT_FOLDER_ID: () => DEFAULT_FOLDER_ID,
    addToFolders: () => addToFolders,
    countByFolder: () => countByFolder,
    detachFolder: () => detachFolder,
    folderIdsOf: () => folderIdsOf,
    hasCanonicalFolders: () => hasCanonicalFolders,
    isInFolder: () => isInFolder,
    normalizeFolderIds: () => normalizeFolderIds,
    removeFromFolder: () => removeFromFolder,
    replaceFolders: () => replaceFolders,
    restoreToFolders: () => restoreToFolders,
    setFolders: () => setFolders,
    wordsInFolder: () => wordsInFolder,
    wordsOnlyInFolder: () => wordsOnlyInFolder
  });
  var DEFAULT_FOLDER_ID = "default";
  function normalizeFolderIds(ids) {
    const out = [];
    if (!Array.isArray(ids)) return out;
    for (const id of ids) {
      if (typeof id === "string" && id && !out.includes(id)) out.push(id);
    }
    return out;
  }
  function folderIdsOf(word) {
    const ids = normalizeFolderIds(word && word.folderIds);
    if (ids.length) return ids;
    const single = word && typeof word.folderId === "string" && word.folderId ? word.folderId : DEFAULT_FOLDER_ID;
    return [single];
  }
  function isInFolder(word, folderId) {
    return folderIdsOf(word).includes(folderId);
  }
  function setFolders(word, ids, fallbackId = DEFAULT_FOLDER_ID) {
    const next = normalizeFolderIds(ids);
    if (!next.length) next.push(fallbackId || DEFAULT_FOLDER_ID);
    word.folderIds = next;
    word.folderId = next[0];
    return word;
  }
  function hasCanonicalFolders(word) {
    if (!word || !Array.isArray(word.folderIds) || !word.folderIds.length) return false;
    const ids = normalizeFolderIds(word.folderIds);
    return ids.length === word.folderIds.length && word.folderId === ids[0];
  }
  function addToFolders(word, ids) {
    const before = folderIdsOf(word);
    const next = normalizeFolderIds([...before, ...normalizeFolderIds(ids)]);
    if (next.length === before.length && hasCanonicalFolders(word)) return false;
    setFolders(word, next);
    return next.length !== before.length;
  }
  function removeFromFolder(word, folderId, now = Date.now()) {
    const before = folderIdsOf(word);
    if (!before.includes(folderId)) return "unchanged";
    const rest = before.filter((id) => id !== folderId);
    if (rest.length) {
      setFolders(word, rest);
      return "detached";
    }
    setFolders(word, before);
    word.deletedAt = now;
    return "trashed";
  }
  function replaceFolders(word, ids, now = Date.now()) {
    const before = folderIdsOf(word);
    const next = normalizeFolderIds(ids);
    if (!next.length) {
      setFolders(word, before);
      word.deletedAt = now;
      return "trashed";
    }
    const same = next.length === before.length && next.every((id, i) => id === before[i]);
    setFolders(word, next);
    return same ? "unchanged" : "changed";
  }
  function detachFolder(words, folderId, { fallbackId = DEFAULT_FOLDER_ID, trash = false, now = Date.now() } = {}) {
    const report = { detached: 0, moved: 0, trashed: 0 };
    const fallback = fallbackId && fallbackId !== folderId ? fallbackId : DEFAULT_FOLDER_ID;
    for (const word of Array.isArray(words) ? words : []) {
      if (!word) continue;
      const before = folderIdsOf(word);
      if (!before.includes(folderId)) continue;
      const rest = before.filter((id) => id !== folderId);
      if (rest.length) {
        setFolders(word, rest);
        report.detached++;
        continue;
      }
      setFolders(word, [fallback]);
      if (trash && !word.deletedAt) {
        word.deletedAt = now;
        report.trashed++;
      } else {
        report.moved++;
      }
    }
    return report;
  }
  function restoreToFolders(word, knownIds, fallbackId = DEFAULT_FOLDER_ID) {
    const known = knownIds instanceof Set ? knownIds : new Set(knownIds || []);
    const kept = folderIdsOf(word).filter((id) => known.has(id));
    setFolders(word, kept, fallbackId);
    delete word.deletedAt;
    return word;
  }
  function wordsInFolder(words, folderId) {
    const live = (Array.isArray(words) ? words : []).filter((w) => w && !w.deletedAt);
    if (!folderId || folderId === "all") return live;
    return live.filter((w) => isInFolder(w, folderId));
  }
  function countByFolder(words) {
    const counts = /* @__PURE__ */ new Map();
    for (const w of Array.isArray(words) ? words : []) {
      if (!w || w.deletedAt) continue;
      for (const id of folderIdsOf(w)) counts.set(id, (counts.get(id) || 0) + 1);
    }
    return counts;
  }
  function wordsOnlyInFolder(words, folderId) {
    return wordsInFolder(words, folderId).filter((w) => folderIdsOf(w).length === 1);
  }
  return __toCommonJS(wordbook_membership_exports);
})();
