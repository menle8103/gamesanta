const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createServerApp, createSantaCycle } = require('../scripts/local-server');
const {
  createApiHandler,
  UpstashRoomStore,
} = require('../lib/santaApp');

async function startTestServer() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gamesanta-test-'));
  const dataFile = path.join(tmpDir, 'rooms.json');
  const { server } = createServerApp({ dataFile });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  return {
    baseUrl,
    close: () =>
      new Promise((resolve) => {
        server.close(() => {
          fs.rmSync(tmpDir, { recursive: true, force: true });
          resolve();
        });
      }),
  };
}

async function jsonReq(baseUrl, urlPath, options = {}) {
  const res = await fetch(`${baseUrl}${urlPath}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
  });
  const body = await res.json();
  return { status: res.status, body };
}

test('createSantaCycle guarantees valid derangement for unlimited player counts', () => {
  for (const n of [2, 3, 10, 200]) {
    const ids = Array.from({ length: n }, (_, i) => `p-${i}`);
    const cycle = createSantaCycle(ids);
    assert.equal(cycle.size, n);

    const received = new Set();
    for (const giver of ids) {
      const target = cycle.get(giver);
      assert.ok(target);
      assert.notEqual(target, giver, `Player ${giver} must not draw themselves`);
      received.add(target);
    }
    assert.equal(received.size, n, 'Every player must receive exactly one gift');
  }
});

test('full Secret Santa lifecycle & strict gift-wish privacy', async () => {
  const srv = await startTestServer();
  try {
    // 1. Host creates room & joins
    const createRes = await jsonReq(srv.baseUrl, '/api/rooms', {
      method: 'POST',
      body: JSON.stringify({
        title: 'Giáng Sinh Test',
        budget: '200k',
        hostJoins: true,
        hostName: 'An',
        hostWish: 'SecretWish_An_111',
        hostPin: '1234',
      }),
    });
    assert.equal(createRes.status, 201);
    const code = createRes.body.room.code;
    const hostSecret = createRes.body.hostSecret;
    const players = [
      { name: 'An', wish: 'SecretWish_An_111', token: createRes.body.playerToken },
    ];

    // 2. Three more players join, plus one host-added player
    for (const [name, wish] of [
      ['Bình', 'SecretWish_Binh_222'],
      ['Chi', 'SecretWish_Chi_333'],
      ['Dũng', 'SecretWish_Dung_444'],
    ]) {
      const joinRes = await jsonReq(srv.baseUrl, `/api/rooms/${code}/join`, {
        method: 'POST',
        body: JSON.stringify({ name, wish, pin: '9999' }),
      });
      assert.equal(joinRes.status, 201);
      players.push({ name, wish, token: joinRes.body.token });
    }

    const hostAddRes = await jsonReq(srv.baseUrl, `/api/rooms/${code}/host/add-player`, {
      method: 'POST',
      headers: { 'x-host-secret': hostSecret },
      body: JSON.stringify({ name: 'Em', wish: 'SecretWish_Em_555' }),
    });
    assert.equal(hostAddRes.status, 201);
    players.push({ name: 'Em', wish: 'SecretWish_Em_555', token: hostAddRes.body.inviteToken });

    // 3. Public room endpoint must NEVER leak any wish or secret
    const pubRes = await jsonReq(srv.baseUrl, `/api/rooms/${code}`);
    assert.equal(pubRes.status, 200);
    assert.equal(pubRes.body.room.participantCount, 5);
    const rawPub = JSON.stringify(pubRes.body);
    for (const p of players) {
      assert.equal(rawPub.includes(p.wish), false, `Public room leaked wish for ${p.name}`);
      assert.equal(rawPub.includes(p.token), false, `Public room leaked token for ${p.name}`);
    }
    assert.equal(rawPub.includes(hostSecret), false);

    // 4. Unauthorized draw must fail
    const badDraw = await jsonReq(srv.baseUrl, `/api/rooms/${code}/host/draw`, {
      method: 'POST',
      headers: { 'x-host-secret': 'wrong-secret' },
    });
    assert.equal(badDraw.status, 403);

    // 5. Host triggers draw (must not leak pairings in response)
    const drawRes = await jsonReq(srv.baseUrl, `/api/rooms/${code}/host/draw`, {
      method: 'POST',
      headers: { 'x-host-secret': hostSecret },
    });
    assert.equal(drawRes.status, 200);
    assert.equal(drawRes.body.room.status, 'drawn');
    const rawDraw = JSON.stringify(drawRes.body);
    for (const p of players) {
      assert.equal(rawDraw.includes(p.wish), false);
    }

    // 6. Verify each player sees ONLY their own wish & their single assigned target's wish
    const recipientsSeen = new Set();
    let santaOfBinh = null;

    for (const p of players) {
      const meRes = await jsonReq(srv.baseUrl, `/api/rooms/${code}/me`, {
        headers: { Authorization: `Bearer ${p.token}` },
      });
      assert.equal(meRes.status, 200);
      assert.equal(meRes.body.me.wish, p.wish);
      assert.ok(meRes.body.assignment);

      const targetName = meRes.body.assignment.recipientName;
      const targetWish = meRes.body.assignment.recipientWish;
      assert.notEqual(targetName, p.name);
      recipientsSeen.add(targetName);

      const expectedTarget = players.find((x) => x.name === targetName);
      assert.equal(targetWish, expectedTarget.wish);

      if (targetName === 'Bình') {
        santaOfBinh = p;
      }

      // Ensure NO other players' wishes appear in this player's /me response
      const rawMe = JSON.stringify(meRes.body);
      for (const other of players) {
        if (other.name !== p.name && other.name !== targetName) {
          assert.equal(
            rawMe.includes(other.wish),
            false,
            `${p.name} saw unauthorized wish of ${other.name}`
          );
        }
      }
    }

    assert.equal(recipientsSeen.size, 5);
    assert.ok(santaOfBinh);

    // 7. When Bình updates their wish, ONLY Bình's Santa sees the updated wish
    const binh = players.find((x) => x.name === 'Bình');
    const updateRes = await jsonReq(srv.baseUrl, `/api/rooms/${code}/me/wish`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${binh.token}` },
      body: JSON.stringify({ wish: 'UpdatedWish_Binh_999' }),
    });
    assert.equal(updateRes.status, 200);

    for (const p of players) {
      const meRes = await jsonReq(srv.baseUrl, `/api/rooms/${code}/me`, {
        headers: { Authorization: `Bearer ${p.token}` },
      });
      const rawMe = JSON.stringify(meRes.body);
      if (p.name === 'Bình' || p.name === santaOfBinh.name) {
        assert.equal(rawMe.includes('UpdatedWish_Binh_999'), true);
      } else {
        assert.equal(rawMe.includes('UpdatedWish_Binh_999'), false);
      }
    }

    // 8. Login with PIN works & wrong PIN fails
    const badLogin = await jsonReq(srv.baseUrl, `/api/rooms/${code}/login`, {
      method: 'POST',
      body: JSON.stringify({ name: 'Chi', pin: '0000' }),
    });
    assert.equal(badLogin.status, 401);

    const goodLogin = await jsonReq(srv.baseUrl, `/api/rooms/${code}/login`, {
      method: 'POST',
      body: JSON.stringify({ name: 'Chi', pin: '9999' }),
    });
    assert.equal(goodLogin.status, 200);
    assert.equal(goodLogin.body.player.name, 'Chi');
  } finally {
    await srv.close();
  }
});

