import test, { ExecutionContext } from "ava";
import { AddressInfo, Socket, createServer } from "net";

import { Connection } from "../connection";
import { mocked, registerCleaner, withCallback } from "./_helper";

registerCleaner(test);

test("#open: resolves after HI", async (t) => {
  await mocked(async (server, port) => {
    let acc = "";
    server.on("HI", () => (acc += "A"));
    const conn = new Connection(port, "127.0.0.1");
    await conn.open();
    acc += "B";
    t.is(acc, "AB");
  });
});

test("#open: resolves with the server greeting", async (t) => {
  await mocked(async (_, port) => {
    const conn = new Connection(port, "127.0.0.1");
    const greeting = await conn.open();
    t.deepEqual(greeting, { v: 2, s: "abc", i: 3 });
  });
});

test("#close: emits close", async (t) => {
  await mocked(async (_, port) => {
    const conn = new Connection(port, "127.0.0.1");
    conn.on("close", () => t.pass());
    await conn.open();
    await conn.close();
    t.is(conn.connected, false);
  });
});

test(
  "#open: emits connect",
  withCallback((t: ExecutionContext, end: (...args: any[]) => void) => {
    mocked((_, port) => {
      const conn = new Connection(port, "127.0.0.1");
      conn.on("connect", end);
      return conn.open();
    });
  })
);

test("#open: rejects when connection fails", async (t: ExecutionContext) => {
  const port = 1001;
  const conn = new Connection(port, "127.0.0.1");
  conn.on("error", () => {});
  await t.throwsAsync(conn.open(), { message: /ECONNREFUSED/ });
});

test(
  "#open: emits error when connection fails to connect",
  withCallback((t: ExecutionContext, end: (...args: any[]) => void) => {
    const port = 1002;
    const conn = new Connection(port, "127.0.0.1");
    conn.on("error", (err: Error) => {
      t.truthy(err);
      end();
    });
    conn
      .open()
      .catch(() => {})
      .then();
  })
);

test("#send: resolves with server response", async (t) => {
  await mocked(async (_, port) => {
    const conn = new Connection(port, "127.0.0.1");
    await conn.open();
    const resp = await conn.send(["HELLO", '{ "v": 2, "s": "abc", "i": 3 }']);
    t.is(resp, "OK");
  });
});

test("#sendWithAssert: throws when response does not match assertion", async (t) => {
  await mocked(async (_, port) => {
    const conn = new Connection(port, "127.0.0.1");
    await conn.open();
    return t.throwsAsync(
      conn.sendWithAssert(
        ["HELLO", '{ "v": 2, "s": "abc", "i": 3 }'],
        "GOODBYE"
      ),
      { message: /expected .* response/ }
    );
  });
});

test("#sendWithAssert: does not throw when response matches assertion", async (t) => {
  await mocked(async (_, port) => {
    const conn = new Connection(port, "127.0.0.1");
    await conn.open();
    return t.notThrowsAsync(
      conn.sendWithAssert(["HELLO", '{ "v": 2, "s": "abc", "i": 3 }'], "OK")
    );
  });
});

test("#send: throws when the server responds with error", async (t) => {
  await mocked(async (server, port) => {
    server.on("INFO", ({ socket }) => {
      socket.write("-ERR Something is wrong\r\n");
    });
    const conn = new Connection(port, "127.0.0.1");
    await conn.open();
    return t.throwsAsync(conn.send(["INFO"]), {
      message: /something is wrong/i,
    });
  });
});

test("#send: emits timeout when exceeds deadline", async (t) => {
  await mocked(async (server, port) => {
    let acc = "";
    server.on("INFO", ({ socket }) => {
      setTimeout(() => mocked.ok()({ socket }), 301);
    });
    const conn = new Connection(port, "127.0.0.1");
    await conn.open();
    conn.setTimeout(100);
    conn.on("timeout", () => (acc += "To"));
    await conn.send(["INFO"]);
    t.is(acc, "To");
  });
});

test("#send: rejects instead of hanging when the connection has closed", async (t) => {
  await mocked(async (server, port) => {
    const sockets: Socket[] = [];
    server.on("connection", (socket) => sockets.push(socket));
    const conn = new Connection(port, "127.0.0.1");
    conn.on("error", () => {});
    await conn.open();
    const closed = new Promise((resolve) => conn.once("close", resolve));
    sockets.forEach((socket) => socket.destroy());
    await closed;

    await t.throwsAsync(conn.send(["INFO"]), { message: /closed/i });
  });
});

test("#close: rejects requests that are still pending", async (t) => {
  await mocked(async (server, port) => {
    // never answer INFO
    server.on("INFO", () => {});
    const conn = new Connection(port, "127.0.0.1");
    await conn.open();
    const pending = conn.send(["INFO"]);
    await conn.close();

    await t.throwsAsync(pending, { message: /closed/i });
    t.is(conn.pending.length, 0);
  });
});

test("#close: resolves when the server never hangs up", async (t) => {
  // allowHalfOpen keeps the server side open after the client's END/FIN,
  // like a peer that has become unreachable
  const server = createServer({ allowHalfOpen: true }, (socket) => {
    socket.on("error", () => {});
    socket.write('+HI {"v":2}\r\n');
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;

  const conn = new Connection(port, "127.0.0.1");
  conn.closeTimeout = 50;
  await conn.open();
  await conn.close();

  t.is(conn.connected, false);
  server.close();
});

test("#close: concurrent calls resolve after the connection is closed", async (t) => {
  await mocked(async (_, port) => {
    const conn = new Connection(port, "127.0.0.1");
    await conn.open();
    const first = conn.close();
    await conn.close();
    t.is(conn.connected, false);
    await first;
  });
});
