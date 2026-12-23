import { button } from './ui.js';
import { field } from './ui.js';
import { appearance, ITEMS } from '../../competitive.js';
import { esc, runScreenAction } from './ui.js';

/** @param {import('./types.js').StoreContext} ctx */
export function createStoreScreen(ctx) {
  let storeFilter = 'all';

  function openAppearance() {
    let a = appearance(ctx.account?.appearance || ctx.localAppearance);
    const active = ctx.showModal(
      'appearance',
      `<div class="eyebrow">MY PLAYER / BUILT-IN ATHLETE</div><h2>YOUR IDENTITY.</h2><div class="career-grid two">${/** @type {const} */ (['skin', 'hair', 'jersey', 'shorts', 'shoe', 'trim']).map((k) => `<label>${k.toUpperCase()}<input type="color" data-appearance="${k}" value="${a[k]}"></label>`).join('')}</div><label>HAIRSTYLE<select id="hairStyle">${['crop', 'bald', 'high', 'fade'].map((k) => `<option value="${k}" ${a.hairStyle === k ? 'selected' : ''}>${k}</option>`).join('')}</select></label><label>FACIAL HAIR<select id="beard"><option value="no">Clean shaven</option><option value="yes" ${a.beard ? 'selected' : ''}>Short beard</option></select></label><label>ROTATE PREVIEW<input id="rotatePreview" type="range" min="-3.14" max="3.14" step=".05" value="0"></label><button class="primary" id="saveAppearance">SAVE APPEARANCE</button><button class="mode" id="inventoryBtn">OWNED COSMETICS</button><p class="note">Colors and styles change visuals only. Ranked matches use standardized athletes.</p>`,
    );
    ctx.renderer.preview = { angle: 0, zoom: 3.4 };
    let refresh = () => {
      for (const el of /** @type {NodeListOf<HTMLInputElement>} */ (
        ctx.content.querySelectorAll('input[data-appearance]')
      )) {
        const channel = /** @type {'skin'|'hair'|'jersey'|'shorts'|'shoe'|'trim'} */ (
          el.dataset.appearance
        );
        a[channel] = el.value;
      }
      a.hairStyle = field('hairStyle').value;
      a.beard = field('beard').value === 'yes';
      ctx.style[0] = appearance(a);
    };
    ctx.content.querySelectorAll('[data-appearance],select').forEach((el) => {
      if (el instanceof HTMLElement) el.oninput = refresh;
    });
    field('rotatePreview').oninput = () => {
      if (ctx.renderer.preview) ctx.renderer.preview.angle = Number(field('rotatePreview').value);
    };
    const save = button('saveAppearance');
    save.onclick = () =>
      runScreenAction(
        save,
        async () => {
          refresh();
          await ctx.saveAppearance(a);
          return true;
        },
        active,
        () => {
          ctx.hideModal();
          ctx.showToast('Appearance saved.');
        },
        ctx.showToast,
      );
    ctx.$('inventoryBtn').onclick = () => openStore('owned');
    refresh();
  }

  /** @param {()=>boolean} active */
  async function loadRewards(active) {
    const owner = ctx.account?.name;
    const current = () => active() && ctx.account?.name === owner;
    const status = await ctx.api('rewards');
    if (!current() || !status) return;
    const { today, claimed, watched, dailyHC, videoHC } = status;
    const offer = videoHC > 0 && !watched && ctx.canReward();
    const panel = ctx.$('storeRewards');
    panel.innerHTML = `<div><strong>DAILY REWARDS</strong><small>Resets at 00:00 UTC · Cosmetics only</small></div>
   ${claimed ? '<span>✓ Daily coins collected</span>' : '<button class="primary" id="dailyCoins">CLAIM +' + Number(dailyHC) + ' HC</button>'}
   ${offer ? '<button class="mode" id="videoCoins">WATCH AD · +' + Number(videoHC) + ' HC</button>' : watched && videoHC ? ' <span>✓ Ad bonus collected</span>' : ''}`;
    panel.hidden = false;
    const refresh = () => openStore();
    if (!claimed) {
      const daily = button('dailyCoins');
      daily.onclick = () =>
        runScreenAction(
          daily,
          async () => current() && ctx.updateAccount('rewards/daily', { today }),
          current,
          refresh,
          ctx.showToast,
        );
    }
    if (offer) {
      const video = button('videoCoins');
      video.onclick = () =>
        runScreenAction(
          video,
          async () => {
            if (!current() || !ctx.canReward()) throw Error('Video unavailable. Try again later.');
            const ticket = await ctx.api('rewards/start', { today });
            if (!current() || !ctx.canReward()) return false;
            if (!(await ctx.rewardVideo()))
              throw Error('Video incomplete or unavailable. No coins added.');
            return current() && ctx.updateAccount('rewards/video', { today, ticket });
          },
          current,
          refresh,
          ctx.showToast,
        );
    }
  }

  function openStore(filter = storeFilter) {
    storeFilter = filter;
    if (ctx.offline || !ctx.account) {
      ctx.showModal(
        'store',
        '<h2>HOOPS STORE</h2><p>Sign in on a running game server to purchase and equip permanent cosmetics with earned Hoops Coins. Story and training use your online player.</p><button id="shopLogin" class="primary">ACCOUNT / SIGN IN</button>',
      );
      ctx.$('shopLogin').onclick = () => ctx.openAccount();
      return;
    }
    const profile = ctx.account;
    ctx.renderer.preview = null;
    ctx.style[0] = profile.style;
    let items = ITEMS.filter(
      (i) =>
        (filter === 'public-figures' && i.collection === 'public-figures') ||
        filter === 'all' ||
        (filter === 'available' &&
          !profile.inventory.includes(i.id) &&
          profile.hc >= i.price &&
          profile.rp >= (i.rank || 0)) ||
        (filter === 'owned' && profile.inventory.includes(i.id)) ||
        (filter === 'ranked' && i.rank) ||
        i.slot === filter,
    );
    const active = ctx.showModal(
      'store',
      `<div class="career-top"><div><div class="career-overline">THE LOCKER ROOM / COSMETICS</div><h2>HOOPS STORE.</h2></div><div class="ovr"><strong style="font-size:21px">${profile.hc}</strong><small>HC</small></div></div><section hidden id="storeRewards" aria-live="polite"></section><nav class="career-tabs">${[
        ['all', 'Featured'],
        ['available', 'Affordable'],
        ['skin', 'Skins'],
        ['public-figures', 'Public Figures'],
        ['ball', 'Basketballs'],
        ['jersey', 'Clothing'],
        ['shoe', 'Sneakers'],
        ['headband', 'Headbands'],
        ['sleeve', 'Sleeves'],
        ['ranked', 'Ranked'],
        ['owned', 'Owned'],
      ]
        .map(
          ([id, t]) =>
            `<button data-filter="${id}" class="${filter === id ? 'active' : ''}">${t}</button>`,
        )
        .join(
          '',
        )}</nav><div class="store-grid">${items.map((i) => `<article class="store-card" data-rarity="${i.rarity}"><div class="item-art" style="--item:${i.style.ball || i.style.jersey || i.style.shoe || i.style.headband || i.style.sleeve}"><span class="${i.slot === 'ball' ? 'ball-icon' : 'kit-icon'}">${i.slot === 'ball' ? '◉' : 'SH'}</span></div><small>${i.rarity.toUpperCase()} / ${i.slot.toUpperCase()}</small><h3>${i.name}</h3><p>${profile.inventory.includes(i.id) ? 'OWNED' : i.rank ? 'LEGEND / ' + i.rank + ' RP' : i.price.toLocaleString() + ' HC'}</p><button class="mode" data-preview="${i.id}">3D PREVIEW</button></article>`).join('') || '<p>No items in this category yet.</p>'}</div><button id="purchaseHistory" class="ghost">PURCHASE HISTORY</button>`,
    );
    void loadRewards(active).catch(() => {
      if (active()) ctx.$('storeRewards').hidden = true;
    });
    /** @type {NodeListOf<HTMLButtonElement>} */ (
      ctx.content.querySelectorAll('button[data-filter]')
    ).forEach((b) => (b.onclick = () => openStore(b.dataset.filter)));
    /** @type {NodeListOf<HTMLButtonElement>} */ (
      ctx.content.querySelectorAll('button[data-preview]')
    ).forEach((b) => (b.onclick = () => previewItem(b.dataset.preview || '')));
    ctx.$('purchaseHistory').onclick = () => {
      ctx.showModal(
        'history',
        `<h2>PURCHASE HISTORY</h2>${profile.purchases.map((/** @type {{id: string, price: number, date: string}} */ p) => `<p>${esc(ITEMS.find((i) => i.id === p.id)?.name || p.id)} · ${p.price} HC · ${esc(p.date.slice(0, 10))}</p>`).join('') || '<p>No purchases yet.</p>'}<button id="backStore" class="mode">BACK TO STORE</button>`,
      );
      ctx.$('backStore').onclick = () => openStore();
    };
  }

  /** @param {string} id */
  function previewItem(id) {
    let item = ITEMS.find((i) => i.id === id);
    if (!item || !ctx.account) return;
    let owned = ctx.account.inventory.includes(id),
      equipped = ctx.account.equipped[item.slot] === id;
    const active = ctx.showModal(
      'store-preview',
      `<div class="eyebrow">${item.rarity.toUpperCase()} / ${item.slot.toUpperCase()}</div><h2>${item.name}</h2><p>${owned ? 'Owned' : item.rank ? 'Requires ' + item.rank + ' RP' : item.price + ' HC'} · Balance ${ctx.account.hc} HC${owned || item.rank ? '' : ctx.account.hc < item.price ? ' · Need ' + (item.price - ctx.account.hc) + ' more HC' : ' · After purchase ' + (ctx.account.hc - item.price) + ' HC'}</p><label>ROTATE PREVIEW<input id="itemRotate" type="range" min="-3.14" max="3.14" step=".05" value="0"></label><button class="primary" id="buyItem" ${!owned && (ctx.account.hc < item.price || ctx.account.rp < (item.rank || 0)) ? 'disabled' : ''}>${equipped ? 'UNEQUIP' : owned ? 'EQUIP' : item.rank ? 'CLAIM & EQUIP' : 'BUY & EQUIP'}</button><button id="backStore" class="mode">BACK TO STORE</button><p class="note">${item.collection === 'public-figures' ? 'Original stylised caricature of a public figure. Not affiliated or endorsed. ' : ''}All items are cosmetic. Ball physics and player attributes remain unchanged.</p>`,
    );
    ctx.style[0] = {
      ...ctx.account.style,
      ...(item.slot === 'skin' ? { face: undefined } : {}),
      ...item.style,
    };
    ctx.renderer.preview = { angle: 0, zoom: 3.3 };
    field('itemRotate').oninput = () => {
      if (ctx.renderer.preview) ctx.renderer.preview.angle = Number(field('itemRotate').value);
    };
    ctx.$('backStore').onclick = () => openStore();
    const buy = button('buyItem');
    buy.onclick = async () => {
      if (!owned && item.price && !confirm('Spend ' + item.price + ' HC on ' + item.name + '?'))
        return;
      await runScreenAction(
        buy,
        () =>
          ctx.updateAccount(
            equipped ? 'equip/remove' : 'buy',
            equipped ? { slot: item.slot } : { id },
          ),
        active,
        () => {
          previewItem(id);
          ctx.showToast(equipped ? 'Unequipped.' : 'Equipped.');
        },
        ctx.showToast,
      );
    };
  }
  return { openAppearance, openStore };
}
