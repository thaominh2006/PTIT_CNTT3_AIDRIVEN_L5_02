import {createServer} from 'node:http';
import {db} from './db.js';

const send = (response, status, body) => {
  response.writeHead(status, {'content-type': 'application/json; charset=utf-8'});
  response.end(JSON.stringify(body));
};

const readJson = async (request) => {
  let raw = '';
  for await (const chunk of request) raw += chunk;
  return JSON.parse(raw);
};

const BOOKING_SELECT = `
  SELECT b.id, b.room_id AS roomId, r.name AS roomName, b.owner, b.title,
         b.date, b.start_time AS startTime, b.end_time AS endTime
  FROM bookings b
  JOIN rooms r ON r.id = b.room_id
`;

const cancelBooking = (response, rawId) => {
  if (!/^[1-9]\d*$/.test(rawId)) {
    return send(response, 400, {error: 'Thông tin chưa hợp lệ'});
  }
  const bookingId = Number(rawId);
  if (!Number.isSafeInteger(bookingId)) {
    return send(response, 400, {error: 'Thông tin chưa hợp lệ'});
  }
  try {
    const existing = db.prepare('SELECT id, cancelled_at FROM bookings WHERE id = ?').get(bookingId);
    if (!existing) {
      return send(response, 404, {error: 'Không tìm thấy'});
    }
    if (existing.cancelled_at !== null) {
      return send(response, 409, {error: 'Lịch đặt phòng đã được hủy trước đó'});
    }
    const cancelledAt = new Date().toISOString();
    const result = db
      .prepare('UPDATE bookings SET cancelled_at = ? WHERE id = ? AND cancelled_at IS NULL')
      .run(cancelledAt, bookingId);
    if (result.changes === 0) {
      return send(response, 409, {error: 'Lịch đặt phòng đã được hủy trước đó'});
    }
    return send(response, 200, {ok: true, id: bookingId, cancelledAt});
  } catch {
    return send(response, 500, {error: 'Không thể hủy lịch đặt phòng'});
  }
};

const port = Number(process.env.PORT) || 5191;

createServer(async (request, response) => {
  try {
    const url = new URL(request.url, 'http://localhost');
    if (request.method === 'GET' && url.pathname === '/api/rooms') {
      return send(response, 200, db.prepare('SELECT * FROM rooms').all());
    }
    if (request.method === 'GET' && url.pathname === '/api/bookings') {
      const owner = url.searchParams.get('owner');
      const where = owner ? 'WHERE b.cancelled_at IS NULL AND b.owner = ?' : 'WHERE b.cancelled_at IS NULL';
      const stmt = db.prepare(`${BOOKING_SELECT} ${where} ORDER BY b.date ASC, b.start_time ASC`);
      const rows = owner ? stmt.all(owner) : stmt.all();
      return send(response, 200, rows);
    }
    if (request.method === 'POST' && url.pathname === '/api/bookings') {
      let body;
      try {
        body = await readJson(request);
      } catch {
        return send(response, 400, {error: 'Thông tin chưa hợp lệ'});
      }
      const {roomId, owner, title, date, startTime, endTime} = body || {};
      if (!roomId || !owner || !title || !date || !startTime || !endTime || endTime <= startTime) {
        return send(response, 400, {error: 'Thông tin chưa hợp lệ'});
      }
      const clash = db
        .prepare(
          'SELECT id FROM bookings WHERE room_id = ? AND date = ? AND start_time < ? AND end_time > ? AND cancelled_at IS NULL',
        )
        .get(roomId, date, endTime, startTime);
      if (clash) return send(response, 409, {error: 'Phòng đã có người đặt trong giờ này'});
      db.prepare('INSERT INTO bookings (room_id, owner, title, date, start_time, end_time) VALUES (?, ?, ?, ?, ?, ?)').run(
        roomId, owner, title, date, startTime, endTime,
      );
      return send(response, 201, {ok: true});
    }
    const cancelMatch = url.pathname.match(/^\/api\/bookings\/([^/]+)\/cancel$/);
    if (request.method === 'PATCH' && cancelMatch) {
      return cancelBooking(response, cancelMatch[1]);
    }
    return send(response, 404, {error: 'Không tìm thấy'});
  } catch {
    if (!response.writableEnded) {
      return send(response, 500, {error: 'Lỗi máy chủ'});
    }
  }
}).listen(port, () => console.log(`API: http://localhost:${port}`));