test('supports unlimited players (120+ players room)', async () => {
  const srv = await startTestServer();
  try {
    const createRes = await jsonReq(srv.baseUrl, '/api/rooms', {
      method: 'POST',
      body: JSON.stringify({
        title: 'Đại Tiệc Công Ty 120 Người',
        hostJoins: false,
      }),
    });
    assert.equal(createRes.status, 201);
    const code = createRes.body.room.code;
    const hostSecret = createRes.body.hostSecret;

    const count = 120;
    const tokens = [];
    for (let i = 1; i <= count; i++) {
      const joinRes = await jsonReq(srv.baseUrl, `/api/rooms/${code}/join`, {
        method: 'POST',
        body: JSON.stringify({
          name: `Nhân Viên ${i}`,
          wish: `Quà số ${i}`,
          pin: '1234',
        }),
      });
      assert.equal(joinRes.status, 201);
      tokens.push({ name: `Nhân Viên ${i}`, token: joinRes.body.token });
    }

    const drawRes = await jsonReq(srv.baseUrl, `/api/rooms/${code}/host/draw`, {
      method: 'POST',
      headers: { 'x-host-secret': hostSecret },
    });
    assert.equal(drawRes.status, 200);
    assert.equal(drawRes.body.room.participantCount, count);

    const sampleMe = await jsonReq(srv.baseUrl, `/api/rooms/${code}/me`, {
      headers: { Authorization: `Bearer ${tokens[0].token}` },
    });
    assert.equal(sampleMe.status, 200);
    assert.ok(sampleMe.body.assignment.recipientName);
    assert.ok(sampleMe.body.assignment.recipientWish.startsWith('Quà số '));
  } finally {
    await srv.close();
  }
});

