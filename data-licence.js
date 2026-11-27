// 詞典與譯文數據授權頁（data-licence.html）：讀取套件內的 DATA_LICENSE.md，以 marked 排版後顯示。
// 文字只有 DATA_LICENSE.md 一個來源；這裏不改寫任何內容，只處理連結與表格的外觀。
/* global marked */
(async () => {
  const root = document.getElementById('licence');
  const plain = (text) => {
    // 排版失敗時仍然把全文顯示出來
    const pre = document.createElement('pre');
    pre.textContent = text;
    root.replaceChildren(pre);
  };
  let markdown;
  try {
    const res = await fetch('DATA_LICENSE.md');
    if (!res.ok) throw new Error(String(res.status));
    markdown = await res.text();
  } catch {
    root.innerHTML =
      '<p class="status">無法載入授權文件，請直接開啟 <a href="DATA_LICENSE.md">DATA_LICENSE.md</a>。<br>' +
      'Could not load the licence document. Open <a href="DATA_LICENSE.md">DATA_LICENSE.md</a> directly.</p>';
    return;
  }
  if (typeof marked === 'undefined' || typeof marked.parse !== 'function') {
    plain(markdown);
    return;
  }
  try {
    // DATA_LICENSE.md 是套件自己的檔案，不含用戶輸入
    root.innerHTML = marked.parse(markdown);
  } catch {
    plain(markdown);
    return;
  }
  for (const a of root.querySelectorAll('a[href]')) {
    const href = a.getAttribute('href');
    if (/^https?:/i.test(href)) {
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
    }
  }
  // 闊表格在窄視窗內可以橫向捲動
  for (const table of root.querySelectorAll('table')) {
    const wrap = document.createElement('div');
    wrap.className = 'table-wrap';
    table.replaceWith(wrap);
    wrap.append(table);
  }
})();
