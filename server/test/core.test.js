import test from "node:test";
import assert from "node:assert/strict";
import { parseCompany, interpretInvoice } from "../src/parsers.js";
import { validateInput } from "../src/validation.js";
import { SessionStore } from "../src/sessions.js";
import { createApp } from "../src/legacy-app.js";
import {
  loadCaptcha,
  verify,
  summarizeInvoiceRejection,
} from "../src/providers.js";

test("HTML HTTP 200 sai CAPTCHA không được coi là tìm thấy", () => {
  assert.equal(
    parseCompany("<body>Vui lòng nhập đúng mã xác nhận!</body>", "6001621201")
      .outcome,
    "CAPTCHA_REJECTED",
  );
});
test("CAPTCHA giữ nguyên hoa/thường, chỉ bỏ khoảng trắng đầu cuối và từ chối ký tự do bộ gõ", () => {
  const body = { taxCode: "6001621201", captcha: "  aB09  " };
  assert.equal(validateInput("company", body).captcha, "aB09");
  for (const captcha of [
    "áb09",
    "a\u0301b09",
    "ab 09",
    "Ａb09",
    "ab\u200b09",
    "",
  ]) {
    assert.throws(
      () => validateInput("company", { ...body, captcha }),
      (e) => e.code === "CAPTCHA_INVALID_FORMAT",
    );
  }
});
test("TLS và HTTP 403 không bị báo thành người dùng nhập sai CAPTCHA", async () => {
  const { upstreamError } = await import("../src/providers.js");
  assert.equal(
    upstreamError({
      isAxiosError: true,
      code: "UNABLE_TO_VERIFY_LEAF_SIGNATURE",
    }).code,
    "UPSTREAM_TLS_ERROR",
  );
  assert.equal(
    upstreamError({ isAxiosError: true, response: { status: 403 } }).code,
    "UPSTREAM_REJECTED",
  );
});
test("Tóm tắt lỗi nguồn chỉ giữ mã/thông báo đã biết, không phát tán chuỗi tùy ý", () => {
  const generic = summarizeInvoiceRejection({
    status: 403,
    error: "Forbidden",
    message: "Access Denied",
    path: "https://secret-url/?ckey=secret-key",
    cookie: "secret-cookie",
  });
  assert.deepEqual(generic.signals, [
    { field: "status", value: 403 },
    { field: "error", value: "FORBIDDEN" },
    { field: "message", value: "ACCESS_DENIED" },
  ]);
  assert.doesNotMatch(JSON.stringify(generic), /secret-|path|cookie/);
  assert.equal(
    summarizeInvoiceRejection({ message: "Invalid captcha" }).signals[0].value,
    "INVALID_CAPTCHA",
  );
  assert.equal(
    summarizeInvoiceRejection({
      message: "Full authentication is required to access this resource",
    }).signals[0].value,
    "AUTHENTICATION_REQUIRED",
  );
  const nested = summarizeInvoiceRejection({
    error: { code: "CAPTCHA_EXPIRED", message: "secret-key" },
  });
  assert.deepEqual(nested.signals, [
    { field: "error.code", value: "CAPTCHA_EXPIRED" },
  ]);
  assert.doesNotMatch(JSON.stringify(nested), /secret-key/);
  assert.equal(
    summarizeInvoiceRejection({ message: "secret-cookie" }).recognized,
    false,
  );
  assert.equal(
    summarizeInvoiceRejection("<html>secret-key</html>").recognized,
    false,
  );
  assert.equal(
    summarizeInvoiceRejection('{"message":"Access Denied"}').signals[0].value,
    "ACCESS_DENIED",
  );
});
test("403 đơn lẻ không nhận diện nguyên nhân; thông báo nguồn được giữ sau khi che bí mật", () => {
  const summary = summarizeInvoiceRejection(
    {
      status: 403,
      message:
        "Yêu cầu bị từ chối. ckey=private-key captcha=abc12 cookie=route-secret https://example.com/?cvalue=abc12 Bearer opaque-token",
    },
    {
      privateValues: ["private-key", "abc12", "route-secret"],
      includeMessagePreview: true,
    },
  );
  assert.equal(summary.recognized, false);
  assert.match(summary.redactedMessages[0].text, /Yêu cầu bị từ chối/);
  assert.doesNotMatch(
    JSON.stringify(summary),
    /private-key|abc12|route-secret|example.com|opaque-token/,
  );
  const long = summarizeInvoiceRejection(
    { message: "x".repeat(450) + " private-key" },
    { privateValues: ["private-key"], includeMessagePreview: true },
  );
  assert.ok(long.redactedMessages[0].text.length <= 400);
  assert.doesNotMatch(long.redactedMessages[0].text, /private-key/);
});
test("Chọn MST khớp chính xác, không lấy chi nhánh dòng đầu", () => {
  const html = `<table><tr><th>STT</th><th>MST</th><th>Tên người nộp thuế</th><th>Địa chỉ trụ sở</th><th>Cơ quan thuế quản lý</th><th>Trạng thái MST</th></tr>
  <tr><td>1</td><td>6001621201-001</td><td>Chi nhánh</td><td>A</td><td>B</td><td>C</td></tr>
  <tr><td>2</td><td>6001621201</td><td>Công ty gốc</td><td>D</td><td>E</td><td>Đang hoạt động</td></tr></table>`;
  assert.equal(parseCompany(html, "6001621201").company.name, "Công ty gốc");
  assert.equal(parseCompany(html, "0000000000").outcome, "NOT_FOUND");
});
test("HTML trang chặn không bị diễn giải là không tìm thấy", () => {
  assert.equal(
    parseCompany("<body>Access restricted</body>", "6001621201").outcome,
    "UNRECOGNIZED_RESPONSE",
  );
});
test("JSON null giữ nguyên; trạng thái chỉ là đối chiếu mẫu đã quan sát", () => {
  const raw = {
    nbmst: null,
    nbten: null,
    tgtttbso: null,
    tthai: 1,
    ttxly: 5,
    bhphap: 0,
  };
  const r = interpretInvoice(raw);
  assert.equal(r.outcome, "OBSERVED_STATUS_MATCH");
  assert.equal(r.detailsAvailable, false);
  assert.equal(r.raw, raw);
  assert.equal(
    interpretInvoice({ tthai: 2, ttxly: 99 }).outcome,
    "REVIEW_RESPONSE",
  );
  assert.equal(interpretInvoice(null).outcome, "EMPTY_RESPONSE");
});
test("Chuẩn hóa ký hiệu mẫu, không làm sai tiền lớn", () => {
  const r = validateInput("invoice", {
    taxCode: "6001621201",
    captcha: "abc12",
    symbol: "1C26THH",
    number: "28",
    total: "4248986000",
  });
  assert.equal(r.symbol, "C26THH");
  assert.equal(r.total, "4248986000");
  assert.throws(() =>
    validateInput("invoice", { ...r, total: "4.248.986.000" }),
  );
  assert.throws(() => validateInput("invoice", { ...r, tax: "0" }));
});
test("Phiên hết hạn, sai loại và chống gửi cùng phiên hai lần", () => {
  let clock = 0;
  const store = new SessionStore({ ttlMs: 10, now: () => clock });
  const { id, entry } = store.create("company", {});
  entry.ready = true;
  assert.throws(() => store.consume(id, "invoice"));
  store.consume(id, "company");
  assert.throws(() => store.consume(id, "company"));
  const next = store.create("company", {});
  clock = 11;
  assert.throws(() => store.get(next.id, "company"));
});
test("Provider MST giữ cùng client và gửi đúng form POST", async () => {
  const calls = [];
  const session = {
    client: {
      async get(url, opts) {
        calls.push({ url, opts });
        return url.includes("captcha")
          ? { data: Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]) }
          : { data: "<html></html>" };
      },
      async post(url, body, opts) {
        calls.push({ url, body, opts });
        return {
          status: 200,
          data: "<body>Vui lòng nhập đúng mã xác nhận!</body>",
        };
      },
    },
  };
  const challenge = await loadCaptcha("company", session);
  assert.match(challenge.image, /^data:image\/png;base64,/);
  await verify("company", session, { taxCode: "6001621201", captcha: "abc12" });
  const form = new URLSearchParams(calls[2].body);
  assert.equal(form.get("mst"), "6001621201");
  assert.equal(form.get("captcha"), "abc12");
  assert.equal(form.get("cm"), "cm");
});
test("Provider hóa đơn ghép key vừa lấy; không gửi tiền thuế suy đoán", async () => {
  const calls = [];
  const session = {
    client: {
      async get(url, opts) {
        calls.push({ url, opts });
        if (url.endsWith("/captcha"))
          return {
            data: {
              key: "opaque-key",
              content: '<svg xmlns="http://www.w3.org/2000/svg"/>',
            },
          };
        if (url.endsWith("guest-invoices"))
          return { status: 200, data: { tthai: 1, ttxly: 5 } };
        return { data: "<html/>" };
      },
    },
  };
  await loadCaptcha("invoice", session);
  const result = await verify("invoice", session, {
    taxCode: "6001621201",
    captcha: "abc12",
    symbol: "C26THH",
    number: "28",
    total: "4248986000",
    tax: "",
  });
  assert.equal(result.diagnostics.operation, "invoiceLookup");
  assert.equal(result.diagnostics.captchaKeyPresent, true);
  assert.doesNotMatch(JSON.stringify(result.diagnostics), /opaque-key|abc12/);
  const params = calls[2].opts.params;
  assert.equal(params.ckey, "opaque-key");
  assert.equal(params.cvalue, "abc12");
  assert.equal(params.tgtttbso, "4248986000");
  assert.equal(Object.hasOwn(params, "tgtthue"), false);
});

