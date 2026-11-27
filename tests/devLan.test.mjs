import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { createServer as createHttpServer, request as httpRequest } from 'node:http';
import { getRequestListener } from '@hono/node-server';
import { createServer as createViteServer } from 'vite';
import config from '../vite.config.ts';
import { createApp } from '../server/app.js';
import { createSaveMemoryDb } from './helpers/saveMemoryDb.mjs';
import { SAVE_VERSION } from '../src/save/saveVersion.js';

test('dev:lan chỉ thêm script, dev/proxy giữ nguyên; Origin LAN cùng request được nhận chỉ ở dev', async () => {
  const pkg=JSON.parse(readFileSync(new URL('../package.json',import.meta.url),'utf8'));
  assert.equal(pkg.scripts.dev,'vite');
  assert.equal(pkg.scripts['dev:lan'],'vite --host 0.0.0.0 --port 5174 --strictPort');
  assert.equal(config.server.host,'127.0.0.1'); assert.equal(config.server.port,5174);
  assert.equal(config.server.proxy['/api'].target,'http://127.0.0.1:8787');
  assert.equal(config.server.proxy['/api'].changeOrigin,false);
  const origin='http://192.168.1.50:5174', credentials={username:'lan_memory',password:'Nong trai xanh 47!'};
  const app=createApp(createSaveMemoryDb(),{publicAppOrigin:'http://localhost:5174'});
  const send=(path,method,body,cookie='')=>app.request(origin+path,{method,
    headers:{Origin:origin,'Content-Type':'application/json',Cookie:cookie},body:JSON.stringify(body)});
  const registered=await send('/api/auth/register','POST',credentials);
  assert.equal(registered.status,201);
  let cookie=registered.headers.get('set-cookie').split(';')[0];
  assert.equal((await send('/api/auth/logout','POST',{},cookie)).status,204);
  const login=await send('/api/auth/login','POST',credentials); assert.equal(login.status,200);
  cookie=login.headers.get('set-cookie').split(';')[0];
  assert.equal((await send('/api/save','PUT',{save:{version:SAVE_VERSION},baseRevision:null},cookie)).status,200);
  const saved=await app.request(origin+'/api/save',{headers:{Cookie:cookie}});
  assert.deepEqual((await saved.json()).save,{version:SAVE_VERSION});
  const production=createApp(createSaveMemoryDb(),{production:true,publicAppOrigin:'https://game.example'});
  assert.equal((await production.request(origin+'/api/auth/logout',{method:'POST',
    headers:{Origin:origin,'Content-Type':'application/json'},body:'{}'})).status,403);
});

test('LAN qua proxy Vite thật giữ Host/Origin: đăng ký, đăng nhập, lưu/đọc; không nới jsonGuard', async t => {
  const app=createApp(createSaveMemoryDb(),{publicAppOrigin:'http://localhost:5174'}), seen=[];
  const api=createHttpServer(getRequestListener(request=>{
    seen.push({origin:request.headers.get('origin'),url:request.url}); return app.fetch(request);
  }));
  const listen = async server => {
    const listening = once(server, 'listening');
    server.listen(0, '127.0.0.1');
    await listening;
  };
  let vite, proxy;
  try {
    try { await listen(api); }
    catch (error) {
      if (error.code === 'EPERM' || error.code === 'EACCES') { t.skip(`Môi trường chặn socket: ${error.code}`); return; }
      throw error;
    }
    // Middleware mode không mở cổng Vite/HMR; hai HTTP server chỉ nghe cổng ngẫu nhiên.
    vite=await createViteServer({...config,configFile:false,logLevel:'silent',
      optimizeDeps:{noDiscovery:true,include:[]},
      server:{...config.server,middlewareMode:true,hmr:false,watch:null,
        proxy:{'/api':{...config.server.proxy['/api'],target:`http://127.0.0.1:${api.address().port}`}}}});
    proxy=createHttpServer(vite.middlewares);
    await listen(proxy);
    const lan=`http://192.168.1.50:${proxy.address().port}`;
    let cookie='';
    const request=(path,method='GET',body,origin=lan)=>new Promise((resolve,reject)=>{
      const req=httpRequest({hostname:'127.0.0.1',port:proxy.address().port,path,method,
        headers:{Host:new URL(lan).host,Origin:origin,Cookie:cookie,'Content-Type':'application/json'}}, response=>{
        let data=''; response.setEncoding('utf8');
        response.on('data',chunk=>{ data+=chunk; });
        response.on('error',reject);
        response.on('end',()=>resolve({status:response.statusCode,
          cookie:response.headers['set-cookie']?.[0]?.split(';')[0],json:()=>JSON.parse(data)}));
      });
      req.on('error',reject);
      req.end(body===undefined?undefined:JSON.stringify(body));
    });
    const credentials={username:'t047_lan_farmer',password:'Dong lua xanh 47!'};
    const registered=await request('/api/auth/register','POST',credentials);
    assert.equal(registered.status,201); cookie=registered.cookie;
    assert.equal((await request('/api/auth/logout','POST',{})).status,204);
    const loggedIn=await request('/api/auth/login','POST',credentials);
    assert.equal(loggedIn.status,200); cookie=loggedIn.cookie;
    const save={version:SAVE_VERSION};
    assert.equal((await request('/api/save','PUT',{save,baseRevision:null})).status,200);
    assert.deepEqual((await (await request('/api/save')).json()).save,save);
    assert.equal((await request('/api/auth/logout','POST',{},'http://other.example')).status,403);
    assert.equal((await request('/api/save','PUT',{save,baseRevision:1},'http://other.example')).status,403);
    assert.ok(seen.some(req=>req.origin===lan&&new URL(req.url).origin===lan));
    // Production vẫn từ chối Origin LAN dù Host của request là LAN.
    const production=createApp(createSaveMemoryDb(),{production:true,publicAppOrigin:'https://game.example'});
    assert.equal((await production.request(`${lan}/api/auth/logout`,{method:'POST',
      headers:{Origin:lan,'Content-Type':'application/json'},body:'{}'})).status,403);
  } finally {
    if (proxy?.listening) await new Promise((resolve,reject)=>proxy.close(error=>error?reject(error):resolve()));
    await vite?.close();
    if (api.listening) await new Promise((resolve,reject)=>api.close(error=>error?reject(error):resolve()));
  }
});
