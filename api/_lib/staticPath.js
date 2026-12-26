import path from "node:path";

/** Resolve an already decoded URL path without allowing sibling directories. */
export function resolveStaticPath(root, pathname) {
  if (pathname.includes("\0")) return null;
  const resolvedRoot = path.resolve(root);
  const resolved = path.resolve(resolvedRoot, `.${pathname}`);
  const relative = path.relative(resolvedRoot, resolved);
  return relative === ".." || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)
    ? null
    : resolved;
}
