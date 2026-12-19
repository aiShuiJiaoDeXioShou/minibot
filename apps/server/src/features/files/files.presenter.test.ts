import assert from "node:assert/strict";
import { test } from "node:test";
import { filePreview } from "./files.presenter.ts";

test("filePreview 按存下的类型和大小决定怎么打开；HTML 可预览，SVG 不预览", () => {
  assert.equal(filePreview("image/png", 10), "image");
  assert.equal(filePreview("image/svg+xml", 10), undefined);
  assert.equal(filePreview("text/html", 10), "html");
  assert.equal(filePreview("text/html", 2 * 1024 * 1024), undefined);
  assert.equal(filePreview("application/pdf", 10), "pdf");
  assert.equal(filePreview("text/markdown", 10), "markdown");
  assert.equal(filePreview("text/plain", 10), "text");
  assert.equal(filePreview("application/json", 10), "text");
  assert.equal(filePreview("text/plain", 2 * 1024 * 1024), undefined);
  assert.equal(filePreview("application/gzip", 10), undefined);
});
