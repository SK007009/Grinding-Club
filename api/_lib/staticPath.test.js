import path from "node:path";
import { expect, it } from "vitest";
import { resolveStaticPath } from "./staticPath.js";

it("keeps static requests inside the configured directory", () => {
  const root = path.resolve("example", "dist");
  expect(resolveStaticPath(root, "/assets/app.js")).toBe(path.join(root, "assets", "app.js"));
  expect(resolveStaticPath(root, "/../dist-secrets/private.txt")).toBeNull();
  expect(resolveStaticPath(root, "/../../private.txt")).toBeNull();
  expect(resolveStaticPath(root, "/invalid\0name")).toBeNull();
});
