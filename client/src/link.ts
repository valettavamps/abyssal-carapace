import type { PlayerSnapshot } from "@abyssal/shared";
import { fetchState } from "./api.js";

export interface LinkDebugState {
  mode: "websocket" | "http";
  connected: boolean;
  socketCount: number;
  reconnectAttempts: number;
  lastBackoffMs: number;
  lastError: string | null;
}

type SnapshotHandler = (snapshot: PlayerSnapshot) => void;

const MAX_BACKOFF_MS = 8000;
const BASE_BACKOFF_MS = 400;

export class CarrierLink {
  private socket: WebSocket | null = null;
  private closed = false;
  private reconnectAttempts = 0;
  private lastBackoffMs = 0;
  private lastError: string | null = null;
  private reconnectTimer: number | null = null;
  private httpTimer: number | null = null;
  private mode: "websocket" | "http" = "websocket";
  private connecting = false;

  constructor(
    private readonly playerId: string,
    private readonly onSnapshot: SnapshotHandler,
  ) {}

  getDebugState(): LinkDebugState {
    const sockets = this.socket && (this.socket.readyState === WebSocket.OPEN || this.socket.readyState === WebSocket.CONNECTING) ? 1 : 0;
    return {
      mode: this.mode,
      connected: this.socket?.readyState === WebSocket.OPEN || this.mode === "http",
      socketCount: sockets,
      reconnectAttempts: this.reconnectAttempts,
      lastBackoffMs: this.lastBackoffMs,
      lastError: this.lastError,
    };
  }

  start(): void {
    this.closed = false;
    this.connect();
    window.addEventListener("pagehide", this.onPageHide);
  }

  stop(): void {
    this.closed = true;
    window.removeEventListener("pagehide", this.onPageHide);
    this.clearTimers();
    this.closeSocket();
  }

  private onPageHide = (): void => {
    this.closeSocket();
  };

  private connect(): void {
    if (this.closed || this.connecting) return;
    this.closeSocket();
    this.connecting = true;
    const proto = location.protocol === "https:" ? "wss" : "ws";
    const url = `${proto}://${location.host}/api/player/${encodeURIComponent(this.playerId)}/ws`;
    let socket: WebSocket;
    try {
      socket = new WebSocket(url);
    } catch (err) {
      this.connecting = false;
      this.lastError = err instanceof Error ? err.message : String(err);
      this.scheduleReconnect();
      return;
    }
    this.socket = socket;
    socket.addEventListener("open", () => {
      if (this.socket !== socket) return;
      this.connecting = false;
      this.mode = "websocket";
      this.reconnectAttempts = 0;
      this.lastBackoffMs = 0;
      this.lastError = null;
      this.stopHttpFallback();
    });
    socket.addEventListener("message", (event) => {
      if (this.socket !== socket) return;
      try {
        const body = JSON.parse(String(event.data)) as { type?: string; snapshot?: PlayerSnapshot };
        if (body.snapshot) this.onSnapshot(body.snapshot);
      } catch (err) {
        this.lastError = err instanceof Error ? err.message : String(err);
      }
    });
    socket.addEventListener("close", () => {
      if (this.socket !== socket) return;
      this.connecting = false;
      this.socket = null;
      if (!this.closed) this.scheduleReconnect();
    });
    socket.addEventListener("error", () => {
      if (this.socket !== socket) return;
      if (socket.readyState !== WebSocket.OPEN) this.lastError = "websocket error";
    });
  }

  private scheduleReconnect(): void {
    if (this.closed || this.reconnectTimer != null) return;
    this.reconnectAttempts += 1;
    const exp = Math.min(MAX_BACKOFF_MS, BASE_BACKOFF_MS * 2 ** Math.min(this.reconnectAttempts - 1, 5));
    this.lastBackoffMs = exp;
    this.startHttpFallback();
    this.reconnectTimer = window.setTimeout(() => {
      this.reconnectTimer = null;
      this.connect();
    }, exp);
  }

  private startHttpFallback(): void {
    this.mode = "http";
    if (this.httpTimer != null) return;
    const poll = () => {
      fetchState(this.playerId)
        .then((snapshot) => this.onSnapshot(snapshot))
        .catch((err) => {
          this.lastError = err instanceof Error ? err.message : String(err);
        });
    };
    poll();
    this.httpTimer = window.setInterval(poll, 2000);
  }

  private stopHttpFallback(): void {
    if (this.httpTimer != null) {
      window.clearInterval(this.httpTimer);
      this.httpTimer = null;
    }
  }

  private closeSocket(): void {
    const socket = this.socket;
    this.socket = null;
    this.connecting = false;
    if (!socket) return;
    socket.onopen = null;
    socket.onmessage = null;
    socket.onclose = null;
    socket.onerror = null;
    if (socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING) {
      socket.close(1000, "client-close");
    }
  }

  private clearTimers(): void {
    if (this.reconnectTimer != null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.stopHttpFallback();
  }
}

export async function fetchStateWithBackoff(playerId: string, attempts = 5): Promise<PlayerSnapshot> {
  let lastError: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      return await fetchState(playerId);
    } catch (err) {
      lastError = err;
      const wait = Math.min(MAX_BACKOFF_MS, BASE_BACKOFF_MS * 2 ** i);
      await new Promise((resolve) => setTimeout(resolve, wait));
    }
  }
  throw lastError instanceof Error ? lastError : new Error(String(lastError));
}
