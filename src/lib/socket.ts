import { io, Socket } from "socket.io-client";
import { getAccessToken, API_BASE } from "./api";

let socket: Socket | null = null;

// Lazily creates (or returns) a single shared socket connection, authenticated with the current access token.
export function getSocket(): Socket {
  if (socket && socket.connected) return socket;
  if (socket) socket.disconnect();

  socket = io(API_BASE, {
    auth: { token: getAccessToken() },
    autoConnect: true,
    reconnection: true,
  });
  return socket;
}

// Call after login/logout so the next getSocket() re-authenticates with the fresh token.
export function resetSocket() {
  if (socket) {
    socket.disconnect();
    socket = null;
  }
}
