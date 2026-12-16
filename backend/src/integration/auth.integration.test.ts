import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import type { Server } from "node:http";
let app: typeof import("../app.js").app;
let prisma: typeof import("../config/prisma.js").prisma;
let redis: typeof import("../config/redis.js").redis;
let documentQueue: typeof import("../queues/document-queue.js").documentQueue;

const enabled = process.env.RUN_INTEGRATION_TESTS === "true";
describe.skipIf(!enabled)("authentication API integration (PostgreSQL)", () => {
  let server: Server | undefined;
  let baseUrl = "";
  const password = "Integration-test-password-2026";
  const username = `integration-${randomUUID()}`;
  let userId: bigint | undefined;
  let jwtId: string | undefined;
  const legacyKey = randomUUID().replaceAll("-", "").padEnd(40, "x").slice(0, 40);

  beforeAll(async () => {
    const [appModule, prismaModule, redisModule, queueModule] = await Promise.all([
      import("../app.js"),
      import("../config/prisma.js"),
      import("../config/redis.js"),
      import("../queues/document-queue.js")
    ]);
    app = appModule.app;
    prisma = prismaModule.prisma;
    redis = redisModule.redis;
    documentQueue = queueModule.documentQueue;
    const user = await prisma.user.create({
      data: { username, email: `${username}@example.test`, password: await bcrypt.hash(password, 4) }
    });
    userId = user.id;
    const testServer = app.listen(0);
    server = testServer;
    await new Promise<void>(resolve => testServer.once("listening", resolve));
    const address = testServer.address();
    if (!address || typeof address === "string") throw new Error("Test server did not bind to a TCP port.");
    baseUrl = `http://127.0.0.1:${address.port}`;
  });

  afterAll(async () => {
    if (server) await new Promise<void>(resolve => server!.close(() => resolve()));
    if (jwtId) await prisma.revokedToken.deleteMany({ where: { jti: jwtId } });
    if (userId !== undefined) await prisma.user.deleteMany({ where: { id: userId } });
    await documentQueue.close();
    await prisma.$disconnect();
    await redis.quit();
  });

  it("issues a JWT, authenticates it, and revokes it on logout (including Token scheme clients)", async () => {
    const login = await fetch(`${baseUrl}/api/auth/login/`, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ username, password })
    });
    expect(login.status).toBe(200);
    const loginBody = await login.json() as { token: string };
    const claims = jwt.decode(loginBody.token) as jwt.JwtPayload;
    expect(claims.jti).toBeTruthy();
    if (typeof claims.jti !== "string") throw new Error("JWT is missing jti.");
    jwtId = claims.jti;

    const headers = { authorization: `Token ${loginBody.token}` };
    const me = await fetch(`${baseUrl}/api/auth/me/`, { headers });
    expect(me.status).toBe(200);

    const logout = await fetch(`${baseUrl}/api/auth/logout/`, { method: "POST", headers });
    expect(logout.status).toBe(200);
    const revoked = await prisma.revokedToken.findUnique({ where: { jti: claims.jti } });
    expect(revoked).not.toBeNull();

    const afterLogout = await fetch(`${baseUrl}/api/auth/me/`, { headers });
    expect(afterLogout.status).toBe(401);
  });

  it("continues to authenticate and revoke legacy Django REST Framework tokens", async () => {
    await prisma.legacyToken.create({ data: { key: legacyKey, userId: userId! } });
    const headers = { authorization: `Token ${legacyKey}` };
    expect((await fetch(`${baseUrl}/api/auth/me/`, { headers })).status).toBe(200);
    expect((await fetch(`${baseUrl}/api/auth/logout/`, { method: "POST", headers })).status).toBe(200);
    expect((await fetch(`${baseUrl}/api/auth/me/`, { headers })).status).toBe(401);
  });
});
