import test from "node:test";
import assert from "node:assert/strict";
import { formatChat, linkUrl } from "../shared/chat-format.ts";

test("chat combines formatting and preserves line breaks", () => {
  assert.deepEqual(formatChat("*a **beat** here*\n__yes__ ~~no~~"), [
    { type: "em", children: ["a ", { type: "strong", children: ["beat"] }, " here"] },
    "\n", { type: "u", children: ["yes"] }, " ", { type: "s", children: ["no"] },
  ]);
  assert.deepEqual(formatChat("`**literal**`"), [{ type: "code", text: "**literal**" }]);
  assert.equal(formatChat("**unfinished").join(""), "**unfinished");
});

test("chat parses named and bare links without swallowing formatting", () => {
  assert.deepEqual(formatChat("[site](https://example.org) __www.example.org__"), [
    { type: "link", label: "site", url: "https://example.org/" }, " ",
    { type: "u", children: [{ type: "link", label: "www.example.org", url: "https://www.example.org/" }] },
  ]);
});

test("chat leaves HTML and unsupported protocols as text", () => {
  for (const url of ["javascript:alert(1)", "data:text/html,a", "https://user@example.org", "https://a b"]) {
    assert.equal(linkUrl(url), undefined);
  }
  const text = "<b>test</b> [test](javascript:alert(1))";
  assert.deepEqual(formatChat(text), [text]);
});
