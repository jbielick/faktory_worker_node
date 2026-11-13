import makeDebug from "debug";
import { Factory } from "generic-pool";
import { Connection, ConnectionOptions, Greeting } from "./connection";
import { sleep } from "./utils";

const debug = makeDebug("faktory-worker:connection-pool");

// how long a new connection may take to connect and complete the handshake
const CONNECT_TIMEOUT = 10000;

type handshaker = {
  (conn: Connection, greeting: Greeting): Promise<string>;
};

/**
 * pools connections to the faktory server, ensuring that they're
 * connected before lending them
 * @private
 */
export class ConnectionFactory implements Factory<Connection> {
  host: string;
  port: string | number;
  handshake: handshaker;
  tlsOptions: ConnectionOptions["tlsOptions"];
  attempts: number;
  connectTimeout: number;
  onConnectionError: (err: Error) => void;

  /**
   * @param {object} options
   * @param {string} options.host host to connect to
   * @param {string|number} port port to connect to host on
   * @param {function} handshake a function to perform the handshake for a connection
   *                             after it connects
   */
  constructor({
    host,
    port,
    handshake,
    tlsOptions,
  }: {
    host: string;
    port: string | number;
    handshake: handshaker;
    tlsOptions: ConnectionOptions["tlsOptions"];
  }) {
    this.host = host;
    this.port = port;
    this.handshake = handshake;
    this.tlsOptions = tlsOptions;
    this.attempts = 0;
    this.connectTimeout = CONNECT_TIMEOUT;
    this.onConnectionError = console.error.bind(console);
  }

  /**
   * Creates a connection for the pool
   * connections are not added to the pool until the handshake (server greeting)
   * is complete and successful
   */
  async create(): Promise<Connection> {
    debug("+1");
    const connection = new Connection(this.port, this.host, this.tlsOptions);
    connection.on("error", this.onConnectionError);
    // a server that accepts the connection but never greets (wrong port,
    // TLS/plaintext mismatch, stalled proxy) would otherwise hang forever
    const deadline = setTimeout(() => {
      connection.socket?.destroy(
        new Error(
          `timed out connecting to faktory server at ${this.host}:${this.port} after ${this.connectTimeout}ms`
        )
      );
    }, this.connectTimeout);
    try {
      const greeting = await connection.open();
      await this.handshake(connection, greeting);
      this.attempts = 0;
    } catch (e) {
      clearTimeout(deadline);
      // don't leak the socket of a connection that will never be used
      connection.close().catch(() => undefined);
      this.attempts += 1;
      const napTime = 200 * Math.min(this.attempts, 20);
      debug(
        "connection failed: attempts=%i backoff=%ims",
        this.attempts,
        napTime
      );
      await sleep(napTime);
      throw e;
    }
    clearTimeout(deadline);
    return connection;
  }

  /**
   * Destroys a connection from the pool
   */
  destroy(connection: Connection): Promise<void> {
    debug("-1");
    connection.on("close", () => connection.removeAllListeners());
    return connection.close();
  }

  /**
   * Validates that a connection from the pool is ready
   */
  async validate(connection: Connection): Promise<boolean> {
    return connection.connected;
  }
}
