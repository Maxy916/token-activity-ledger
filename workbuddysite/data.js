/* 数据加载：优先内嵌快照（snapshot.js，file:// 双击可用）；
 * HTTP 服务下尝试实时读取 ../private-data/latest.json（00:15 计划任务产物，零维护最新），
 * 失败回退 ../daily-data/latest.json；再取 ../daily-data/update-status.json 显示新鲜度。
 * 全部只在浏览器本地发生，不上传任何数据。
 */
(function (root) {
  'use strict';
  async function tryFetch(url) {
    try {
      const r = await fetch(url, { cache: 'no-store' });
      if (r.ok) return await r.json();
    } catch (e) { /* file:// 或跨源时静默回退 */ }
    return null;
  }
  root.WBData = {
    async load() {
      // The source path belongs to the local launcher only, never to the exported snapshot.
      if (root.location?.protocol === 'file:') await new Promise(resolve => {
        const script = document.createElement('script');
        script.onload = script.onerror = resolve;
        script.src = '../private-data/source.js';
        document.head.appendChild(script);
      });
      const L = root.Ledger;
      let snap = null;
      try { if (root.WB_SNAPSHOT) snap = L.validate(root.WB_SNAPSHOT); } catch (e) { console.warn('内嵌快照校验失败：', e.message); }
      let live = false;
      const priv = await tryFetch('../private-data/latest.json');
      const pub = priv ? null : await tryFetch('../daily-data/latest.json');
      const fresh = priv || pub;
      if (fresh) {
        try { snap = L.merge(snap || { version: 1 }, fresh); live = true; } catch (e) { console.warn('实时数据合并失败：', e.message); }
      }
      const status = await tryFetch('../daily-data/update-status.json');
      return { snap, status, live };
    }
  };
})(typeof window !== 'undefined' ? window : globalThis);
