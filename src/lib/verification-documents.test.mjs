import assert from "node:assert/strict";
import test from "node:test";
import {
  isAllowedVerificationDocument,
  VERIFICATION_FILE_LIMIT_BYTES,
} from "./verification-documents.ts";

test("accepts declared KYC file types only when file signatures match", () => {
  assert.equal(isAllowedVerificationDocument("application/pdf", 12, Buffer.from("%PDF-1.7xxx")), true);
  assert.equal(isAllowedVerificationDocument("image/jpeg", 12, Buffer.from([0xff, 0xd8, 0xff, ...Array(9).fill(0)])), true);
  assert.equal(isAllowedVerificationDocument("image/png", 12, Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0])), true);
  assert.equal(isAllowedVerificationDocument("image/webp", 12, Buffer.from([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50])), true);
  assert.equal(isAllowedVerificationDocument("image/png", 12, Buffer.from("%PDF-1.7xxxx")), false);
  assert.equal(isAllowedVerificationDocument("text/plain", 12, Buffer.alloc(12)), false);
});

test("rejects empty and oversized verification files", () => {
  const pdf = Buffer.from("%PDF-1.7xxxx");
  assert.equal(isAllowedVerificationDocument("application/pdf", 0, pdf), false);
  assert.equal(isAllowedVerificationDocument("application/pdf", VERIFICATION_FILE_LIMIT_BYTES + 1, pdf), false);
});
