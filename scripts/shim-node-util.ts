// tfjs-node 4.22 calls util.isNullOrUndefined / util.isArray, removed in Node 23+.
// Must be imported before @tensorflow/tfjs-node. Delete if tfjs-node ships a fix.
import util from "util";

const u = util as unknown as Record<string, unknown>;
u.isNullOrUndefined ??= (x: unknown) => x === null || x === undefined;
u.isArray ??= Array.isArray;