test("API hóa đơn giữ chẩn đoán 403/timeout nhưng không lộ nội dung và bí mật upstream", async () => {
  const cookie = "ROUTE=secret-cookie-value";
  let mode = "html";
  const request = {
    getHeader() {
      return cookie;
    },
    reusedSocket: true,
  };
  const client = {
    defaults: {
      jar: {
        async getCookieString() {
          return cookie;
        },
      },
    },
    async get(url) {
      if (url.endsWith("/captcha"))
        return {
          data: { key: "secret-captcha-key", content: "<svg/>" },
          request,
        };
      if (url.endsWith("guest-invoices")) {
        if (mode === "timeout")
          throw {
            isAxiosError: true,
            code: "ECONNABORTED",
            config: { url: "https://secret-url/?cvalue=secret-captcha-input" },
          };
        throw {
          isAxiosError: true,
          response: {
            status: 403,
            data:
              mode === "html"
                ? "<html>secret-body</html>"
                : {
                    error: "Forbidden",
                    message: "Access Denied",
                    detail: "secret-captcha-key abc12 secret-cookie-value",
                  },
            headers: { "set-cookie": cookie },
            request,
          },
        };
      }
      return { data: "<html/>", request };
    },
  };
  const app = createApp({ clientFactory: () => client });
  const server = app.listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const post = (path, body) =>
    fetch(base + path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  try {
    for (const current of ["html", "json", "timeout"]) {
      mode = current;
      const c = await (await post("/api/invoice/captcha", {})).json();
      const response = await post("/api/invoice/verify", {
        sessionId: c.sessionId,
        taxCode: "6001621201",
        symbol: "C26THH",
        number: "28",
        total: "4248986000",
        captcha: "abc12",
      });
      const result = await response.json();
      assert.equal(response.status, 502);
      assert.equal(
        result.error.code,
        mode === "timeout" ? "UPSTREAM_CONNECTION_ERROR" : "UPSTREAM_REJECTED",
      );
      const d = result.error.diagnostics;
      assert.equal(d.operation, "invoiceLookup");
      assert.equal(d.upstreamStatus, mode === "timeout" ? null : 403);
      assert.equal(
        d.responseType,
        mode === "timeout" ? "noResponse" : mode === "html" ? "markup" : "json",
      );
      assert.equal(d.captchaKeyPresent, true);
      assert.equal(d.sourceError.recognized, mode === "json");
      if (mode === "json")
        assert.ok(
          d.sourceError.signals.some((s) => s.value === "ACCESS_DENIED"),
        );
      const get = d.sessionTrace.find((t) => t.stage === "captchaRequestSent");
      assert.ok(get.cookieFingerprints[0].hash);
      if (mode !== "timeout")
        assert.deepEqual(
          get.cookieFingerprints,
          d.sessionTrace.find((t) => t.stage === "queryRequestSent")
            .cookieFingerprints,
        );
      assert.doesNotMatch(
        JSON.stringify(result),
        /secret-|abc12|<html>|set-cookie/,
      );
      assert.equal(
        (
          await post("/api/invoice/verify", {
            sessionId: c.sessionId,
            taxCode: "6001621201",
            symbol: "C26THH",
            number: "28",
            total: "4248986000",
            captcha: "abc12",
          })
        ).status,
        410,
      );
    }
  } finally {
    await new Promise((r) => server.close(r));
  }
});
test("API phiên thật nội bộ: cấp CAPTCHA rồi nhận kết quả, không dùng lại phiên", async () => {
  const app = createApp({
    clientFactory: () => ({}),
    captchaLoader: async (_k, s) => {
      s.ready = true;
      return { image: "data:image/png;base64,fixture" };
    },
    verifier: async () => ({ outcome: "TEST_ONLY" }),
  });
  const server = app.listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const post = (path, body) =>
    fetch(base + path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  try {
    const c = await (await post("/api/company/captcha", {})).json();
    const input = {
      sessionId: c.sessionId,
      taxCode: "6001621201",
      captcha: "abc12",
    };
    const r = await post("/api/company/verify", input);
    assert.equal(r.status, 200);
    assert.equal((await post("/api/company/verify", input)).status, 410);
    const cross = await fetch(base + "/api/company/captcha", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: "https://example.com",
      },
      body: "{}",
    });
    assert.equal(cross.status, 403);
  } finally {
    await new Promise((r) => server.close(r));
  }
});

