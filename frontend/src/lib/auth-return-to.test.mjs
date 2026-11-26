import assert from "node:assert/strict";
import test from "node:test";
import { getSafeReturnTo } from "./auth-return-to.mjs";

const origin = "http://localhost:3000";

test("preserves a same-origin route with its query and fragment", () => {
  assert.equal(
    getSafeReturnTo("/raw-materials?page=2#lot-7", origin),
    "/raw-materials?page=2#lot-7",
  );
});

test("defaults when no return route was requested", () => {
  assert.equal(getSafeReturnTo(null, origin), "/dashboard");
});

test("rejects absolute and protocol-relative external routes", () => {
  assert.equal(
    getSafeReturnTo("https://attacker.example/", origin),
    "/dashboard",
  );
  assert.equal(getSafeReturnTo("//attacker.example/", origin), "/dashboard");
});

test("rejects backslash and control-character route tricks", () => {
  assert.equal(getSafeReturnTo("/\\\\attacker.example", origin), "/dashboard");
  assert.equal(getSafeReturnTo("/dashboard\u0000", origin), "/dashboard");
  assert.equal(getSafeReturnTo("/dashboard\u007f", origin), "/dashboard");
});

test("rejects malformed base origins", () => {
  assert.equal(getSafeReturnTo("/dashboard", "not-an-origin"), "/dashboard");
});
