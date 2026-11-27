import test from 'node:test';
import assert from 'node:assert/strict';
import { createWelcome, setupAccountSettings } from '../src/ui/accountUI.js';
import { createAuthApi, AuthApiError } from '../src/net/authApi.js';

const user = { id: '1', username: 'NongDan', email: null };
const flush = () => new Promise(resolve => setImmediate(resolve));
function deferred() {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

// Minimal DOM for form handlers and focus, without pretending to simulate browser layout.
function dom() {
  const nodes = new Map(), doc = { activeElement: null };
  function node(id) {
    if (nodes.has(id)) return nodes.get(id);
    const value = {
      id, value: '', textContent: '', hidden: false, disabled: false, tabIndex: 0, type: 'text',
      attrs: {}, dataset: {}, listeners: new Map(), parent: null,
      setAttribute(key, value) { this.attrs[key] = value; },
      matches() { for (let current = this; current; current = current.parent) if (current.disabled) return true; return false; },
      getClientRects() { for (let current = this; current; current = current.parent) if (current.hidden) return []; return [{}]; },
      focus() { if (!this.matches() && this.getClientRects().length) doc.activeElement = this; },
      addEventListener(type, fn) { this.listeners.set(type, fn); },
      removeEventListener(type) { this.listeners.delete(type); },
      querySelectorAll() { return focusable.map(node); },
      replaceChildren(...children) { this.children = children; },
    };
    nodes.set(id, value);
    return value;
  }
  const focusable = ['authEnter', 'authLoginTab', 'authRegisterTab', 'authUsername', 'authPassword', 'authShowPassword',
    'authRepeat', 'authEmail', 'authSubmit', 'authLogout', 'authRetry'];
  for (const id of ['authLoginTab', 'authRegisterTab', 'authFormBody']) node(id).parent = node('authFields');
  node('authFields').parent = node('authForm');
  for (const id of ['authUsername', 'authPassword', 'authShowPassword', 'authRegisterFields', 'authSubmit']) node(id).parent = node('authFormBody');
  for (const id of ['authRepeat', 'authEmail']) node(id).parent = node('authRegisterFields');
  // T-064: Chơi nằm trong menu chính; đăng nhập / đăng xuất nằm trong mục Tài khoản.
  node('authEnter').parent = node('startMenu');
  node('authLogout').parent = node('authAccount');
  for (const id of ['authForm', 'authAccount']) node(id).parent = node('startAccount');
  for (const id of ['authForm', 'authAccount', 'authRetry', 'startAccount', 'startFarms', 'startSettings', 'startHelp']) node(id).hidden = true;
  for (const id of ['startMenu', 'startAccount', 'startFarms', 'startSettings', 'startHelp', 'authRetry']) node(id).parent = node('welcome');
  node('welcome').parent = node('loading');
  node('authPassword').type = node('authRepeat').type = 'password';
  doc.getElementById = node;
  doc.createElement = tag => ({ tag, textContent: '', className: '', type: '', disabled: false, children: [], attrs: {},
    setAttribute(k, v) { this.attrs[k] = v; }, append(...c) { this.children.push(...c); } });
  const event = (key, extra = {}) => ({ key, prevented: false, stopped: false,
    preventDefault() { this.prevented = true; }, stopPropagation() { this.stopped = true; }, ...extra });
  return { doc, $: node, event };
}
async function withDom(run) {
  const previous = globalThis.document, env = dom();
  globalThis.document = env.doc;
  let welcome;
  env.store = new Map();
  const storage = { getItem: k => env.store.get(k) ?? null, setItem: (k, v) => env.store.set(k, String(v)), removeItem: k => env.store.delete(k) };
  env.start = (api, options = {}) => { welcome = createWelcome(api, { storage, ...options }); return welcome; };
  try { await run(env); }
  finally { welcome?.dispose(); if (previous === undefined) delete globalThis.document; else globalThis.document = previous; }
}

test('T-065: chưa kiểm tra xong phiên / chưa tải xong danh sách thì chưa vào game; kết quả me muộn không đổi lựa chọn', async () => {
  await withDom(async ({ $, doc, start }) => {
    const pending = deferred(); let calls = 0;
    const welcome = start({ me() { calls++; return pending.promise; } });
    assert.equal(calls, 1);
    await flush();
    assert.equal($('authEnter').disabled, true, 'đang kiểm tra phiên: khóa Chơi');
    assert.equal($('startPlayName').textContent, 'Đang tải danh sách…');
    $('authEnter').onclick();
    assert.equal($('welcome').hidden, false);
    pending.resolve(null); await flush();
    assert.equal($('authEnter').disabled, false);
    assert.equal(doc.activeElement.id, 'authEnter');
    assert.equal($('startPlayName').textContent, 'Nông trại 1');
    $('authEnter').onclick();
    assert.deepEqual(await welcome.choice, { mode: 'guest', user: null });
    assert.equal($('welcome').hidden, true);
  });
});

test('T-065: tải danh sách nông trại lỗi → không vào được, Thử lại tải lại rồi mới chơi', async () => {
  await withDom(async ({ $, start }) => {
    let fail = true;
    const farmsApi = { list: async () => { if (fail) throw new Error('Máy chủ gặp lỗi.'); return { farms: [{ id: 3, name: 'Nông trại 1', updatedAt: null }], limit: 5 }; } };
    const welcome = start({ me: async () => ({ ...user, id: 1 }) }, { farmsApi });
    await flush(); await flush();
    assert.equal($('authEnter').disabled, true);
    assert.match($('authStatus').textContent, /Chưa tải được danh sách nông trại: Máy chủ gặp lỗi\. Bấm Thử lại hoặc đăng xuất/);
    assert.equal($('authRetry').hidden, false);
    $('authEnter').onclick();
    assert.equal($('welcome').hidden, false, 'không vào game khi chưa có danh sách');
    fail = false;
    await $('authRetry').onclick(); await flush();
    assert.equal($('authRetry').hidden, true);
    assert.equal($('authEnter').disabled, false);
    assert.doesNotMatch($('authStatus').textContent, /Chưa tải được/, 'thử lại thành công thì bỏ dòng lỗi');
    assert.deepEqual(welcome.loadedFarms().farms.map(f => f.id), [3], 'game dùng lại danh sách đã tải');
    assert.equal($('startPlayName').textContent, 'Nông trại 1');
    $('authEnter').onclick();
    assert.equal((await welcome.choice).mode, 'account');
  });
});

test('màn chào theo visualViewport khi bàn phím mở, dispose dọn listener và chiều cao', async () => {
  const previous=globalThis.window;
  const viewport=new EventTarget(); viewport.height=844;
  globalThis.window={visualViewport:viewport};
  try {
    await withDom(async ({$,start})=>{
      const styles=new Map();
      $('loading').style={setProperty:(name,value)=>styles.set(name,value),removeProperty:name=>styles.delete(name)};
      const welcome=start({me:async()=>null}); await flush();
      assert.equal(styles.get('--welcome-height'),'844px');
      viewport.height=340; viewport.dispatchEvent(new Event('resize'));
      assert.equal(styles.get('--welcome-height'),'340px');
      welcome.dispose(); viewport.height=600; viewport.dispatchEvent(new Event('resize'));
      assert.equal(styles.has('--welcome-height'),false);
    });
  } finally { if (previous===undefined) delete globalThis.window; else globalThis.window=previous; }
});

test('màn chào: phiên cũ chào tên bằng text, nút Chơi chọn account; logout đưa về form', async () => {
  await withDom(async ({ $, doc, start }) => {
    const welcome = start({ me: async () => user }); await flush();
    assert.equal($('authGreeting').textContent, 'Chào NongDan!');
    assert.equal($('startWho').textContent, 'Tài khoản: NongDan');
    assert.equal($('authAccount').hidden, false); assert.equal($('authForm').hidden, true);
    assert.equal(doc.activeElement.id, 'authEnter');
    $('authEnter').onclick();
    assert.deepEqual(await welcome.choice, { mode: 'account', user });
  });
  await withDom(async ({ $, doc, start }) => {
    let logouts = 0;
    const welcome = start({ me: async () => user, logout: async () => { logouts++; } }); await flush();
    welcome.showView('startAccount');
    assert.equal($('startMenu').hidden, true); assert.equal($('startAccount').hidden, false);
    await $('authLogout').onclick();
    assert.equal(logouts, 1);
    assert.equal($('authAccount').hidden, true);
    assert.equal($('authForm').hidden, false);
    assert.equal(doc.activeElement.id, 'authUsername');
  });
});

test('màn chào: lỗi mạng/timeout/server đều cho retry hoặc guest; me 401 mở form focus ô đầu', async () => {
  for (const response of ['network', 'timeout', 'server']) {
    await withDom(async ({ $, start }) => {
      let calls = 0;
      const welcome = start({ me: async () => { if (++calls === 1) throw new Error(response); return null; } });
      await flush();
      assert.match($('authStatus').textContent, /Chưa kết nối được máy chủ – bạn vẫn chơi khách được/);
      assert.equal($('authRetry').hidden, false);
      assert.equal($('authForm').hidden, true);
      assert.equal($('authEnter').disabled, false);
      await $('authRetry').onclick();
      assert.equal(calls, 2);
      assert.equal($('authForm').hidden, false);
      assert.equal($('authStatus').textContent, '');
      $('authEnter').onclick();
      assert.equal((await welcome.choice).mode, 'guest');
    });
  }
  await withDom(async ({ $, doc, start }) => {
    const welcome = start(createAuthApi(async () => new Response('{}', { status: 401 }))); await flush();
    assert.equal($('authForm').hidden, false);
    assert.equal(doc.activeElement.id, 'authEnter', 'chưa đăng nhập: ở menu chính');
    welcome.showView('startAccount');
    assert.equal(doc.activeElement.id, 'authUsername');
  });
});

test('form: dùng luật chung, kiểm xác nhận/email, hiện mật khẩu, khóa POST và không gửi hai lần', async () => {
  await withDom(async ({ $, doc, event, start }) => {
    const pending = deferred(), calls = [];
    const welcome = start({ me: async () => null, register: body => { calls.push(body); return pending.promise; } });
    await flush();
    welcome.showView('startAccount');
    $('authRegisterTab').onclick();
    assert.equal($('authRepeat').disabled, false);
    assert.equal($('authRepeat').required, true);
    assert.equal($('authPassword').autocomplete, 'new-password');
    $('authUsername').value = 'admin'; $('authPassword').value = 'password1';
    await $('authForm').onsubmit(event('Enter'));
    assert.match($('authStatus').textContent, /dành riêng/);
    assert.equal(doc.activeElement.id, 'authUsername');
    $('authUsername').value = 'NongDan'; $('authRepeat').value = 'mismatch';
    await $('authForm').onsubmit(event('Enter'));
    assert.match($('authStatus').textContent, /chưa khớp/);
    assert.equal(doc.activeElement.id, 'authRepeat');
    $('authRepeat').value = 'password1'; $('authEmail').value = 'invalid';
    await $('authForm').onsubmit(event('Enter'));
    assert.match($('authStatus').textContent, /Email/);
    assert.equal(calls.length, 0);
    $('authEmail').value = '';
    $('authShowPassword').onclick();
    assert.equal($('authPassword').type, 'text'); assert.equal($('authRepeat').type, 'text');
    $('authShowPassword').onclick(); assert.equal($('authPassword').type, 'password');
    const submit = event('Enter'), operation = $('authForm').onsubmit(submit);
    assert.equal(submit.prevented, true);
    assert.equal($('authFields').disabled, true);
    assert.equal($('authEnter').disabled, true);
    $('authEnter').onclick();
    assert.equal($('welcome').hidden, false);
    await $('authForm').onsubmit(event('Enter'));
    assert.deepEqual(calls, [{ username: 'NongDan', password: 'password1', email: '' }]);
    pending.resolve(user); await operation;
    // T-064: đăng nhập xong về menu chính, bấm Chơi mới chọn.
    assert.equal($('authAccount').hidden, false); assert.equal($('authForm').hidden, true);
    assert.equal($('startMenu').hidden, false); assert.equal($('startWho').textContent, 'Tài khoản: NongDan');
    $('authEnter').onclick();
    assert.deepEqual(await welcome.choice, { mode: 'account', user });
    assert.equal($('authPassword').value, ''); assert.equal($('authRepeat').value, '');
  });
});

test('form: 401/409/429 qua fetch giả hiện lỗi server, số giây, mở khóa và cho gửi lại', async () => {
  for (const status of [401, 409, 429]) {
    await withDom(async ({ $, event, start }) => {
      const calls = [];
      const api = createAuthApi(async (url, options) => {
        calls.push(url);
        if (url.endsWith('me')) return new Response('{}', { status: 401 });
        assert.equal(options.credentials, 'same-origin');
        return new Response(JSON.stringify({ error: `Lỗi thử ${status}`, retryAfter: status === 429 ? 88 : undefined }), { status });
      });
      start(api); await flush();
      if (status === 409) $('authRegisterTab').onclick();
      $('authUsername').value = 'NongDan'; $('authPassword').value = $('authRepeat').value = 'password1';
      await $('authForm').onsubmit(event('Enter'));
      assert.match($('authStatus').textContent, new RegExp(`Lỗi thử ${status}`));
      if (status === 429) assert.match($('authStatus').textContent, /88 giây/);
      assert.equal($('authFields').disabled, false);
      assert.equal($('authEnter').disabled, false);
      await $('authForm').onsubmit(event('Enter'));
      assert.equal(calls.length, 3);
    });
  }
});

test('form: lỗi mạng/timeout/response/5xx giữ nội dung, không hiện retry me và gửi lại được', async () => {
  for (const action of ['login', 'register']) {
    for (const failure of ['network', 'timeout', 'response', 500, 502]) {
      await withDom(async ({ $, doc, event, start }) => {
        let checks = 0;
        const submissions = [];
        const api = createAuthApi(async (url, options) => {
          if (url.endsWith('/me')) { checks++; return new Response('{}', { status: 401 }); }
          assert.equal(url, `/api/auth/${action}`);
          submissions.push(JSON.parse(options.body));
          if (submissions.length === 1) {
            if (failure === 'network') throw new TypeError('fetch failed');
            if (failure === 'timeout') return new Promise(() => {});
            return new Response('{}', { status: failure === 'response' ? 200 : failure });
          }
          return new Response(JSON.stringify({ user }), { status: action === 'register' ? 201 : 200 });
        }, { timeoutMs: 10 });
        const welcome = start(api); await flush();
        welcome.showView('startAccount');
        if (action === 'register') $('authRegisterTab').onclick();
        $('authUsername').value = 'NongDan';
        $('authPassword').value = $('authRepeat').value = 'Lua chin 2026!';
        $('authEmail').value = 'farmer@example.test';
        await $('authForm').onsubmit(event('Enter'));
        assert.equal($('authRetry').hidden, true);
        assert.equal($('authForm').hidden, false);
        assert.equal($('authFields').disabled, false);
        assert.equal($('authSubmit').matches(':disabled'), false);
        assert.equal($('authEnter').disabled, false);
        assert.equal(doc.activeElement.id, 'authPassword');
        assert.equal($('authUsername').value, 'NongDan');
        assert.equal($('authPassword').value, 'Lua chin 2026!');
        assert.equal($('authRepeat').value, 'Lua chin 2026!');
        assert.equal($('authEmail').value, 'farmer@example.test');
        assert.equal($('authRegisterFields').hidden, action !== 'register');
        assert.equal($('authStatus').dataset.error, 'true');
        assert.ok($('authStatus').textContent);
        await $('authForm').onsubmit(event('Enter'));
        assert.equal(checks, 1);
        assert.equal(submissions.length, 2);
        assert.deepEqual(submissions[1], submissions[0]);
        $('authEnter').onclick();
        assert.deepEqual(await welcome.choice, { mode: 'account', user });
      });
    }
  }
});

test('bàn phím: Tab/Shift+Tab giữ focus, mũi tên đổi tab; Escape về menu, giữ nội dung, không truyền phím cho game', async () => {
  await withDom(async ({ $, doc, event, start }) => {
    const welcome = start({ me: async () => null }); await flush();
    const keydown = $('loading').listeners.get('keydown');
    welcome.showView('startAccount');
    $('authSubmit').focus(); const tab = event('Tab'); keydown(tab);
    assert.equal(tab.prevented, true); assert.equal(doc.activeElement.id, 'authLoginTab');
    const back = event('Tab', { shiftKey: true }); keydown(back);
    assert.equal(doc.activeElement.id, 'authSubmit');
    $('authLoginTab').onkeydown(event('ArrowRight'));
    assert.equal($('authRegisterFields').hidden, false);
    assert.equal(doc.activeElement.id, 'authRegisterTab');
    $('authUsername').value = 'NongDan'; $('authPassword').value = 'password1';
    const esc = event('Escape'); keydown(esc);
    assert.equal(esc.prevented, true); assert.equal(esc.stopped, true);
    assert.equal($('authPassword').value, 'password1'); assert.equal($('welcome').hidden, false);
    assert.equal($('startAccount').hidden, true); assert.equal($('startMenu').hidden, false);
    welcome.showView('startAccount');
    assert.equal($('authPassword').value, 'password1', 'mở lại vẫn còn nội dung đang nhập');
    const enter = event('Enter'); keydown(enter);
    assert.equal(enter.prevented, false); assert.equal(enter.stopped, true);
    welcome.dispose(); assert.equal($('loading').listeners.size, 0);
  });
});

test('cài đặt: guest reload; account logout thành công mới reload, lỗi giữ phiên và mở khóa nút', async () => {
  await withDom(async ({ $ }) => {
    let reloads = 0, logouts = 0;
    setupAccountSettings({ mode: 'guest', user: null }, { logout() { throw new Error('must not call'); } }, () => reloads++);
    assert.equal($('accountPlaying').textContent, 'Đang chơi: Khách');
    await $('accountAction').onclick(); assert.equal(reloads, 1);
    const pending = deferred();
    setupAccountSettings({ mode: 'account', user }, { logout() { logouts++; return pending.promise; } }, () => reloads++);
    assert.equal($('accountPlaying').textContent, 'Đang chơi: NongDan');
    assert.equal($('accountAction').textContent, 'Đăng xuất');
    const operation = $('accountAction').onclick();
    assert.equal($('accountAction').disabled, true); assert.equal(reloads, 1);
    await $('accountAction').onclick(); assert.equal(logouts, 1);
    pending.reject(new AuthApiError('Mất kết nối', { code: 'network' })); await operation;
    assert.equal(reloads, 1); assert.equal($('accountAction').disabled, false);
    assert.equal($('accountStatus').textContent, 'Mất kết nối');
    setupAccountSettings({ mode: 'account', user }, { logout: async () => { logouts++; } }, () => reloads++);
    await $('accountAction').onclick(); assert.equal(logouts, 2); assert.equal(reloads, 2);
  });
});

test('UI + authApi + Hono bộ nhớ: đăng ký → phiên sau tải lại → logout → login → logout cài đặt', async () => {
  const { createApp } = await import('../server/app.js');
  const { createAuthMemoryDb } = await import('./helpers/authMemoryDb.mjs');
  const db = createAuthMemoryDb(), app = createApp(db);
  let cookie = '';
  const api = createAuthApi(async (path, options) => {
    const response = await app.request(`http://myfarm.test${path}`, {
      ...options, headers: { ...options.headers, ...(cookie ? { Cookie: cookie } : {}) },
    });
    const setCookie = response.headers.get('Set-Cookie');
    if (setCookie) cookie = setCookie.includes('Max-Age=0') ? '' : setCookie.split(';')[0];
    return response;
  });
  await withDom(async ({ $, event, start }) => {
    const welcome = start(api); await flush();
    $('authRegisterTab').onclick();
    $('authUsername').value = 'NongDan'; $('authPassword').value = $('authRepeat').value = 'Lua chin 2026!';
    await $('authForm').onsubmit(event('Enter'));
    $('authEnter').onclick();
    assert.deepEqual(await welcome.choice, { mode: 'account', user });
    assert.ok(cookie.startsWith('myfarm_session=')); assert.equal(db.sessions.size, 1);
  });
  await withDom(async ({ $, event, start }) => {
    const welcome = start(api); await flush();
    assert.equal($('authGreeting').textContent, 'Chào NongDan!');
    await $('authLogout').onclick();
    assert.equal(db.sessions.size, 0); assert.equal(cookie, '');
    assert.equal($('authForm').hidden, false);
    $('authUsername').value = 'nongdan'; $('authPassword').value = 'Lua chin 2026!';
    await $('authForm').onsubmit(event('Enter'));
    $('authEnter').onclick();
    const account = await welcome.choice;
    assert.deepEqual(account, { mode: 'account', user });
    let reloads = 0;
    setupAccountSettings(account, api, () => reloads++);
    await $('accountAction').onclick();
    assert.equal(reloads, 1); assert.equal(db.sessions.size, 0);
    assert.equal(await api.me(), null);
  });
});

test('T-063/T-064: menu chính (tài khoản) – chọn nông trại lần trước, tạo nông trại mới rồi vào đúng nông trại', async () => {
  await withDom(async ({ $, start }) => {
    const store = new Map([['myfarm_farm_u1', '7']]);
    const storage = { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: k => store.delete(k) };
    const farms = [{ id: 3, name: 'Nông trại 1', updatedAt: null }, { id: 7, name: 'Vườn sau', updatedAt: null }];
    const created = [];
    const farmsApi = { list: async () => ({ farms, limit: 5 }), create: async name => { created.push(name); return { farm: { id: 9, name, updatedAt: null } }; } };
    const welcome = start({ me: async () => ({ ...user, id: 1 }) }, { farmsApi, storage });
    await flush(); await flush();
    assert.equal($('authAccount').hidden, false);
    assert.equal($('startFarmCount').textContent, '2/5');
    assert.equal($('startFarmsLabel').textContent, '2/5 · chọn hoặc tạo mới');
    assert.equal($('startPlayName').textContent, 'Vườn sau', 'mặc định nông trại chơi lần trước');
    $('startNewFarm').value = '  ';
    await $('startCreateFarm').onclick();
    assert.equal(created.length, 0); assert.match($('authStatus').textContent, /Nhập tên/);
    $('startNewFarm').value = 'Đồi chè';
    await $('startCreateFarm').onclick();
    assert.deepEqual(created, ['Đồi chè']);
    assert.equal($('startFarmList').children.length, 3);
    const label = i => $('startFarmList').children[i].children.find(c => c.tag === 'small').textContent;
    assert.equal(label(1), 'Chơi lần trước', 'nông trại chơi thật lần trước vẫn ghi rõ');
    assert.equal(label(2), 'Chưa chơi', 'nông trại vừa tạo không ghi "Chơi lần trước"');
    const play = $('startFarmList').children[2].children.find(c => c.tag === 'button');
    play.onclick();
    assert.equal((await welcome.choice).mode, 'account');
    assert.equal(store.get('myfarm_farm_u1'), '9', 'nhớ nông trại vừa chọn để game nạp đúng bản lưu');
  });
});

test('T-064: khách – danh sách trên máy, tạo nông trại mới rồi vào đúng nông trại', async () => {
  await withDom(async ({ $, start, store }) => {
    const welcome = start({ me: async () => null });
    await flush(); await flush();
    assert.equal($('startFarmCount').textContent, '1/5', 'khách luôn có sẵn Nông trại 1 (ô lưu cũ)');
    assert.equal($('startPlayName').textContent, 'Nông trại 1');
    $('startNewFarm').value = 'Vườn rau';
    await $('startCreateFarm').onclick();
    assert.equal($('startFarmList').children.length, 2);
    assert.equal($('startPlayName').textContent, 'Vườn rau', 'nông trại vừa tạo được chọn sẵn');
    $('authEnter').onclick();
    assert.deepEqual(await welcome.choice, { mode: 'guest', user: null });
    assert.equal(store.get('myfarm_farm_guest'), '2');
  });
});

test('T-064: chuyển mục bằng nút menu và ← quay lại (bấm chung qua một bộ nghe)', async () => {
  await withDom(async ({ $, start }) => {
    start({ me: async () => null }); await flush();
    const click = $('loading').listeners.get('click');
    const button = view => ({ dataset: view ? { startView: view } : {}, disabled: false, closest() { return this; } });
    click({ target: button('startSettings') });
    assert.equal($('startSettings').hidden, false); assert.equal($('startMenu').hidden, true);
    click({ target: button(null) });
    assert.equal($('startSettings').hidden, true); assert.equal($('startMenu').hidden, false);
    click({ target: { closest: () => null } });
    assert.equal($('startMenu').hidden, false);
  });
});

test('T-071: đổi màn xóa thông báo tạo nông trại, giữ lỗi tải danh sách', async () => {
  await withDom(async ({ $, start }) => {
    const welcome = start({ me: async () => null });
    await flush(); await flush();
    welcome.showView('startFarms');
    $('startNewFarm').value = '  ';
    await $('startCreateFarm').onclick();
    assert.match($('authStatus').textContent, /Nhập tên/);
    welcome.showView('menu');
    assert.equal($('authStatus').textContent, '');
    welcome.showView('startFarms');
    await $('startCreateFarm').onclick();
    welcome.showView('startSettings');
    assert.equal($('authStatus').textContent, '');
  });
  await withDom(async ({ $, start }) => {
    const welcome = start({ me: async () => { throw new Error('Ngoại tuyến'); } });
    await flush(); await flush();
    const message = $('authStatus').textContent;
    assert.match(message, /Chưa kết nối được máy chủ/);
    welcome.showView('startFarms');
    await $('startCreateFarm').onclick();
    assert.match($('authStatus').textContent, /Nhập tên/);
    welcome.showView('menu');
    assert.equal($('authStatus').textContent, message);
    assert.equal($('authStatus').dataset.error, 'true');
  });
  await withDom(async ({ $, start }) => {
    const welcome = start({ me: async () => user }, { farmsApi: { list: async () => { throw new Error('Lỗi mạng'); } } });
    await flush(); await flush();
    const message = $('authStatus').textContent;
    assert.match(message, /Chưa tải được/);
    welcome.showView('startFarms'); welcome.showView('menu');
    assert.equal($('authStatus').textContent, message);
  });
});