test("Lỗi DNS và timeout được phân biệt, không lộ URL/cookie", async () => {
  const { upstreamError } = await import("../src/providers.js");
  const dns = upstreamError({
    isAxiosError: true,
    code: "ENOTFOUND",
    config: { url: "https://secret.example/?ckey=secret" },
  });
  assert.match(dns.message, /ENOTFOUND/);
  assert.doesNotMatch(dns.message, /secret/);
  const timeout = upstreamError({ isAxiosError: true, code: "ECONNABORTED" });
  assert.match(timeout.message, /20 giây/);
});

test("Trace phiên ghi cookie thật đã gửi nhưng không lộ giá trị", async () => {
  const raw = "JSESSIONID=private-value-not-for-output; ROUTE=route-value";
  const client = {
    defaults: {
      jar: {
        async getCookieString() {
          return raw;
        },
      },
    },
    async get(url) {
      return {
        data: url.includes("captcha")
          ? Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])
          : "<html/>",
        request: {
          getHeader() {
            return raw;
          },
        },
      };
    },
    async post() {
      return {
        status: 200,
        data: "<body>Vui lòng nhập đúng mã xác nhận!</body>",
        request: {
          getHeader() {
            return raw;
          },
        },
      };
    },
  };
  const s = { client };
  await loadCaptcha("company", s);
  const result = await verify("company", s, {
    taxCode: "6001621201",
    captcha: "abc12",
  });
  const trace = result.diagnostics.sessionTrace;
  assert.equal(
    trace.find((x) => x.stage === "captchaRequestSent").sessionHashes[0],
    trace.find((x) => x.stage === "postRequestSent").sessionHashes[0],
  );
  assert.equal(
    trace.find((x) => x.stage === "postRequestSent").sessionCookieCount,
    1,
  );
  assert.doesNotMatch(
    JSON.stringify(result),
    /private-value|route-value|abc12/,
  );
});

