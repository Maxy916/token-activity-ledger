(() => {
  'use strict';
  const desktop = matchMedia('(min-width: 960px) and (min-height: 540px) and (prefers-reduced-motion: no-preference)');
  const shell = document.querySelector('.shell');
  if (!shell || !shell.getAnimations) return;

  const returnButton = document.createElement('button');
  returnButton.id = 'tw-return';
  returnButton.type = 'button';
  returnButton.className = 'secondary';
  returnButton.textContent = '返回开场';
  returnButton.addEventListener('click', () => showCover(true));
  function updateButton() {
    if (desktop.matches) document.getElementById('share-top').after(returnButton);
    else returnButton.remove();
  }
  desktop.addEventListener('change', updateButton);
  updateButton();
  if (!location.hash && desktop.matches) showCover(false);

  function showCover(replay) {
    if (shell.inert) return;
    const cover = document.createElement('section');
    cover.id = 'twilight';
    cover.setAttribute('aria-label', 'ChatGPT Token 活动档案');
    cover.innerHTML = `
      <div class="tw-stage">
        <div class="tw-photo" aria-hidden="true"></div>
        <div class="tw-top">
          <div class="tw-brand">
            <svg viewBox="0 0 40 40" width="38" height="38" aria-hidden="true" fill="currentColor">
              <path d="M6 22a14 14 0 0 1 28 0z"/>
              <path d="M2 25q8-2 18 0t18 0q-8 4-18 2T2 25m6 6q6-2 12-.5t12-.5q-5 4-12 2.6T8 31"/>
            </svg>
            <b>ChatGPT</b> Token 活动档案
          </div>
          <button class="tw-skip">跳过开场　↗</button>
        </div>
        <div class="tw-verse">
          <h1><span>最是人间留不住，</span><em>朱颜辞镜花辞树<span>。</span></em></h1>
          <p class="tw-credit">王国维《蝶恋花》</p>
          <div class="tw-actions">
            <button class="tw-primary">翻开档案 <span aria-hidden="true">↗</span></button>
            <button class="tw-more">向下探索 <span aria-hidden="true">↓</span></button>
          </div>
        </div>
        <div class="tw-detail" inert>
          <h2>有些对话，<em>只敢看日期<span>。</span></em></h2>
          <button class="tw-primary">进入档案 <span aria-hidden="true">↗</span></button>
        </div>
        <div class="tw-progress" aria-hidden="true">01<i><b></b></i>02</div>
        <button class="tw-open" aria-label="放大并进入档案" inert></button>
      </div>`;

    // Keep the live dashboard in place so its inputs, charts and profile frames stay mounted.
    document.body.prepend(cover);
    const expand = shell.getAnimations().find(a => a.animationName === 'tw-expand');
    if (!expand) { cover.remove(); return; }
    const tracks = cover.getAnimations({subtree:true}).filter(a => a.playState === 'paused');
    tracks.push(expand);
    const archiveTitle = document.title;
    document.title = 'ChatGPT Token 活动档案 · 暮光';
    shell.style.setProperty('--tw-archive-bg', getComputedStyle(document.body, '::before').background);
    shell.inert = true;

    const verse = cover.querySelector('.tw-verse'), detail = cover.querySelector('.tw-detail');
    const top = cover.querySelector('.tw-top'), open = cover.querySelector('.tw-open');
    const listeners = new AbortController();
    const {signal} = listeners;
    let distance, position, target, frame, last, phase;
    function finish() {
      listeners.abort();
      cancelAnimationFrame(frame);
      cover.remove();
      document.title = archiveTitle;
      shell.inert = false;
      shell.style.removeProperty('--tw-archive-bg');
      window.scrollTo({top:0, behavior:'instant'});
      if (replay) returnButton.focus({preventScroll:true});
    }
    function paint(y) {
      position = y;
      if (y >= distance - 1) return finish();
      const p = y / distance;
      for (const track of tracks) {
        const time = 1000 * p;
        if (track.animationName === 'tw-away' && time >= 280 && track.currentTime >= 280) continue;
        if (track.animationName === 'tw-dissolve' && time <= 560 && track.currentTime <= 560) continue;
        track.currentTime = time;
      }
      const next = p < .13 ? 'verse' : p < .30 ? 'turn' : p < .62 ? 'detail' : 'zoom';
      if (phase === next) return;
      phase = next;
      verse.inert = phase !== 'verse';
      detail.inert = phase !== 'detail';
      top.inert = phase === 'zoom';
      open.inert = phase !== 'detail' && phase !== 'zoom';
    }
    // Smooth stepped mouse wheels without cancelling native scrolling or delaying small trackpad movements.
    function step(now) {
      const delta = target - position;
      const elapsed = Math.min(32, Math.max(1, now - last));
      last = now;
      if (Math.abs(delta) < 1) {
        frame = 0;
        paint(target);
      } else {
        frame = requestAnimationFrame(step);
        paint(position + delta * (1 - Math.exp(-elapsed / 54)));
      }
    }
    function sync() {
      target = Math.max(0, Math.min(distance, scrollY));
      if (frame) return;
      if (Math.abs(target - position) < 24) return paint(target);
      last = performance.now();
      frame = requestAnimationFrame(step);
    }
    function measure() {
      cancelAnimationFrame(frame);
      frame = 0;
      distance = document.documentElement.scrollHeight - innerHeight;
      target = Math.min(scrollY, distance);
      paint(target);
    }
    cover.addEventListener('click', e => {
      const button = e.target.closest('button');
      if (!button) return;
      if (button.matches('.tw-skip')) return finish();
      window.scrollTo({top:button.matches('.tw-more') ? distance * .44 : distance, behavior:'smooth'});
    });
    window.addEventListener('scroll', sync, {passive:true, signal});
    window.addEventListener('resize', measure, {signal});
    window.addEventListener('hashchange', finish, {signal});
    desktop.addEventListener('change', finish, {signal});
    if (replay) {
      window.scrollTo({top:0, behavior:'instant'});
      cover.querySelector('.tw-skip').focus({preventScroll:true});
    }
    measure();
  }
})();
