const CORS_HEADERS = {
  "Content-Type": "application/json",
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};

const COOLDOWN_MS = 5 * 60 * 1000; // 1 count per userId every 5 minutes

export default {
  async fetch(request, env) {
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    const url = new URL(request.url);

    // POST /api/exec -> record an execution
    if (request.method === "POST" && url.pathname === "/api/exec") {
      let body;
      try {
        body = await request.json();
      } catch {
        return new Response(JSON.stringify({ ok: false, error: "Invalid JSON" }), {
          status: 400,
          headers: CORS_HEADERS,
        });
      }

      const userId = Number(body?.userId);
      if (!Number.isInteger(userId) || userId <= 0) {
        return new Response(JSON.stringify({ ok: false, error: "Invalid userId" }), {
          status: 400,
          headers: CORS_HEADERS,
        });
      }

      const username = String(body?.username || "Unknown").slice(0, 32);
      const displayName = String(body?.displayName || username).slice(0, 32);

      const userKey = `user:${userId}`;
      const existing = (await env.LEADERBOARD_KV.get(userKey, { type: "json" })) || {
        userId,
        username,
        displayName,
        count: 0,
        lastExecAt: 0,
      };

      const now = Date.now();
      const counted = now - (existing.lastExecAt || 0) >= COOLDOWN_MS;

      const updated = {
        userId,
        username,
        displayName,
        count: counted ? (existing.count || 0) + 1 : (existing.count || 0),
        lastExecAt: counted ? now : existing.lastExecAt,
      };

      await env.LEADERBOARD_KV.put(userKey, JSON.stringify(updated));

      return new Response(JSON.stringify({ ok: true, counted, count: updated.count }), {
        headers: CORS_HEADERS,
      });
    }

    // GET /api/leaderboard?limit=30 -> top 30 sorted
    if (request.method === "GET" && url.pathname === "/api/leaderboard") {
      const limit = Math.min(Math.max(Number(url.searchParams.get("limit") || 30), 1), 30);

      const list = await env.LEADERBOARD_KV.list({ prefix: "user:" });
      const rows = [];

      for (const key of list.keys) {
        const item = await env.LEADERBOARD_KV.get(key.name, { type: "json" });
        if (item && typeof item.count === "number") {
          rows.push(item);
        }
      }

      rows.sort((a, b) => (b.count || 0) - (a.count || 0));

      const entries = rows.slice(0, limit).map((row, idx) => ({
        rank: idx + 1,
        userId: row.userId,
        username: row.username,
        displayName: row.displayName,
        count: row.count,
      }));

      return new Response(JSON.stringify({ ok: true, entries }), {
        headers: CORS_HEADERS,
      });
    }

    return new Response(JSON.stringify({ ok: false, error: "Not found" }), {
      status: 404,
      headers: CORS_HEADERS,
    });
  },
};