test("Client dùng một cookie jar và tái sử dụng kết nối HTTP trong phiên", async () => {
  const http = await import("node:http");
  const { createUpstreamClient } = await import("../src/providers.js");
  const ports = [];
  let seenCookie;
  const server = http.createServer((req, res) => {
    ports.push(req.socket.remotePort);
    if (req.url === "/init")
      res.setHeader("Set-Cookie", "JSESSIONID=local-test-session; Path=/");
    else seenCookie = req.headers.cookie;
    res.end("ok");
  });
  server.listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  const client = createUpstreamClient();
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    await client.get(base + "/init");
    await client.get(base + "/captcha");
    await client.get(base + "/post");
    assert.equal(new Set(ports).size, 1);
    assert.match(seenCookie, /JSESSIONID=local-test-session/);
  } finally {
    client.defaults.httpAgent.destroy();
    client.defaults.httpsAgent.destroy();
    await new Promise((r) => server.close(r));
  }
});

test("TLS trust chain nạp chứng chỉ GlobalSign GCC R46 OV TLS CA 2025 và không tắt xác minh TLS", async () => {
  const crypto = await import("node:crypto");
  const { createUpstreamClient, loadTrustedCaCertificates } = await import("../src/providers.js");
  const { validateInput } = await import("../src/validation.js");

  const { ca, loadedFiles } = loadTrustedCaCertificates();
  assert.ok(loadedFiles.includes("globalsign-gcc-r46-ov-tls-ca-2025.pem"));
  assert.ok(
    ca.some((pem) => {
      try {
        return new crypto.X509Certificate(pem).subject.includes("GlobalSign GCC R46 OV TLS CA 2025");
      } catch {
        return false;
      }
    }),
  );

  const client = createUpstreamClient();
  assert.equal(client.defaults.httpsAgent.options.rejectUnauthorized, true);
  assert.ok(Array.isArray(client.defaults.httpsAgent.options.ca));
  client.defaults.httpAgent.destroy();
  client.defaults.httpsAgent.destroy();

  // Chấp nhận CCCD 12 chữ số cho hộ kinh doanh
  assert.equal(
    validateInput("company", { taxCode: "020091009094", captcha: "Ab12" }).taxCode,
    "020091009094",
  );
});
