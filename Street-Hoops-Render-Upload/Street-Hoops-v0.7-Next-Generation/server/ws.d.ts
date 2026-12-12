// The subset of the pinned ws API used by the transport and its integration tests.
declare module 'ws' {
  import { EventEmitter } from 'node:events';
  import { IncomingMessage } from 'node:http';
  import { Duplex } from 'node:stream';

  export class WebSocket extends EventEmitter {
    constructor(url: string, options?: { autoPong?: boolean; headers?: Record<string, string> });
    static readonly OPEN: 1;
    readonly readyState: number;
    readonly bufferedAmount: number;
    send(data: string | Buffer, options?: { fin?: boolean; binary?: boolean }): void;
    ping(data?: string | Buffer): void;
    pause(): void;
    resume(): void;
    close(code?: number): void;
    terminate(): void;
    on(event: 'message', listener: (data: Buffer, isBinary: boolean) => void): this;
    on(event: 'close', listener: (code: number, reason: Buffer) => void): this;
    on(event: 'ping' | 'pong', listener: (data: Buffer) => void): this;
    on(event: 'error', listener: (error: Error) => void): this;
  }

  export class WebSocketServer {
    constructor(options: {
      noServer: true;
      clientTracking: boolean;
      perMessageDeflate: boolean;
      handleProtocols: () => false;
      maxPayload: number;
      maxBufferedChunks: number;
      maxFragments: number;
      closeTimeout: number;
    });
    handleUpgrade(
      request: IncomingMessage,
      socket: Duplex,
      head: Buffer,
      callback: (client: WebSocket, request: IncomingMessage) => void,
    ): void;
    close(): void;
  }
}

// @libsql/isomorphic-ws 0.1.5 ships this type but omits it from its exports map.
// Keep the declaration narrow; the game uses the official libSQL HTTP transport.
declare module '@libsql/isomorphic-ws' {
  export { WebSocket } from 'ws';
}
