const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const DEFAULT_DATA_FILE = path.join(__dirname, '..', 'data', 'rooms.json');
const ROOM_CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function generateCode(length = 6) {
  let code = '';
  for (let i = 0; i < length; i++) {
    code += ROOM_CODE_CHARS[crypto.randomInt(ROOM_CODE_CHARS.length)];
  }
  return code;
}

function generateSecret(bytes = 24) {
  return crypto.randomBytes(bytes).toString('base64url');
}

function hashSecret(value, salt = crypto.randomBytes(16).toString('hex')) {
  const derived = crypto.scryptSync(String(value), salt, 32).toString('hex');
  return `${salt}:${derived}`;
}

function verifySecret(value, storedHash) {
  if (!storedHash || typeof storedHash !== 'string') return false;
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  const actualBuf = crypto.scryptSync(String(value), salt, 32);
  const expectedBuf = Buffer.from(expectedHex, 'hex');
  if (actualBuf.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(actualBuf, expectedBuf);
}

function safeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function sanitizeText(value, maxLen = 120) {
  if (typeof value !== 'string') return '';
  return value.trim().replace(/\s+/g, ' ').slice(0, maxLen);
}

function sanitizeWish(value, maxLen = 240) {
  if (typeof value !== 'string') return '';
  return value.trim().replace(/[\r\n]+/g, ' ').slice(0, maxLen);
}

function createSantaCycle(playerIds) {
  const ids = [...playerIds];
  for (let i = ids.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [ids[i], ids[j]] = [ids[j], ids[i]];
  }
  const assignments = new Map();
  for (let i = 0; i < ids.length; i++) {
    assignments.set(ids[i], ids[(i + 1) % ids.length]);
  }
  return assignments;
}

class RoomStore {
  constructor(dataFile = DEFAULT_DATA_FILE) {
    this.dataFile = dataFile;
    this.rooms = new Map();
    this.load();
  }

  load() {
    try {
      if (fs.existsSync(this.dataFile)) {
        const raw = fs.readFileSync(this.dataFile, 'utf8');
        if (raw.trim()) {
          const parsed = JSON.parse(raw);
          if (parsed && typeof parsed === 'object') {
            for (const [code, room] of Object.entries(parsed)) {
              this.rooms.set(code, room);
            }
          }
        }
      }
    } catch (err) {
      console.error('Failed to load rooms data:', err.message);
    }
  }

  save() {
    const dir = path.dirname(this.dataFile);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    const obj = Object.fromEntries(this.rooms.entries());
    const tmpFile = `${this.dataFile}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmpFile, JSON.stringify(obj, null, 2), 'utf8');
    fs.renameSync(tmpFile, this.dataFile);
  }

  async get(code) {
    if (!code) return null;
    return this.rooms.get(code.toUpperCase().trim()) || null;
  }

  async has(code) {
    if (!code) return false;
    return this.rooms.has(code.toUpperCase().trim());
  }

  async saveRoom(room) {
    this.rooms.set(room.code, room);
    this.save();
  }

  async withRoomLock(_code, fn) {
    return fn();
  }
}

class UpstashRoomStore {
  constructor({ url, token, fetchImpl = fetch, prefix = 'santa:room:' }) {
    this.url = url.replace(/\/+$/, '');
    this.token = token;
    this.fetchImpl = fetchImpl;
    this.prefix = prefix;
  }

  roomKey(code) {
    return `${this.prefix}${code.toUpperCase().trim()}`;
  }

  lockKey(code) {
    return `santa:lock:${code.toUpperCase().trim()}`;
  }

  async command(args) {
    const res = await this.fetchImpl(this.url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(args),
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.error) {
      const err = new Error(data.error || `Upstash Redis lỗi (${res.status})`);
      err.statusCode = 502;
      throw err;
    }
    return data.result;
  }

  async get(code) {
    if (!code) return null;
    const raw = await this.command(['GET', this.roomKey(code)]);
    if (!raw) return null;
    return typeof raw === 'string' ? JSON.parse(raw) : raw;
  }

  async has(code) {
    if (!code) return false;
    const count = await this.command(['EXISTS', this.roomKey(code)]);
    return Number(count) > 0;
  }

  async saveRoom(room) {
    await this.command(['SET', this.roomKey(room.code), JSON.stringify(room)]);
  }

  async withRoomLock(code, fn) {
    const key = this.lockKey(code);
    const lockId = crypto.randomUUID();
    let acquired = false;

    for (let attempt = 0; attempt < 20; attempt++) {
      const result = await this.command(['SET', key, lockId, 'NX', 'PX', '5000']);
      if (result === 'OK') {
        acquired = true;
        break;
      }
      await new Promise((r) => setTimeout(r, 60 + attempt * 15));
    }

    if (!acquired) {
      const err = new Error('Phòng đang có nhiều người thao tác cùng lúc, vui lòng thử lại.');
      err.statusCode = 409;
      throw err;
    }

    try {
      return await fn();
    } finally {
      const current = await this.command(['GET', key]).catch(() => null);
      if (current === lockId) {
        await this.command(['DEL', key]).catch(() => {});
      }
    }
  }
}

class UnconfiguredVercelStore {
  unconfiguredError() {
    const err = new Error(
      'Chưa kết nối Upstash Redis trên Vercel. Hãy vào Vercel Project -> Storage -> Connect/Create Upstash Redis rồi Redeploy.'
    );
    err.statusCode = 503;
    return err;
  }

  async get() {
    throw this.unconfiguredError();
  }

  async has() {
    throw this.unconfiguredError();
  }

  async saveRoom() {
    throw this.unconfiguredError();
  }

  async withRoomLock() {
    throw this.unconfiguredError();
  }
}

function createStore(options = {}) {
  if (options.store) return options.store;

  const redisUrl =
    options.redisUrl ||
    process.env.UPSTASH_REDIS_REST_URL ||
    process.env.KV_REST_API_URL;
  const redisToken =
    options.redisToken ||
    process.env.UPSTASH_REDIS_REST_TOKEN ||
    process.env.KV_REST_API_TOKEN;

  if (redisUrl && redisToken) {
    return new UpstashRoomStore({ url: redisUrl, token: redisToken });
  }

  if (process.env.VERCEL && !options.dataFile) {
    return new UnconfiguredVercelStore();
  }

  return new RoomStore(options.dataFile || process.env.DATA_FILE || DEFAULT_DATA_FILE);
}

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function readJsonBody(req, maxBytes = 64 * 1024) {
  if (req.body !== undefined) {
    if (req.body && typeof req.body === 'object') {
      return Promise.resolve(req.body);
    }
    if (typeof req.body === 'string') {
      try {
        return Promise.resolve(req.body.trim() ? JSON.parse(req.body) : {});
      } catch {
        const err = new Error('Dữ liệu JSON không hợp lệ.');
        err.statusCode = 400;
        return Promise.reject(err);
      }
    }
  }

  return new Promise((resolve, reject) => {
    let total = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        const err = new Error('Payload too large');
        err.statusCode = 413;
        reject(err);
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (chunks.length === 0) {
        resolve({});
        return;
      }
      try {
        const raw = Buffer.concat(chunks).toString('utf8');
        resolve(raw.trim() ? JSON.parse(raw) : {});
      } catch {
        const err = new Error('Dữ liệu JSON không hợp lệ.');
        err.statusCode = 400;
        reject(err);
      }
    });
    req.on('error', reject);
  });
}

function toPublicRoom(room) {
  return {
    code: room.code,
    title: room.title,
    budget: room.budget,
    note: room.note,
    status: room.status,
    createdAt: room.createdAt,
    drawnAt: room.drawnAt,
    participantCount: room.players.length,
    participants: room.players.map((p) => ({
      id: p.id,
      name: p.name,
      hasWish: Boolean(p.wish && p.wish.trim().length > 0),
      joinedAt: p.joinedAt,
      managedByHost: Boolean(p.managedByHost),
    })),
  };
}

function extractPlayerToken(req) {
  const auth = req.headers.authorization || '';
  if (auth.startsWith('Bearer ')) {
    return auth.slice(7).trim();
  }
  const headerToken = req.headers['x-player-token'];
  return typeof headerToken === 'string' ? headerToken.trim() : '';
}

function extractHostSecret(req) {
  const secret = req.headers['x-host-secret'];
  return typeof secret === 'string' ? secret.trim() : '';
}

function findPlayerByToken(room, token) {
  if (!token) return null;
  for (const player of room.players) {
    if (safeEqual(player.token, token)) {
      return player;
    }
  }
  return null;
}

async function handleApi(req, res, pathname, store) {
  if (req.method === 'POST' && pathname === '/api/rooms') {
    const body = await readJsonBody(req);
    const title = sanitizeText(body.title, 80) || 'Tiệc Secret Santa Giáng Sinh';
    const budget = sanitizeText(body.budget, 60);
    const note = sanitizeWish(body.note, 240);
    const hostJoins = body.hostJoins !== false;

    let code = generateCode(6);
    while (await store.has(code)) {
      code = generateCode(6);
    }

    const hostSecret = generateSecret(24);
    const players = [];
    let hostPlayer = null;
    let hostPlayerToken = null;

    if (hostJoins) {
      const hostName = sanitizeText(body.hostName, 50);
      const hostWish = sanitizeWish(body.hostWish, 240);
      const hostPin = typeof body.hostPin === 'string' ? body.hostPin.trim() : '';

      if (!hostName) {
        sendJson(res, 400, { error: 'Vui lòng nhập tên của bạn để tham gia chơi.' });
        return;
      }
      if (!hostWish) {
        sendJson(res, 400, { error: 'Vui lòng nhập tên món quà bạn ước.' });
        return;
      }
      if (hostPin.length < 4) {
        sendJson(res, 400, { error: 'Mã PIN bí mật cần ít nhất 4 ký tự.' });
        return;
      }

      hostPlayerToken = generateSecret(24);
      hostPlayer = {
        id: crypto.randomUUID(),
        name: hostName,
        wish: hostWish,
        pinHash: hashSecret(hostPin),
        token: hostPlayerToken,
        assignedToId: null,
        managedByHost: false,
        joinedAt: new Date().toISOString(),
      };
      players.push(hostPlayer);
    }

    const room = {
      code,
      title,
      budget,
      note,
      status: 'lobby',
      createdAt: new Date().toISOString(),
      drawnAt: null,
      hostSecret,
      players,
    };

    await store.saveRoom(room);

    sendJson(res, 201, {
      room: toPublicRoom(room),
      hostSecret,
      playerToken: hostPlayerToken,
      player: hostPlayer
        ? { id: hostPlayer.id, name: hostPlayer.name, wish: hostPlayer.wish }
        : null,
    });
    return;
  }

  const roomMatch = pathname.match(/^\/api\/rooms\/([A-Za-z0-9]+)(.*)$/);
  if (!roomMatch) {
    sendJson(res, 404, { error: 'API không tồn tại.' });
    return;
  }

  const code = roomMatch[1].toUpperCase();
  const subPath = roomMatch[2] || '';

  // GET /api/rooms/:code
  if (req.method === 'GET' && (subPath === '' || subPath === '/')) {
    const room = await store.get(code);
    if (!room) {
      sendJson(res, 404, { error: `Không tìm thấy phòng "${code}". Hãy kiểm tra lại mã phòng.` });
      return;
    }
    sendJson(res, 200, { room: toPublicRoom(room) });
    return;
  }

  // POST /api/rooms/:code/join
  if (req.method === 'POST' && subPath === '/join') {
    const body = await readJsonBody(req);
    const name = sanitizeText(body.name, 50);
    const wish = sanitizeWish(body.wish, 240);
    const pin = typeof body.pin === 'string' ? body.pin.trim() : '';

    if (!name) {
      sendJson(res, 400, { error: 'Vui lòng nhập tên của bạn.' });
      return;
    }
    if (!wish) {
      sendJson(res, 400, { error: 'Vui lòng nhập tên món quà bạn ước nhận.' });
      return;
    }
    if (pin.length < 4) {
      sendJson(res, 400, { error: 'Mã PIN bí mật cần ít nhất 4 ký tự để bảo vệ điều ước và kết quả của bạn.' });
      return;
    }

    await store.withRoomLock(code, async () => {
      const room = await store.get(code);
      if (!room) {
        sendJson(res, 404, { error: `Không tìm thấy phòng "${code}". Hãy kiểm tra lại mã phòng.` });
        return;
      }
      if (room.status !== 'lobby') {
        sendJson(res, 409, {
          error: 'Phòng này đã bốc thăm xong. Nếu bạn đã tham gia trước đó, hãy dùng mục Đăng nhập bằng tên & PIN.',
        });
        return;
      }

      const duplicate = room.players.find(
        (p) => p.name.toLowerCase() === name.toLowerCase()
      );
      if (duplicate) {
        sendJson(res, 409, {
          error: `Tên "${name}" đã có trong phòng. Nếu là bạn, hãy đăng nhập bằng Tên + PIN; nếu trùng tên, hãy thêm biệt danh nhé!`,
        });
        return;
      }

      const token = generateSecret(24);
      const player = {
        id: crypto.randomUUID(),
        name,
        wish,
        pinHash: hashSecret(pin),
        token,
        assignedToId: null,
        managedByHost: false,
        joinedAt: new Date().toISOString(),
      };

      room.players.push(player);
      await store.saveRoom(room);

      sendJson(res, 201, {
        room: toPublicRoom(room),
        token,
        player: {
          id: player.id,
          name: player.name,
          wish: player.wish,
        },
      });
    });
    return;
  }

  // POST /api/rooms/:code/login
  if (req.method === 'POST' && subPath === '/login') {
    const body = await readJsonBody(req);
    const name = sanitizeText(body.name, 50);
    const pin = typeof body.pin === 'string' ? body.pin.trim() : '';

    if (!name || !pin) {
      sendJson(res, 400, { error: 'Vui lòng nhập đầy đủ Tên và Mã PIN.' });
      return;
    }

    const room = await store.get(code);
    if (!room) {
      sendJson(res, 404, { error: `Không tìm thấy phòng "${code}". Hãy kiểm tra lại mã phòng.` });
      return;
    }

    const player = room.players.find(
      (p) => p.name.toLowerCase() === name.toLowerCase()
    );

    if (!player || !player.pinHash || !verifySecret(pin, player.pinHash)) {
      sendJson(res, 401, { error: 'Tên người chơi hoặc Mã PIN không đúng.' });
      return;
    }

    sendJson(res, 200, {
      token: player.token,
      player: {
        id: player.id,
        name: player.name,
        wish: player.wish,
      },
    });
    return;
  }

  // GET /api/rooms/:code/me
  if (req.method === 'GET' && subPath === '/me') {
    const room = await store.get(code);
    if (!room) {
      sendJson(res, 404, { error: `Không tìm thấy phòng "${code}". Hãy kiểm tra lại mã phòng.` });
      return;
    }

    const token = extractPlayerToken(req);
    const player = findPlayerByToken(room, token);
    if (!player) {
      sendJson(res, 401, { error: 'Phiên đăng nhập không hợp lệ hoặc đã hết hạn.' });
      return;
    }

    let assignment = null;
    if (room.status === 'drawn' && player.assignedToId) {
      const recipient = room.players.find((p) => p.id === player.assignedToId);
      if (recipient) {
        assignment = {
          recipientId: recipient.id,
          recipientName: recipient.name,
          recipientWish: recipient.wish,
        };
      }
    }

    sendJson(res, 200, {
      status: room.status,
      me: {
        id: player.id,
        name: player.name,
        wish: player.wish,
      },
      assignment,
    });
    return;
  }

  // PUT /api/rooms/:code/me/wish
  if (req.method === 'PUT' && subPath === '/me/wish') {
    const token = extractPlayerToken(req);
    const body = await readJsonBody(req);
    const wish = sanitizeWish(body.wish, 240);
    if (!wish) {
      sendJson(res, 400, { error: 'Tên món quà ước không được để trống.' });
      return;
    }

    await store.withRoomLock(code, async () => {
      const room = await store.get(code);
      if (!room) {
        sendJson(res, 404, { error: `Không tìm thấy phòng "${code}". Hãy kiểm tra lại mã phòng.` });
        return;
      }
      const player = findPlayerByToken(room, token);
      if (!player) {
        sendJson(res, 401, { error: 'Bạn cần đăng nhập để cập nhật điều ước.' });
        return;
      }

      player.wish = wish;
      await store.saveRoom(room);

      sendJson(res, 200, {
        me: {
          id: player.id,
          name: player.name,
          wish: player.wish,
        },
      });
    });
    return;
  }

  // Host authenticated endpoints
  if (subPath.startsWith('/host/')) {
    const hostSecret = extractHostSecret(req);

    if (req.method === 'POST' && subPath === '/host/verify') {
      const room = await store.get(code);
      if (!room) {
        sendJson(res, 404, { error: `Không tìm thấy phòng "${code}". Hãy kiểm tra lại mã phòng.` });
        return;
      }
      if (!safeEqual(room.hostSecret, hostSecret)) {
        sendJson(res, 403, { error: 'Mã quản trị (Host Secret) không hợp lệ.' });
        return;
      }
      sendJson(res, 200, { valid: true, room: toPublicRoom(room) });
      return;
    }

    const body = req.method === 'POST' ? await readJsonBody(req) : {};

    await store.withRoomLock(code, async () => {
      const room = await store.get(code);
      if (!room) {
        sendJson(res, 404, { error: `Không tìm thấy phòng "${code}". Hãy kiểm tra lại mã phòng.` });
        return;
      }
      if (!safeEqual(room.hostSecret, hostSecret)) {
        sendJson(res, 403, { error: 'Mã quản trị (Host Secret) không hợp lệ.' });
        return;
      }

      if (req.method === 'POST' && subPath === '/host/add-player') {
        if (room.status !== 'lobby') {
          sendJson(res, 409, { error: 'Không thể thêm người khi đã bốc thăm. Hãy đặt lại phòng trước.' });
          return;
        }

        const name = sanitizeText(body.name, 50);
        const wish = sanitizeWish(body.wish, 240);

        if (!name) {
          sendJson(res, 400, { error: 'Vui lòng nhập tên người chơi.' });
          return;
        }
        if (!wish) {
          sendJson(res, 400, { error: 'Vui lòng nhập món quà người chơi ước.' });
          return;
        }

        const duplicate = room.players.find(
          (p) => p.name.toLowerCase() === name.toLowerCase()
        );
        if (duplicate) {
          sendJson(res, 409, { error: `Tên "${name}" đã tồn tại trong phòng.` });
          return;
        }

        const token = generateSecret(24);
        const player = {
          id: crypto.randomUUID(),
          name,
          wish,
          pinHash: null,
          token,
          assignedToId: null,
          managedByHost: true,
          joinedAt: new Date().toISOString(),
        };

        room.players.push(player);
        await store.saveRoom(room);

        sendJson(res, 201, {
          room: toPublicRoom(room),
          player: {
            id: player.id,
            name: player.name,
            hasWish: true,
            managedByHost: true,
          },
          inviteToken: token,
        });
        return;
      }

      const delMatch = subPath.match(/^\/host\/players\/([A-Za-z0-9-]+)$/);
      if (req.method === 'DELETE' && delMatch) {
        if (room.status !== 'lobby') {
          sendJson(res, 409, { error: 'Không thể xoá người chơi sau khi đã bốc thăm.' });
          return;
        }
        const playerId = delMatch[1];
        const idx = room.players.findIndex((p) => p.id === playerId);
        if (idx === -1) {
          sendJson(res, 404, { error: 'Không tìm thấy người chơi này.' });
          return;
        }
        room.players.splice(idx, 1);
        await store.saveRoom(room);
        sendJson(res, 200, { room: toPublicRoom(room) });
        return;
      }

      if (req.method === 'POST' && subPath === '/host/draw') {
        if (room.players.length < 2) {
          sendJson(res, 400, {
            error: 'Cần ít nhất 2 người chơi để bắt đầu bốc thăm Secret Santa (khuyên dùng từ 3 người trở lên).',
          });
          return;
        }

        const missingWish = room.players.find((p) => !p.wish || !p.wish.trim());
        if (missingWish) {
          sendJson(res, 400, {
            error: `Người chơi "${missingWish.name}" chưa nhập tên món quà ước.`,
          });
          return;
        }

        const cycle = createSantaCycle(room.players.map((p) => p.id));
        for (const player of room.players) {
          player.assignedToId = cycle.get(player.id);
        }
        room.status = 'drawn';
        room.drawnAt = new Date().toISOString();
        await store.saveRoom(room);

        sendJson(res, 200, { room: toPublicRoom(room) });
        return;
      }

      if (req.method === 'POST' && subPath === '/host/reset') {
        for (const player of room.players) {
          player.assignedToId = null;
        }
        room.status = 'lobby';
        room.drawnAt = null;
        await store.saveRoom(room);

        sendJson(res, 200, { room: toPublicRoom(room) });
        return;
      }

      sendJson(res, 404, { error: 'Endpoint không tồn tại.' });
    });
    return;
  }

  sendJson(res, 404, { error: 'Endpoint không tồn tại.' });
}

function createApiHandler(options = {}) {
  const store = createStore(options);
  return async (req, res) => {
    try {
      const reqUrl = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
      await handleApi(req, res, reqUrl.pathname, store);
    } catch (err) {
      const status = err.statusCode || 500;
      sendJson(res, status, {
        error: err.message || 'Đã xảy ra lỗi máy chủ.',
      });
    }
  };
}

module.exports = {
  createApiHandler,
  createSantaCycle,
  createStore,
  handleApi,
  RoomStore,
  UpstashRoomStore,
  UnconfiguredVercelStore,
  sendJson,
};
