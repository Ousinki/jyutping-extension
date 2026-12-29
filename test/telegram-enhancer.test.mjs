import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import {
  isTelegramWebHost,
  resolveTelegramTargetLang,
  isLikelyCantoneseMessage,
  extractTelegramMessagePayload,
  renderTelegramTranslation,
  removeTelegramTranslation,
  createTelegramTranslationCache,
  createTelegramBatchScheduler,
  extractCantoneseGlossaryHints,
  buildTelegramHeaderToolbar,
  injectTelegramStyles,
  initTelegramEnhancer,
  resolveTelegramChatMode,
} from '../src/content/telegram-enhancer.js';

describe('telegram-enhancer', () => {
  it('matches Telegram Web hostnames accurately and rejects non-web hosts', () => {
    assert.equal(isTelegramWebHost('web.telegram.org'), true);
    assert.equal(isTelegramWebHost('k.web.telegram.org'), true);
    assert.equal(isTelegramWebHost('a.web.telegram.org'), true);
    assert.equal(isTelegramWebHost('WEB.TELEGRAM.ORG'), true);
    assert.equal(isTelegramWebHost('telegram.org'), false);
    assert.equal(isTelegramWebHost('desktop.telegram.org'), false);
    assert.equal(isTelegramWebHost('t.me'), false);
    assert.equal(isTelegramWebHost('web.telegram.org.evil.example'), false);
    assert.equal(isTelegramWebHost('jyut.hk'), false);
  });

  it('resolves target translation language with Simplified Mandarin default for Chinese UI', () => {
    assert.equal(resolveTelegramTargetLang({ uiLang: 'zh-HK', zhScript: 'auto' }), 'zh-Hans');
    assert.equal(resolveTelegramTargetLang({ uiLang: 'zh-TW', zhScript: 'auto' }), 'zh-Hans');
    assert.equal(resolveTelegramTargetLang({ uiLang: 'zh-CN', zhScript: 'auto' }), 'zh-Hans');
    assert.equal(resolveTelegramTargetLang({ uiLang: 'zh-HK', zhScript: 'hans' }), 'zh-Hans');
    assert.equal(resolveTelegramTargetLang({ uiLang: 'zh-HK', zhScript: 'hant' }), 'zh-Hant');
    assert.equal(resolveTelegramTargetLang({ uiLang: 'en', zhScript: 'auto' }), 'en');
    assert.equal(resolveTelegramTargetLang({ uiLang: 'ja', zhScript: 'hant' }), 'ja');
    assert.equal(resolveTelegramTargetLang({ uiLang: 'ko', zhScript: 'auto' }), 'ko');
    assert.equal(resolveTelegramTargetLang({ uiLang: 'yue', zhScript: 'auto', contrastTargetLang: 'auto' }), 'zh-Hant');
    assert.equal(resolveTelegramTargetLang({ uiLang: 'yue', zhScript: 'hans', contrastTargetLang: 'auto' }), 'zh-Hans');
    assert.equal(resolveTelegramTargetLang({ uiLang: 'yue', zhScript: 'auto', contrastTargetLang: 'en' }), 'en');
    assert.equal(resolveTelegramTargetLang({ uiLang: 'zh-HK', zhScript: 'auto', contrastTargetLang: 'zh-Hant' }), 'zh-Hant');
  });

  it('detects authentic Cantonese chat messages while skipping Mandarin, English, and noise', () => {
    // Real Cantonese messages from the Words.hk Telegram group
    assert.equal(isLikelyCantoneseMessage('粵典嘅編輯原則應該係寬鬆過Wiki嘅（笑'), true);
    assert.equal(isLikelyCantoneseMessage('（相對地「問大家意見」嘅嘢通常會無咗件事'), true);
    assert.equal(isLikelyCantoneseMessage('冇意見 = 你想就去馬'), true);
    assert.equal(
      isLikelyCantoneseMessage('老師幾時去訓練下ai寫粵文\n早幾日老師嘅vibe writing睇得有啲辛苦'),
      true
    );
    assert.equal(
      isLikelyCantoneseMessage('tl;dr: 粵典執字會 10/10 預約日期: 10/10'),
      true
    );
    assert.equal(
      isLikelyCantoneseMessage('大家好，我係 Green，新加入嘅編輯，希望一齊幫手編好《粵典》，請多多指教！'),
      true
    );

    // Non-Cantonese standard greetings, Traditional compounds with 係, Simplified 晒/咪, English, URLs
    assert.equal(isLikelyCantoneseMessage('綠袖子你好'), false);
    assert.equal(isLikelyCantoneseMessage('你好呀！歡迎加入！'), false);
    assert.equal(isLikelyCantoneseMessage('這兩者之間沒有直接關係，系統體係很完整'), false);
    assert.equal(isLikelyCantoneseMessage('今天去海边晒太阳，猫咪很可爱'), false);
    assert.equal(isLikelyCantoneseMessage('Green joined the group via invite link'), false);
    assert.equal(isLikelyCantoneseMessage('https://github.com/wordshk/documents'), false);
    assert.equal(isLikelyCantoneseMessage('10/10 👍🎉'), false);

    // Custom dictionary Cantonese-word hook for short colloquialisms without particles
    assert.equal(
      isLikelyCantoneseMessage('候你', {
        hasCantoneseDictWord: (t) => t.includes('候你'),
      }),
      true
    );
  });

  it('extracts clean text and reply context from Telegram Web K bubbles without metadata noise', () => {
    const dom = new JSDOM(`<!DOCTYPE html>
      <div class="bubbles-inner">
        <div class="bubble is-in can-have-tail" data-mid="4201" data-peer-id="-100998877">
          <div class="bubble-content-wrapper">
            <div class="bubble-content">
              <div class="name">
                <span class="peer-title">Si Fong</span>
                <span class="badge">Owner</span>
              </div>
              <div class="reply">
                <div class="reply-content">
                  <div class="reply-title"><span class="peer-title">haru*</span></div>
                  <div class="reply-subtitle">（相對地「問大家意見」嘅嘢通常會無咗件事</div>
                </div>
              </div>
              <div class="message spoilers-container">
                <span class="translatable-message">冇意見 = 你想就去馬</span>
                <reactions-element class="reactions reactions-inline">❤️ 🍏 2</reactions-element>
                <span class="time"><span class="i18n">13:18</span><div class="time-inner">13:18</div></span>
              </div>
            </div>
          </div>
        </div>
        <div class="bubble is-in" data-mid="4202">
          <div class="bubble-content">
            <div class="message">老師幾時去訓練下ai寫粵文<br>早幾日老師嘅vibe writing睇得有啲辛苦<img class="emoji" alt="😂"><span class="time">23:18<div class="time-inner">23:18</div></span></div>
          </div>
        </div>
        <div class="bubble is-out" data-mid="4203">
          <div class="bubble-content">
            <div class="message"><span class="translatable-message">大家好，我係 Green</span><span class="time">05:19</span></div>
          </div>
        </div>
        <div class="bubble service is-service" data-mid="4204">
          <div class="bubble-content">
            <div class="service-msg">Green joined the group via invite link</div>
          </div>
        </div>
      </div>
      <div class="pinned-container">
        <div class="bubble" data-mid="999">
          <div class="message"><span class="translatable-message">Pinned preview</span></div>
        </div>
      </div>
    `);

    const doc = dom.window.document;
    const b1 = doc.querySelector('.bubble[data-mid="4201"]');
    const p1 = extractTelegramMessagePayload(b1);
    assert.ok(p1);
    assert.equal(p1.variant, 'k');
    assert.equal(p1.messageId, '4201');
    assert.equal(p1.isOutgoing, false);
    assert.equal(p1.text, '冇意見 = 你想就去馬');
    assert.ok(p1.replyText.includes('（相對地「問大家意見」嘅嘢通常會無咗件事'));

    const b2 = doc.querySelector('.bubble[data-mid="4202"]');
    const p2 = extractTelegramMessagePayload(b2);
    assert.ok(p2);
    assert.equal(p2.text, '老師幾時去訓練下ai寫粵文\n早幾日老師嘅vibe writing睇得有啲辛苦😂');

    const bOut = doc.querySelector('.bubble[data-mid="4203"]');
    const pOut = extractTelegramMessagePayload(bOut);
    assert.ok(pOut);
    assert.equal(pOut.isOutgoing, true);
    assert.equal(pOut.text, '大家好，我係 Green');

    const bService = doc.querySelector('.bubble[data-mid="4204"]');
    assert.equal(extractTelegramMessagePayload(bService), null);

    const bPinned = doc.querySelector('.pinned-container .bubble');
    assert.equal(extractTelegramMessagePayload(bPinned), null);
  });

  it('extracts clean text and reply context from Telegram Web A messages without metadata noise', () => {
    const dom = new JSDOM(`<!DOCTYPE html>
      <div class="MessageList">
        <div class="Message message-list-item" data-message-id="8801">
          <div class="content-inner">
            <div class="message-title"><span class="sender-title">吾輩はネコである</span></div>
            <div class="message-subheader">
              <div class="EmbeddedMessage">
                <div class="message-text"><p>冇意見 = 你想就去馬</p></div>
              </div>
            </div>
            <div class="text-content clearfix with-meta">
              老師幾時去訓練下ai寫粵文<br>早幾日老師嘅vibe writing睇得有啲辛苦
              <span class="MessageMeta" dir="ltr"><span class="message-time">23:18</span></span>
            </div>
            <div class="Reactions"><button>❤️ 3</button></div>
          </div>
        </div>
        <div class="Message message-list-item own" data-message-id="8802">
          <div class="content-inner">
            <div class="text-content with-meta">
              我係新加入嘅編輯
              <span class="MessageMeta"><span class="message-time">05:19</span></span>
            </div>
          </div>
        </div>
      </div>
    `);

    const doc = dom.window.document;
    const m1 = doc.querySelector('.Message[data-message-id="8801"]');
    const p1 = extractTelegramMessagePayload(m1);
    assert.ok(p1);
    assert.equal(p1.variant, 'a');
    assert.equal(p1.messageId, '8801');
    assert.equal(p1.isOutgoing, false);
    assert.equal(p1.text, '老師幾時去訓練下ai寫粵文\n早幾日老師嘅vibe writing睇得有啲辛苦');
    assert.ok(p1.replyText.includes('冇意見 = 你想就去馬'));

    const mOwn = doc.querySelector('.Message[data-message-id="8802"]');
    const pOwn = extractTelegramMessagePayload(mOwn);
    assert.ok(pOwn);
    assert.equal(pOwn.isOutgoing, true);
    assert.equal(pOwn.text, '我係新加入嘅編輯');
  });

  it('mounts inline translations before timestamps and reactions without altering original Cantonese DOM', () => {
    const dom = new JSDOM(`<!DOCTYPE html>
      <div class="bubbles-inner">
        <div class="bubble is-in" data-mid="501">
          <div class="bubble-content">
            <div class="message"><span class="translatable-message">冇意見 = 你想就去馬</span><reactions-element class="reactions">❤️</reactions-element><span class="time">13:18</span></div>
          </div>
        </div>
      </div>
      <div class="MessageList">
        <div class="Message" data-message-id="601">
          <div class="content-inner">
            <div class="text-content">粵典嘅編輯原則應該係寬鬆過Wiki嘅（笑<span class="MessageMeta">07:21</span></div>
          </div>
        </div>
      </div>
    `);
    const doc = dom.window.document;

    // Web K placement: after .translatable-message, before reactions-element and .time
    const bubbleK = doc.querySelector('.bubble[data-mid="501"]');
    const payloadK = extractTelegramMessagePayload(bubbleK);
    renderTelegramTranslation(bubbleK, payloadK, {
      status: 'done',
      translation: '没意见 = 你想就尽管去行动',
      textHash: 'h1',
    });

    const msgK = bubbleK.querySelector('.message');
    const transK = msgK.querySelector('.jhk-tg-trans');
    assert.ok(transK);
    assert.equal(transK.getAttribute('translate'), 'no');
    assert.equal(transK.getAttribute('data-jhk-tg-ui'), '1');
    assert.equal(transK.querySelector('.jhk-tg-trans-text').textContent, '没意见 = 你想就尽管去行动');
    assert.equal(msgK.querySelector('.translatable-message').textContent, '冇意見 = 你想就去馬');

    const childrenK = Array.from(msgK.children);
    const idxOrigK = childrenK.indexOf(msgK.querySelector('.translatable-message'));
    const idxTransK = childrenK.indexOf(transK);
    const idxReactK = childrenK.indexOf(msgK.querySelector('reactions-element'));
    const idxTimeK = childrenK.indexOf(msgK.querySelector('.time'));
    assert.ok(idxOrigK < idxTransK, 'translation must come after original text');
    assert.ok(idxTransK < idxReactK, 'translation must come before inline reactions');
    assert.ok(idxTransK < idxTimeK, 'translation must come before timestamp');

    // Re-render updates in place without duplicating .jhk-tg-trans, and payload re-extraction ignores .jhk-tg-trans
    renderTelegramTranslation(bubbleK, payloadK, {
      status: 'done',
      translation: '没有意见 = 你想做就动手吧',
      textHash: 'h1',
    });
    assert.equal(msgK.querySelectorAll('.jhk-tg-trans').length, 1);
    assert.equal(extractTelegramMessagePayload(bubbleK).text, '冇意見 = 你想就去馬');

    // Web A placement: before .MessageMeta
    const msgA = doc.querySelector('.Message[data-message-id="601"]');
    const payloadA = extractTelegramMessagePayload(msgA);
    renderTelegramTranslation(msgA, payloadA, {
      status: 'done',
      translation: '粤典的编辑原则应该是比Wiki宽松的（笑',
      textHash: 'h2',
    });
    const textContentA = msgA.querySelector('.text-content');
    const transA = textContentA.querySelector('.jhk-tg-trans');
    const metaA = textContentA.querySelector('.MessageMeta');
    assert.ok(transA);
    assert.equal(transA.nextElementSibling, metaA);
    assert.equal(extractTelegramMessagePayload(msgA).text, '粵典嘅編輯原則應該係寬鬆過Wiki嘅（笑');

    removeTelegramTranslation(bubbleK);
    assert.equal(msgK.querySelector('.jhk-tg-trans'), null);
  });

  it('caches translations with LRU eviction and batches concurrent requests with deduplication', async () => {
    const cache = createTelegramTranslationCache(2);
    cache.set('k1', '译文1');
    cache.set('k2', '译文2');
    assert.equal(cache.get('k1'), '译文1'); // refreshes k1
    cache.set('k3', '译文3'); // evicts k2
    assert.equal(cache.get('k2'), null);
    assert.equal(cache.get('k1'), '译文1');
    assert.equal(cache.get('k3'), '译文3');

    const calls = [];
    const scheduler = createTelegramBatchScheduler({
      batchWindowMs: 15,
      maxBatchSize: 3,
      translateBatch: async (items) => {
        calls.push(items.map((x) => x.text));
        return Object.fromEntries(items.map((x) => [x.id, `译:${x.text}`]));
      },
    });

    const [r1, r1Dup, r2, r3, r4] = await Promise.all([
      scheduler.enqueue({ key: 'a', text: '去馬', replyContext: '' }),
      scheduler.enqueue({ key: 'a', text: '去馬', replyContext: '' }),
      scheduler.enqueue({ key: 'b', text: '幾時', replyContext: '' }),
      scheduler.enqueue({ key: 'c', text: '早幾日', replyContext: '' }),
      scheduler.enqueue({ key: 'd', text: '無咗件事', replyContext: '' }),
    ]);

    assert.equal(r1, '译:去馬');
    assert.equal(r1Dup, '译:去馬');
    assert.equal(r2, '译:幾時');
    assert.equal(r3, '译:早幾日');
    assert.equal(r4, '译:無咗件事');
    // 4 unique keys split into batch of 3 + batch of 1
    assert.equal(calls.length, 2);
    assert.equal(calls[0].length, 3);
    assert.equal(calls[1].length, 1);
  });

  it('extracts Cantonese glossary hints from JHK dictionary while excluding Mandarin bridge entries', () => {
    const mockDict = {
      去馬: {
        entries: [{ defs: [{ yue: '開始行動；動手去做', eng: 'to go ahead; to take action' }] }],
      },
      怎麼會: {
        entries: [{ defs: [{ yue: '', eng: '普通話詞彙，對應地道粵語說法：點解會、邊會' }] }],
        english: ['普通話詞彙，對應地道粵語說法：點解會、邊會'],
      },
      這裡: {
        entries: [{ defs: [{ yue: '[國] 呢度', eng: '' }] }],
      },
    };
    const hints = extractCantoneseGlossaryHints('冇意見 = 你想就去馬，怎麼會喺這裡', mockDict);
    assert.equal(hints.length, 1);
    assert.ok(hints[0].includes('去馬'));
    assert.ok(hints[0].includes('開始行動'));
  });

  it('builds two visually independent switches (自動翻譯/手動 and 懸浮查詞) without shared slider track or dots', () => {
    const dom = new JSDOM('<!DOCTYPE html><html><head></head><body><div class="chat-utils"></div></body></html>');
    const doc = dom.window.document;
    injectTelegramStyles(doc);
    const css = doc.getElementById('jhk-telegram-enhancer-style')?.textContent || '';

    // Toolbar container must NOT have a shared pill track border/background (no slider look)
    assert.match(css, /\.jhk-tg-toolbar\s*\{[^}]*background:\s*transparent;/);
    assert.match(css, /\.jhk-tg-toolbar\s*\{[^}]*border:\s*none;/);
    assert.match(css, /\.jhk-tg-switch-btn\s*\{[^}]*border-radius:\s*8px;/);

    let modeClicks = 0;
    let dictClicks = 0;
    const toolbar = buildTelegramHeaderToolbar(doc, {
      onCycleMode: () => {
        modeClicks++;
      },
      onToggleHoverDict: () => {
        dictClicks++;
      },
    });

    assert.equal(toolbar.el.querySelector('.jhk-tg-header-dot'), null);

    const transBtn = toolbar.el.querySelector('.jhk-tg-btn-trans');
    const dictBtn = toolbar.el.querySelector('.jhk-tg-btn-dict');
    assert.ok(transBtn, 'standalone translation switch exists');
    assert.ok(dictBtn, 'standalone hover-dictionary switch exists');
    assert.ok(transBtn.querySelector('svg'));
    assert.ok(dictBtn.querySelector('svg'));

    // Traditional UI labels: 自動翻譯 <-> 手動, plus independent 懸浮查詞
    toolbar.update({ mode: 'auto', hoverDictEnabled: true, uiLang: 'zh-HK' });
    assert.equal(transBtn.getAttribute('data-mode'), 'auto');
    assert.equal(transBtn.querySelector('.jhk-tg-btn-label').textContent, '自動翻譯');
    assert.equal(dictBtn.getAttribute('data-active'), 'true');
    assert.equal(dictBtn.querySelector('.jhk-tg-btn-label').textContent, '懸浮查詞');

    toolbar.update({ mode: 'manual', hoverDictEnabled: false, uiLang: 'zh-HK' });
    assert.equal(transBtn.getAttribute('data-mode'), 'manual');
    assert.equal(transBtn.querySelector('.jhk-tg-btn-label').textContent, '手動');
    assert.equal(dictBtn.getAttribute('data-active'), 'false');

    // Simplified UI labels when uiLang is zh-CN
    toolbar.update({ mode: 'auto', hoverDictEnabled: true, uiLang: 'zh-CN' });
    assert.equal(transBtn.querySelector('.jhk-tg-btn-label').textContent, '自动翻译');
    assert.equal(dictBtn.querySelector('.jhk-tg-btn-label').textContent, '悬浮查词');
    toolbar.update({ mode: 'manual', hoverDictEnabled: true, uiLang: 'zh-CN' });
    assert.equal(transBtn.querySelector('.jhk-tg-btn-label').textContent, '手动');

    // Mousedown prevents default focus acquisition (eliminates Chromium blue focus outline & composer blur)
    const mdTrans = new dom.window.MouseEvent('mousedown', { bubbles: true, cancelable: true });
    transBtn.dispatchEvent(mdTrans);
    assert.equal(mdTrans.defaultPrevented, true);

    const mdDict = new dom.window.MouseEvent('mousedown', { bubbles: true, cancelable: true });
    dictBtn.dispatchEvent(mdDict);
    assert.equal(mdDict.defaultPrevented, true);

    transBtn.click();
    dictBtn.click();
    assert.equal(modeClicks, 1);
    assert.equal(dictClicks, 1);
  });

  it('anchors bubble hover button at top-right rim to avoid colliding with Telegram quick-reaction heart', () => {
    const dom = new JSDOM('<!DOCTYPE html><html><head></head><body></body></html>');
    const doc = dom.window.document;
    injectTelegramStyles(doc);
    const css = doc.getElementById('jhk-telegram-enhancer-style')?.textContent || '';
    assert.match(css, /\.jhk-tg-hover-btn\s*\{[^}]*top:\s*-9px;/);
    assert.match(css, /\.jhk-tg-hover-btn\s*\{[^}]*right:\s*8px;/);
    assert.doesNotMatch(css, /calc\(100%\s*\+\s*6px\)/);
  });

  it('supports non-destructive replace mode without blank loading flash and losslessly restores original DOM', () => {
    const dom = new JSDOM(`<!DOCTYPE html>
      <html><head></head><body>
        <div class="bubbles-inner">
          <div class="bubble is-in" data-mid="701">
            <div class="bubble-content">
              <div class="message">老師幾時去訓練下ai寫粵文<br>早幾日睇得有啲辛苦<img class="emoji" alt="😂"><reactions-element class="reactions">❤️</reactions-element><span class="time">23:18</span></div>
            </div>
          </div>
        </div>
      </body></html>
    `);
    const doc = dom.window.document;
    injectTelegramStyles(doc);

    const bubble = doc.querySelector('.bubble[data-mid="701"]');
    const payload = extractTelegramMessagePayload(bubble);

    // 1. Loading in replace mode must NOT hide original Cantonese yet (no blank flash)
    renderTelegramTranslation(bubble, payload, {
      status: 'loading',
      translation: '',
      textHash: 'hr1',
      displayMode: 'replace',
    });
    assert.equal(bubble.getAttribute('data-jhk-tg-display'), 'loading-replace');
    assert.equal(bubble.querySelector('.jhk-tg-orig-content'), null);

    // 2. Done in replace mode wraps original nodes (including <br> & <img.emoji>), leaves reactions & .time outside, and preserves extractTelegramMessagePayload
    renderTelegramTranslation(bubble, payload, {
      status: 'done',
      translation: '老师什么时候去训练下AI写粤文\n前几天看得有点辛苦😂',
      textHash: 'hr1',
      displayMode: 'replace',
    });
    assert.equal(bubble.getAttribute('data-jhk-tg-display'), 'replace');
    const origWrap = bubble.querySelector('.jhk-tg-orig-content');
    assert.ok(origWrap, 'original content wrapped non-destructively');
    assert.ok(origWrap.querySelector('br'), 'preserves line break inside wrapper');
    assert.ok(origWrap.querySelector('img.emoji'), 'preserves emoji img inside wrapper');
    assert.equal(origWrap.querySelector('reactions-element'), null, 'reactions remain outside wrapper');
    assert.equal(origWrap.querySelector('.time'), null, 'timestamp remains outside wrapper');
    assert.equal(
      extractTelegramMessagePayload(bubble).text,
      '老師幾時去訓練下ai寫粵文\n早幾日睇得有啲辛苦😂'
    );

    // 3. Removing translation unwraps .jhk-tg-orig-content losslessly back to original DOM
    removeTelegramTranslation(bubble);
    assert.equal(bubble.querySelector('.jhk-tg-orig-content'), null);
    assert.equal(bubble.getAttribute('data-jhk-tg-display'), null);
    assert.ok(bubble.querySelector('.message > br'));
    assert.ok(bubble.querySelector('.message > img.emoji'));
    assert.ok(bubble.querySelector('.message > reactions-element'));
    assert.ok(bubble.querySelector('.message > .time'));
    assert.equal(
      extractTelegramMessagePayload(bubble).text,
      '老師幾時去訓練下ai寫粵文\n早幾日睇得有啲辛苦😂'
    );
  });

  // chatMode: the mode the user saved for this chat. These tests exercise auto translation, so the
  // helper opts the chat in by default; pass null for a chat the user has never touched.
  function withWebADom(html, { onBatch, mode = 'below', chatMode = 'auto' } = {}, fn) {
    const dom = new JSDOM(html, { url: 'https://web.telegram.org/a/#-100998877' });
    if (chatMode) {
      dom.window.localStorage.setItem('jhk_tg_chat_modes_v1', JSON.stringify({ 'hash:-100998877': chatMode }));
    }
    const prev = {
      window: globalThis.window,
      document: globalThis.document,
      MutationObserver: globalThis.MutationObserver,
      IntersectionObserver: globalThis.IntersectionObserver,
      chrome: globalThis.chrome,
    };
    globalThis.window = dom.window;
    globalThis.document = dom.window.document;
    globalThis.MutationObserver = dom.window.MutationObserver;
    globalThis.IntersectionObserver = undefined;
    globalThis.chrome = {
      runtime: {
        lastError: null,
        sendMessage(msg, cb) {
          if (msg?.action === 'translateTelegramBatch') {
            Promise.resolve(onBatch ? onBatch(msg.items) : {}).then((translations) => {
              if (typeof cb === 'function') cb({ success: true, translations });
            });
          } else if (typeof cb === 'function') {
            cb({ ok: true });
          }
        },
      },
    };
    const enhancer = initTelegramEnhancer({
      isExtensionEnabled: () => true,
      getUiLang: () => 'zh-HK',
      getZhScript: () => 'auto',
      getContrastTargetLang: () => 'auto',
      getParagraphTransEngine: () => 'bing',
      getParagraphTransMode: () => mode,
      getDictionary: () => null,
    });
    const cleanup = () => {
      enhancer?.setEnabled(false);
      dom.window.close();
      for (const [k, v] of Object.entries(prev)) {
        if (v === undefined) delete globalThis[k];
        else globalThis[k] = v;
      }
    };
    return Promise.resolve()
      .then(() => fn({ dom, doc: dom.window.document, enhancer }))
      .finally(cleanup);
  }

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  it('treats only an explicit saved "auto" as auto translation', () => {
    assert.equal(resolveTelegramChatMode('auto'), 'auto');
    assert.equal(resolveTelegramChatMode('manual'), 'manual');
    assert.equal(resolveTelegramChatMode('off'), 'manual');
    assert.equal(resolveTelegramChatMode(undefined), 'manual');
    assert.equal(resolveTelegramChatMode(null), 'manual');
    assert.equal(resolveTelegramChatMode(''), 'manual');
  });

  it('sends nothing to the translation service in a chat the user has not opted in', async () => {
    let batchCalls = 0;
    const html = `<!DOCTYPE html><html><head></head><body>
      <div class="MiddleHeader"><div class="HeaderActions"></div></div>
      <div class="MessageList">
        <div class="Message message-list-item" data-message-id="9101">
          <div class="content-inner">
            <div class="text-content with-meta">冇意見 = 你想就去馬<span class="MessageMeta">10:00</span></div>
          </div>
        </div>
      </div>
    </body></html>`;

    await withWebADom(
      html,
      {
        chatMode: null,
        onBatch: (items) => {
          batchCalls++;
          return Object.fromEntries(items.map((it) => [it.id, '没意见 = 你想就行动']));
        },
      },
      async ({ doc }) => {
        await sleep(300);
        assert.equal(batchCalls, 0, 'no message leaves the page before the user opts in');
        assert.equal(doc.querySelector('.jhk-tg-trans'), null);
        assert.equal(doc.documentElement.getAttribute('data-jhk-tg-mode'), 'manual');
        const transBtn = doc.querySelector('.MiddleHeader .HeaderActions [data-mode]');
        assert.ok(transBtn, 'header toggle is mounted');
        assert.equal(transBtn.getAttribute('data-mode'), 'manual');

        // The user turns auto translation on for this chat: only now is the message sent.
        transBtn.dispatchEvent(new doc.defaultView.MouseEvent('click', { bubbles: true, cancelable: true }));
        await sleep(300);
        assert.equal(batchCalls, 1);
        assert.ok(doc.querySelector('.Message[data-message-id="9101"] .jhk-tg-trans'));
      }
    );
  });

  it('keeps outgoing Web A messages untouched during rapid typing/sending and lazily mounts hover buttons without inline style.position', async () => {
    let batchCalls = 0;
    const html = `<!DOCTYPE html><html><head></head><body>
      <div class="MiddleHeader"><div class="HeaderActions"></div></div>
      <div class="MessageList">
        <div class="Message message-list-item" data-message-id="9001">
          <div class="content-inner">
            <div class="text-content with-meta">冇意見 = 你想就去馬<span class="MessageMeta">10:00</span></div>
          </div>
        </div>
      </div>
      <div class="Composer"><div contenteditable="true" id="editable-message-text"></div></div>
    </body></html>`;

    await withWebADom(
      html,
      {
        onBatch: (items) => {
          batchCalls++;
          return Object.fromEntries(items.map((it) => [it.id, '没意见 = 你想就行动']));
        },
      },
      async ({ dom, doc }) => {
        await sleep(220);
        assert.equal(batchCalls, 1, 'initial incoming message translated once');
        assert.ok(doc.querySelector('.Message[data-message-id="9001"] .jhk-tg-trans'));

        // Rapid typing inside contenteditable composer
        const composer = doc.getElementById('editable-message-text');
        composer.textContent = 'a';
        for (let i = 0; i < 30; i++) {
          composer.firstChild.nodeValue = `打字測試 ${i}`;
        }

        // Burst of 20 rapid outgoing messages + delivery meta ticks
        const list = doc.querySelector('.MessageList');
        for (let i = 0; i < 20; i++) {
          const m = doc.createElement('div');
          m.className = 'Message message-list-item own';
          m.setAttribute('data-message-id', `100001.${i}`);
          m.innerHTML = `<div class="content-inner"><div class="text-content with-meta">我係快速測試訊息 ${i}<span class="MessageMeta"><span class="message-time">10:01</span></span></div></div>`;
          list.appendChild(m);
        }
        await sleep(260);

        const ownMsgs = Array.from(doc.querySelectorAll('.Message.own'));
        assert.equal(ownMsgs.length, 20);
        for (const m of ownMsgs) {
          assert.equal(m.querySelector('.jhk-tg-trans'), null, 'outgoing messages must not be auto-translated');
          assert.equal(m.querySelector('.jhk-tg-hover-btn'), null, 'hover buttons must not be eagerly injected into outgoing Teact bubbles');
        }
        assert.equal(batchCalls, 1, 'rapid typing and outgoing burst must not re-translate incoming messages');

        // Hovering lazily mounts button without touching inline style.position
        const target = doc.querySelector('.Message[data-message-id="9001"] .content-inner');
        target.dispatchEvent(new dom.window.MouseEvent('mouseover', { bubbles: true }));
        assert.ok(target.querySelector(':scope > .jhk-tg-hover-btn'), 'hover mounts translate button lazily');
        assert.equal(target.style.position, '', 'must rely on CSS position: relative without getComputedStyle/inline mutation');
        const css = doc.getElementById('jhk-telegram-enhancer-style')?.textContent || '';
        assert.match(css, /\.Message\s+\.content-inner[\s\S]*?position:\s*relative;/);
      }
    );
  });

  it('prevents infinite 120ms retry loops on empty/failed, identical-text, and replace-mode Web A messages', async () => {
    // 1. Empty / rate-limited response
    let emptyCalls = 0;
    await withWebADom(
      `<!DOCTYPE html><html><head></head><body>
        <div class="MiddleHeader"><div class="HeaderActions"></div></div>
        <div class="MessageList">
          <div class="Message message-list-item" data-message-id="9101">
            <div class="content-inner">
              <div class="text-content with-meta">冇意見，限流測試㗎<span class="MessageMeta">10:02</span></div>
            </div>
          </div>
        </div>
      </body></html>`,
      {
        onBatch: () => {
          emptyCalls++;
          return {};
        },
      },
      async ({ doc }) => {
        await sleep(500);
        assert.equal(emptyCalls, 1, 'failed/empty message must enter cooldown and not retry every 120ms');
        assert.equal(doc.querySelector('.Message[data-message-id="9101"] .jhk-tg-trans'), null);
      }
    );

    // 2. Identical text response
    let sameCalls = 0;
    await withWebADom(
      `<!DOCTYPE html><html><head></head><body>
        <div class="MiddleHeader"><div class="HeaderActions"></div></div>
        <div class="MessageList">
          <div class="Message message-list-item" data-message-id="9102">
            <div class="content-inner">
              <div class="text-content with-meta">冇意見，同文測試<span class="MessageMeta">10:03</span></div>
            </div>
          </div>
        </div>
      </body></html>`,
      {
        onBatch: (items) => {
          sameCalls++;
          return Object.fromEntries(items.map((it) => [it.id, it.text]));
        },
      },
      async ({ doc }) => {
        await sleep(500);
        assert.equal(sameCalls, 1, 'identical-text response must be negative-cached');
        assert.equal(doc.querySelector('.Message[data-message-id="9102"] .jhk-tg-trans'), null);
      }
    );

    // 3. Replace mode wrapping must not self-trigger re-translation loop
    let replaceCalls = 0;
    await withWebADom(
      `<!DOCTYPE html><html><head></head><body>
        <div class="MiddleHeader"><div class="HeaderActions"></div></div>
        <div class="MessageList">
          <div class="Message message-list-item" data-message-id="9103">
            <div class="content-inner">
              <div class="text-content with-meta">粵典嘅原則應該係寬鬆啲<span class="MessageMeta">10:04</span></div>
            </div>
          </div>
        </div>
      </body></html>`,
      {
        mode: 'replace',
        onBatch: (items) => {
          replaceCalls++;
          return Object.fromEntries(items.map((it) => [it.id, '粤典的原则应该是宽松一些']));
        },
      },
      async ({ doc }) => {
        await sleep(500);
        assert.equal(replaceCalls, 1, 'replace mode must not self-trigger MutationObserver loop');
        const msg = doc.querySelector('.Message[data-message-id="9103"]');
        assert.equal(msg.getAttribute('data-jhk-tg-display'), 'replace');
        assert.ok(msg.querySelector('.jhk-tg-orig-content'));
        assert.equal(extractTelegramMessagePayload(msg).text, '粵典嘅原則應該係寬鬆啲');
      }
    );
  });
});
