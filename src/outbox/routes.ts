import type { Route } from "./outbox.js";
import { socketRoute, type SocketDeps } from "./socket-route.js";

export type RouteSet = {
  socketOn: () => boolean;
  socket: SocketDeps;
  typing: Route;
};

export const outboxRoutes = (set: RouteSet): Route[] => {
  const socket = socketRoute({
    ...set.socket,
    locate: (agent) => (set.socketOn() ? set.socket.locate(agent) : null),
  });
  return [socket, set.typing];
};
