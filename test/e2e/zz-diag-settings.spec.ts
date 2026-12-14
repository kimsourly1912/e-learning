import { expect, test } from "./fixtures";

// TEMPORARY diagnostic for the settings Save failure in CI. Removed before merge.
test.skip(!process.env.E2E_NETWORK, "diag");
test("diag settings save", async ({ page, goto, request, baseURL }) => {
  const suffix = Date.now().toString(36);
  const email = `diag-${suffix}@example.com`;
  const password = "e2e password long enough";
  const signUp = await request.post("/api/auth/sign-up/email", {
    headers: { "origin": new URL(baseURL!).origin, "content-type": "application/json", "x-captcha-response": "XXXX.DUMMY.TOKEN.XXXX" },
    data: { email, password, name: "Learner" },
  });
  expect(signUp.status()).toBe(200);
  const log: string[] = [];
  page.on("request", (r) => { if (r.url().includes("cloudflare") || r.url().includes("/rpc/")) log.push(`REQ ${r.method()} ${r.url().slice(0, 160)}`); });
  page.on("console", (m) => log.push(`console.${m.type()}: ${m.text().slice(0, 300)}`));
  page.on("pageerror", (e) => log.push(`pageerror: ${e.message}`));
  await goto("/sign-in?returnTo=/settings", { waitUntil: "hydration" });
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.waitForURL("**/settings");
  await expect(page.getByLabel("Nickname")).toHaveValue(/^Learner\d{4,8}$/);
  await page.evaluate(() => {
    const w = window as unknown as { __diag: string[] };
    w.__diag = [];
    const describe = (n: EventTarget | null) => {
      if (!(n instanceof Element)) return String(n);
      return `${n.tagName.toLowerCase()}${n.id ? `#${n.id}` : ""}[${n.getAttribute("type") ?? ""}] "${(n.textContent ?? "").trim().slice(0, 30)}"`;
    };
    for (const type of ["pointerdown", "mousedown", "click", "submit"]) {
      window.addEventListener(type, (e) => w.__diag.push(`capture ${type} target=${describe(e.target)}`), true);
      window.addEventListener(type, (e) => w.__diag.push(`bubble ${type} target=${describe(e.target)} prevented=${e.defaultPrevented}`), false);
    }
    const form = document.querySelector("form");
    const button = [...document.querySelectorAll("button")].find((b) => b.textContent?.trim() === "Save");
    w.__diag.push(`form=${Boolean(form)} button=${describe(button ?? null)} button.form=${describe(button?.form ?? null)} inForm=${Boolean(form?.contains(button ?? null))}`);
    w.__diag.push(`forms=${document.forms.length} turnstile=${typeof (window as unknown as { turnstile?: unknown }).turnstile}`);
    w.__diag.push(`HTMLFormElement.submit native=${String(HTMLFormElement.prototype.submit).includes("native")} requestSubmit native=${String(HTMLFormElement.prototype.requestSubmit).includes("native")}`);
    if (form) {
      w.__diag.push(`form html=${form.outerHTML.slice(0, 200)}`);
    }
    const box = document.querySelector("[data-turnstile], iframe")?.parentElement;
    w.__diag.push(`turnstile container=${box?.outerHTML.slice(0, 400)}`);
  });
  const chosen = `E2e_${suffix}`.slice(0, 20);
  await page.getByLabel("Nickname").fill(chosen);
  await page.getByAltText("fox").click();
  const save = page.getByRole("button", { name: "Save" });
  log.push(`save count=${await save.count()} box=${JSON.stringify(await save.boundingBox())} disabled=${await save.isDisabled()}`);
  await save.scrollIntoViewIfNeeded();
  log.push("GEOM " + await page.evaluate(() => {
    const out: string[] = [`viewport=${innerWidth}x${innerHeight} scrollY=${scrollY}`];
    const b = [...document.querySelectorAll("button")].find((x) => x.textContent?.trim() === "Save")!;
    const r = b.getBoundingClientRect();
    out.push(`save=${JSON.stringify(r)}`);
    const cx = r.x + r.width / 2, cy = r.y + r.height / 2;
    out.push(`at center: ${document.elementsFromPoint(cx, cy).slice(0, 5).map((e) => e.tagName + "." + e.className.toString().slice(0, 40)).join(" > ")}`);
    const walk = (root: Document | ShadowRoot, depth: string) => {
      for (const el of root.querySelectorAll("*")) {
        if (el.tagName === "IFRAME") { const cs = getComputedStyle(el); out.push(`${depth}iframe rect=${JSON.stringify(el.getBoundingClientRect())} pos=${cs.position} z=${cs.zIndex} src=${(el as HTMLIFrameElement).src.slice(0, 80)} style=${el.getAttribute("style")}`); }
        if (el.shadowRoot) walk(el.shadowRoot, depth + "  ");
      }
    };
    walk(document, "");
    const hidden = document.querySelector('input[name="cf-turnstile-response"]');
    const host = hidden?.parentElement?.firstElementChild;
    if (host) { const cs = getComputedStyle(host); out.push(`host rect=${JSON.stringify(host.getBoundingClientRect())} shadow=${Boolean(host.shadowRoot)} pos=${cs.position} style=${host.getAttribute("style")}`); }
    for (const el of document.body.querySelectorAll("body > *")) out.push(`body child ${el.tagName} ${el.id} ${JSON.stringify(el.getBoundingClientRect())} style=${el.getAttribute("style")?.slice(0, 120)}`);
    return out.join("\n");
  }));
  await save.click();
  await page.waitForTimeout(2000);
  log.push(`after click: saved=${await page.getByText("Saved", { exact: true }).count()}`);
  // Does a direct requestSubmit work?
  await page.evaluate(() => {
    const w = window as unknown as { __diag: string[] };
    const form = document.querySelector("form");
    w.__diag.push("--- requestSubmit");
    try { form?.requestSubmit(); } catch (e) { w.__diag.push(`requestSubmit threw ${String(e)}`); }
  });
  await page.waitForTimeout(2000);
  log.push(`after requestSubmit: saved=${await page.getByText("Saved", { exact: true }).count()}`);
  const diag = await page.evaluate(() => (window as unknown as { __diag: string[] }).__diag);
  const html = await page.locator("main, body").first().innerHTML();
  throw new Error(`DIAG\n${log.join("\n")}\n--- page:\n${diag.join("\n")}\n--- html around turnstile:\n${html.slice(html.indexOf("Verify your email"), html.indexOf("Verify your email") + 1500)}`);
});