test('UpstashRoomStore & Vercel handler work with pre-parsed req.body and Redis REST API', async () => {
  const kv = new Map();
  const mockFetch = async (_url, opts) => {
    const cmd = JSON.parse(opts.body);
    const op = cmd[0];
    let result = null;

    if (op === 'GET') {
      result = kv.has(cmd[1]) ? kv.get(cmd[1]) : null;
    } else if (op === 'EXISTS') {
      result = kv.has(cmd[1]) ? 1 : 0;
    } else if (op === 'SET') {
      const hasNx = cmd.includes('NX');
      if (hasNx && kv.has(cmd[1])) {
        result = null;
      } else {
        kv.set(cmd[1], cmd[2]);
        result = 'OK';
      }
    } else if (op === 'DEL') {
      result = kv.delete(cmd[1]) ? 1 : 0;
    }

    return {
      ok: true,
      status: 200,
      async json() {
        return { result };
      },
    };
  };

  const store = new UpstashRoomStore({
    url: 'https://example.upstash.io',
    token: 'test-token',
    fetchImpl: mockFetch,
  });
  const handler = createApiHandler({ store });

  async function callVercelHandler({ method, url, body, headers = {} }) {
    let statusCode = 200;
    let payload = '';
    const req = { method, url, headers, body };
    const res = {
      writeHead(code) {
        statusCode = code;
      },
      end(chunk) {
        payload = chunk || '';
      },
    };
    await handler(req, res);
    return { status: statusCode, body: JSON.parse(payload) };
  }

  const created = await callVercelHandler({
    method: 'POST',
    url: '/api/rooms',
    body: {
      title: 'Vercel Xmas',
      hostJoins: true,
      hostName: 'Lan',
      hostWish: 'Sách hay',
      hostPin: '1234',
    },
  });
  assert.equal(created.status, 201);
  const code = created.body.room.code;

  const joined = await callVercelHandler({
    method: 'POST',
    url: `/api/rooms/${code}/join`,
    body: { name: 'Nam', wish: 'Cà phê hạt', pin: '5678' },
  });
  assert.equal(joined.status, 201);

  const drawn = await callVercelHandler({
    method: 'POST',
    url: `/api/rooms/${code}/host/draw`,
    headers: { 'x-host-secret': created.body.hostSecret },
    body: {},
  });
  assert.equal(drawn.status, 200);
  assert.equal(drawn.body.room.status, 'drawn');

  const namMe = await callVercelHandler({
    method: 'GET',
    url: `/api/rooms/${code}/me`,
    headers: { authorization: `Bearer ${joined.body.token}` },
  });
  assert.equal(namMe.status, 200);
  assert.equal(namMe.body.assignment.recipientName, 'Lan');
  assert.equal(namMe.body.assignment.recipientWish, 'Sách hay');
});

test('Vercel handler returns clear 503 instructions when Redis env vars are missing', async () => {
  const prevVercel = process.env.VERCEL;
  const prevUrl = process.env.UPSTASH_REDIS_REST_URL;
  const prevKv = process.env.KV_REST_API_URL;
  try {
    process.env.VERCEL = '1';
    delete process.env.UPSTASH_REDIS_REST_URL;
    delete process.env.KV_REST_API_URL;

    const handler = createApiHandler();
    let statusCode = 200;
    let payload = '';
    await handler(
      { method: 'GET', url: '/api/rooms/ABC123', headers: {} },
      {
        writeHead(code) {
          statusCode = code;
        },
        end(chunk) {
          payload = chunk || '';
        },
      }
    );
    assert.equal(statusCode, 503);
    const parsed = JSON.parse(payload);
    assert.match(parsed.error, /Upstash Redis/i);
  } finally {
    if (prevVercel === undefined) delete process.env.VERCEL;
    else process.env.VERCEL = prevVercel;
    if (prevUrl !== undefined) process.env.UPSTASH_REDIS_REST_URL = prevUrl;
    if (prevKv !== undefined) process.env.KV_REST_API_URL = prevKv;
  }
});
